import { canModule, ModuleAction, ModuleId, ModulePermissions, normalizeStoredModulePermissions, TABLE_MODULES } from './module-permissions';
import { ensureUserManagementSchema } from './user-management-schema';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'crypto';
import { promisify } from 'util';
import { NextResponse } from 'next/server';
import { query } from './mysql';

const deriveKey = promisify(scrypt);
const COOKIE = 'erp_session';
export const ROLES = ['admin', 'manager', 'content_executive', 'image_executive', 'data_executive', 'data_viewer'];
export type Access = { company_id: string; role: string; can_switch_company: boolean; module_permissions?: ModulePermissions | null };
export type Principal = { id: string; email: string; full_name: string | null; accesses: Access[]; globalAdmin: boolean };
export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export function apiError(error: unknown) {
  if (error instanceof HttpError) return NextResponse.json({ data: null, error: error.message }, { status: error.status });
  return NextResponse.json({ data: null, error: 'The request could not be completed.' }, { status: 500 });
}
// export function checkOrigin(request: Request) {
//   const origin = request.headers.get('origin');
//   if (request.headers.get('sec-fetch-site') === 'cross-site' || (origin && origin !== new URL(request.url).origin)) throw new HttpError(403, 'Cross-site requests are not allowed.');
// }

export function checkOrigin(_request: Request) {
}
let sessionSchema: Promise<unknown> | undefined;
export async function ensureSessionSchema() {
  if (!sessionSchema) sessionSchema = query(`CREATE TABLE IF NOT EXISTS app_sessions (
    token_hash CHAR(64) PRIMARY KEY, user_id VARCHAR(36) NOT NULL, expires_at DATETIME NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, INDEX idx_session_user (user_id), INDEX idx_session_expiry (expires_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`).then(() => query(`CREATE TABLE IF NOT EXISTS app_login_attempts (
    account_key CHAR(64) PRIMARY KEY, attempts INT NOT NULL, window_start DATETIME NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`)).catch((error) => { sessionSchema = undefined; throw error; });
  await sessionSchema;
}
function sessionToken(request: Request) {
  const token = request.headers.get('cookie')?.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  return token && /^[a-f0-9]{64}$/.test(token) ? token : null;
}
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
export async function checkLoginLimit(email: string) {
  await ensureSessionSchema();
  const key = digest(email);
  await query(`INSERT INTO app_login_attempts (account_key, attempts, window_start) VALUES (?, 1, UTC_TIMESTAMP())
    ON DUPLICATE KEY UPDATE attempts = IF(window_start < UTC_TIMESTAMP() - INTERVAL 15 MINUTE, 1, attempts + 1),
    window_start = IF(window_start < UTC_TIMESTAMP() - INTERVAL 15 MINUTE, UTC_TIMESTAMP(), window_start)`, [key]);
  const [rows] = await query('SELECT attempts FROM app_login_attempts WHERE account_key = ?', [key]);
  if (rows[0]?.attempts > 10) throw new HttpError(429, 'Too many sign-in attempts. Please try again in 15 minutes.');
}
export async function clearLoginLimit(email: string) { await query('DELETE FROM app_login_attempts WHERE account_key = ?', [digest(email)]); }
export function roleList(role: string) { return role.split(',').map((part) => part.trim()).filter(Boolean); }
export async function principalFor(user: { id: string; email: string; full_name: string | null }): Promise<Principal> {
  await ensureUserManagementSchema();
  const [accesses] = await query<Access>('SELECT company_id, role, can_switch_company, module_permissions FROM user_company_access WHERE user_id = ?', [user.id]);
  accesses.forEach((access) => { access.module_permissions = normalizeStoredModulePermissions(access.module_permissions); });
  const [companies] = await query<{ id: string }>('SELECT id FROM companies');
  return { id: user.id, email: user.email, full_name: user.full_name, accesses, globalAdmin: companies.length > 0 && companies.every((company) => accesses.some((access) => access.company_id === company.id && roleList(access.role).includes('admin'))) };
}
export async function requireSession(request: Request): Promise<Principal> {
  checkOrigin(request);
  const token = sessionToken(request);
  if (!token) throw new HttpError(401, 'Please sign in again.');
  await ensureSessionSchema();
  await ensureUserManagementSchema();
  const [users] = await query<{ id: string; email: string; full_name: string | null }>(`SELECT u.id, u.email, u.full_name FROM app_sessions s JOIN app_users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP() AND u.is_active = 1 LIMIT 1`, [digest(token)]);
  if (!users[0]) throw new HttpError(401, 'Your session has expired. Please sign in again.');
  return principalFor(users[0]);
}
export async function revokeSession(request: Request) {
  const token = sessionToken(request);
  if (token) { await ensureSessionSchema(); await query('DELETE FROM app_sessions WHERE token_hash = ?', [digest(token)]); }
}
function cookieOptions(request: Request) {
  return { httpOnly: true, sameSite: 'lax' as const, secure: new URL(request.url).protocol === 'https:', path: '/' };
}
export function clearSessionCookie(response: NextResponse, request: Request) {
  response.cookies.set(COOKIE, '', { ...cookieOptions(request), maxAge: 0 });
}
export async function startSession(response: NextResponse, request: Request, userId: string) {
  await ensureSessionSchema();
  await revokeSession(request);
  const token = randomBytes(32).toString('hex');
  await query('INSERT INTO app_sessions (token_hash, user_id, expires_at) VALUES (?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 12 HOUR))', [digest(token), userId]);
  response.cookies.set(COOKIE, token, { ...cookieOptions(request), maxAge: 60 * 60 * 12 });
  response.headers.set('Cache-Control', 'no-store');
}
export function validateRoles(role: unknown) {
  if (typeof role !== 'string' || !roleList(role).length || roleList(role).some((value) => !ROLES.includes(value))) throw new HttpError(400, 'Choose valid user roles.');
  return [...new Set(roleList(role))].join(',');
}
const operationsTables = new Set(['vendors', 'purchase_items', 'purchase_entries', 'vendor_payments', 'vendor_opening_balances', 'vendor_debit_notes', 'vendor_credit_notes', 'parties', 'payment_receipts', 'stock_requirements', 'stock_requirement_lines', 'procurement_orders', 'procurement_documents', 'material_receipts', 'material_receipt_lines', 'stock_opening_balances']);
export const BUSINESS_TABLES = new Set([...operationsTables, 'skus', 'price_history', 'cms_content', 'cms_reviews', 'images', 'sales_orders', 'company_settings', 'audit_log']);
export const LOOKUP_TABLES = new Set(['product_types', 'product_series', 'product_segments']);
export function hasTableRole(role: string, table: string, write = false) {
  const roles = roleList(role);
  if (roles.includes('admin')) return true;
  if (!write) return true; // Retain existing dashboard/lookup visibility for company members.
  if (table === 'company_settings' || table === 'sales_orders') return false;
  if (roles.includes('manager')) return true;
  if (operationsTables.has(table)) return roles.includes('data_executive');
  if (['skus', 'price_history'].includes(table)) return roles.includes('data_executive');
  if (table === 'cms_content') return roles.some((r) => ['content_executive', 'manager'].includes(r));
  if (table === 'images') return roles.some((r) => ['content_executive', 'image_executive'].includes(r));
  if (table === 'audit_log') return roles.some((r) => ['content_executive', 'image_executive', 'data_executive'].includes(r));
  return false;
}
export type AccessAction = boolean | 'delete' | 'import';
export function allowedCompanies(user: Principal, table: string, write: AccessAction = false) {
  return [...new Set(user.accesses.filter((access) => {
    if (table === 'skus' && write === 'delete') return roleList(access.role).includes('admin');
    if (access.module_permissions == null) return hasTableRole(access.role, table, !!write);
    if (['companies', 'app_users', 'user_company_access'].includes(table)) return true;
    const action: ModuleAction = write === true ? 'edit' : write === false ? 'view' : write;
    const modules = table === 'audit_log' ? Object.values(TABLE_MODULES).flatMap((entry) => entry.write) : TABLE_MODULES[table]?.[write ? 'write' : 'read'] || [];
    return modules.some((module) => canModule({ roles: roleList(access.role), modulePermissions: access.module_permissions }, module, action));
  }).map((access) => access.company_id))];
}
export function requireModule(user: Principal, companyId: unknown, module: ModuleId, action: ModuleAction = 'view') {
  if (typeof companyId !== 'string' || !user.accesses.some((access) => access.company_id === companyId && canModule({ roles: roleList(access.role), modulePermissions: access.module_permissions }, module, action))) throw new HttpError(403, 'You do not have the required module permission.');
}
export function requireCompany(user: Principal, companyId: unknown, table: string, write: AccessAction = false) {
  if (typeof companyId !== 'string' || !companyId) throw new HttpError(400, 'Company is required.');
  if (!allowedCompanies(user, table, write).includes(companyId)) throw new HttpError(403, 'You do not have permission for this company or operation.');
}
export function requireCompanyAdmin(user: Principal, companyId: unknown) {
  if (typeof companyId !== 'string' || !user.accesses.some((access) => access.company_id === companyId && roleList(access.role).includes('admin'))) throw new HttpError(403, 'Company administrator access is required.');
}
export function requireGlobalAdmin(user: Principal) {
  if (!user.globalAdmin) throw new HttpError(403, 'Administrator access to all companies is required for this operation.');
}
export async function hashNewPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  const key = await deriveKey(password, salt, 64) as Buffer;
  return `scrypt$${salt}$${key.toString('hex')}`;
}
export async function verifyPassword(password: string, stored: string) {
  if (stored.startsWith('scrypt$')) {
    const [, salt, expected] = stored.split('$');
    if (!/^[a-f0-9]{32}$/.test(salt || '') || !/^[a-f0-9]{128}$/.test(expected || '')) return false;
    const key = await deriveKey(password, salt, 64) as Buffer;
    return timingSafeEqual(key, Buffer.from(expected, 'hex'));
  }
  return /^[a-f0-9]{64}$/.test(stored) && timingSafeEqual(Buffer.from(digest(password), 'hex'), Buffer.from(stored, 'hex'));
}
