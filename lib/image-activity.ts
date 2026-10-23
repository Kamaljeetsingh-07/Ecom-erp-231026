import type { PoolConnection, RowDataPacket } from 'mysql2/promise';

export type ImageActivityDetails = {
  version: 1;
  kind: 'image';
  sku_id: string;
  platform: string;
  file_name: string | null;
  asset_kind: 'image' | 'content';
  image_uploaded_at: string | null;
  snapshot_at: string;
  raw_photo_count: number;
  raw_first_uploaded_at: string | null;
  raw_latest_uploaded_at: string | null;
  raw_date_basis: 'available_same_sku_at_activity';
  changed_fields: string[];
  previous_platform: string | null;
  previous_sku_id: string | null;
  remarks: string | null;
};

function fromEpoch(value: unknown): string | null {
  if (value == null) return null;
  const milliseconds = Number(value);
  if (!Number.isFinite(milliseconds)) return null;
  return new Date(milliseconds).toISOString();
}

/** Run inside the write transaction. For deletes, call BEFORE deleting any rows.
 * Raw dates describe currently available photos, not a proven source-image link.
 * UNIX_TIMESTAMP keeps TIMESTAMP values independent of mysql2 Date conversion.
 */
export async function imageActivityDetails(
  connection: Pick<PoolConnection, 'query'>,
  companyId: string,
  row: Record<string, any>,
  options: {
    previous?: Record<string, any>;
    changedFields?: string[];
    remarks?: string | null;
  } = {},
): Promise<ImageActivityDetails> {
  const [assets] = await connection.query<RowDataPacket[]>(
    `SELECT id, sku_id, platform, file_name, storage_path,
       UNIX_TIMESTAMP(uploaded_at) * 1000 AS uploaded_ms,
       DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%fZ') AS snapshot_at
     FROM images WHERE id = ? AND company_id = ?`,
    [row.id, companyId],
  );
  const asset = assets[0];
  if (!asset) throw new Error('Cannot snapshot a missing image activity.');
  const [raw] = await connection.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS total,
       MIN(UNIX_TIMESTAMP(uploaded_at) * 1000) AS first_ms,
       MAX(UNIX_TIMESTAMP(uploaded_at) * 1000) AS latest_ms
     FROM images
     WHERE company_id = ? AND sku_id = ? AND platform = 'raw_photo'
       AND storage_path <> 'text-content-only'
       AND uploaded_at <= CURRENT_TIMESTAMP(3)`,
    [companyId, asset.sku_id],
  );
  const previous = options.previous;
  return {
    version: 1,
    kind: 'image',
    sku_id: String(asset.sku_id),
    platform: String(asset.platform),
    file_name: asset.file_name == null ? null : String(asset.file_name),
    asset_kind: ['content', 'aimage_content'].includes(asset.platform) || asset.storage_path === 'text-content-only' ? 'content' : 'image',
    image_uploaded_at: fromEpoch(asset.uploaded_ms),
    snapshot_at: String(asset.snapshot_at).replace(/(\.\d{3})\d+Z$/, '$1Z'),
    raw_photo_count: Number(raw[0]?.total || 0),
    raw_first_uploaded_at: fromEpoch(raw[0]?.first_ms),
    raw_latest_uploaded_at: fromEpoch(raw[0]?.latest_ms),
    raw_date_basis: 'available_same_sku_at_activity',
    changed_fields: options.changedFields || [],
    previous_platform: previous && previous.platform !== asset.platform ? String(previous.platform) : null,
    previous_sku_id: previous && previous.sku_id !== asset.sku_id ? String(previous.sku_id) : null,
    remarks: options.remarks || null,
  };
}
