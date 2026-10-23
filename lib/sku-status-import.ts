export type StatusImportRow = { sku_code: string; color?: string; amazon_status?: string; flipkart_status?: string };
export function parseStatusRows(items: unknown): StatusImportRow[] {
  if (!Array.isArray(items) || !items.length || items.length > 5000) throw new Error('Import between 1 and 5,000 rows.');
  return items.map((item, index) => {
    const fail = (message: string): never => { throw new Error(`Row ${index + 2}: ${message}`); };
    if (!item || typeof item !== 'object' || Array.isArray(item)) return fail('Invalid row.');
    const cells: Record<string, unknown> = {};
    for (const [header, value] of Object.entries(item)) {
      const key = header.trim().toLowerCase().replace(/\s+/g, '_');
      if (!['sku_code', 'color', 'amazon_status', 'flipkart_status'].includes(key)) return fail(`Unsupported column ${header}. Use the status template.`);
      if (key in cells) return fail(`Duplicate column ${header}.`);
      cells[key] = value;
    }
    const row: StatusImportRow = { sku_code: String(cells.sku_code ?? '').trim() };
    if (!row.sku_code) return fail('SKU code is required.');
    const color = String(cells.color ?? '').trim();
    if (color) row.color = color;
    for (const key of ['amazon_status', 'flipkart_status'] as const) {
      const value = String(cells[key] ?? '').trim().toLowerCase();
      if (!value) continue;
      const status = ({ active: 'active', inactive: 'inactive', yes: 'active', no: 'inactive', '1': 'active', '0': 'inactive', unknown: 'unknown', 'not verified': 'unknown' } as Record<string, string>)[value];
      if (!status) return fail(`${key}: use Active / Inactive, Yes / No or 1 / 0.`);
      row[key] = status;
    }
    return row;
  });
}
