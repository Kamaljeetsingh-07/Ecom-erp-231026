const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const mysql = require('mysql2/promise');
require('@next/env').loadEnvConfig(process.cwd());
const { loadTs } = require('./helpers.cjs');

async function main() {
  const database = `test_erp_security_${randomUUID().replaceAll('-', '')}`;
  const admin = await mysql.createConnection({ host: process.env.MYSQL_HOST || '127.0.0.1', port: Number(process.env.MYSQL_PORT || 3306), user: process.env.MYSQL_USER || 'root', password: process.env.MYSQL_PASSWORD });
  let created = false, db;
  try {
    await admin.query(`CREATE DATABASE \`${database}\``); created = true;
    process.env.MYSQL_DATABASE = database;
    db = loadTs('lib/mysql.ts');
    await db.ensureSchema();
    await db.query("INSERT INTO companies (id,name,code) VALUES ('company-a','Test A','A'),('company-b','Test B','B')");
    const people = [['admin', 'admin', ['company-a','company-b']], ['manager','manager',['company-a']], ['viewer','data_viewer',['company-a']], ['content','content_executive',['company-a']], ['companyadmin','admin',['company-a']]];
    for (const [id,role,companies] of people) {
      await db.query('INSERT INTO app_users (id,email,full_name,password_hash) VALUES (?,?,?,?)', [id, `${id}@example.test`, id, db.hashPassword('existing-password')]);
      for (const company of companies) await db.query('INSERT INTO user_company_access (id,user_id,company_id,role,can_switch_company) VALUES (?,?,?,?,?)', [randomUUID(),id,company,role,1]);
    }
    await db.query("INSERT INTO purchase_items (id,company_id,item_code,color) VALUES ('item-a','company-a','501','White'),('item-b','company-b','501','Ivory')");
    await db.query("INSERT INTO vendors (id,company_id,name) VALUES ('vendor-a','company-a','Vendor A'),('vendor-b','company-b','Vendor B')");
    const auth = loadTs('app/api/auth/route.ts');
    const route = loadTs('app/api/db/route.ts');
    async function call(handler, body, cookie = '', extra = {}, method = 'POST', url = 'http://localhost/api/test') {
      const response = await handler[method](new Request(url, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...extra }, ...(method === 'POST' ? { body: JSON.stringify(body) } : {}) }));
      return { status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie') };
    }
    const cookies = {};
    for (const [id] of people) {
      const login = await call(auth, { operation: 'signIn', email: `${id}@example.test`, password: 'existing-password' });
      assert.equal(login.status, 200, JSON.stringify(login.body));
      assert.match(login.cookie, /HttpOnly/i); assert.match(login.cookie, /SameSite=lax/i);
      assert(!JSON.stringify(login.body).includes('password_hash'));
      cookies[id] = login.cookie.split(';')[0];
    }
    const [passwords] = await db.query('SELECT password_hash FROM app_users');
    assert(passwords.every((row) => row.password_hash.startsWith('scrypt$')));
    const relogin = await call(auth, { operation: 'signIn', email: 'viewer@example.test', password: 'existing-password' }, cookies.viewer);
    assert.equal(relogin.status, 200); const oldCookie = cookies.viewer; cookies.viewer = relogin.cookie.split(';')[0];
    assert.equal((await call(auth, { operation: 'getSession' }, oldCookie)).status, 401);
    console.log('PASS legacy passwords upgrade, cookie flags, scrypt login and session rotation');

    const select = { table: 'purchase_items', operation: 'select', columns: '*' };
    assert.equal((await call(route, select)).status, 401);
    assert.equal((await call(route, select, `erp_session=${'f'.repeat(64)}`)).status, 401);
    assert.equal((await call(route, select, cookies.manager, { origin: 'https://untrusted.test' })).status, 403);
    const scoped = await call(route, select, cookies.manager);
    assert.deepEqual(scoped.body.data.map((row) => row.id), ['item-a']);
    assert.equal((await call(route, { ...select, filters: [{ column: 'company_id', value: 'company-b' }] }, cookies.manager)).status, 403);
    const rel = await call(route, { table: 'user_company_access', columns: 'company_id, role, companies:company_id (name, code)', filters: [{ column: 'user_id', value: 'manager' }] }, cookies.manager);
    assert.equal(rel.status, 200); assert.equal(rel.body.data[0].companies.name, 'Test A');
    const self = await call(route, { table: 'app_users', columns: '*' }, cookies.manager);
    assert.equal(self.body.data.length, 1); assert.equal(self.body.data[0].id, 'manager');
    assert(!('password_hash' in self.body.data[0]));
    for (const columns of ['password_hash', '(SELECT password_hash FROM app_users LIMIT 1)', 'id FROM app_users --']) assert.equal((await call(route, { table: 'app_users', columns }, cookies.admin)).status, 400);
    for (const table of ['app_sessions', 'app_login_attempts', 'information_schema.tables']) assert.equal((await call(route, { table }, cookies.admin)).status, 400);
    console.log('PASS missing/forged sessions, cross-site requests, company-scoped reads, safe relations and credential/SQL protection');

    const update = { table: 'purchase_items', operation: 'update', values: { description: 'Updated safely' }, filters: [{ column: 'id', value: 'item-a' }], single: true };
    assert.equal((await call(route, update, cookies.viewer)).status, 403);
    assert.equal((await call(route, update, cookies.content)).status, 403);
    assert.equal((await call(route, update, cookies.manager)).status, 200);
    assert.equal((await call(route, { ...update, filters: [{ column: 'id', value: 'item-b' }] }, cookies.manager)).status, 404);
    for (const operation of ['update','delete']) assert.equal((await call(route, { ...update, operation, filters: [] }, cookies.admin)).status, 400);
    assert.equal((await call(route, { ...update, filters: [{ column: 'id', operator: 'unsupported', value: 'item-a' }] }, cookies.admin)).status, 400);
    assert.equal((await call(route, { ...update, values: { company_id: 'company-b' } }, cookies.admin)).status, 400);
    const mismatch = await call(route, { table: 'stock_requirements', operation: 'insert', values: { company_id: 'company-a', vendor_id: 'vendor-b', requirement_number: 'BAD-1', requirement_date: '2026-09-08' } }, cookies.manager);
    assert.equal(mismatch.status, 400);
    assert.equal((await call(route, { table: 'user_company_access', operation: 'insert', values: { company_id: 'company-a', user_id: 'viewer', role: 'admin' } }, cookies.viewer)).status, 403);
    assert.equal((await call(auth, { operation: 'adminCreateUser', email: 'new@example.test', password: 'long-password', companyId: 'company-b', role: 'admin' }, cookies.companyadmin)).status, 403);
    const newUser = await call(auth, { operation: 'adminCreateUser', email: 'new@example.test', password: 'long-password', companyId: 'company-a', role: 'data_viewer' }, cookies.admin);
    assert.equal(newUser.status, 200); assert.equal(newUser.cookie, null);
    assert.equal((await call(auth, { operation: 'signUp', email: 'random@example.test', password: 'long-password' })).status, 403);
    console.log('PASS role enforcement, empty/invalid filters, tenant write isolation, cross-company references and administrator-only provisioning');

    const companyRoutes = [
      ['app/api/purchases/import/route.ts', { companyId: 'company-b', mode: 'items', rows: [{}] }],
      ['app/api/cms/import/route.ts', { companyId: 'company-b', platform: 'amazon', rows: [{}] }],
      ['app/api/inventory/route.ts', { companyId: 'company-b' }],
      ['app/api/net-stock/route.ts', { companyId: 'company-b', action: 'load' }],
      ['app/api/pricing-config/route.ts', { company_id: 'company-b', config: {} }],
      ['app/api/skus/bulk-import/route.ts', { companyId: 'company-b', items: [{ sku_code: 'X' }] }],
      ['app/(app)/skus/bulk-import/route.ts', { companyId: 'company-b', rawQuery: 'SELECT 1', items: [{}] }],
    ];
    for (const [file, body] of companyRoutes) {
      const handler = loadTs(file);
      assert.equal((await call(handler, body)).status, 401, file);
      assert.equal((await call(handler, body, cookies.manager)).status, 403, file);
    }
    const analysis = loadTs('app/api/analysis/overall/route.ts');
    assert.equal((await call(analysis, null, '', {}, 'GET', 'http://localhost/api/analysis/overall?companyId=company-a')).status, 401);
    assert.equal((await call(analysis, null, cookies.manager, {}, 'GET', 'http://localhost/api/analysis/overall?companyId=company-b')).status, 403);
    const bulk = loadTs('app/api/skus/bulk-import/route.ts');
    assert.equal((await call(bulk, { companyId: 'company-a', items: [{ sku_code: 'SKU1', color: 'White' }] }, cookies.manager)).status, 200);
    assert.equal((await call(bulk, { companyId: 'company-a', items: [{ sku_code: 'SKU1', color: 'White' }], rawQuery: 'SELECT 1' }, cookies.admin)).status, 400);
    assert.equal((await call(bulk, { companyId: 'company-a', items: [{ sku_code: 'SKU1', color: 'White' }] }, cookies.viewer)).status, 403);
    const storage = loadTs('app/api/storage/route.ts');
    assert.equal((await call(storage, {})).status, 401);
    const forbiddenDelete = await storage.DELETE(new Request('http://localhost/api/storage', { method: 'DELETE', headers: { cookie: cookies.manager, 'content-type': 'application/json' }, body: JSON.stringify({ paths: ['company-b/SKU1/test.jpg'] }) }));
    assert.equal(forbiddenDelete.status, 403);
    process.env.GEMINI_API_KEY ||= 'test-key-no-network-calls';
    const ai = loadTs('app/api/ai/route.ts');
    assert.equal((await call(ai, { naturalLanguageQuery: 'test' })).status, 401);
    assert.equal((await call(ai, { naturalLanguageQuery: 'test' }, cookies.companyadmin)).status, 403);
    console.log('PASS alternate API endpoints, legacy raw-SQL route removal, authorized SKU import and storage isolation');

    const logout = await call(auth, { operation: 'signOut' }, cookies.viewer);
    assert.equal(logout.status, 200); assert.match(logout.cookie, /Max-Age=0/i);
    assert.equal((await call(route, select, cookies.viewer)).status, 401);
    await db.query("UPDATE app_sessions SET expires_at = UTC_TIMESTAMP() - INTERVAL 1 SECOND WHERE user_id = 'manager'");
    assert.equal((await call(route, select, cookies.manager)).status, 401);
    await db.query("DELETE FROM user_company_access WHERE user_id = 'content'");
    assert.equal((await call(route, select, cookies.content)).status, 403);
    let limited;
    for (let i = 0; i < 11; i++) limited = await call(auth, { operation: 'signIn', email: 'absent@example.test', password: 'wrong' });
    assert.equal(limited.status, 429);
    console.log('PASS server logout, session expiration, access revocation and login throttling');
  } finally {
    if (db) await db.getPool().end();
    if (created && /^test_erp_security_[a-f0-9]{32}$/.test(database)) await admin.query(`DROP DATABASE \`${database}\``);
    await admin.end();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
