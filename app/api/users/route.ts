import { NextResponse } from 'next/server';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { createId, ensureSchema, query, transaction } from '@/lib/mysql';
import { ensureUserManagementSchema } from '@/lib/user-management-schema';
import { apiError, clearLoginLimit, hashNewPassword, HttpError, Principal, requireCompanyAdmin, requireSession, roleList, validateRoles, verifyPassword } from '@/lib/server-auth';
import { normalizeStoredModulePermissions, parseModulePermissions } from '@/lib/module-permissions';

const profileColumns = 'id, email, full_name, phone, department, job_title, is_active, created_at, last_login_at';
const managedIds = (actor: Principal) => [...new Set(actor.accesses.filter((access) => roleList(access.role).includes('admin')).map((access) => access.company_id))];
function requireAdministrator(actor: Principal) {
  if (!managedIds(actor).length) throw new HttpError(403, 'Administrator access is required.');
}
function text(value: unknown, max: number, required = false) {
  if (value != null && typeof value !== 'string') throw new HttpError(400, 'Invalid profile field.');
  const result = String(value ?? '').trim();
  if ((required && !result) || result.length > max) throw new HttpError(400, 'Check the required profile fields and their lengths.');
  return result || null;
}
function profile(body: any) {
  const email = text(body.email, 255, true)!.toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Enter a valid email address.');
  return { email, full_name: text(body.fullName, 255, true), phone: text(body.phone, 30), department: text(body.department, 100), job_title: text(body.jobTitle, 100) };
}
function password(value: unknown) {
  if (typeof value !== 'string' || value.length < 8 || value.length > 1024) throw new HttpError(400, 'Use a password between 8 and 1,024 characters.');
  return value;
}
function rights(body: any) {
  const role = validateRoles(body.role);
  let permissions;
  try { permissions = parseModulePermissions(body.modulePermissions); } catch (error: any) { throw new HttpError(400, error.message); }
  if (!roleList(role).includes('admin') && (permissions?.admin.view || permissions?.ai.view)) throw new HttpError(400, 'User Management and AI Reporter require an administrator role.');
  return { role, permissions: permissions ? JSON.stringify(permissions) : null };
}
async function targetUser(connection: PoolConnection, actor: Principal, id: unknown, accountWide: boolean) {
  if (typeof id !== 'string') throw new HttpError(400, 'Select a user.');
  const [users] = await connection.query<RowDataPacket[]>(`SELECT ${profileColumns}, password_hash FROM app_users WHERE id = ? FOR UPDATE`, [id]);
  if (!users.length) throw new HttpError(404, 'User not found.');
  const [accesses] = await connection.query<RowDataPacket[]>('SELECT company_id, role FROM user_company_access WHERE user_id = ?', [id]);
  const managed = managedIds(actor);
  if (!actor.globalAdmin && (!accesses.length || (accountWide ? accesses.some((access) => !managed.includes(access.company_id)) : !accesses.some((access) => managed.includes(access.company_id))))) {
    throw new HttpError(403, accountWide ? 'This account also belongs to companies you do not administer. Ask an administrator of all its companies to change its profile or password.' : 'You cannot manage this user.');
  }
  return users[0];
}
async function log(connection: PoolConnection, actor: Principal, userId: string, action: string, companyId: string | null = null) {
  await connection.execute('INSERT INTO user_management_log (id,actor_id,user_id,company_id,action) VALUES (?,?,?,?,?)', [createId(), actor.id, userId, companyId, action]);
}

export async function GET(request: Request) {
  try {
    await ensureSchema();
    await ensureUserManagementSchema();
    const actor = await requireSession(request); requireAdministrator(actor);
    const managed = managedIds(actor);
    const [companies] = await query(`SELECT id, name, code FROM companies WHERE id IN (${managed.map(() => '?').join(',')}) ORDER BY name`, managed);
    const [users] = await query(`SELECT ${profileColumns} FROM app_users ${actor.globalAdmin ? '' : `WHERE id IN (SELECT user_id FROM user_company_access WHERE company_id IN (${managed.map(() => '?').join(',')}))`} ORDER BY full_name, email`, actor.globalAdmin ? [] : managed);
    const results = [];
    for (const user of users) {
      const [accesses] = await query('SELECT a.id, a.company_id, c.name AS company_name, c.code AS company_code, a.role, a.can_switch_company, a.module_permissions FROM user_company_access a JOIN companies c ON c.id=a.company_id WHERE a.user_id=? ORDER BY c.name', [user.id]);
      const canManageAccount = actor.globalAdmin || (accesses.length > 0 && accesses.every((access) => managed.includes(access.company_id)));
      results.push({ ...user, is_active: Boolean(user.is_active), canManageAccount,
        accesses: accesses.filter((access) => managed.includes(access.company_id)).map((access) => ({ ...access, can_switch_company: Boolean(access.can_switch_company), module_permissions: normalizeStoredModulePermissions(access.module_permissions) })),
      });
    }
    return NextResponse.json({ data: { users: results, companies, globalAdmin: actor.globalAdmin }, error: null }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return apiError(error); }
}

export async function POST(request: Request) {
  try {
    await ensureSchema();
    await ensureUserManagementSchema();
    const actor = await requireSession(request); requireAdministrator(actor);
    const body = await request.json();
    const operation = body.operation;
    if (!['create', 'profile', 'password', 'access', 'remove_access', 'status', 'revoke_sessions'].includes(operation)) throw new HttpError(400, 'Unsupported user operation.');
    if (operation === 'create') {
      requireCompanyAdmin(actor, body.companyId);
      const info = profile(body), access = rights(body), hash = await hashNewPassword(password(body.password));
      const id = createId();
      await transaction(async (connection) => {
        await connection.execute('INSERT INTO app_users (id,email,full_name,phone,department,job_title,password_hash) VALUES (?,?,?,?,?,?,?)', [id, info.email, info.full_name, info.phone, info.department, info.job_title, hash]);
        await connection.execute('INSERT INTO user_company_access (id,user_id,company_id,role,can_switch_company,module_permissions) VALUES (?,?,?,?,?,?)', [createId(), id, body.companyId, access.role, body.canSwitch === true ? 1 : 0, access.permissions]);
        await log(connection, actor, id, 'user_created', body.companyId);
      });
      return NextResponse.json({ data: { id }, error: null });
    }
    let loginEmail: string | undefined;
    await transaction(async (connection) => {
      const accountWide = !['access', 'remove_access'].includes(operation);
      const target = await targetUser(connection, actor, body.userId, accountWide);
      if (['access', 'remove_access', 'status'].includes(operation) && target.id === actor.id) throw new HttpError(400, 'Ask another administrator to change your own access or account status.');
      if (operation === 'profile') {
        const info = profile(body);
        await connection.execute('UPDATE app_users SET email=?, full_name=?, phone=?, department=?, job_title=? WHERE id=?', [info.email, info.full_name, info.phone, info.department, info.job_title, target.id]);
        if (info.email !== target.email) await connection.execute('DELETE FROM app_sessions WHERE user_id=?', [target.id]);
      } else if (operation === 'password') {
        if (target.id === actor.id && (typeof body.currentPassword !== 'string' || !await verifyPassword(body.currentPassword, target.password_hash))) throw new HttpError(400, 'Enter your current password to change your own password.');
        const hash = await hashNewPassword(password(body.password));
        await connection.execute('UPDATE app_users SET password_hash=? WHERE id=?', [hash, target.id]);
        await connection.execute('DELETE FROM app_sessions WHERE user_id=?', [target.id]);
        loginEmail = target.email;
      } else if (operation === 'status') {
        if (typeof body.active !== 'boolean') throw new HttpError(400, 'Invalid account status.');
        await connection.execute('UPDATE app_users SET is_active=? WHERE id=?', [body.active ? 1 : 0, target.id]);
        await connection.execute('DELETE FROM app_sessions WHERE user_id=?', [target.id]);
      } else if (operation === 'revoke_sessions') {
        await connection.execute('DELETE FROM app_sessions WHERE user_id=?', [target.id]);
      } else {
        requireCompanyAdmin(actor, body.companyId);
        // Locking the user above serializes concurrent changes and collapses old duplicate assignments.
        const access = operation === 'access' ? rights(body) : null;
        await connection.execute('DELETE FROM user_company_access WHERE user_id=? AND company_id=?', [target.id, body.companyId]);
        if (access) await connection.execute('INSERT INTO user_company_access (id,user_id,company_id,role,can_switch_company,module_permissions) VALUES (?,?,?,?,?,?)', [createId(), target.id, body.companyId, access.role, body.canSwitch === true ? 1 : 0, access.permissions]);
        await connection.execute('DELETE FROM app_sessions WHERE user_id=?', [target.id]);
      }
      await log(connection, actor, target.id, operation, accountWide ? null : body.companyId);
    });
    if (loginEmail) await clearLoginLimit(loginEmail);
    return NextResponse.json({ data: { saved: true }, error: null });
  } catch (error: any) {
    if (error?.code === 'ER_DUP_ENTRY') return NextResponse.json({ error: 'This email address is already used by another account.' }, { status: 409 });
    return apiError(error);
  }
}
