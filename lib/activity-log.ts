import { randomUUID } from 'crypto';
import type { PoolConnection } from 'mysql2/promise';
import type { Principal } from './server-auth';
import type { ImageActivityDetails } from './image-activity';
import type { SkuActivityDetails } from './sku-activity';

export const activitySchema = [
  `CREATE TABLE IF NOT EXISTS digest_recipients (
    company_id VARCHAR(36) NOT NULL,user_id VARCHAR(36) NOT NULL,PRIMARY KEY(company_id,user_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS notification_jobs (
    id VARCHAR(36) PRIMARY KEY,company_id VARCHAR(36) NOT NULL,actor_id VARCHAR(36) NOT NULL,
    payload_hash CHAR(64) NOT NULL,subject VARCHAR(200) NOT NULL,message TEXT NOT NULL,
    sender_name VARCHAR(255) NOT NULL,created_at DATETIME NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS notification_deliveries (
    job_id VARCHAR(36) NOT NULL,user_id VARCHAR(36) NOT NULL,status VARCHAR(20) NOT NULL DEFAULT 'pending',
    attempts INT NOT NULL DEFAULT 0,error_code VARCHAR(100) NULL,updated_at DATETIME NOT NULL,
    PRIMARY KEY(job_id,user_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS activity_events (
    id VARCHAR(36) PRIMARY KEY, company_id VARCHAR(36) NOT NULL,
    actor_id VARCHAR(36) NOT NULL, actor_name VARCHAR(255) NOT NULL,
    module_name VARCHAR(100) NOT NULL, action VARCHAR(30) NOT NULL,
    reference VARCHAR(255) NOT NULL, quantity INT NOT NULL DEFAULT 1,
    occurred_at DATETIME(3) NOT NULL, details JSON NULL,
    INDEX activity_window(company_id, occurred_at, actor_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS digest_settings (
    company_id VARCHAR(36) PRIMARY KEY, enabled TINYINT NOT NULL DEFAULT 0,
    send_time CHAR(5) NOT NULL DEFAULT '19:00', window_start DATETIME(3) NOT NULL,
    next_due DATETIME(3) NOT NULL, updated_by VARCHAR(36) NOT NULL,
    updated_at DATETIME NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS digest_deliveries (
    id VARCHAR(36) PRIMARY KEY, company_id VARCHAR(36) NOT NULL, user_id VARCHAR(36) NOT NULL,
    window_start DATETIME(3) NOT NULL, window_end DATETIME(3) NOT NULL,
    recipient VARCHAR(255) NOT NULL, status VARCHAR(20) NOT NULL, attempts INT NOT NULL DEFAULT 0,
    error_code VARCHAR(100) NULL, updated_at DATETIME NOT NULL,
    UNIQUE KEY digest_recipient(company_id,user_id,window_end)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS digest_worker_status (
    id INT PRIMARY KEY, last_seen DATETIME NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
];

// Existing callers remain compatible. Server-built details commit/rollback with the write.
export async function logActivity(
  connection: Pick<PoolConnection, 'execute'>,
  actor: Pick<Principal, 'id' | 'full_name' | 'email'>,
  companyId: string,
  moduleName: string,
  action: string,
  reference: string,
  quantity = 1,
  details: ImageActivityDetails | SkuActivityDetails | null = null,
) {
  await connection.execute(`INSERT INTO activity_events
    (id,company_id,actor_id,actor_name,module_name,action,reference,quantity,occurred_at,details)
    VALUES (?,?,?,?,?,?,?,?,UTC_TIMESTAMP(3),?)`,
  [randomUUID(), companyId, actor.id, actor.full_name || actor.email,
    moduleName, action, String(reference).slice(0,255), quantity,
    details == null ? null : JSON.stringify(details)]);
}
