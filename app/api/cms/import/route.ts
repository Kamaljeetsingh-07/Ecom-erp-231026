import { logActivity } from '@/lib/activity-log';
import { apiError, requireCompany, requireSession } from '@/lib/server-auth';
import { NextResponse } from 'next/server';
import { createId, ensureSchema, transaction } from '@/lib/mysql';
import { resolveCmsImport } from '@/lib/cms-import';

type FormattedCmsRow = {
  skuCode: string;
  content: Record<string, any>;
};

export async function POST(request: Request) {
  try {
    const actor = await requireSession(request);
    await ensureSchema();
    const { companyId, platform, rows, userEmail } = await request.json() as { 
      companyId?: string; 
      platform?: string; 
      rows?: FormattedCmsRow[]; 
      userEmail?: string 
    };

    requireCompany(actor, companyId, 'cms_content', 'import');
    if (!companyId || !platform) {
      return NextResponse.json({ error: 'Company ID and Platform are required' }, { status: 400 });
    }

    if (!Array.isArray(rows) || rows.length === 0) {
      return NextResponse.json({ error: 'No data rows provided for import' }, { status: 400 });
    }

    if (rows.length > 5000) {
      return NextResponse.json({ error: 'A maximum of 5,000 rows can be imported at a time' }, { status: 400 });
    }

    const result = await transaction(async (connection) => {
      let importedCount = 0;

      for (let index = 0; index < rows.length; index++) {
        const { skuCode, content } = rows[index];
        if (!skuCode) continue;

        // Fetch SKU ID from SKU Master
        const [skuRows] = await connection.execute(
          'SELECT id, is_enabled FROM skus WHERE company_id = ? AND sku_code = ? LIMIT 1 FOR UPDATE',
          [companyId, skuCode]
        );
        const sku = (skuRows as any[])[0];

        if (!sku) {
          throw new Error(`Row ${index + 2}: SKU Code "${skuCode}" was not found in Master.`);
        }
        if (Number(sku.is_enabled) !== 1) throw new Error(`Row ${index + 2}: SKU Code "${skuCode}" is disabled and cannot be used in CMS.`);

        // Older databases have no unique SKU/platform key. Locking the parent
        // serializes imports; update every legacy duplicate so readers agree.
        const [existingRows] = await connection.execute(
          'SELECT id, content FROM cms_content WHERE company_id = ? AND sku_id = ? AND platform = ? ORDER BY updated_at DESC, id DESC LIMIT 1 FOR UPDATE',
          [companyId, sku.id, platform]
        );
        const previous = (existingRows as any[])[0]?.content ?? {};
        const existingContent = typeof previous === 'string' ? JSON.parse(previous) : previous;
        const contentJson = JSON.stringify(resolveCmsImport(content, existingContent ?? {}));
        if ((existingRows as any[]).length) {
          await connection.execute(
            `UPDATE cms_content SET content = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
             WHERE company_id = ? AND sku_id = ? AND platform = ?`,
            [contentJson, actor.email, companyId, sku.id, platform]
          );
        } else await connection.execute(
          `INSERT INTO cms_content (id, company_id, sku_id, platform, content, updated_by, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
           ON DUPLICATE KEY UPDATE 
             content = VALUES(content), 
             updated_by = VALUES(updated_by), 
             updated_at = CURRENT_TIMESTAMP`,
          [createId(), companyId, sku.id, platform, contentJson, actor.email]
        );
        await connection.execute(`UPDATE cms_reviews SET approval_status = 'pending', approval_remarks = NULL,
          reviewed_by = NULL, reviewed_at = NULL WHERE company_id = ? AND sku_id = ? AND platform = ?`, [companyId, sku.id, platform]);

        importedCount++;
      }

      await logActivity(connection, actor, companyId, 'cms_content', 'import', platform, importedCount);
      return { imported: importedCount };
    });

    return NextResponse.json({ data: result, error: null });
  } catch (error: any) {
    if (error?.status) return apiError(error);
    return NextResponse.json({ error: error?.message || 'Excel import failed' }, { status: 400 });
  }
}
