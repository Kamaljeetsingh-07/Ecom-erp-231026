import { actionLabel, dateLabel, detailLines, imageDetails, moduleLabel, platformLabel, sqlDate, utcDate, type DigestEvent } from './digest-format';
import { skuDetailLines } from './sku-activity';

/** Inclusive calendar dates in IST, expressed as a half-open UTC range. */
export function reportWindow(start: string, end: string) {
  for (const value of [start, end]) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) {
      throw new Error('Choose valid start and end dates.');
    }
  }
  const from = new Date(`${start}T00:00:00+05:30`);
  const until = new Date(new Date(`${end}T00:00:00+05:30`).getTime() + 86400000);
  if (until <= from) throw new Error('End date must be on or after start date.');
  if (until.getTime() - from.getTime() > 366 * 86400000) throw new Error('Select a date range of up to 366 days.');
  return { from: sqlDate(from), until: sqlDate(until) };
}

export function csvCell(value: unknown) {
  let text = String(value ?? '');
  if (/^[\s]*[=+@-]/.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

export type ReportEvent = DigestEvent & { id: string };
export function dailyRecordKey(event: ReportEvent) {
  const sku = reportSku(event);
  // Unidentified bulk/legacy events cannot safely be treated as one record.
  const record = sku || (event.reference && !['Bulk import', 'Record details unavailable'].includes(event.reference) ? event.reference : event.id);
  return JSON.stringify([reportDay(event), event.actor_id, event.module_name, record]);
}
export type DailyRecord = {
  key: string; day: string; user: string; module: string; reference: string;
  actions: string; tabs: string; entries: number; count: number; events: ReportEvent[];
};
export function dailyReportRecords(events: ReportEvent[]): DailyRecord[] {
  const groups = new Map<string, ReportEvent[]>();
  for (const event of events) {
    const key = dailyRecordKey(event);
    const group = groups.get(key) || [];
    group.push(event); groups.set(key, group);
  }
  return [...groups].map(([key, members]) => {
    const events = [...members].sort((a, b) => utcDate(b.occurred_at).getTime() - utcDate(a.occurred_at).getTime() || b.id.localeCompare(a.id));
    const event = events[0];
    const tabs = new Set(events.flatMap(item => {
      const image = imageDetails(item);
      if (image) return [platformLabel(image.platform)];
      // Historical CMS events captured the platform as the second reference part.
      if (item.module_name === 'cms_content' && reportSku(item)) {
        const platform = item.reference.split(' · ')[1];
        if (['Amazon', 'Flipkart', 'Amazon A+'].includes(platform)) return [platform];
      }
      return [];
    }));
    return { key, day: reportDay(event), user: event.actor_name, module: moduleLabel(event.module_name),
      reference: reportSku(event) || event.reference, actions: [...new Set(events.map(reportAction))].join(' · '),
      tabs: [...tabs].join(' · ') || '—', entries: events.length,
      count: events.reduce((sum, item) => sum + activityCount(item), 0), events };
  }).sort((a, b) => b.day.localeCompare(a.day) || a.user.localeCompare(b.user) || a.reference.localeCompare(b.reference));
}
export type ReportLevel = 'user' | 'sku' | 'module' | 'day' | 'tab' | 'action';
export type ReportFilters = { user: string; module: string; action: string; tab: string; sku: string; day: string; search: string };
export const emptyReportFilters: ReportFilters = { user: '', module: '', action: '', tab: '', sku: '', day: '', search: '' };
export function activityCount(event: DigestEvent) {
  const count = Number(event.quantity);
  return Number.isFinite(count) && count >= 0 ? count : 0;
}
export function reportDay(event: DigestEvent) {
  const date = utcDate(event.occurred_at);
  return Number.isFinite(date.getTime()) ? new Date(date.getTime() + 330 * 60000).toISOString().slice(0, 10) : 'Date unavailable';
}
export function reportSku(event: DigestEvent) {
  return event.reference.startsWith('SKU ') ? event.reference.split(' · ')[0] : '';
}
export function reportAction(event: DigestEvent) {
  const image = imageDetails(event);
  if (event.action === 'create' && image) return image.asset_kind === 'image' ? 'Uploaded' : 'Content added';
  return actionLabel(event.action);
}
export function reportDetails(event: DigestEvent) {
  const skuLines = skuDetailLines(event);
  if (skuLines.length) return skuLines.join('\n');
  return event.module_name === 'images' ? detailLines(event).slice(1).join('\n') : 'No additional detail captured for this event.';
}
export function groupIdentity(event: DigestEvent, level: ReportLevel): [string, string] {
  switch (level) {
    case 'user': return [event.actor_id, event.actor_name];
    case 'sku': return [reportSku(event) || '__unknown', reportSku(event) || 'No SKU reference captured'];
    case 'module': return [event.module_name, moduleLabel(event.module_name)];
    case 'day': return [reportDay(event), reportDay(event)];
    case 'action': return [event.action, actionLabel(event.action)];
    case 'tab': {
      const platform = imageDetails(event)?.platform;
      return [platform || (event.module_name === 'images' ? '__unknown' : '__none'), platform ? platformLabel(platform) : event.module_name === 'images' ? 'Image tab not captured' : 'Not image activity'];
    }
  }
}
export function filterReportEvents(events: ReportEvent[], filters: ReportFilters) {
  const search = filters.search.trim().toLowerCase();
  return events.filter(event => {
    for (const level of ['user', 'module', 'action', 'tab', 'sku', 'day'] as const) {
      if (filters[level] && groupIdentity(event, level)[0] !== filters[level]) return false;
    }
    return !search || [event.actor_name, event.reference, moduleLabel(event.module_name), reportAction(event), groupIdentity(event, 'tab')[1], dateLabel(event.occurred_at), reportDetails(event)].join(' ').toLowerCase().includes(search);
  });
}
export type ReportGroup = {
  key: string; label: string; count: number; entries: number; users: number; skus: number;
  days: number; first: string; last: string; actions: string; dailyEntries: number;
};
export function groupReportEvents(events: ReportEvent[], level: ReportLevel): ReportGroup[] {
  const groups = new Map<string, { label: string; events: ReportEvent[] }>();
  for (const event of events) {
    const [key, label] = groupIdentity(event, level);
    const group = groups.get(key) || { label, events: [] };
    group.events.push(event); groups.set(key, group);
  }
  return [...groups].map(([key, group]) => {
    const times = group.events.map(event => utcDate(event.occurred_at)).filter(date => Number.isFinite(date.getTime())).sort((a, b) => a.getTime() - b.getTime());
    const actions = new Map<string, number>();
    for (const event of group.events) actions.set(reportAction(event), (actions.get(reportAction(event)) || 0) + activityCount(event));
    return {
      key, label: group.label, count: group.events.reduce((total, event) => total + activityCount(event), 0), entries: group.events.length,
      dailyEntries: new Set(group.events.map(dailyRecordKey)).size,
      users: new Set(group.events.map(event => event.actor_id)).size,
      skus: new Set(group.events.map(reportSku).filter(Boolean)).size,
      days: new Set(group.events.map(reportDay).filter(day => day !== 'Date unavailable')).size,
      first: times.length ? times[0].toISOString() : '', last: times.length ? times[times.length - 1].toISOString() : '',
      actions: [...actions].sort((a, b) => b[1] - a[1]).map(([label, count]) => `${label}: ${count}`).join(' · '),
    };
  }).sort((a, b) => level === 'day' ? a.key.localeCompare(b.key) : b.count - a.count || a.label.localeCompare(b.label));
}
export function summarizeReport(events: ReportEvent[]) {
  const users = groupReportEvents(events, 'user');
  const modules = groupReportEvents(events, 'module');
  const days = groupReportEvents(events, 'day');
  const count = events.reduce((total, event) => total + activityCount(event), 0);
  const dailyEntries = new Set(events.map(dailyRecordKey)).size;
  const skus = new Set(events.map(reportSku).filter(Boolean)).size;
  const missingImageDetails = events.filter(event => event.module_name === 'images' && !imageDetails(event)).length;
  const busiestDay = [...days].sort((a, b) => b.count - a.count)[0];
  const narrative = events.length ? [
    `${dailyEntries.toLocaleString('en-IN')} daily entries by ${users.length} contributors across ${days.length} active dates. Repeated saves for the same user, module and SKU on an IST date are combined.`,
    `${count.toLocaleString('en-IN')} record activities were logged in ${events.length.toLocaleString('en-IN')} events by ${users.length} contributors across ${days.length} active dates.`,
    `${skus} distinct SKU references appear in the captured activity.`,
    modules[0] ? `${modules[0].label} had the most recorded activity (${modules[0].count.toLocaleString('en-IN')}).` : '',
    busiestDay ? `The busiest recorded date was ${busiestDay.label}, with ${busiestDay.count.toLocaleString('en-IN')} activities.` : '',
  ].filter(Boolean).join(' ') : 'No recorded activity matches this period and filters.';
  return { count, dailyEntries, skus, users, modules, days, missingImageDetails, narrative };
}

export function reportCsv(headers: string[], rows: unknown[][]) {
  return '\uFEFF' + [headers, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n');
}
