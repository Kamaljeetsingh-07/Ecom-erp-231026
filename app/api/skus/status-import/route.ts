import { NextResponse } from 'next/server';
import type { RowDataPacket } from 'mysql2/promise';
import { ensureSchema, transaction } from '@/lib/mysql';
import { apiError, HttpError, requireModule, requireSession } from '@/lib/server-auth';
import { parseStatusRows, type StatusImportRow } from '@/lib/sku-status-import';
import { skuActivityDetails } from '@/lib/sku-activity';
import { logActivity } from '@/lib/activity-log';
import { activityReference } from '@/lib/activity-reference';

export async function POST(request: Request) {
  try {
    const actor = await requireSession(request);
    const { companyId, items } = await request.json();
    requireModule(actor, companyId, 'skus', 'import');
    requireModule(actor, companyId, 'skus', 'edit');
    let rows: StatusImportRow[];
    try { rows = parseStatusRows(items); } catch (error) { throw new HttpError(400, (error as Error).message); }
    await ensureSchema();
    const result = await transaction(async connection => {
      const planned = [];
      const seen = new Set<string>();
      let unchanged = 0;
      for (const [index, row] of rows.entries()) {
        const [matches] = await connection.query<RowDataPacket[]>(
          `SELECT * FROM skus WHERE company_id=? AND sku_code=?${row.color ? ' AND color=?' : ''} FOR UPDATE`,
          [companyId, row.sku_code, ...(row.color ? [row.color] : [])]);
        if (matches.length !== 1) throw new HttpError(400, `Row ${index + 2}: ${row.sku_code} ${matches.length ? 'has multiple variants; specify color.' : 'was not found in this company. No statuses were changed.'}`);
        const existing = matches[0];
        if (seen.has(existing.id)) throw new HttpError(400, `Row ${index + 2}: duplicate SKU ${row.sku_code}. Keep one row per SKU variant.`);
        seen.add(existing.id);
        const values = Object.fromEntries(['amazon_status', 'flipkart_status'].filter(key => row[key as keyof typeof row] !== undefined).map(key => [key, row[key as keyof typeof row]]));
        const details = skuActivityDetails(existing, values);
        if (!details.changes.length) { unchanged++; continue; }
        planned.push({ existing, details });
      }
      for (const { existing, details } of planned) {
        await connection.execute(`UPDATE skus SET ${details.changes.map(change => `\`${change.field}\`=?`).join(',')},updated_at=UTC_TIMESTAMP() WHERE id=? AND company_id=?`, [...details.changes.map(change => change.after), existing.id, companyId]);
        await logActivity(connection, actor, companyId, 'skus', 'update', await activityReference(connection, companyId, existing), 1, details);
      }
      return { updated: planned.length, unchanged };
    });
    return NextResponse.json(result);
  } catch (error) { return apiError(error); }
}
