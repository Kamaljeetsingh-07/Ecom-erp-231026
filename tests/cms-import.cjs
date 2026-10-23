const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadTs } = require('./helpers.cjs');

test('No Changes markers preserve only their fields, including lists; blanks still clear', () => {
  const { resolveCmsImport } = loadTs('lib/cms-import.ts');
  const previous = { title: 'Old title', bullets: ['Old bullet', 'Second bullet'], description: 'Old description', status: 'active', clear: 'old', omitted: 'old' };
  assert.deepEqual(resolveCmsImport({
    title: ' No Chnages ', bullets: ['NO CHANGES'], description: 'New description',
    status: 'no   changes', clear: '', missing: 'No Changes',
  }, previous), {
    title: 'Old title', bullets: ['Old bullet', 'Second bullet'], description: 'New description', status: 'active', clear: '',
  });
  assert.deepEqual(resolveCmsImport({ title: 'No Changes', bullets: ['No Chnages'] }, {}), {});
  assert.deepEqual(resolveCmsImport({ title: 'No changes needed', bullets: ['No Changes', 'Another bullet'], clear: [] }, previous), {
    title: 'No changes needed', bullets: ['No Changes', 'Another bullet'], clear: [],
  });
  assert.equal(previous.title, 'Old title');
});

test('manual CMS saves update the logical record including legacy duplicates', async () => {
  const { saveContentRecord } = loadTs('lib/save-content.ts');
  const original = global.fetch;
  const records = [{ id: 'old', content: {} }, { id: 'latest', content: {} }];
  global.fetch = async (_url, options) => {
    const body = JSON.parse(options.body);
    if (body.operation === 'update') {
      assert.deepEqual(body.filters.map(f => [f.column, f.value]), [
        ['company_id', 'cms-company'], ['sku_id', 'cms-sku'], ['platform', 'amazon'],
      ]);
      records.forEach(r => Object.assign(r, body.values));
    } else assert.equal(body.operation, 'select');
    return { ok: true, json: async () => ({ data: records[1], error: null }) };
  };
  try {
    await saveContentRecord('cms_content', 'cms-company', 'cms-sku', 'amazon', { content: { title: 'edited' } });
    assert.deepEqual(records.map(r => r.content), [{ title: 'edited' }, { title: 'edited' }]);
  } finally { global.fetch = original; }
});

test('CMS import updates legacy duplicates, inserts only missing content, and scopes writes', async () => {
  const db = loadTs('lib/mysql.ts');
  const auth = loadTs('lib/server-auth.ts');
  const route = loadTs('app/api/cms/import/route.ts');
  const original = { transaction: db.transaction, schema: db.ensureSchema, session: auth.requireSession };
  const records = [
    { company: 'a', sku: 'sku', platform: 'amazon', content: { title: 'old' } },
    { company: 'a', sku: 'sku', platform: 'amazon', content: { title: 'duplicate' } },
    { company: 'b', sku: 'sku', platform: 'amazon', content: 'other company' },
    { company: 'a', sku: 'sku', platform: 'flipkart', content: 'other platform' },
  ];
  auth.requireSession = async () => ({ id: 'actor', email: 'a@example.test', accesses: [{ company_id: 'a', role: 'manager' }] });
  db.ensureSchema = async () => {};
  db.transaction = async work => work({ execute: async (sql, params) => {
    if (sql.startsWith('SELECT id FROM skus')) {
      assert.match(sql, /FOR UPDATE$/);
      return [[{ id: params[1] }]];
    }
    if (sql.startsWith('SELECT id, content FROM cms_content')) {
      assert.match(sql, /ORDER BY updated_at DESC, id DESC LIMIT 1 FOR UPDATE$/);
      return [records.filter(r => r.company === params[0] && r.sku === params[1] && r.platform === params[2])];
    }
    if (sql.startsWith('UPDATE cms_content')) {
      for (const r of records) if (r.company === params[2] && r.sku === params[3] && r.platform === params[4]) r.content = JSON.parse(params[0]);
    } else if (sql.startsWith('INSERT INTO cms_content')) {
      records.push({ company: params[1], sku: params[2], platform: params[3], content: JSON.parse(params[4]) });
    } else assert.match(sql, /INSERT INTO activity_events/);
    return [{}];
  } });
  const post = (skuCode, title, companyId = 'a') => route.POST(new Request('http://localhost/api/cms/import', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ companyId, platform: 'amazon', rows: [{ skuCode, content: { title } }] }),
  }));
  try {
    assert.equal((await post('sku', 'imported')).status, 200);
    assert.equal(records.length, 4);
    assert.deepEqual(records.slice(0, 2).map(r => r.content), [{ title: 'imported' }, { title: 'imported' }]);
    assert.equal((await post('sku', ' No Chnages ')).status, 200);
    assert.deepEqual(records.slice(0, 2).map(r => r.content), [{ title: 'imported' }, { title: 'imported' }]);
    records[0].content = JSON.stringify({ title: 'stored JSON' });
    assert.equal((await post('sku', 'NO CHANGES')).status, 200);
    assert.deepEqual(records.slice(0, 2).map(r => r.content), [{ title: 'stored JSON' }, { title: 'stored JSON' }]);
    assert.equal(records[2].content, 'other company');
    assert.equal(records[3].content, 'other platform');
    assert.equal((await post('new-sku', 'new')).status, 200);
    assert.equal((await post('new-sku', 'newer')).status, 200);
    assert.equal(records.length, 5);
    assert.deepEqual(records[4].content, { title: 'newer' });
    assert.equal((await post('sku', 'forbidden', 'b')).status, 403);
  } finally {
    db.transaction = original.transaction; db.ensureSchema = original.schema; auth.requireSession = original.session;
  }
});

test('CMS grid and editor reads select the same newest legacy record with a stable tie break', async () => {
  const db = loadTs('lib/mysql.ts');
  const { executeDatabaseRequest } = loadTs('lib/db-access.ts');
  const original = db.transaction;
  const newest = { id: 'newest', content: { title: 'imported' } };
  db.transaction = async work => work({ query: async (sql) => {
    if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) return [['id', 'company_id', 'sku_id', 'platform', 'content', 'updated_at'].map(COLUMN_NAME => ({ COLUMN_NAME, EXTRA: '' }))];
    assert.match(sql, /ORDER BY `updated_at` DESC, `id` DESC$/);
    return [[newest, { id: 'old', content: { title: 'old' } }]];
  } });
  try {
    const actor = { id: 'actor', accesses: [{ company_id: 'a', role: 'manager' }] };
    const request = { table: 'cms_content', columns: '*', filters: [{ column: 'company_id', value: 'a' }] };
    const grid = await executeDatabaseRequest(actor, request);
    const editor = await executeDatabaseRequest(actor, { ...request, maybeSingle: true });
    assert.deepEqual(grid[0], newest);
    assert.deepEqual(editor, grid[0]);
  } finally { db.transaction = original; }
});
