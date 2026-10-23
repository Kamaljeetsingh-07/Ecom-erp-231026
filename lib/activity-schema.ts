import type { PoolConnection, RowDataPacket } from 'mysql2/promise';

/** CREATE TABLE IF NOT EXISTS does not upgrade databases installed before snapshots. */
export async function ensureActivityEventColumns(connection: Pick<PoolConnection, 'query'>) {
  const [columns] = await connection.query<RowDataPacket[]>(
    "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='activity_events' AND COLUMN_NAME='details'",
  );
  if (columns.length) return;
  try {
    await connection.query('ALTER TABLE activity_events ADD COLUMN details JSON NULL');
  } catch (error: any) {
    // Another application process may have finished this migration first.
    if (error?.code !== 'ER_DUP_FIELDNAME') throw error;
  }
}
