const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadTs } = require('./helpers.cjs');
const { dailyReportRecords, groupReportEvents, summarizeReport, filterReportEvents, emptyReportFilters, reportCsv } = loadTs('lib/activity-report.ts');
const event = (id, extra = {}) => ({ id, actor_id: 'user-a', actor_name: 'User', module_name: 'cms_content', action: 'update', quantity: 1, reference: 'SKU HCP-01 · Amazon · Bib Cock', occurred_at: '2026-10-05 10:00:00', ...extra });

test('repeated content saves and platforms combine into a single daily SKU entry with full history', () => {
  const events = [event('1'), event('2', { occurred_at: '2026-10-05 01:00:00', action: 'create' }), event('3', { reference: 'SKU HCP-01 · Flipkart · Renamed description' })];
  const daily = dailyReportRecords(events);
  assert.equal(daily.length, 1);
  assert.equal(daily[0].reference, 'SKU HCP-01');
  assert.equal(daily[0].day, '2026-10-05');
  assert.equal(daily[0].entries, 3);
  assert.equal(daily[0].count, 3);
  assert.equal(daily[0].events.length, 3);
  assert.match(daily[0].tabs, /Amazon/);
  assert.match(daily[0].tabs, /Flipkart/);
  assert.match(daily[0].actions, /Added/);
  assert.match(daily[0].actions, /Updated/);
  assert.equal(daily[0].events.at(-1).id, '2');
  assert.equal(summarizeReport(events).dailyEntries, 1);
  for (const level of ['user', 'module', 'sku', 'day']) assert.equal(groupReportEvents(events, level)[0].dailyEntries, 1);
});

test('IST midnight, user, module and SKU boundaries stay separate', () => {
  const daily = dailyReportRecords([
    event('1', { occurred_at: '2026-10-05 18:29:59' }),
    event('2', { occurred_at: '2026-10-05 18:30:00' }),
    event('3', { actor_id: 'user-b' }),
    event('4', { module_name: 'skus' }),
    event('5', { reference: 'SKU HCP-02 · Amazon · Other' }),
  ]);
  assert.equal(daily.length, 5);
  assert.equal(daily.filter(row => row.day === '2026-10-06').length, 1);
});

test('filter before grouping so daily details and exports do not leak excluded events', () => {
  const events = [event('1'), event('2', { actor_id: 'other' }), event('3', { occurred_at: '2026-10-06 10:00:00' })];
  const filtered = filterReportEvents(events, { ...emptyReportFilters, user: 'user-a', day: '2026-10-05' });
  const daily = dailyReportRecords(filtered);
  assert.equal(daily.length, 1);
  assert.deepEqual(daily[0].events.map(item => item.id), ['1']);
  assert.equal(reportCsv(['Date', 'SKU'], daily.map(row => [row.day, row.reference])).split('\r\n').length, 2);
});

test('unknown bulk records are not falsely deduplicated and bulk quantities remain intact', () => {
  const daily = dailyReportRecords([event('1', { reference: 'Bulk import', quantity: 50 }), event('2', { reference: 'Bulk import', quantity: 20 })]);
  assert.equal(daily.length, 2);
  assert.equal(daily.reduce((sum, row) => sum + row.count, 0), 70);
  assert.deepEqual(dailyReportRecords([]), []);
});
