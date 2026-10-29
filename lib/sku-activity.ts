// MySQL DECIMAL values arrive as strings even when client types say number.
export function priceValue(value: unknown): number | null {
  if (value == null || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
export function priceChanged(before: unknown, after: unknown) {
  return priceValue(before) !== priceValue(after);
}

const fieldLabels: Record<string, string> = {
  sku_code: 'SKU code', prayag_code: 'Prayag code', description: 'Description', color: 'Color',
  product_type: 'Product type', product_series: 'Product series', product_segment: 'Product segment',
  current_mrp: 'MRP', current_selling_price: 'Selling price', prayag_mrp: 'Prayag MRP', weight_kg: 'Weight (kg)',
  amazon_status: 'Amazon listing status', flipkart_status: 'Flipkart listing status',
  is_enabled: 'SKU status',
};
const numericFields = new Set(['current_mrp', 'current_selling_price', 'prayag_mrp', 'weight_kg']);
type Value = string | number | null;
export type SkuActivityDetails = { version: 1; kind: 'sku'; changes: { field: string; before: Value; after: Value }[] };
function fieldValue(field: string, value: unknown): Value {
  if (numericFields.has(field)) return priceValue(value);
  if (field.endsWith('_status')) return value == null ? 'unknown' : String(value);
  if (field === 'is_enabled') return value === true || Number(value) === 1 ? 'enabled' : 'disabled';
  return value == null || value === '' ? null : String(value);
}
export function skuActivityDetails(before: Record<string, unknown>, values: Record<string, unknown>): SkuActivityDetails {
  return { version: 1, kind: 'sku', changes: Object.keys(values).filter(field => field in fieldLabels).flatMap(field => {
    const previous = fieldValue(field, before[field]);
    const next = fieldValue(field, values[field]);
    return previous === next ? [] : [{ field, before: previous, after: next }];
  }) };
}
export function skuDetailLines(event: { module_name: string; details?: unknown }): string[] {
  if (event.module_name !== 'skus') return [];
  let data = event.details;
  if (typeof data === 'string') { try { data = JSON.parse(data); } catch { return []; } }
  if (!data || typeof data !== 'object') return [];
  const details = data as SkuActivityDetails;
  if (details.version !== 1 || details.kind !== 'sku' || !Array.isArray(details.changes)) return [];
  const display = (field: string, value: Value) => field.endsWith('_status')
    ? ({ active: 'Active', inactive: 'Inactive', unknown: 'Not verified' }[String(value)] || 'Not verified')
    : field === 'is_enabled' ? (value === 'enabled' ? 'Enabled' : 'Disabled')
    : value == null ? 'Not set' : String(value);
  return details.changes.filter(change => change && Object.prototype.hasOwnProperty.call(fieldLabels, change.field)
    && [change.before, change.after].every(value => value == null || typeof value === 'string' || typeof value === 'number'))
    .map(change => `${fieldLabels[change.field]}: ${display(change.field, change.before)} → ${display(change.field, change.after)}`);
}
