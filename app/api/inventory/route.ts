import { apiError, requireModule, requireSession } from '@/lib/server-auth';
import { NextResponse } from 'next/server';
import { query } from '@/lib/mysql';

export async function POST(request: Request) {
  try {
    const actor = await requireSession(request);
    const body = await request.json();
    const { companyId } = body;

    if (!companyId) {
      return NextResponse.json({ error: 'Company ID is required' }, { status: 400 });
    }

    requireModule(actor, companyId, 'inventory');
    const sql = `
      SELECT 
        v.sku AS sku, 
        v.total_in AS total_in, 
        v.total_return AS total_return, 
        v.total_out AS total_out, 
        v.total_reject AS total_reject, 
        v.net_stock AS net_stock
      FROM barcode_db.live_stock_sheet v
      INNER JOIN ecom_erp.skus s ON v.sku = s.sku_code
      WHERE s.company_id = ?
      ORDER BY v.net_stock DESC
    `;
    

    const rawResult: any = await query(sql, [companyId]);
    

    const rows = (Array.isArray(rawResult) && Array.isArray(rawResult[0])) 
                  ? rawResult[0] 
                  : rawResult;
    
    return NextResponse.json({ data: rows, error: null });
  } catch (error: any) {
    if (error?.status) return apiError(error);
    console.error('Inventory Fetch Error:', error);
    return NextResponse.json({ error: error?.message || 'Failed to fetch inventory' }, { status: 500 });
  }
}