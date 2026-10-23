import { query } from './mysql';
let migration: Promise<void> | undefined;
export async function ensureUserManagementSchema() {
  if (!migration) migration = (async () => {
    const columns = [
      ['user_company_access', 'module_permissions', 'JSON NULL'],
      ['app_users', 'phone', 'VARCHAR(30) NULL'],
      ['app_users', 'department', 'VARCHAR(100) NULL'],
      ['app_users', 'job_title', 'VARCHAR(100) NULL'],
      ['app_users', 'is_active', 'BOOLEAN NOT NULL DEFAULT TRUE'],
      ['app_users', 'last_login_at', 'DATETIME NULL'],
    ];
    for (const [table, column, definition] of columns) {
      const [existing] = await query('SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?', [table, column]);
      if (!existing.length) {
        try { await query(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`); }
        catch (error: any) { if (error?.code !== 'ER_DUP_FIELDNAME') throw error; }
      }
    }
    await query(`CREATE TABLE IF NOT EXISTS user_management_log (
      id VARCHAR(36) PRIMARY KEY, actor_id VARCHAR(36) NOT NULL, user_id VARCHAR(36) NOT NULL,
      company_id VARCHAR(36) NULL, action VARCHAR(50) NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  })().catch((error) => { migration = undefined; throw error; });
  await migration;
}
