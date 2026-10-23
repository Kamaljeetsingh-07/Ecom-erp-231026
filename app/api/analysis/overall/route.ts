import { apiError, requireModule, requireSession } from '@/lib/server-auth';
import { NextResponse } from 'next/server';
import { getPool } from '@/lib/mysql';

export async function GET(request: Request) {
  let actor;
  try { actor = await requireSession(request); } catch (error) { return apiError(error); }
  const { searchParams } = new URL(request.url);
  const companyId = searchParams.get('companyId');
  const from = searchParams.get('from');
  const to = searchParams.get('to');

  if (!companyId) {
    return NextResponse.json({ error: 'Missing company ID' }, { status: 400 });
  }

  try { requireModule(actor, companyId, 'dashboard'); } catch (error) { return apiError(error); }

  // ALL TIME LOGIC: If dates are empty, use a vast range
  const safeFrom = from || '2000-01-01';
  const safeTo = to || '2100-12-31';

  const pool = getPool();
  
  try {
    // 1. Sales KPI (Added MIN(order_date) for exact per-day averages)
    const [[salesResult]] = await pool.query<any>(
      `SELECT 
        SUM(total_bill_amount) as totalSales, 
        SUM(total_received_amount) as totalSalesReceived,
        COUNT(DISTINCT order_id) as totalOrders,
        MIN(order_date) as firstOrderDate
       FROM sales_orders 
       WHERE company_id = ? AND order_date BETWEEN ? AND ?`,
      [companyId, safeFrom, safeTo]
    );

    const [[purchasesResult]] = await pool.query<any>(
      `SELECT SUM(grand_total) as totalPurchases 
       FROM purchase_entries 
       WHERE company_id = ? AND purchase_date BETWEEN ? AND ?`,
      [companyId, safeFrom, safeTo]
    );

    const [[outflowResult]] = await pool.query<any>(
      `SELECT SUM(amount) as totalOutflow 
       FROM vendor_payments 
       WHERE company_id = ? AND payment_date BETWEEN ? AND ?`,
      [companyId, safeFrom, safeTo]
    );

    const [[inflowResult]] = await pool.query<any>(
      `SELECT SUM(amount) as totalInflow 
       FROM payment_receipts 
       WHERE company_id = ? AND receipt_date BETWEEN ? AND ?`,
      [companyId, safeFrom, safeTo]
    );

    const [financialTrendRows] = await pool.query<any>(
      `SELECT dt as date, SUM(sales) as sales, SUM(purchases) as purchases FROM (
          SELECT order_date as dt, total_bill_amount as sales, 0 as purchases 
          FROM sales_orders WHERE company_id = ? AND order_date BETWEEN ? AND ?
          UNION ALL
          SELECT purchase_date as dt, 0 as sales, grand_total as purchases 
          FROM purchase_entries WHERE company_id = ? AND purchase_date BETWEEN ? AND ?
       ) t WHERE dt IS NOT NULL GROUP BY dt ORDER BY dt ASC`,
      [companyId, safeFrom, safeTo, companyId, safeFrom, safeTo]
    );

    const [cashflowTrendRows] = await pool.query<any>(
      `SELECT dt as date, SUM(inflow) as inflow, SUM(outflow) as outflow FROM (
          SELECT receipt_date as dt, amount as inflow, 0 as outflow 
          FROM payment_receipts WHERE company_id = ? AND receipt_date BETWEEN ? AND ?
          UNION ALL
          SELECT payment_date as dt, 0 as inflow, amount as outflow 
          FROM vendor_payments WHERE company_id = ? AND payment_date BETWEEN ? AND ?
       ) t WHERE dt IS NOT NULL GROUP BY dt ORDER BY dt ASC`,
      [companyId, safeFrom, safeTo, companyId, safeFrom, safeTo]
    );

    const [vendorRows] = await pool.query<any>(
      `SELECT v.name, SUM(pe.grand_total) as amount 
       FROM purchase_entries pe 
       JOIN vendors v ON pe.vendor_id = v.id 
       WHERE pe.company_id = ? AND pe.purchase_date BETWEEN ? AND ? 
       GROUP BY v.id ORDER BY amount DESC LIMIT 10`,
      [companyId, safeFrom, safeTo]
    );

    const [segmentRows] = await pool.query<any>(
      `SELECT IFNULL(product_segment, 'Uncategorized') as segment, SUM(total_bill_amount) as amount 
       FROM sales_orders 
       WHERE company_id = ? AND order_date BETWEEN ? AND ? 
       GROUP BY product_segment ORDER BY amount DESC LIMIT 5`,
      [companyId, safeFrom, safeTo]
    );

    const [stateOrderRows] = await pool.query<any>(
      `SELECT state, COUNT(DISTINCT order_id) as orders, SUM(total_bill_amount) as billed
       FROM sales_orders
       WHERE company_id = ? AND order_date BETWEEN ? AND ?
       GROUP BY state ORDER BY orders DESC`,
      [companyId, safeFrom, safeTo]
    );

    // Number type casting for charts
    const formattedSalesBySegment = segmentRows.map((row: any) => ({
      segment: row.segment, amount: Number(row.amount || 0)
    }));

    const formattedVendors = vendorRows.map((row: any) => ({
      name: row.name, amount: Number(row.amount || 0)
    }));

    const formattedFinancialTrend = financialTrendRows.map((row: any) => ({
      date: row.date, sales: Number(row.sales || 0), purchases: Number(row.purchases || 0)
    }));

    const formattedCashflowTrend = cashflowTrendRows.map((row: any) => ({
      date: row.date, inflow: Number(row.inflow || 0), outflow: Number(row.outflow || 0)
    }));

    const totalSales = Number(salesResult.totalSales || 0);
    const totalSalesReceived = Number(salesResult.totalSalesReceived || 0);
    const totalPurchases = Number(purchasesResult.totalPurchases || 0);
    const totalOrders = Number(salesResult.totalOrders || 0);
    const totalInflow = Number(inflowResult.totalInflow || 0); 
    const totalOutflow = Number(outflowResult.totalOutflow || 0); 
    
    const avgOrderValue = totalOrders > 0 ? (totalSales / totalOrders) : 0;

    const dashboardData = {
      kpis: {
        totalSales,
        totalPurchases,
        totalInflow,
        totalOutflow,
        outstandingPayable: totalPurchases - totalOutflow, 
        outstandingReceivable: totalSales - totalSalesReceived, 
        avgOrderValue,
        totalOrders,
        firstOrderDate: salesResult.firstOrderDate || null // Used for exact per-day avg
      },
      financialTrend: formattedFinancialTrend,
      cashflowTrend: formattedCashflowTrend,
      topVendors: formattedVendors,
      salesBySegment: formattedSalesBySegment,
      ordersByState: stateOrderRows.filter((row: any) => row.state).map((row: any) => ({
        state: String(row.state), orders: Number(row.orders || 0), billed: Number(row.billed || 0)
      }))
    };

    return NextResponse.json(dashboardData);
  } catch (error: any) {
    console.error('Overall Analysis API Error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
