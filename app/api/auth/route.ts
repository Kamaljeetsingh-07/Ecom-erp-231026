import { ensureUserManagementSchema } from '@/lib/user-management-schema';
import { NextResponse } from 'next/server';
import { checkLoginLimit, clearLoginLimit } from '@/lib/server-auth';
import { ensureSchema, query, createId, transaction } from '@/lib/mysql';
import { apiError, checkOrigin, clearSessionCookie, hashNewPassword, HttpError, principalFor, requireCompanyAdmin, requireSession, revokeSession, startSession, validateRoles, verifyPassword } from '@/lib/server-auth';

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const body = await request.json();
    const { operation, password } = body;
    if (operation === 'signOut') {
      await revokeSession(request);
      const response = NextResponse.json({ error: null });
      clearSessionCookie(response, request);
      return response;
    }
    if (operation === 'getSession') {
      const user = await requireSession(request);
      return NextResponse.json({ session: { user: { id: user.id, email: user.email } }, error: null }, { headers: { 'Cache-Control': 'no-store' } });
    }
    if (operation === 'signUp') throw new HttpError(403, 'Please ask your administrator to create your account.');
    if (!['signIn', 'adminCreateUser'].includes(operation)) throw new HttpError(400, 'Unsupported auth operation.');
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!email || typeof password !== 'string' || !password || password.length > 1024) throw new HttpError(400, 'Email and password are required.');
    if (operation === 'adminCreateUser') {
      const admin = await requireSession(request);
      requireCompanyAdmin(admin, body.companyId);
      const role = validateRoles(body.role);
      if (password.length < 8) throw new HttpError(400, 'Use at least 8 characters for a new password.');
      const id = createId();
      const fullName = String(body.fullName || '').trim();
      const passwordHash = await hashNewPassword(password);
      await transaction(async (connection) => {
        await connection.execute('INSERT INTO app_users (id, email, full_name, password_hash) VALUES (?, ?, ?, ?)', [id, email, fullName, passwordHash]);
        await connection.execute('INSERT INTO user_company_access (id, user_id, company_id, role, can_switch_company) VALUES (?, ?, ?, ?, ?)', [createId(), id, body.companyId, role, body.canSwitch ? 1 : 0]);
      });
      return NextResponse.json({ user: { id, email, full_name: fullName }, error: null });
    }
    await ensureSchema();
    await ensureUserManagementSchema();
    await checkLoginLimit(email);
    const [rows] = await query('SELECT id, email, full_name, password_hash, is_active FROM app_users WHERE email = ? LIMIT 1', [email]);
    const user = rows[0];
    if (!user || !user.is_active || !await verifyPassword(password, user.password_hash || '')) throw new HttpError(401, 'Invalid login credentials');
    const principal = await principalFor(user);
    if (!principal.accesses.length) throw new HttpError(403, 'Your administrator needs to assign company access before you can sign in.');
    await clearLoginLimit(email);
    if (!user.password_hash.startsWith('scrypt$')) await query('UPDATE app_users SET password_hash = ? WHERE id = ? AND password_hash = ?', [await hashNewPassword(password), user.id, user.password_hash]);
    await query('UPDATE app_users SET last_login_at = UTC_TIMESTAMP() WHERE id = ?', [user.id]);
    const safeUser = { id: user.id, email: user.email, full_name: user.full_name };
    const response = NextResponse.json({ user: safeUser, session: { user: { id: user.id, email: user.email } }, error: null });
    await startSession(response, request, user.id);
    return response;
  } catch (error: any) {
    if (error?.code === 'ER_DUP_ENTRY') return NextResponse.json({ error: 'An account with this email already exists.' }, { status: 409 });
    return apiError(error);
  }
}
