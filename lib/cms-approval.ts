import type { RowDataPacket } from 'mysql2/promise';
import { activityReference } from './activity-reference';
import { logActivity } from './activity-log';
import { createId, transaction } from './mysql';
import { HttpError, Principal, requireModule } from './server-auth';

export async function reviewCmsSku(actor: Principal, input: any) {
  const { companyId, skuId, platform, status, remarks } = input ?? {};
  requireModule(actor, companyId, 'cms', 'approve');
  if (typeof skuId !== 'string' || !skuId || typeof platform !== 'string' || !['amazon', 'flipkart'].includes(platform) || !['approved', 'disapproved'].includes(status)) {
    throw new HttpError(400, 'Choose a SKU, platform and valid review decision.');
  }
  if (remarks != null && typeof remarks !== 'string') throw new HttpError(400, 'Remarks must be text.');
  const comment = (remarks ?? '').trim();
  if (comment.length > 2000) throw new HttpError(400, 'Remarks must be 2,000 characters or fewer.');
  if (status === 'disapproved' && !comment) throw new HttpError(400, 'Remarks are required when disapproving content.');

  return transaction(async (connection) => {
    const [rows] = await connection.query<RowDataPacket[]>('SELECT * FROM skus WHERE id = ? AND company_id = ? FOR UPDATE', [skuId, companyId]);
    const sku = rows[0];
    if (!sku) throw new HttpError(404, 'SKU not found.');
    const [contentRows] = await connection.query<RowDataPacket[]>('SELECT id FROM cms_content WHERE sku_id = ? AND company_id = ? AND platform = ? LIMIT 1', [skuId, companyId, platform]);
    if (!contentRows.length) throw new HttpError(400, 'Add content for this platform before reviewing it.');
    await connection.execute(`INSERT INTO cms_reviews (id, sku_id, company_id, platform, approval_status, approval_remarks, reviewed_by, reviewed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE approval_status = VALUES(approval_status),
      approval_remarks = VALUES(approval_remarks), reviewed_by = VALUES(reviewed_by), reviewed_at = UTC_TIMESTAMP()`,
      [createId(), skuId, companyId, platform, status, status === 'disapproved' ? comment : null, actor.full_name]);
    const [reviewRows] = await connection.query<RowDataPacket[]>('SELECT * FROM cms_reviews WHERE sku_id = ? AND company_id = ? AND platform = ?', [skuId, companyId, platform]);
    await connection.execute('INSERT INTO audit_log (id, company_id, table_name, record_id, action, changed_by) VALUES (?, ?, ?, ?, ?, ?)',
      [createId(), companyId, 'cms_reviews', skuId, status, actor.full_name]);
    await logActivity(connection, actor, companyId, 'cms_content', status, `${await activityReference(connection, companyId, sku)} · ${platform}`);
    return reviewRows[0];
  });
}
