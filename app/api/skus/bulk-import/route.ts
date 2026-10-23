import { logActivity } from '@/lib/activity-log';
import { NextResponse } from 'next/server';
import type { RowDataPacket } from 'mysql2/promise';
import { createId, ensureSchema, transaction } from '@/lib/mysql';
import { apiError, HttpError, requireCompany, requireSession } from '@/lib/server-auth';

const fields = ['amazon_status', 'flipkart_status', 'sku_code', 'prayag_code', 'prayag_mrp', 'description', 'color', 'product_type', 'product_series', 'product_segment', 'current_mrp', 'current_selling_price', 'weight_kg'];
const numberFields = new Set(['prayag_mrp', 'current_mrp', 'current_selling_price', 'weight_kg']);
export async function POST(request: Request) {
  try {
    const actor = await requireSession(request);
    const { companyId, items, rawQuery } = await request.json();
    requireCompany(actor, companyId, 'skus', 'import');
    if (rawQuery || !Array.isArray(items) || !items.length || items.length > 5000) throw new HttpError(400, 'Send between 1 and 5,000 SKU records.');
    const rows = items.map((item: any, index: number) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new HttpError(400, `Row ${index + 1}: Invalid SKU.`);
      if (Object.keys(item).some((key) => !fields.includes(key))) throw new HttpError(400, `Row ${index + 1}: Unsupported field.`);
      const row: Record<string, string | number | null> = {};
      for (const key of Object.keys(item)) {
        const value = item[key];
        if (['amazon_status', 'flipkart_status'].includes(key)) {
          if (value == null || String(value).trim() === '') continue;
          const status = String(value).trim().toLowerCase();
          if (!['active', 'inactive', 'unknown'].includes(status)) throw new HttpError(400, 'Listing status must be active, inactive or unknown.');
          row[key] = status;
        } else if (numberFields.has(key)) {
          row[key] = value == null || value === '' ? null : Number(value);
          if (row[key] != null && (!Number.isFinite(row[key]) || Number(row[key]) < 0)) throw new HttpError(400, `Row ${index + 1}: Invalid ${key}.`);
        } else row[key] = value == null ? null : String(value).trim() || null;
      }
      if (!row.sku_code) throw new HttpError(400, `Row ${index + 1}: SKU code is required.`);
      row.color ??= null;
      return row;
    });
    await ensureSchema();
    await transaction(async (connection) => {
      for (const row of rows) {
        const [existing] = await connection.query<RowDataPacket[]>('SELECT id FROM skus WHERE company_id = ? AND sku_code = ? AND color <=> ? LIMIT 1 FOR UPDATE', [companyId, row.sku_code, row.color]);
        const keys = Object.keys(row);
        if (existing.length) {
          await connection.execute(`UPDATE skus SET ${keys.map((key) => `\`${key}\` = ?`).join(',')} WHERE id = ? AND company_id = ?`, [...keys.map((key) => row[key]), existing[0].id, companyId]);
        } else {
          await connection.execute(`INSERT INTO skus (id, company_id, created_by, ${keys.map((key) => `\`${key}\``).join(',')}) VALUES (${[...keys, '', '', ''].map(() => '?').join(',')})`, [createId(), companyId, actor.email, ...keys.map((key) => row[key])]);
        }
      }
      await logActivity(connection, actor, companyId, 'skus', 'import', 'Bulk import', rows.length);
    });
    return NextResponse.json({ data: { imported: rows.length }, error: null });
  } catch (error) { return apiError(error); }
}
