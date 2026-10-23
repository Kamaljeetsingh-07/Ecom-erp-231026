const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadTs } = require('./helpers.cjs');
const { parseStatusRows } = loadTs('lib/sku-status-import.ts');
const XLSX = require('xlsx');

test('Excel status rows preserve text codes, normalize statuses and leave blanks untouched', () => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ['SKU Code', 'Color', 'Amazon Status', 'Flipkart Status'],
    ['0012', 'White', 'YES', ''], ['0020', '', 0, 'Active'],
  ]), 'Statuses');
  const read = XLSX.read(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer', raw: true });
  assert.deepEqual(parseStatusRows(XLSX.utils.sheet_to_json(read.Sheets.Statuses, { raw: false, defval: '' })), [
    { sku_code: '0012', color: 'White', amazon_status: 'active' },
    { sku_code: '0020', amazon_status: 'inactive', flipkart_status: 'active' },
  ]);
  assert.deepEqual(parseStatusRows([{ sku_code: 'x', amazon_status: '', flipkart_status: 'Not verified' }]), [{ sku_code: 'x', flipkart_status: 'unknown' }]);
  assert.throws(() => parseStatusRows([{ sku_code: 'x', amazon_status: 'actve' }]), /Row 2/);
  assert.throws(() => parseStatusRows([{ sku_code: '', amazon_status: 'yes' }]), /SKU code/);
  assert.throws(() => parseStatusRows([{ sku_code: 'x', current_mrp: 1 }]), /Unsupported/);
  assert.throws(() => parseStatusRows(Array(5001).fill({ sku_code: 'x' })), /5,000/);
});

test('status import scopes companies, validates all rows before writes, logs real changes and preserves prices', async () => {
  const db = loadTs('lib/mysql.ts');
  const auth = loadTs('lib/server-auth.ts');
  const route = loadTs('app/api/skus/status-import/route.ts');
  const original = { transaction: db.transaction, schema: db.ensureSchema, session: auth.requireSession };
  let role = 'manager', mode = 'normal', writes = [], queries = [];
  auth.requireSession = async () => ({ id: 'actor', email: 'a@example.test', accesses: [{ company_id: 'a', role }] });
  db.ensureSchema = async () => {};
  db.transaction = async work => work({
    query: async (sql, params) => {
      queries.push({ sql, params });
      const row = { id: params[1], company_id: 'a', sku_code: params[1], amazon_status: 'inactive', flipkart_status: 'active', current_mrp: '100.00' };
      return [params[1] === 'missing' ? [] : mode === 'ambiguous' ? [row, { ...row, id: 'variant' }] : [row]];
    },
    execute: async (sql, params) => { writes.push({ sql, params }); return [{}]; },
  });
  const post = (items, companyId = 'a') => route.POST(new Request('http://localhost/api/skus/status-import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ companyId, items }) }));
  try {
    assert.equal((await post([{ sku_code: 'x', amazon_status: 'yes' }], 'b')).status, 403);
    role = 'data_viewer';
    assert.equal((await post([{ sku_code: 'x', amazon_status: 'yes' }])).status, 403);
    role = 'manager';
    let response = await post([{ sku_code: 'x', color: 'White', amazon_status: 'yes', flipkart_status: '' }]);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { updated: 1, unchanged: 0 });
    assert.match(queries[0].sql, /company_id=\? AND sku_code=\? AND color=\?/);
    assert.deepEqual(queries[0].params, ['a', 'x', 'White']);
    assert.equal(writes.length, 2);
    assert.match(writes[0].sql, /amazon_status/);
    assert.doesNotMatch(writes[0].sql, /current_mrp|flipkart_status/);
    assert.deepEqual(JSON.parse(writes[1].params[8]).changes, [{ field: 'amazon_status', before: 'inactive', after: 'active' }]);
    writes = [];
    response = await post([{ sku_code: 'x', amazon_status: 'inactive' }]);
    assert.deepEqual(await response.json(), { updated: 0, unchanged: 1 });
    assert.equal(writes.length, 0);
    assert.equal((await post([{ sku_code: 'x', amazon_status: 'active' }, { sku_code: 'missing', amazon_status: 'active' }])).status, 400);
    assert.equal(writes.length, 0);
    assert.equal((await post([{ sku_code: 'x', amazon_status: 'active' }, { sku_code: 'x', flipkart_status: 'inactive' }])).status, 400);
    assert.equal(writes.length, 0);
    mode = 'ambiguous';
    assert.equal((await post([{ sku_code: 'x', amazon_status: 'active' }])).status, 400);
    assert.equal(writes.length, 0);
  } finally { db.transaction = original.transaction; db.ensureSchema = original.schema; auth.requireSession = original.session; }
});
