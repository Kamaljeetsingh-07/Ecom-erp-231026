const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadTs } = require('./helpers.cjs');
const { ensureActivityEventColumns } = loadTs('lib/activity-schema.ts');

test('upgrades a pre-snapshot table with an additive nullable column exactly once', async () => {
  let hasColumn = false;
  const writes = [];
  const connection = { query: async sql => {
    if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) return [hasColumn ? [{ COLUMN_NAME: 'details' }] : []];
    writes.push(sql);
    assert.equal(sql, 'ALTER TABLE activity_events ADD COLUMN details JSON NULL');
    hasColumn = true;
    return [[]];
  } };
  await ensureActivityEventColumns(connection);
  await ensureActivityEventColumns(connection);
  assert.equal(writes.length, 1);
});

test('existing snapshots need no ALTER and concurrent migration duplicate is harmless', async () => {
  await ensureActivityEventColumns({ query: async sql => {
    assert.match(sql, /INFORMATION_SCHEMA/);
    return [[{ COLUMN_NAME: 'details' }]];
  } });
  await ensureActivityEventColumns({ query: async sql => {
    if (sql.includes('INFORMATION_SCHEMA')) return [[]];
    throw Object.assign(new Error('duplicate'), { code: 'ER_DUP_FIELDNAME' });
  } });
});

test('permission failures propagate so schema initialization can retry after repair', async () => {
  await assert.rejects(ensureActivityEventColumns({ query: async sql => {
    if (sql.includes('INFORMATION_SCHEMA')) return [[]];
    throw Object.assign(new Error('denied'), { code: 'ER_TABLEACCESS_DENIED_ERROR' });
  } }), { code: 'ER_TABLEACCESS_DENIED_ERROR' });
});
