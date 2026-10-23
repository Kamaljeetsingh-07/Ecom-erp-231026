import { logActivity } from '@/lib/activity-log';
import { apiError, requireCompany, requireSession } from '@/lib/server-auth';
import { NextResponse } from 'next/server';
import { createId, ensureSchema, transaction } from '@/lib/mysql';

type ImportRow = Record<string, unknown>;

const value = (row: ImportRow, ...names: string[]) => {
  for (const name of names) {
    const found = Object.entries(row).find(([key]) => key.trim().toLowerCase().replace(/[ _-]+/g, '') === name.replace(/[ _-]+/g, '').toLowerCase());
    if (found && found[1] !== null && found[1] !== undefined) return String(found[1]).trim();
  }
  return '';
};

const numberValue = (row: ImportRow, ...names: string[]) => {
  const raw = value(row, ...names).replace(/,/g, '');
  return raw === '' ? null : Number(raw);
};

const dateValue = (raw: string) => {
  // Excel normally supplies YYYY-MM-DD after client-side parsing. Also accept DD/MM/YYYY.
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const match = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (match) return `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
  return '';
};

export async function POST(request: Request) {
  try {
    const actor = await requireSession(request);
    await ensureSchema();
    const { companyId, mode, rows, userEmail } = await request.json() as { companyId?: string; mode?: string; rows?: ImportRow[]; userEmail?: string };
    requireCompany(actor, companyId, 'purchase_entries', 'import');
    if (!companyId || !['vendors', 'items', 'entries'].includes(mode || '')) {
      return NextResponse.json({ error: 'Invalid import request' }, { status: 400 });
    }
    if (!Array.isArray(rows) || rows.length === 0) return NextResponse.json({ error: 'Excel sheet has no data rows' }, { status: 400 });
    if (rows.length > 5000) return NextResponse.json({ error: 'A maximum of 5,000 rows can be imported at a time' }, { status: 400 });

    const result = await transaction(async (connection) => {
      if (mode === 'vendors') {
        for (let index = 0; index < rows.length; index++) {
          const row = rows[index];
          const name = value(row, 'vendor name', 'name', 'vendor');
          if (!name) throw new Error(`Row ${index + 2}: Vendor Name is required`);
          await connection.execute(
            `INSERT INTO vendors (id, company_id, name, address, phone, gstin)
             VALUES (?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE address = VALUES(address), phone = VALUES(phone), gstin = VALUES(gstin), updated_at = CURRENT_TIMESTAMP`,
            [createId(), companyId, name, value(row, 'address') || null, value(row, 'phone', 'mobile') || null, value(row, 'gstin', 'gst') || null]
          );
        }
      } else if (mode === 'items') {
        for (let index = 0; index < rows.length; index++) {
          const row = rows[index];
          const itemCode = value(row, 'item code', 'itemcode', 'code');
          const mrp = numberValue(row, 'default mrp', 'mrp');
          if (!itemCode) throw new Error(`Row ${index + 2}: Item Code is required`);
          if (mrp !== null && (!Number.isFinite(mrp) || mrp < 0)) throw new Error(`Row ${index + 2}: Default MRP must be a valid number`);
          await connection.execute(
            `INSERT INTO purchase_items (id, company_id, item_code, hsn_code, description, color, default_mrp)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE hsn_code = VALUES(hsn_code), description = VALUES(description), color = VALUES(color), default_mrp = VALUES(default_mrp), updated_at = CURRENT_TIMESTAMP`,
            [createId(), companyId, itemCode, value(row, 'hsn code', 'hsn') || null, value(row, 'description') || null, value(row, 'color') || null, mrp]
          );
        }
      } else {
        for (let index = 0; index < rows.length; index++) {
          const row = rows[index];
          const purchaseDate = dateValue(value(row, 'purchase date', 'date'));
          const invoiceNumber = value(row, 'invoice number', 'invoice no', 'invoice');
          const vendorName = value(row, 'vendor name', 'vendor');
          const itemCode = value(row, 'item code', 'item');
          const color = value(row, 'color', 'color/variant', 'variant');
          const quantity = numberValue(row, 'quantity', 'qty');
          const mrp = numberValue(row, 'mrp');
          const purchaseRate = numberValue(row, 'purchase rate', 'rate');
          const insuranceRate = numberValue(row, 'insurance rate', 'insurance rate (%)', 'insurance') ?? 0;
          const otherCharges = numberValue(row, 'other charges', 'other charges (line)') ?? 0;
          const cashDiscount = numberValue(row, 'cash discount', 'cash discount (line)') ?? 0;
          const taxRate = numberValue(row, 'tax rate', 'gst rate') ?? 18;
          if (!purchaseDate || !invoiceNumber || !vendorName || !itemCode) throw new Error(`Row ${index + 2}: Date, Invoice Number, Vendor Name and Item Code are required`);
          if ([quantity, mrp, purchaseRate, insuranceRate, otherCharges, cashDiscount, taxRate].some((item) => item === null || !Number.isFinite(item)) || quantity! <= 0 || mrp! <= 0 || purchaseRate! <= 0 || insuranceRate < 0 || otherCharges < 0 || cashDiscount < 0 || taxRate! < 0) throw new Error(`Row ${index + 2}: Quantity, MRP, Purchase Rate, charges and Tax Rate must be valid positive numbers`);
          const [vendorRows] = await connection.execute('SELECT id FROM vendors WHERE company_id = ? AND name = ? LIMIT 1', [companyId, vendorName]);
          const [itemRows] = await connection.execute(
            `SELECT id FROM purchase_items WHERE company_id = ? AND item_code = ?${color ? ' AND color_key = LOWER(TRIM(?))' : ''} LIMIT 2`,
            color ? [companyId, itemCode, color] : [companyId, itemCode]
          );
          const vendor = (vendorRows as any[])[0];
          const item = (itemRows as any[])[0];
          if (!vendor) throw new Error(`Row ${index + 2}: Vendor "${vendorName}" was not found. Import the vendor list first.`);
          if (!item) throw new Error(`Row ${index + 2}: Item "${itemCode}"${color ? ` with color "${color}"` : ''} was not found. Import purchase items first.`);
          if ((itemRows as any[]).length > 1) throw new Error(`Row ${index + 2}: Item "${itemCode}" has multiple colors. Fill in the Color column to select the correct variant.`);
          const basicValue = quantity! * purchaseRate!;
          const insuranceAmount = basicValue * (insuranceRate / 100);
          const taxableValue = basicValue + insuranceAmount + otherCharges - cashDiscount;
          if (taxableValue < 0) throw new Error(`Row ${index + 2}: Cash Discount cannot exceed the pre-GST amount`);
          const taxAmount = taxableValue * (taxRate! / 100);
          await connection.execute(
            `INSERT INTO purchase_entries (id, company_id, purchase_date, invoice_number, vendor_id, purchase_item_id, quantity, mrp, purchase_rate, basic_value, insurance_rate, insurance_amount, other_charges, cash_discount, taxable_value, tax_rate, tax_amount, grand_total, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? )`,
            [createId(), companyId, purchaseDate, invoiceNumber, vendor.id, item.id, quantity, mrp, purchaseRate, basicValue, insuranceRate, insuranceAmount, otherCharges, cashDiscount, taxableValue, taxRate, taxAmount, taxableValue + taxAmount, actor.email]
          );
        }
      }
      await logActivity(connection, actor, companyId, 'purchases', 'import', 'Bulk import', rows.length);
      return { imported: rows.length };
    });
    return NextResponse.json({ data: result, error: null });
  } catch (error: any) {
    if (error?.status) return apiError(error);
    return NextResponse.json({ error: error?.message || 'Excel import failed' }, { status: 400 });
  }
}
