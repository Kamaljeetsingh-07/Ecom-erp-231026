const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadTs } = require('./helpers.cjs');
const { reportWindow, csvCell } = loadTs('lib/activity-report.ts');
const { groupReportEvents, filterReportEvents, emptyReportFilters, summarizeReport, reportDay, reportCsv } = loadTs('lib/activity-report.ts');

const reportFixture = [
  { id: '1', actor_id: 'one', actor_name: 'Same name', module_name: 'images', action: 'create', quantity: 1, reference: 'SKU ABC · Amazon · hero.jpg', occurred_at: '2026-10-01 18:29:59', details: { version: 1, kind: 'image', sku_id: 'sku-a', platform: 'amazon', asset_kind: 'image', file_name: 'hero.jpg', raw_photo_count: 2, raw_date_basis: 'available_same_sku_at_activity', changed_fields: [], remarks: 'Replace background' } },
  { id: '2', actor_id: 'one', actor_name: 'Same name', module_name: 'images', action: 'approved', quantity: 1, reference: 'SKU ABC · Amazon · hero.jpg', occurred_at: '2026-10-01 18:30:00' },
  { id: '3', actor_id: 'two', actor_name: 'Same name', module_name: 'skus', action: 'import', quantity: 50, reference: 'Bulk import', occurred_at: '2026-10-02 05:00:00' },
];

test('summary distinguishes repeated events, bulk quantities, users with matching names and known SKU references', () => {
  const summary = summarizeReport(reportFixture);
  assert.equal(summary.count, 52);
  assert.equal(summary.users.length, 2);
  assert.equal(summary.skus, 1);
  assert.equal(summary.days.length, 2);
  assert.equal(summary.missingImageDetails, 1);
  assert.match(summary.narrative, /52 record activities.*3 events.*2 contributors/);
  assert.match(summary.narrative, /2026-10-02.*51 activities/);
  const skuGroups = groupReportEvents(reportFixture, 'sku');
  assert.equal(skuGroups.find(group => group.key === 'SKU ABC').entries, 2);
  assert.equal(skuGroups.find(group => group.key === '__unknown').count, 50);
  assert.equal(reportDay(reportFixture[0]), '2026-10-01');
  assert.equal(reportDay(reportFixture[1]), '2026-10-02');
});

test('all breakdown totals reconcile and drilldowns exactly match their groups', () => {
  for (const level of ['user', 'sku', 'module', 'day', 'tab', 'action']) {
    const groups = groupReportEvents(reportFixture, level);
    assert.equal(groups.reduce((total, group) => total + group.count, 0), 52);
    assert.equal(groups.reduce((total, group) => total + group.entries, 0), 3);
    for (const group of groups) {
      const drilldown = filterReportEvents(reportFixture, { ...emptyReportFilters, [level]: group.key });
      assert.equal(drilldown.length, group.entries);
      assert.equal(summarizeReport(drilldown).count, group.count);
    }
  }
  const users = groupReportEvents([...reportFixture].reverse(), 'user');
  const first = users.find(group => group.key === 'one');
  assert.equal(first.first, '2026-10-01T18:29:59.000Z');
  assert.equal(first.last, '2026-10-01T18:30:00.000Z');
});

test('combined filters search captured details and labels, and empty results stay empty', () => {
  for (const search of ['replace background', 'hero.jpg', 'uploaded', 'Image Management']) {
    assert.equal(filterReportEvents(reportFixture, { ...emptyReportFilters, user: 'one', tab: 'amazon', search }).length, 1);
  }
  const empty = filterReportEvents(reportFixture, { ...emptyReportFilters, user: 'two', module: 'images' });
  assert.equal(empty.length, 0);
  assert.equal(summarizeReport(empty).count, 0);
  assert.match(summarizeReport(empty).narrative, /No recorded activity/);
  assert.equal(summarizeReport([{ ...reportFixture[0], quantity: -2 }]).count, 0);
  assert.equal(summarizeReport([{ ...reportFixture[0], quantity: NaN }]).count, 0);
});

test('CSV exports retain all rows beyond a screen page and neutralize formulas', () => {
  const rows = Array.from({ length: 80 }, (_, index) => [index, '=unsafe', 'a,"b"']);
  const csv = reportCsv(['Count', 'Name', 'Reference'], rows);
  assert.equal(csv.split('\r\n').length, 81);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.match(csv, /"'=unsafe"/);
  assert.match(csv, /"79"/);
});

test('inclusive IST dates cover the entire end day across month/year boundaries', () => {
  assert.deepEqual(reportWindow('2026-12-31', '2027-01-01'), { from: '2026-12-30 18:30:00.000', until: '2027-01-01 18:30:00.000' });
  assert.deepEqual(reportWindow('2024-02-29', '2024-02-29'), { from: '2024-02-28 18:30:00.000', until: '2024-02-29 18:30:00.000' });
  for (const pair of [['2026-02-29', '2026-03-01'], ['', '2026-01-01'], ['2026-10-05', '2026-10-04'], ['2020-01-01', '2026-01-01']]) assert.throws(() => reportWindow(...pair));
});

test('CSV exports escape multiline quotes and spreadsheet formulas', () => {
  assert.equal(csvCell('a,"b"\nc'), '"a,""b""\nc"');
  assert.equal(csvCell('=HYPERLINK("bad")'), '"\'=HYPERLINK(""bad"")"');
  assert.equal(csvCell(42), '"42"');
});

test('reports enforce company and module access, self-only scope, limits and complete date boundaries', async () => {
  const auth = loadTs('lib/server-auth.ts');
  const db = loadTs('lib/mysql.ts');
  const route = loadTs('app/api/reports/route.ts');
  const original = { session: auth.requireSession, schema: db.ensureSchema, query: db.query, pool: db.getPool };
  let role = 'manager', captured, tooMany = false, denied = false, custom = null;
  auth.requireSession = async () => ({ id: 'me', accesses: [{ company_id: 'a', role, module_permissions: denied ? loadTs('lib/module-permissions.ts').emptyPermissions() : custom }] });
  db.ensureSchema = async () => {};
  db.getPool = () => ({});
  db.query = async (sql, params) => { captured = { sql, params }; return [tooMany ? Array(20001).fill({}) : [{ reference: 'SKU ABC', actor_id: 'me' }]]; };
  const request = (company = 'a', start = '2026-10-01') => route.GET(new Request(`http://localhost/api/reports?companyId=${company}&start=${start}&end=2026-10-05`));
  try {
    assert.equal((await request('b')).status, 403);
    denied = true;
    assert.equal((await request()).status, 403);
    denied = false;
    assert.equal((await request('a', 'invalid')).status, 400);
    let response = await request();
    assert.equal(response.status, 200);
    assert.match(captured.sql, /AND actor_id=\?/);
    assert.deepEqual(captured.params, ['a', '2026-09-30 18:30:00.000', '2026-10-05 18:30:00.000', 'me']);
    assert.equal((await response.json()).team, false);
    custom = loadTs('lib/module-permissions.ts').parseModulePermissions({ reports: { view: true, view_all: true } });
    response = await request();
    assert.equal((await response.json()).team, true, 'explicit grant allows a non-admin to see team activity');
    assert.doesNotMatch(captured.sql, /AND actor_id=\?/);
    assert.deepEqual(captured.params, ['a', '2026-09-30 18:30:00.000', '2026-10-05 18:30:00.000']);
    assert.equal((await request('b')).status, 403, 'grant cannot cross companies');
    custom.reports.view_all = false;
    response = await request();
    assert.equal((await response.json()).team, false, 'revoking the grant restores self-only scope');
    assert.match(captured.sql, /AND actor_id=\?/);
    custom = null;
    role = 'admin';
    response = await request();
    assert.equal((await response.json()).team, true);
    assert.doesNotMatch(captured.sql, /AND actor_id=\?/);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    tooMany = true;
    assert.equal((await request()).status, 400);
  } finally { auth.requireSession = original.session; db.ensureSchema = original.schema; db.query = original.query; db.getPool = original.pool; }
});

test('team report grants default to denied and require report view permission', () => {
  const { parseModulePermissions, presetPermissions, canModule } = loadTs('lib/module-permissions.ts');
  for (const role of ['manager', 'data_executive', 'data_viewer', 'content_executive', 'image_executive']) {
    assert.equal(presetPermissions(role).reports.view_all, false);
    assert.equal(canModule({ roles: [role] }, 'reports', 'view_all'), false);
  }
  assert.equal(parseModulePermissions({ reports: { view: true } }).reports.view_all, false);
  assert.throws(() => parseModulePermissions({ reports: { view_all: true } }), /View access/);
  assert.throws(() => parseModulePermissions({ skus: { view: true, view_all: true } }), /does not support/);
  const rights = parseModulePermissions({ reports: { view: true, view_all: true } });
  assert.equal(canModule({ roles: ['data_viewer'], modulePermissions: rights }, 'reports', 'view_all'), true);
  assert.equal(canModule({ roles: ['data_viewer'], modulePermissions: rights }, 'admin'), false);
});

test('SKU writes reject invalid marketplace statuses before database writes', async () => {
  const { executeDatabaseRequest: execute } = loadTs('lib/db-access.ts');
  const user = { id: 'me', accesses: [{ company_id: 'a', role: 'admin' }], globalAdmin: true };
  await assert.rejects(() => execute(user, { table: 'skus', operation: 'update', filters: [{ column: 'id', value: 'sku' }], values: { amazon_status: 'yes' } }), /Listing status/);
});

test('bulk import normalizes statuses and preserves them on price-only updates', async () => {
  const auth = loadTs('lib/server-auth.ts');
  const db = loadTs('lib/mysql.ts');
  const route = loadTs('app/api/skus/bulk-import/route.ts');
  const original = { session: auth.requireSession, schema: db.ensureSchema, transaction: db.transaction };
  let writes = [];
  auth.requireSession = async () => ({ id: 'me', email: 'me@example.test', accesses: [{ company_id: 'a', role: 'admin' }] });
  db.ensureSchema = async () => {};
  db.transaction = async work => work({ query: async () => [[{ id: 'sku' }]], execute: async (sql, params) => { writes.push({ sql, params }); return [[]]; } });
  const post = item => route.POST(new Request('http://localhost/api/skus/bulk-import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ companyId: 'a', items: [{ sku_code: 'ABC', ...item }] }) }));
  try {
    assert.equal((await post({ amazon_status: ' ACTIVE ', flipkart_status: 'inactive' })).status, 200);
    assert.match(writes[0].sql, /amazon_status/);
    assert.ok(writes[0].params.includes('active'));
    writes = [];
    assert.equal((await post({ current_mrp: 100, amazon_status: '' })).status, 200);
    assert.doesNotMatch(writes[0].sql, /amazon_status|flipkart_status/);
    writes = [];
    assert.equal((await post({ flipkart_status: 'invalid' })).status, 400);
    assert.equal(writes.length, 0);
  } finally { auth.requireSession = original.session; db.ensureSchema = original.schema; db.transaction = original.transaction; }
});
