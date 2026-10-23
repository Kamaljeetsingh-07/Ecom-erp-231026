import type { PoolConnection, RowDataPacket } from 'mysql2/promise';

export const isInternalId = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const platforms: Record<string,string> = { amazon:'Amazon', a_amazon:'Amazon A+', flipkart:'Flipkart', raw_photo:'Raw photo', content:'Image content', aimage_content:'A+ image content' };
export async function activityReference(connection: Pick<PoolConnection,'execute'>, companyId: string, record: Record<string, any>) {
  let skuCode = record.sku_code;
  let description = record.description;
  if (record.sku_id) {
    const [rows] = await connection.execute<RowDataPacket[]>('SELECT sku_code,description FROM skus WHERE id=? AND company_id=? LIMIT 1',[record.sku_id,companyId]);
    skuCode = rows[0]?.sku_code;
    description = rows[0]?.description;
  }
  const identifier = skuCode ? `SKU ${skuCode}` : record.invoice_number || record.document_number || record.order_number || record.item_code || record.name;
  const platform = record.platform ? platforms[record.platform] || String(record.platform).replaceAll('_',' ') : '';
  const filename = record.file_name || '';
  // Snapshot frontend labels at write time, so deletion/renaming does not erase history.
  return [identifier, platform, filename, description].filter(Boolean).join(' · ').slice(0,255) || 'Record details unavailable';
}

// Old activity rows stored SKU IDs. Resolve within the event's company, never across tenants.
export async function resolveLegacyReference(connection: Pick<PoolConnection,'execute'>, companyId: string, reference: string) {
  if (!isInternalId(reference)) return reference;
  const [rows] = await connection.execute<RowDataPacket[]>('SELECT sku_code,description FROM skus WHERE id=? AND company_id=? LIMIT 1',[reference,companyId]);
  return rows[0] ? [ `SKU ${rows[0].sku_code}`, rows[0].description ].filter(Boolean).join(' · ') : 'Record details unavailable';
}
