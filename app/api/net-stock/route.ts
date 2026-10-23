import { logActivity } from '@/lib/activity-log';
import { apiError, requireModule, requireSession } from '@/lib/server-auth';
import { createId, ensureSchema, ensureStockOpeningBalancesSchema, query, transaction } from '@/lib/mysql';
import { NextResponse } from 'next/server';
import type { RowDataPacket } from 'mysql2/promise';

type StockRow = RowDataPacket & {
  sku: string;
  description: string | null;
  opening_stock: number | string | null;
  purchase_quantity: number | string | null;
  sales_quantity: number | string | null;
};

const cleanSku = (value: unknown) => typeof value === 'string' ? value.trim() : '';

export async function POST(request: Request) {
  try {
    const actor = await requireSession(request);
    const body = await request.json();
    const companyId = body.companyId;
    const action = body.action || 'load';

    if (!companyId || typeof companyId !== 'string') {
      return NextResponse.json({ data: null, error: 'Company ID is required.' }, { status: 400 });
    }

    if (action === 'save') {
      requireModule(actor, companyId, 'net_stock', 'edit');
      const openings = body.openings;
      if (!Array.isArray(openings) || openings.length === 0 || openings.length > 5000) {
        return NextResponse.json({ data: null, error: 'Send between 1 and 5000 opening stock rows.' }, { status: 400 });
      }

      const normalized = openings.map((row: any) => ({
        sku: cleanSku(row?.sku),
        openingStock: Number(row?.openingStock),
      }));
      if (normalized.some((row) => !row.sku || row.sku.length > 150 || !Number.isFinite(row.openingStock) || row.openingStock < 0)) {
        return NextResponse.json({ data: null, error: 'Every SKU needs a valid non-negative opening stock.' }, { status: 400 });
      }

      await ensureSchema();
      await ensureStockOpeningBalancesSchema();
      await transaction(async (connection) => {
        for (const row of normalized) {
          await connection.execute(
            `INSERT INTO stock_opening_balances (id, company_id, sku_code, opening_stock, created_by, updated_by)
             VALUES (?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE opening_stock = VALUES(opening_stock), updated_by = VALUES(updated_by)`,
            [createId(), companyId, row.sku, row.openingStock, actor.email, actor.email],
          );
        }
        await logActivity(connection, actor, companyId, 'stock_opening_balances', 'update', 'Opening stock', normalized.length);
      });
      return NextResponse.json({ data: { saved: normalized.length }, error: null });
    }

    if (action !== 'load') {
      return NextResponse.json({ data: null, error: 'Unsupported action.' }, { status: 400 });
    }

    requireModule(actor, companyId, 'net_stock');
    await ensureStockOpeningBalancesSchema();

    const [rawRows] = await query<StockRow>(
      `SELECT codes.sku,
              MAX(COALESCE(s.description, pi_description.description)) AS description,
              COALESCE(ob.opening_stock, 0) AS opening_stock,
              COALESCE(p.purchase_quantity, 0) AS purchase_quantity,
              COALESCE(sl.sales_quantity, 0) AS sales_quantity
       FROM (
         SELECT sku_code AS sku FROM skus WHERE company_id = ?
         UNION
         SELECT pi.item_code AS sku FROM purchase_entries pe
           INNER JOIN purchase_items pi ON pi.id = pe.purchase_item_id
           WHERE pe.company_id = ?
         UNION
         SELECT sku_code AS sku FROM sales_orders WHERE company_id = ?
         UNION
         SELECT sku_code AS sku FROM stock_opening_balances WHERE company_id = ?
       ) codes
       LEFT JOIN skus s ON s.company_id = ? AND s.sku_code = codes.sku
       LEFT JOIN (
         SELECT company_id, item_code, MAX(description) AS description
         FROM purchase_items GROUP BY company_id, item_code
       ) pi_description ON pi_description.company_id = ? AND pi_description.item_code = codes.sku
       LEFT JOIN stock_opening_balances ob ON ob.company_id = ? AND ob.sku_code = codes.sku
       LEFT JOIN (
         SELECT pe.company_id, pi.item_code AS sku, SUM(pe.quantity) AS purchase_quantity
         FROM purchase_entries pe INNER JOIN purchase_items pi ON pi.id = pe.purchase_item_id
         WHERE pe.company_id = ? GROUP BY pe.company_id, pi.item_code
       ) p ON p.company_id = ? AND p.sku = codes.sku
       LEFT JOIN (
         SELECT company_id, sku_code AS sku,
           SUM(CASE
             WHEN LOWER(TRIM(COALESCE(order_status, ''))) = 'sales' THEN quantity
             WHEN LOWER(TRIM(COALESCE(order_status, ''))) = 'sale return' THEN -quantity
             ELSE 0 END) AS sales_quantity
         FROM sales_orders WHERE company_id = ? GROUP BY company_id, sku_code
       ) sl ON sl.company_id = ? AND sl.sku = codes.sku
       WHERE codes.sku IS NOT NULL AND TRIM(codes.sku) <> ''
       GROUP BY codes.sku, ob.opening_stock, p.purchase_quantity, sl.sales_quantity
       ORDER BY codes.sku`,
      [companyId, companyId, companyId, companyId, companyId, companyId, companyId, companyId, companyId, companyId, companyId],
    );

    let liveInventoryAvailable = true;
    let liveRows: any[] = [];
    try {
      const result = await query<any>(
        `SELECT v.sku, SUM(v.net_stock) AS live_stock
         FROM barcode_db.live_stock_sheet v
         WHERE EXISTS (
           SELECT 1 FROM ecom_erp.skus s WHERE s.company_id = ? AND s.sku_code = v.sku
         )
         GROUP BY v.sku`,
        [companyId],
      );
      liveRows = result[0];
    } catch (error) {
      liveInventoryAvailable = false;
      console.error('Net stock live inventory could not be loaded:', error);
    }

    const liveBySku = new Map(liveRows.map((row) => [String(row.sku || '').trim().toLowerCase(), Number(row.live_stock || 0)]));
    const data = rawRows.map((row) => {
      const openingStock = Number(row.opening_stock || 0);
      const purchaseQuantity = Number(row.purchase_quantity || 0);
      const salesQuantity = Number(row.sales_quantity || 0);
      const calculatedStock = openingStock + purchaseQuantity - salesQuantity;
      const liveStock = liveBySku.get(String(row.sku).trim().toLowerCase());
      return {
        sku: row.sku,
        description: row.description || '',
        openingStock,
        purchaseQuantity,
        salesQuantity,
        calculatedStock,
        liveStock: liveStock ?? null,
        variance: liveStock == null ? null : calculatedStock - liveStock,
      };
    });

    return NextResponse.json({ data, liveInventoryAvailable, error: null });
  } catch (error: any) {
    if (error?.status) return apiError(error);
    console.error('Net stock error:', error);
    return NextResponse.json({ data: null, error: error?.message || 'Net stock could not be loaded.' }, { status: 500 });
  }
}
