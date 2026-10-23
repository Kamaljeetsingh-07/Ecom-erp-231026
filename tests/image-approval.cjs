const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadTs } = require('./helpers.cjs');
const permissions = loadTs('lib/module-permissions.ts');
const db = loadTs('lib/mysql.ts');
const { reviewImage } = loadTs('lib/image-approval.ts');
const { executeDatabaseRequest } = loadTs('lib/db-access.ts');

const actor = (role, rights = null) => ({ id: role, email: `${role}@example.test`, full_name: `${role} Reviewer`, accesses: [{ company_id: 'a', role, module_permissions: rights }], globalAdmin: false });
const delegated = permissions.emptyPermissions();
delegated.images.view = true;
delegated.images.approve = true;

test('approval is admin-only by default and can be delegated without edit/delete access', () => {
  for (const role of ['manager', 'image_executive', 'content_executive', 'data_viewer']) {
    assert.equal(permissions.canModule({ roles: [role] }, 'images', 'approve'), false);
  }
  assert.equal(permissions.canModule({ roles: ['admin'] }, 'images', 'approve'), true);
  const parsed = permissions.parseModulePermissions(delegated);
  assert.equal(permissions.canModule({ roles: ['data_viewer'], modulePermissions: parsed }, 'images', 'approve'), true);
  assert.equal(permissions.canModule({ roles: ['data_viewer'], modulePermissions: parsed }, 'images', 'edit'), false);
  assert.throws(() => permissions.parseModulePermissions({ images: { approve: true } }), /View access/);
  assert.throws(() => permissions.parseModulePermissions({ cms: { view: true, approve: true } }), /does not support/);
  assert.equal(permissions.parseModulePermissions({ images: { view: true, edit: true } }).images.approve, false);
});

test('review validates permission, company, decision and mandatory remarks before writing', async () => {
  const input = { companyId: 'a', imageId: 'one', status: 'approved' };
  for (const role of ['manager', 'image_executive', 'data_viewer']) await assert.rejects(reviewImage(actor(role), input), { status: 403 });
  await assert.rejects(reviewImage(actor('admin'), { ...input, companyId: 'b' }), { status: 403 });
  for (const changes of [{ status: 'pending' }, { imageId: '' }, { status: 'disapproved', remarks: '  ' }, { remarks: 42 }, { remarks: 'x'.repeat(2001) }]) {
    await assert.rejects(reviewImage(actor('admin'), { ...input, ...changes }), { status: 400 });
  }
});

test('generic insert/update cannot forge any review fields, even for an admin', async () => {
  for (const operation of ['insert', 'update']) for (const field of ['approval_status', 'approval_remarks', 'reviewed_by', 'reviewed_at']) {
    await assert.rejects(executeDatabaseRequest(actor('admin'), {
      table: 'images', operation, filters: [{ column: 'id', value: 'one' }], values: { company_id: 'a', [field]: 'forged' },
    }), { status: 403 });
  }
});

test('individual reviews persist remarks and authenticated reviewer, clear rejection on approval, and enforce image scope', async () => {
  const original = db.transaction;
  let row = { id: 'one', company_id: 'a', platform: 'amazon', storage_path: 'a/one.jpg', approval_status: 'pending' };
  const audits = [];
  db.transaction = async callback => callback({
    query: async (_sql, params) => [[row && row.id === params[0] && row.company_id === params[1] ? { ...row } : undefined].filter(Boolean)],
    execute: async (sql, params) => {
      if (sql.startsWith('UPDATE images')) Object.assign(row, { approval_status: params[0], approval_remarks: params[1], reviewed_by: params[2], reviewed_at: '2026-09-19 12:00:00' });
      else if (sql.startsWith('INSERT INTO audit_log')) audits.push(params);
      return [{}];
    },
  });
  try {
    const input = { companyId: 'a', imageId: 'one', status: 'disapproved', remarks: '  Blurry image  ', reviewed_by: 'forged' };
    const rejected = await reviewImage(actor('data_viewer', delegated), input);
    assert.equal(rejected.approval_remarks, 'Blurry image');
    assert.equal(rejected.reviewed_by, 'data_viewer Reviewer');
    assert.equal(rejected.approval_status, 'disapproved');
    const approved = await reviewImage(actor('admin'), { ...input, status: 'approved' });
    assert.equal(approved.approval_status, 'approved');
    assert.equal(approved.approval_remarks, null);
    assert.equal(audits.length, 2);
    await assert.rejects(reviewImage(actor('admin'), { ...input, imageId: 'other' }), { status: 404 });
    row.platform = 'content';
    await assert.rejects(reviewImage(actor('admin'), input), { status: 400 });
  } finally { db.transaction = original; }
});

test('replacing an approved asset resets its review through generic database updates', async () => {
  const original = db.transaction;
  const row = { id: 'one', company_id: 'a', sku_id: 'sku', platform: 'amazon', storage_path: 'a/old.jpg', approval_status: 'approved', approval_remarks: null, reviewed_by: 'admin@example.test', reviewed_at: '2026-09-19 12:00:00' };
  let updateParams;
  db.transaction = async callback => callback({
    query: async sql => {
      if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) return [Object.keys(row).map(COLUMN_NAME => ({ COLUMN_NAME, EXTRA: '' }))];
      if (sql.includes('INFORMATION_SCHEMA.KEY_COLUMN_USAGE')) return [[]];
      return [[row]];
    },
    execute: async (sql, params) => { if (sql.startsWith('UPDATE `images`')) updateParams = params; return [{}]; },
  });
  try {
    await executeDatabaseRequest(actor('image_executive'), { table: 'images', operation: 'update', values: { storage_path: 'a/new.jpg' }, filters: [{ column: 'id', value: 'one' }] });
    assert.deepEqual(updateParams.slice(0, 5), ['a/new.jpg', 'pending', null, null, null]);
  } finally { db.transaction = original; }
});
