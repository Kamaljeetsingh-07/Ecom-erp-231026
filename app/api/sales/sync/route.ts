import { logActivity } from '@/lib/activity-log';
import { NextResponse } from 'next/server';
import { createId, ensureSchema, transaction } from '@/lib/mysql';

type IncomingSale = Record<string, unknown>;

const cleanText = (value: unknown) => {
  const text = String(value ?? '').trim();
  return text || null;
};

const numberValue = (value: unknown) => {
  if (value === null || value === undefined || value === '') return 0;
  const parsed = Number(String(value).replace(/,/g, '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
};

const dateValue = (value: unknown) => {
  const text = String(value ?? '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
};

export async function POST(request: Request) {
  try {
    const configuredToken = process.env.SALES_SYNC_TOKEN;
    const receivedToken = request.headers.get('x-sales-sync-token');
    if (!configuredToken) return NextResponse.json({ error: 'Sales sync is not configured on the server' }, { status: 503 });
    if (receivedToken !== configuredToken) return NextResponse.json({ error: 'Unauthorized sales sync request' }, { status: 401 });

    await ensureSchema();
    const { companyCode, records = [], syncId, finalize = false } = await request.json() as {
      companyCode?: string;
      records?: IncomingSale[];
      syncId?: string;
      finalize?: boolean;
    };
    if (!companyCode || !syncId || !/^[a-zA-Z0-9_-]{8,64}$/.test(syncId)) {
      return NextResponse.json({ error: 'companyCode and a valid syncId are required' }, { status: 400 });
    }
    if (!Array.isArray(records) || records.length > 1000) {
      return NextResponse.json({ error: 'Send 1,000 or fewer sales rows in a batch' }, { status: 400 });
    }

    const result = await transaction(async (connection) => {
      const [companyRows] = await connection.execute('SELECT id FROM companies WHERE code = ? LIMIT 1', [companyCode]);
      const company = (companyRows as any[])[0];
      if (!company) throw new Error(`Company code "${companyCode}" was not found`);

      let imported = 0;
      for (let index = 0; index < records.length; index++) {
        const row = records[index];
        const orderId = cleanText(row.order_id);
        const skuCode = cleanText(row.sku_code);
        if (!orderId || !skuCode) throw new Error(`Row ${index + 1}: order_id and sku_code are required`);

        const platform = cleanText(row.platform) || '';
        await connection.execute(
          `INSERT INTO sales_orders (
            id, company_id, order_index, platform, order_id, order_date, order_status, fulfillment, sku_code, product_name,
            quantity, total_bill_amount, total_received_amount, state, product_type, product_segment, sync_batch_id, synced_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)` 
          ,
          [
            createId(), company.id, Number.isFinite(Number(row.order_index)) ? Number(row.order_index) : null, platform, orderId, dateValue(row.order_date),
            cleanText(row.order_status), cleanText(row.fulfillment ?? row.fulfilement), skuCode, cleanText(row.product_name),
            numberValue(row.quantity), numberValue(row.total_bill_amount), numberValue(row.total_received_amount), cleanText(row.state),
            cleanText(row.product_type), cleanText(row.product_segment), syncId,
          ]
        );
        imported++;
      }

      let removedStaleRows = 0;
      if (finalize) {
        const [deleteResult] = await connection.execute(
          'DELETE FROM sales_orders WHERE company_id = ? AND (sync_batch_id IS NULL OR sync_batch_id <> ?)',
          [company.id, syncId]
        );
        removedStaleRows = (deleteResult as any).affectedRows || 0;
      }
      await logActivity(connection, { id: 'system-sales-sync', full_name: 'Sales sync service', email: '' }, company.id, 'sales_orders', 'sync', 'Imported sales rows', imported);
      if (removedStaleRows) await logActivity(connection, { id: 'system-sales-sync', full_name: 'Sales sync service', email: '' }, company.id, 'sales_orders', 'delete', 'Stale sales rows', removedStaleRows);
      return { imported, removedStaleRows };
    });

    return NextResponse.json({ data: result, error: null });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Sales sync failed' }, { status: 400 });
  }
}
