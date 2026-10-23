const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadTs } = require('./helpers.cjs');
const { priceChanged, skuActivityDetails, skuDetailLines } = loadTs('lib/sku-activity.ts');

test('unchanged MySQL decimal prices do not create price-history changes', () => {
  assert.equal(priceChanged('2299.00', 2299), false);
  assert.equal(priceChanged('1220.00', 1220), false);
  assert.equal(priceChanged('0.00', 0), false);
  assert.equal(priceChanged(null, ''), false);
  assert.equal(priceChanged(null, 0), true);
  assert.equal(priceChanged('1220.00', 1200), true);
});

test('SKU snapshots record actual listing changes and ignore decimal representation and metadata', () => {
  const details = skuActivityDetails({ amazon_status: 'active', flipkart_status: 'inactive', current_mrp: '2299.00', current_selling_price: '1220.00' },
    { amazon_status: 'inactive', flipkart_status: 'active', current_mrp: 2299, current_selling_price: 1220, updated_at: 'now' });
  assert.deepEqual(details.changes, [
    { field: 'amazon_status', before: 'active', after: 'inactive' },
    { field: 'flipkart_status', before: 'inactive', after: 'active' },
  ]);
  const event = { actor_id: 'u', actor_name: 'User', module_name: 'skus', reference: 'SKU HCP-01', action: 'update', quantity: 1, occurred_at: '2026-10-05 09:49:33', details };
  const lines = ['Amazon listing status: Active → Inactive', 'Flipkart listing status: Inactive → Active'];
  assert.deepEqual(skuDetailLines(event), lines);
  assert.deepEqual(skuDetailLines({ ...event, details: JSON.stringify(details) }), lines);
  const { reportDetails } = loadTs('lib/activity-report.ts');
  assert.equal(reportDetails(event), lines.join('\n'));
  const { formatDigest, formatDigestHtml } = loadTs('lib/digest-format.ts');
  assert.match(formatDigest('Test', event.occurred_at, event.occurred_at, [event], true), /Amazon listing status: Active → Inactive/);
  assert.match(formatDigestHtml('Test', event.occurred_at, event.occurred_at, [event], true), /Flipkart listing status: Inactive → Active/);
  assert.deepEqual(skuDetailLines({ ...event, details: null }), []);
  assert.deepEqual(skuDetailLines({ ...event, details: 'bad json' }), []);
});

test('server logs exactly one status change, suppresses unchanged saves, and preserves true price updates', async () => {
  const db = loadTs('lib/mysql.ts');
  const { executeDatabaseRequest } = loadTs('lib/db-access.ts');
  const original = db.transaction;
  const row = { id: 'sku', company_id: 'company', sku_code: 'HCP-01', amazon_status: 'active', flipkart_status: 'inactive', current_mrp: '2299.00', current_selling_price: '1220.00', updated_at: 'yesterday' };
  let logs = [];
  db.transaction = async work => work({
    query: async sql => {
      if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) return [Object.keys(row).map(COLUMN_NAME => ({ COLUMN_NAME, EXTRA: '' }))];
      if (sql.includes('INFORMATION_SCHEMA.KEY_COLUMN_USAGE')) return [[]];
      return [[{ ...row }]];
    },
    execute: async (sql, params) => {
      if (sql.startsWith('INSERT INTO activity_events')) logs.push(params);
      else assert.match(sql, /^UPDATE `skus`/);
      return [{}];
    },
  });
  const user = { id: 'actor', email: 'actor@example.test', accesses: [{ company_id: 'company', role: 'admin' }] };
  const update = values => executeDatabaseRequest(user, { table: 'skus', operation: 'update', filters: [{ column: 'id', value: 'sku' }], values });
  try {
    await update({ amazon_status: 'inactive', flipkart_status: 'active', current_mrp: 2299, current_selling_price: 1220, updated_at: 'now' });
    assert.equal(logs.length, 1);
    assert.equal(logs[0][4], 'skus');
    assert.equal(logs[0][5], 'update');
    assert.equal(JSON.parse(logs[0][8]).changes.length, 2);
    logs = [];
    await update({ amazon_status: 'active', flipkart_status: 'inactive', current_mrp: 2299, current_selling_price: 1220, updated_at: 'now' });
    assert.equal(logs.length, 0);
    await update({ current_mrp: 2300 });
    assert.equal(logs.length, 1);
    assert.deepEqual(JSON.parse(logs[0][8]).changes, [{ field: 'current_mrp', before: 2299, after: 2300 }]);
  } finally { db.transaction = original; }
});
