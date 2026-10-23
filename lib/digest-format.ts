import { isInternalId } from './activity-reference';
import { skuDetailLines } from './sku-activity';
import type { ImageActivityDetails } from './image-activity';

export function sqlDate(date: Date) { return date.toISOString().slice(0, 23).replace('T', ' '); }
export function utcDate(value: string | Date) {
  if (value instanceof Date) return new Date(value.getTime());
  let text = String(value).trim().replace(' ', 'T');
  text = text.replace(/(\.\d{3})\d+/, '$1');
  if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(text)) text += 'Z';
  return new Date(text);
}
export function nextCutoff(time: string, after: Date): Date {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('Choose a valid daily time.');
  const indiaDay = new Date(after.getTime() + 330 * 60000).toISOString().slice(0, 10);
  let cutoff = new Date(`${indiaDay}T${time}:00+05:30`);
  if (cutoff <= after) cutoff = new Date(cutoff.getTime() + 86400000);
  return cutoff;
}
export function startOfIndiaDay(now: Date) {
  return new Date(new Date(now.getTime() + 330 * 60000).toISOString().slice(0, 10) + 'T00:00:00+05:30');
}
export type DigestEvent = {
  actor_id: string; actor_name: string; module_name: string; action: string;
  quantity: number; reference: string; occurred_at: string | Date;
  details?: unknown;
};
export function visibleEvents(events: DigestEvent[], userId: string, admin: boolean) {
  return admin ? events : events.filter(event => event.actor_id === userId);
}
const moduleNames: Record<string, string> = {
  skus: 'SKU Management', images: 'Image Management', cms_content: 'Content Management',
  purchases: 'Purchases', purchase_entries: 'Purchases', purchase_items: 'Purchase Items',
  vendors: 'Vendors', vendor_payments: 'Vendor Payments', vendor_opening_balances: 'Opening Balances',
  vendor_debit_notes: 'Debit Notes', vendor_credit_notes: 'Credit Notes', parties: 'Parties',
  payment_receipts: 'Payment Receipts', stock_requirements: 'Stock Requirements', stock_requirement_lines: 'Requirement Items',
  procurement_orders: 'Purchase Orders', procurement_documents: 'Procurement Documents',
  material_receipts: 'Material Receipts', material_receipt_lines: 'Received Items', stock_opening_balances: 'Opening Stock',
  company_settings: 'Pricing Policy', price_history: 'Pricing', sales_orders: 'Sales',
};
const platformNames: Record<string, string> = {
  amazon: 'Amazon', a_amazon: 'A+ Amazon', raw_photo: 'Raw Photo',
  content: 'Image Content', aimage_content: 'A+ Image Content',
};
const actionNames: Record<string, string> = {
  create: 'Added', update: 'Updated', delete: 'Deleted', approved: 'Approved',
  disapproved: 'Needs changes', import: 'Imported', sync: 'Synced',
};
export const moduleLabel = (value: string) => moduleNames[value] || 'Other activity';
export const actionLabel = (value: string) => actionNames[value] || 'Changed';
export const platformLabel = (value: string) => platformNames[value] || value || 'Tab unavailable';
const safeReference = (value: string) => !value || isInternalId(value) ? 'Record details unavailable' : value;
const escapeHtml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]!));
function count(event: DigestEvent) {
  const n = Number(event.quantity);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

// mysql2 may return a JSON column as an object or a string.
export function imageDetails(event: DigestEvent): ImageActivityDetails | null {
  if (event.module_name !== 'images') return null;
  let value = event.details;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return null; }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const d = value as Record<string, unknown>;
  if (d.version !== 1 || d.kind !== 'image' || typeof d.platform !== 'string' || typeof d.sku_id !== 'string') return null;
  if (d.raw_date_basis !== 'available_same_sku_at_activity') return null;
  const text = (field: string) => typeof d[field] === 'string' ? d[field] as string : null;
  return {
    version: 1, kind: 'image', sku_id: d.sku_id, platform: d.platform,
    asset_kind: d.asset_kind === 'content' ? 'content' : 'image',
    file_name: text('file_name'), image_uploaded_at: text('image_uploaded_at'),
    snapshot_at: text('snapshot_at') || '',
    raw_photo_count: Number.isFinite(Number(d.raw_photo_count)) ? Math.max(0, Number(d.raw_photo_count)) : 0,
    raw_first_uploaded_at: text('raw_first_uploaded_at'), raw_latest_uploaded_at: text('raw_latest_uploaded_at'),
    raw_date_basis: 'available_same_sku_at_activity',
    changed_fields: Array.isArray(d.changed_fields) ? d.changed_fields.filter((f): f is string => typeof f === 'string') : [],
    previous_platform: text('previous_platform'), previous_sku_id: text('previous_sku_id'), remarks: text('remarks'),
  };
}
function eventAction(event: DigestEvent) {
  const details = imageDetails(event);
  if (event.action === 'create' && details) return details.asset_kind === 'content' ? 'Content added' : 'Uploaded';
  return actionLabel(event.action);
}
export function dateLabel(value: string | Date | null | undefined) {
  if (!value) return 'Unavailable';
  const date = utcDate(value);
  if (Number.isNaN(date.getTime())) return 'Unavailable';
  return date.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }) + ' IST';
}

type DigestItem = { label: string; total: number; actions: Map<string, number>; events: DigestEvent[] };
type DigestUser = { name: string; total: number; items: Map<string, DigestItem> };
export function summarizeDigest(events: DigestEvent[]) {
  const users = new Map<string, DigestUser>();
  for (const event of events) {
    const user = users.get(event.actor_id) || { name: event.actor_name, total: 0, items: new Map<string, DigestItem>() };
    const details = imageDetails(event);
    const reference = safeReference(event.reference);
    const base = reference.startsWith('SKU ') ? reference.split(' · ')[0] : event.module_name === 'images' ? reference : moduleLabel(event.module_name);
    const tab = details ? platformLabel(details.platform) : 'Tab unavailable';
    const label = event.module_name === 'images' ? `${base} · ${tab}` : base;
    const key = JSON.stringify([event.module_name === 'images' ? 'image' : 'other', details?.sku_id || base, details?.platform || '']);
    const item = user.items.get(key) || { label, total: 0, actions: new Map<string, number>(), events: [] };
    const action = `${moduleLabel(event.module_name)} — ${eventAction(event)}`;
    const quantity = count(event);
    item.total += quantity;
    item.actions.set(action, (item.actions.get(action) || 0) + quantity);
    if (event.module_name === 'images' || skuDetailLines(event).length) item.events.push(event);
    user.total += quantity;
    user.items.set(key, item);
    users.set(event.actor_id, user);
  }
  return [...users.values()];
}

export function summarizeImageTabs(events: DigestEvent[]) {
  const tabs = new Map<string, { label: string; total: number; actions: Map<string, number> }>();
  for (const event of events) {
    if (event.module_name !== 'images') continue;
    const details = imageDetails(event);
    const key = details?.platform || '';
    const tab = tabs.get(key) || { label: details ? platformLabel(key) : 'Tab unavailable (older events)', total: 0, actions: new Map<string, number>() };
    const action = eventAction(event);
    tab.total += count(event);
    tab.actions.set(action, (tab.actions.get(action) || 0) + count(event));
    tabs.set(key, tab);
  }
  return [...tabs.values()];
}

const fieldNames: Record<string, string> = {
  image_content: 'Image Content', aimage_content: 'A+ Image Content', file_name: 'Filename',
  storage_path: 'Image file', platform: 'Tab', sku_id: 'SKU', sort_order: 'Order',
  approval_status: 'Approval status', approval_remarks: 'Review remarks',
  reviewed_by: 'Reviewer', reviewed_at: 'Review time', uploaded_at: 'Upload date',
  uploaded_by: 'Uploaded by', file_size: 'File size', mime_type: 'File type',
};
export function detailLines(event: DigestEvent): string[] {
  const lines = [`${dateLabel(event.occurred_at)} — ${eventAction(event)} × ${count(event)}`];
  const skuLines = skuDetailLines(event);
  if (skuLines.length) return [...lines, ...skuLines];
  const d = imageDetails(event);
  if (!d) return [...lines, 'Tab / file / Raw Photo dates unavailable: not captured in this event.'];
  if (d.file_name && d.asset_kind === 'image') lines.push(`File: ${d.file_name}`);
  if (d.asset_kind === 'image') lines.push(`Image record uploaded: ${dateLabel(d.image_uploaded_at)}`);
  if (d.raw_photo_count > 0) {
    lines.push(`Same-SKU Raw Photos available at activity: ${d.raw_photo_count}`);
    lines.push(`First Raw Photo upload: ${dateLabel(d.raw_first_uploaded_at)}`);
    lines.push(`Latest Raw Photo upload: ${dateLabel(d.raw_latest_uploaded_at)}`);
  } else lines.push('No same-SKU Raw Photos available at activity time.');
  if (d.previous_platform) lines.push(`Tab changed: ${platformLabel(d.previous_platform)} → ${platformLabel(d.platform)}`);
  if (d.previous_sku_id) lines.push('SKU assignment changed; Raw Photo dates refer to the new SKU.');
  const changes = d.changed_fields.filter(key => !['updated_at', 'updated_by', 'changed_by'].includes(key));
  if (changes.length) lines.push(`Changed fields: ${changes.map(key => fieldNames[key] || key).join(', ')}`);
  if (d.remarks) lines.push(`Review remarks: ${d.remarks}`);
  return lines;
}
const countsNote = 'Counts are logged record activities, not unique images. Repeated saves/reviews count separately.';
const rawNote = 'Raw Photo dates are a snapshot of available photos for the same SKU at activity time; they are not a verified source-image/batch link. Photos deleted before that activity are not included. All dates are IST.';
const actionsText = (actions: Map<string, number>) => [...actions].map(([label, n]) => `${label}: ${n}`).join(' · ');

export function formatDigest(company: string, start: string | Date, end: string | Date, events: DigestEvent[], admin: boolean) {
  const lines = [company + ' — ' + (admin ? 'Team' : 'Your') + ' activity summary', dateLabel(start) + ' → ' + dateLabel(end), ''];
  const tabs = summarizeImageTabs(events);
  if (tabs.length) {
    lines.push('IMAGE / CONTENT ACTIVITY BY TAB');
    for (const tab of tabs) lines.push(`${tab.label} (${tab.total}) | ${actionsText(tab.actions)}`);
    lines.push('');
  }
  for (const user of summarizeDigest(events)) {
    lines.push(`${user.name} · ${user.total} activities`);
    for (const item of user.items.values()) {
      lines.push(`${item.label} (${item.total}) | ${actionsText(item.actions)}`);
      for (const event of item.events) for (const line of detailLines(event)) lines.push('  ' + line);
    }
    lines.push('');
  }
  if (!events.length) lines.push('No activity in this period.');
  lines.push(countsNote);
  if (tabs.length) lines.push(rawNote);
  return lines.join('\n');
}

export function formatDigestHtml(company: string, start: string | Date, end: string | Date, events: DigestEvent[], admin: boolean) {
  const e = escapeHtml;
  const cell = 'padding:12px;border-bottom:1px solid #e2e8f0;text-align:left;vertical-align:top;overflow-wrap:anywhere;word-break:break-word;';
  const table = 'width:100%;border-collapse:collapse;table-layout:fixed;font-size:13px;';
  const tabs = summarizeImageTabs(events);
  const tabSection = !tabs.length ? '' : '<h2 style="font-size:16px;margin:20px 0 10px">Image / content activity by tab</h2><table width="100%" cellpadding="0" cellspacing="0" style="' + table + '"><thead><tr style="background:#eff6ff"><th style="' + cell + 'width:30%">Tab</th><th style="' + cell + '">Activities</th></tr></thead><tbody>' + tabs.map(tab => '<tr><td style="' + cell + '"><strong>' + e(tab.label) + '</strong><br>' + e(tab.total) + ' activities</td><td style="' + cell + '">' + e(actionsText(tab.actions)) + '</td></tr>').join('') + '</tbody></table>';
  const sections = summarizeDigest(events).map(user => {
    const rows = [...user.items.values()].map(item => {
      const summary = [...item.actions].map(([label, n]) => e(label) + ': <strong>' + e(n) + '</strong>').join('<br>');
      const detail = item.events.map(event => '<div style="margin-top:12px;padding-top:10px;border-top:1px solid #e2e8f0;font-size:12px;line-height:1.6">' + detailLines(event).map(line => e(line).replace(/\r?\n/g, '<br>')).join('<br>') + '</div>').join('');
      return '<tr><td style="' + cell + '"><strong>' + e(item.label) + '</strong><br><span style="color:#1d4ed8">' + e(item.total) + ' activities</span></td><td style="' + cell + '">' + summary + detail + '</td></tr>';
    }).join('');
    return '<h2 style="font-size:16px;margin:24px 0 10px">' + e(user.name) + ' <span style="font-size:13px;color:#64748b;font-weight:normal">· ' + e(user.total) + ' activities</span></h2><table width="100%" cellpadding="0" cellspacing="0" style="' + table + '"><thead><tr style="background:#f1f5f9"><th style="' + cell + 'width:30%">SKU / Work area / Tab</th><th style="' + cell + '">Activity details</th></tr></thead><tbody>' + rows + '</tbody></table>';
  }).join('');
  return '<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Activity summary</title></head><body style="margin:0;background:#f1f5f9;font-family:Arial,sans-serif;color:#0f172a"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:16px 8px"><table role="presentation" width="720" cellpadding="0" cellspacing="0" style="width:100%;max-width:720px;background:white;border:1px solid #e2e8f0"><tr><td style="padding:24px;background:#0f2747;color:white"><div style="font-size:12px;color:#93c5fd">DAILY ACTIVITY SUMMARY</div><h1 style="font-size:22px;margin:8px 0">' + e(company) + '</h1><div style="font-size:13px;line-height:1.6">' + (admin ? 'Team summary' : 'Your summary') + '<br>' + e(dateLabel(start)) + ' → ' + e(dateLabel(end)) + '</div></td></tr><tr><td style="padding:8px 20px 20px">' + tabSection + (sections || '<p>No activity in this period.</p>') + '<p style="font-size:11px;color:#64748b;margin-top:20px">' + e(countsNote) + '</p>' + (tabs.length ? '<p style="font-size:11px;color:#64748b">' + e(rawNote) + '</p>' : '') + '</td></tr></table></td></tr></table></body></html>';
}
