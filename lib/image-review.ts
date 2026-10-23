import type { RowDataPacket } from 'mysql2/promise';
import { logActivity } from './activity-log';
import { activityReference } from './activity-reference';
import { imageActivityDetails } from './image-activity';
import { createId, transaction } from './mysql';
import { HttpError, Principal, requireModule } from './server-auth';

// Use this content in the existing file that exports reviewImage;
// its filename need not be image-review.ts in your project.
export async function reviewImage(actor: Principal, input: any) {
  const { companyId, imageId, status, remarks } = input ?? {};
  requireModule(actor, companyId, 'images', 'approve');
  if (typeof imageId !== 'string' || !imageId || !['approved', 'disapproved'].includes(status)) {
    throw new HttpError(400, 'Choose an image and a valid review decision.');
  }
  if (remarks != null && typeof remarks !== 'string') throw new HttpError(400, 'Remarks must be text.');
  const comment = (remarks ?? '').trim();
  if (comment.length > 2000) throw new HttpError(400, 'Remarks must be 2,000 characters or fewer.');
  if (status === 'disapproved' && !comment) throw new HttpError(400, 'Remarks are required when disapproving an image.');
  return transaction(async (connection) => {
    const [rows] = await connection.query<RowDataPacket[]>('SELECT * FROM images WHERE id = ? AND company_id = ? FOR UPDATE', [imageId, companyId]);
    const image = rows[0];
    if (!image) throw new HttpError(404, 'Image not found.');
    if (!['amazon', 'a_amazon'].includes(image.platform) || image.storage_path === 'text-content-only') {
      throw new HttpError(400, 'Only individual image files can be reviewed.');
    }
    await connection.execute('UPDATE images SET approval_status = ?, approval_remarks = ?, reviewed_by = ?, reviewed_at = UTC_TIMESTAMP() WHERE id = ? AND company_id = ?',
      [status, status === 'disapproved' ? comment : null, actor.full_name, imageId, companyId]);
    await connection.execute('INSERT INTO audit_log (id, company_id, table_name, record_id, action, changed_by) VALUES (?, ?, ?, ?, ?, ?)',
      [createId(), companyId, 'images', imageId, status, actor.full_name]);
    const details = await imageActivityDetails(connection, companyId, image, {
      remarks: status === 'disapproved' ? comment : null,
    });
    await logActivity(connection, actor, companyId, 'images', status, await activityReference(connection, companyId, image), 1, details);
    const [updated] = await connection.query<RowDataPacket[]>('SELECT * FROM images WHERE id = ? AND company_id = ?', [imageId, companyId]);
    return updated[0];
  });
}
