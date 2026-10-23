const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadTs } = require('./helpers.cjs');
const { canModule, presetPermissions, emptyPermissions } = loadTs('lib/module-permissions.ts');
const { allowedCompanies } = loadTs('lib/server-auth.ts');
const { executeDatabaseRequest } = loadTs('lib/db-access.ts');
const db = loadTs('lib/mysql.ts');
const rights = emptyPermissions();
rights.skus = { view: true, edit: true, delete: true, import: true, approve: false };
const actor = (role, module_permissions = null) => ({ id: 'user', email: 'user@example.test', globalAdmin: false, accesses: [{ company_id: 'a', role, module_permissions }] });
const request = { table: 'skus', operation: 'delete', filters: [{ column: 'id', value: 'sku-a' }] };

test('SKU deletion is denied to non-admins including legacy and custom delete grants', async () => {
  for (const role of ['manager', 'data_executive', 'content_executive', 'image_executive', 'data_viewer']) {
    assert.equal(presetPermissions(role).skus.delete, false);
    for (const modulePermissions of [null, rights]) {
      assert.equal(canModule({ roles: [role], modulePermissions }, 'skus', 'delete'), false);
      assert.deepEqual(allowedCompanies(actor(role, modulePermissions), 'skus', 'delete'), []);
      await assert.rejects(executeDatabaseRequest(actor(role, modulePermissions), request), { status: 403 });
    }
  }
});

test('admin deletion is company scoped and does not affect existing edit permissions', async () => {
  const user = actor('manager,admin', rights);
  user.accesses.push({ company_id: 'b', role: 'manager', module_permissions: rights });
  assert.deepEqual(allowedCompanies(user, 'skus', 'delete'), ['a']);
  assert.equal(canModule({ roles: ['manager', 'admin'] }, 'skus', 'delete'), true);
  assert.equal(canModule({ roles: ['manager'] }, 'skus', 'edit'), true);
  await assert.rejects(executeDatabaseRequest(user, { ...request, filters: [{ column: 'company_id', value: 'b' }] }), { status: 403 });
  const original = db.transaction;
  let deleted = false;
  db.transaction = async callback => callback({
    query: async (sql, params) => {
      if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) return [[{ COLUMN_NAME: 'id', EXTRA: '' }, { COLUMN_NAME: 'company_id', EXTRA: '' }]];
      assert.deepEqual(params, ['a', 'sku-a']);
      return [[{ id: 'sku-a', company_id: 'a' }]];
    },
    execute: async (sql, params) => {
      if (sql.startsWith('INSERT INTO activity_events')) {
        assert.equal(params[1], 'a');
        assert.equal(params[2], user.id);
        assert.equal(params[5], 'delete');
        return [{}];
      }
      assert.match(sql, /^DELETE FROM `skus`/);
      assert.deepEqual(params, ['a', 'sku-a']);
      deleted = true;
      return [{}];
    },
  });
  try { await executeDatabaseRequest(user, request); assert.equal(deleted, true); }
  finally { db.transaction = original; }
});
