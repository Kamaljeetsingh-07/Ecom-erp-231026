import type { PoolConnection, RowDataPacket } from 'mysql2/promise';

// NULL, empty colors and differences in case/outer spaces identify the same variant.
export const purchaseItemColorKey = `color_key VARCHAR(100)
  GENERATED ALWAYS AS (LOWER(TRIM(COALESCE(color, '')))) STORED`;

/** Upgrade existing installations without replacing material IDs or purchase links. */
export async function ensurePurchaseItemVariants(connection: PoolConnection) {
  const readIndex = async () => {
    const [rows] = await connection.query<RowDataPacket[]>(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.STATISTICS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'purchase_items'
         AND INDEX_NAME = 'unique_purchase_item_code' ORDER BY SEQ_IN_INDEX`
    );
    return rows.map((row) => row.COLUMN_NAME).join(',');
  };
  const expected = 'company_id,item_code,color_key';
  if (await readIndex() === expected) return;

  // Requests can initialize the schema simultaneously. Recheck after acquiring the lock.
  const [locks] = await connection.query<RowDataPacket[]>(
    "SELECT GET_LOCK('purchase_items_variant_migration_v1', 30) AS acquired"
  );
  if (Number(locks[0]?.acquired) !== 1) throw new Error('Material setup is busy. Please retry shortly.');
  try {
    const current = await readIndex();
    if (current === expected) return;
    const [duplicates] = await connection.query<RowDataPacket[]>(
      `SELECT 1 FROM purchase_items
       GROUP BY company_id, item_code, LOWER(TRIM(COALESCE(color, '')))
       HAVING COUNT(*) > 1 LIMIT 1`
    );
    if (duplicates.length) {
      throw new Error('Material setup found duplicate item codes with the same color. Review those records before upgrading; no records were changed.');
    }
    const [columns] = await connection.query<RowDataPacket[]>(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'purchase_items' AND COLUMN_NAME = 'color_key'`
    );
    const changes = [
      ...(columns.length ? [] : [`ADD COLUMN ${purchaseItemColorKey}`]),
      ...(current ? ['DROP INDEX unique_purchase_item_code'] : []),
      'ADD UNIQUE KEY unique_purchase_item_code (company_id, item_code, color_key)',
    ];
    // One ALTER keeps uniqueness enforced if upgrading fails.
    await connection.query(`ALTER TABLE purchase_items ${changes.join(', ')}`);
  } finally {
    await connection.query("SELECT RELEASE_LOCK('purchase_items_variant_migration_v1')");
  }
}
