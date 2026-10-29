import { createPool, type Pool, type PoolConnection, type RowDataPacket, type ResultSetHeader } from 'mysql2/promise';
import { createHash, randomUUID } from 'crypto';
import { ensurePurchaseItemVariants, purchaseItemColorKey } from './purchase-item-schema';
import { activitySchema } from './activity-log';
import { ensureActivityEventColumns } from './activity-schema';

const stockOpeningBalancesSql = `
  CREATE TABLE IF NOT EXISTS stock_opening_balances (
    id VARCHAR(36) PRIMARY KEY,
    company_id VARCHAR(36) NOT NULL,
    sku_code VARCHAR(150) NOT NULL,
    opening_stock DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    created_by VARCHAR(255) NULL,
    updated_by VARCHAR(255) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
    UNIQUE KEY unique_stock_opening (company_id, sku_code),
    INDEX idx_stock_opening_company (company_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
`;

// Share across route bundles and development reloads within this Node process.
const runtime = globalThis as typeof globalThis & {
  erpMysql?: { pool?: Pool; schema?: Promise<void> };
};
const mysqlState = runtime.erpMysql ??= {};

export function getPool(): Pool {
  if (!mysqlState.pool) {
    const configuredLimit = Number(process.env.MYSQL_CONNECTION_LIMIT || 5);
    const connectionLimit = Number.isInteger(configuredLimit) && configuredLimit >= 1 && configuredLimit <= 100
      ? configuredLimit : 5;
    mysqlState.pool = createPool({
      host: process.env.MYSQL_HOST || '127.0.0.1',
      port: Number(process.env.MYSQL_PORT || 3306),
      user: process.env.MYSQL_USER || 'root',
      password: process.env.MYSQL_PASSWORD || '',
      database: process.env.MYSQL_DATABASE || 'ecom_erp',
      waitForConnections: true,
      connectionLimit,
      maxIdle: Math.min(2, connectionLimit - 1),
      idleTimeout: 60000,
      queueLimit: 100,
      timezone: 'Z',
      // Better performance for dates mapping
      dateStrings: true, 
    });
  }
  return mysqlState.pool;
}

export async function ensureSchema() {
  if (!mysqlState.schema) {
    mysqlState.schema = initializeSchema().catch((error) => {
      mysqlState.schema = undefined;
      throw error;
    });
  }
  await mysqlState.schema;
}

async function initializeSchema() {
  const connection = await getPool().getConnection();
  
  try {
    await connection.query(`
      CREATE TABLE IF NOT EXISTS companies (
        id VARCHAR(36) PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        code VARCHAR(50) NOT NULL UNIQUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS app_users (
        id VARCHAR(36) PRIMARY KEY,
        auth_id VARCHAR(255) NULL,
        email VARCHAR(255) NOT NULL UNIQUE,
        full_name VARCHAR(255) NULL,
        password_hash VARCHAR(255) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS user_company_access (
        id VARCHAR(36) PRIMARY KEY,
        user_id VARCHAR(36) NOT NULL,
        company_id VARCHAR(36) NOT NULL,
        role VARCHAR(50) NOT NULL,
        can_switch_company BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES app_users(id) ON DELETE CASCADE,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS skus (
        id VARCHAR(36) PRIMARY KEY,
        company_id VARCHAR(36) NOT NULL,
        sku_code VARCHAR(100) NOT NULL,
        prayag_code VARCHAR(100) NULL,
        prayag_mrp DECIMAL(12,2) NULL,
        description TEXT NULL,
        color VARCHAR(100) NULL,
        product_type VARCHAR(100) NULL,
        product_series VARCHAR(100) NULL,
        product_segment VARCHAR(100) NULL,
        current_mrp DECIMAL(12,2) NULL,
        current_selling_price DECIMAL(12,2) NULL,
        is_enabled TINYINT(1) NOT NULL DEFAULT 1,
        weight_kg DECIMAL(8,3) NULL DEFAULT 0.500,
        created_by VARCHAR(255) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_company_sku (company_id, sku_code, color),
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    // ✅ Automatic column migration for existing skus table
    const skuAdditionalColumns: Array<[string, string]> = [
      ['amazon_status', "ENUM('active','inactive','unknown') NOT NULL DEFAULT 'unknown'"],
      ['flipkart_status', "ENUM('active','inactive','unknown') NOT NULL DEFAULT 'unknown'"],
      ['prayag_mrp', 'DECIMAL(12,2) NULL AFTER prayag_code'],
      ['weight_kg', 'DECIMAL(8,3) NULL DEFAULT 0.500 AFTER current_selling_price'],
      ['sub_type', 'VARCHAR(100) NULL AFTER product_type'],
      ['is_enabled', 'TINYINT(1) NOT NULL DEFAULT 1 AFTER current_selling_price'],
    ];

    for (const [columnName, definition] of skuAdditionalColumns) {
      const [cols] = await connection.query<RowDataPacket[]>(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'skus' AND COLUMN_NAME = ?",
        [columnName]
      );
      if (cols.length === 0) {
        try {
          await connection.query(`ALTER TABLE skus ADD COLUMN ${columnName} ${definition}`);
        } catch (error: any) {
          if (error?.code !== 'ER_DUP_FIELDNAME') throw error;
        }
      }
    }

    await connection.query(`
      CREATE TABLE IF NOT EXISTS price_history (
        id VARCHAR(36) PRIMARY KEY,
        sku_id VARCHAR(36) NOT NULL,
        company_id VARCHAR(36) NOT NULL,
        price_type VARCHAR(50) NOT NULL,
        price_value DECIMAL(12,2) NOT NULL,
        effective_from DATE NOT NULL,
        effective_to DATE NULL,
        changed_by VARCHAR(255) NULL,
        changed_on TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (sku_id) REFERENCES skus(id) ON DELETE CASCADE,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS cms_content (
        id VARCHAR(36) PRIMARY KEY,
        sku_id VARCHAR(36) NOT NULL,
        company_id VARCHAR(36) NOT NULL,
        platform VARCHAR(50) NOT NULL,
        content JSON NOT NULL,
        updated_by VARCHAR(255) NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (sku_id) REFERENCES skus(id) ON DELETE CASCADE,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS cms_reviews (
        id VARCHAR(36) PRIMARY KEY,
        sku_id VARCHAR(36) NOT NULL,
        company_id VARCHAR(36) NOT NULL,
        platform VARCHAR(50) NOT NULL,
        approval_status VARCHAR(20) NOT NULL DEFAULT 'pending',
        approval_remarks TEXT NULL,
        reviewed_by VARCHAR(255) NULL,
        reviewed_at DATETIME NULL,
        UNIQUE KEY unique_cms_review_platform (company_id, sku_id, platform),
        FOREIGN KEY (sku_id) REFERENCES skus(id) ON DELETE CASCADE,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    const [cmsReviewPlatformColumn] = await connection.query<RowDataPacket[]>(
      "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'cms_reviews' AND COLUMN_NAME = 'platform'");
    if (!cmsReviewPlatformColumn.length) {
      await connection.query("ALTER TABLE cms_reviews ADD COLUMN platform VARCHAR(50) NOT NULL DEFAULT 'amazon'");
      // Old SKU-wide decisions cannot be safely assigned to every platform.
      await connection.query("UPDATE cms_reviews SET approval_status = 'pending', approval_remarks = NULL, reviewed_by = NULL, reviewed_at = NULL");
    }
    const [legacyReviewIndex] = await connection.query<RowDataPacket[]>(
      "SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'cms_reviews' AND INDEX_NAME = 'unique_cms_review_sku' LIMIT 1");
    const [platformReviewIndex] = await connection.query<RowDataPacket[]>(
      "SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'cms_reviews' AND INDEX_NAME = 'unique_cms_review_platform' LIMIT 1");
    if (!platformReviewIndex.length) await connection.query('ALTER TABLE cms_reviews ADD UNIQUE KEY unique_cms_review_platform (company_id, sku_id, platform)');
    if (legacyReviewIndex.length) await connection.query('ALTER TABLE cms_reviews DROP INDEX unique_cms_review_sku');

    await connection.query(`
      CREATE TABLE IF NOT EXISTS images (
        id VARCHAR(36) PRIMARY KEY,
        sku_id VARCHAR(36) NOT NULL,
        company_id VARCHAR(36) NOT NULL,
        platform VARCHAR(50) NOT NULL,
        storage_path VARCHAR(500) NOT NULL,
        file_name VARCHAR(255) NULL,
        file_size INT NULL,
        mime_type VARCHAR(255) NULL,
        sort_order INT DEFAULT 0,
        uploaded_by VARCHAR(255) NULL,
        uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (sku_id) REFERENCES skus(id) ON DELETE CASCADE,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    // Existing images start pending; this migration can run again safely.
    for (const [name, definition] of [
      ['approval_status', "VARCHAR(20) NOT NULL DEFAULT 'pending'"],
      ['approval_remarks', 'TEXT NULL'],
      ['reviewed_by', 'VARCHAR(255) NULL'],
      ['reviewed_at', 'DATETIME NULL'],
    ]) {
      const [columns] = await connection.query<RowDataPacket[]>(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'images' AND COLUMN_NAME = ?", [name]);
      if (!columns.length) {
        try { await connection.query(`ALTER TABLE images ADD COLUMN ${name} ${definition}`); }
        catch (error: any) { if (error?.code !== 'ER_DUP_FIELDNAME') throw error; }
      }
    }

    await connection.query(`
      CREATE TABLE IF NOT EXISTS product_types (
        id VARCHAR(36) PRIMARY KEY,
        name VARCHAR(100) NOT NULL UNIQUE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS product_series (
        id VARCHAR(36) PRIMARY KEY,
        name VARCHAR(100) NOT NULL UNIQUE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS product_segments (
        id VARCHAR(36) PRIMARY KEY,
        name VARCHAR(100) NOT NULL UNIQUE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS audit_log (
        id VARCHAR(36) PRIMARY KEY,
        company_id VARCHAR(36) NOT NULL,
        table_name VARCHAR(100) NOT NULL,
        record_id VARCHAR(36) NULL,
        action VARCHAR(20) NOT NULL,
        changed_by VARCHAR(255) NULL,
        changed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS vendors (
        id VARCHAR(36) PRIMARY KEY,
        company_id VARCHAR(36) NOT NULL,
        name VARCHAR(255) NOT NULL,
        address TEXT NULL,
        phone VARCHAR(30) NULL,
        gstin VARCHAR(30) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
        UNIQUE KEY unique_vendor_name (company_id, name)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS purchase_items (
        id VARCHAR(36) PRIMARY KEY,
        company_id VARCHAR(36) NOT NULL,
        item_code VARCHAR(100) NOT NULL,
        hsn_code VARCHAR(50) NULL,
        description TEXT NULL,
        color VARCHAR(100) NULL,
        ${purchaseItemColorKey},
        default_mrp DECIMAL(12,2) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
        UNIQUE KEY unique_purchase_item_code (company_id, item_code, color_key)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await ensurePurchaseItemVariants(connection);

    const [purchaseItemHsnColumn] = await connection.query<RowDataPacket[]>(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'purchase_items' AND COLUMN_NAME = 'hsn_code'`
    );
    if (purchaseItemHsnColumn.length === 0) {
      try {
        await connection.query(`ALTER TABLE purchase_items ADD COLUMN hsn_code VARCHAR(50) NULL AFTER item_code`);
      } catch (error: any) {
        if (error?.code !== 'ER_DUP_FIELDNAME') throw error;
      }
    }

    await connection.query(`
      CREATE TABLE IF NOT EXISTS purchase_entries (
        id VARCHAR(36) PRIMARY KEY,
        company_id VARCHAR(36) NOT NULL,
        purchase_date DATE NOT NULL,
        invoice_number VARCHAR(100) NOT NULL,
        vendor_id VARCHAR(36) NOT NULL,
        purchase_item_id VARCHAR(36) NOT NULL,
        quantity DECIMAL(12,2) NOT NULL,
        mrp DECIMAL(12,2) NOT NULL,
        purchase_rate DECIMAL(12,2) NOT NULL,
        taxable_value DECIMAL(14,2) NOT NULL,
        tax_rate DECIMAL(5,2) NOT NULL DEFAULT 18.00,
        tax_amount DECIMAL(14,2) NOT NULL,
        grand_total DECIMAL(14,2) NOT NULL,
        created_by VARCHAR(255) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
        FOREIGN KEY (vendor_id) REFERENCES vendors(id) ON DELETE RESTRICT,
        FOREIGN KEY (purchase_item_id) REFERENCES purchase_items(id) ON DELETE RESTRICT,
        INDEX idx_purchase_entries_company_date (company_id, purchase_date),
        INDEX idx_purchase_entries_invoice (company_id, invoice_number)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    const purchaseEntryColumns: Array<[string, string]> = [
      ['basic_value', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00 AFTER purchase_rate'],
      ['insurance_rate', 'DECIMAL(8,4) NOT NULL DEFAULT 0.0000 AFTER basic_value'],
      ['insurance_amount', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00 AFTER insurance_rate'],
      ['other_charges', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00 AFTER insurance_amount'],
      ['cash_discount', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00 AFTER other_charges'],
    ];
    for (const [columnName, definition] of purchaseEntryColumns) {
      const [columns] = await connection.query<RowDataPacket[]>(
        'SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = \'purchase_entries\' AND COLUMN_NAME = ?',
        [columnName]
      );
      if (columns.length === 0) {
        try {
          await connection.query(`ALTER TABLE purchase_entries ADD COLUMN ${columnName} ${definition}`);
        } catch (error: any) {
          if (error?.code !== 'ER_DUP_FIELDNAME') throw error;
        }
      }
    }

    await connection.query(`
      CREATE TABLE IF NOT EXISTS vendor_payments (
        id VARCHAR(36) PRIMARY KEY,
        company_id VARCHAR(36) NOT NULL,
        vendor_id VARCHAR(36) NOT NULL,
        payment_date DATE NOT NULL,
        invoice_number VARCHAR(100) NULL,
        invoice_date DATE NULL,
        amount DECIMAL(14,2) NOT NULL,
        payment_method VARCHAR(50) NOT NULL DEFAULT 'Bank Transfer',
        reference_number VARCHAR(100) NULL,
        notes TEXT NULL,
        created_by VARCHAR(255) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
        FOREIGN KEY (vendor_id) REFERENCES vendors(id) ON DELETE RESTRICT,
        INDEX idx_vendor_payments_company_date (company_id, payment_date),
        INDEX idx_vendor_payments_vendor_invoice (vendor_id, invoice_number, invoice_date)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS vendor_opening_balances (
        id VARCHAR(36) PRIMARY KEY,
        company_id VARCHAR(36) NOT NULL,
        vendor_id VARCHAR(36) NOT NULL,
        opening_date DATE NOT NULL,
        amount DECIMAL(14,2) NOT NULL,
        balance_type VARCHAR(20) NOT NULL DEFAULT 'payable',
        notes TEXT NULL,
        created_by VARCHAR(255) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
        FOREIGN KEY (vendor_id) REFERENCES vendors(id) ON DELETE RESTRICT,
        UNIQUE KEY unique_vendor_opening_balance (company_id, vendor_id),
        INDEX idx_vendor_opening_company_date (company_id, opening_date)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS vendor_debit_notes (
        id VARCHAR(36) PRIMARY KEY,
        company_id VARCHAR(36) NOT NULL,
        vendor_id VARCHAR(36) NOT NULL,
        debit_note_date DATE NOT NULL,
        debit_note_number VARCHAR(100) NOT NULL,
        invoice_number VARCHAR(100) NULL,
        invoice_date DATE NULL,
        amount DECIMAL(14,2) NOT NULL,
        reason TEXT NULL,
        status VARCHAR(30) NOT NULL DEFAULT 'pending',
        created_by VARCHAR(255) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
        FOREIGN KEY (vendor_id) REFERENCES vendors(id) ON DELETE RESTRICT,
        UNIQUE KEY unique_vendor_debit_note (company_id, debit_note_number),
        INDEX idx_vendor_debit_notes_company_date (company_id, debit_note_date)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS vendor_credit_notes (
        id VARCHAR(36) PRIMARY KEY,
        company_id VARCHAR(36) NOT NULL,
        vendor_id VARCHAR(36) NOT NULL,
        debit_note_id VARCHAR(36) NULL,
        credit_note_date DATE NOT NULL,
        credit_note_number VARCHAR(100) NOT NULL,
        invoice_number VARCHAR(100) NULL,
        invoice_date DATE NULL,
        amount DECIMAL(14,2) NOT NULL,
        refund_received BOOLEAN NOT NULL DEFAULT FALSE,
        refund_date DATE NULL,
        notes TEXT NULL,
        created_by VARCHAR(255) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
        FOREIGN KEY (vendor_id) REFERENCES vendors(id) ON DELETE RESTRICT,
        FOREIGN KEY (debit_note_id) REFERENCES vendor_debit_notes(id) ON DELETE SET NULL,
        UNIQUE KEY unique_vendor_credit_note (company_id, credit_note_number),
        INDEX idx_vendor_credit_notes_company_date (company_id, credit_note_date)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS parties (
        id VARCHAR(36) PRIMARY KEY,
        company_id VARCHAR(36) NOT NULL,
        name VARCHAR(255) NOT NULL,
        contact_person VARCHAR(255) NULL,
        phone VARCHAR(30) NULL,
        email VARCHAR(255) NULL,
        gstin VARCHAR(30) NULL,
        address TEXT NULL,
        opening_balance DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        created_by VARCHAR(255) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
        UNIQUE KEY unique_party_name (company_id, name),
        INDEX idx_parties_company_name (company_id, name)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS payment_receipts (
        id VARCHAR(36) PRIMARY KEY,
        company_id VARCHAR(36) NOT NULL,
        party_id VARCHAR(36) NOT NULL,
        receipt_date DATE NOT NULL,
        receipt_number VARCHAR(100) NOT NULL,
        invoice_number VARCHAR(100) NULL,
        amount DECIMAL(14,2) NOT NULL,
        payment_method VARCHAR(50) NOT NULL DEFAULT 'Bank Transfer',
        reference_number VARCHAR(100) NULL,
        notes TEXT NULL,
        created_by VARCHAR(255) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
        FOREIGN KEY (party_id) REFERENCES parties(id) ON DELETE RESTRICT,
        UNIQUE KEY unique_receipt_number (company_id, receipt_number),
        INDEX idx_receipts_company_date (company_id, receipt_date),
        INDEX idx_receipts_party_date (party_id, receipt_date)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS stock_requirements (
        id VARCHAR(36) PRIMARY KEY,
        company_id VARCHAR(36) NOT NULL,
        vendor_id VARCHAR(36) NULL,
        requirement_number VARCHAR(100) NOT NULL,
        requirement_date DATE NOT NULL,
        notes TEXT NULL,
        created_by VARCHAR(255) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
        FOREIGN KEY (vendor_id) REFERENCES vendors(id) ON DELETE SET NULL,
        UNIQUE KEY unique_requirement_number (company_id, requirement_number),
        INDEX idx_requirement_company_date (company_id, requirement_date)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS stock_requirement_lines (
        id VARCHAR(36) PRIMARY KEY,
        company_id VARCHAR(36) NOT NULL,
        requirement_id VARCHAR(36) NOT NULL,
        sku_id VARCHAR(36) NOT NULL,
        sku_code VARCHAR(150) NOT NULL,
        stock_on_hand DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        required_quantity DECIMAL(14,2) NOT NULL,
        notes TEXT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
        FOREIGN KEY (requirement_id) REFERENCES stock_requirements(id) ON DELETE CASCADE,
        FOREIGN KEY (sku_id) REFERENCES skus(id) ON DELETE RESTRICT,
        INDEX idx_requirement_lines_requirement (requirement_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS procurement_orders (
        id VARCHAR(36) PRIMARY KEY,
        company_id VARCHAR(36) NOT NULL,
        requirement_id VARCHAR(36) NOT NULL,
        vendor_id VARCHAR(36) NULL,
        order_number VARCHAR(100) NOT NULL,
        order_date DATE NOT NULL,
        notes TEXT NULL,
        created_by VARCHAR(255) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
        FOREIGN KEY (requirement_id) REFERENCES stock_requirements(id) ON DELETE CASCADE,
        FOREIGN KEY (vendor_id) REFERENCES vendors(id) ON DELETE SET NULL,
        UNIQUE KEY unique_procurement_order (company_id, order_number),
        INDEX idx_procurement_orders_requirement (requirement_id, order_date)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS procurement_documents (
        id VARCHAR(36) PRIMARY KEY,
        company_id VARCHAR(36) NOT NULL,
        requirement_id VARCHAR(36) NOT NULL,
        document_type VARCHAR(30) NOT NULL,
        document_number VARCHAR(100) NOT NULL,
        document_date DATE NOT NULL,
        linked_order_ids JSON NULL,
        amount DECIMAL(14,2) NULL,
        notes TEXT NULL,
        created_by VARCHAR(255) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
        FOREIGN KEY (requirement_id) REFERENCES stock_requirements(id) ON DELETE CASCADE,
        UNIQUE KEY unique_procurement_document (company_id, document_type, document_number),
        INDEX idx_procurement_documents_requirement (requirement_id, document_type, document_date)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS material_receipts (
        id VARCHAR(36) PRIMARY KEY,
        company_id VARCHAR(36) NOT NULL,
        requirement_id VARCHAR(36) NOT NULL,
        receipt_number VARCHAR(100) NULL,
        received_date DATE NOT NULL,
        notes TEXT NULL,
        created_by VARCHAR(255) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
        FOREIGN KEY (requirement_id) REFERENCES stock_requirements(id) ON DELETE CASCADE,
        INDEX idx_material_receipts_requirement (requirement_id, received_date)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS material_receipt_lines (
        id VARCHAR(36) PRIMARY KEY,
        company_id VARCHAR(36) NOT NULL,
        receipt_id VARCHAR(36) NOT NULL,
        requirement_line_id VARCHAR(36) NOT NULL,
        received_quantity DECIMAL(14,2) NOT NULL,
        notes TEXT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
        FOREIGN KEY (receipt_id) REFERENCES material_receipts(id) ON DELETE CASCADE,
        FOREIGN KEY (requirement_line_id) REFERENCES stock_requirement_lines(id) ON DELETE CASCADE,
        INDEX idx_material_receipt_lines_requirement_line (requirement_line_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS sales_orders (
        id VARCHAR(36) PRIMARY KEY,
        company_id VARCHAR(36) NOT NULL,
        order_index INT NULL,
        platform VARCHAR(100) NULL,
        order_id VARCHAR(150) NOT NULL,
        order_date DATE NULL,
        order_status VARCHAR(100) NULL,
        fulfillment VARCHAR(100) NULL,
        sku_code VARCHAR(150) NOT NULL,
        product_name TEXT NULL,
        quantity DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        total_bill_amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        total_received_amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        state VARCHAR(100) NULL,
        product_type VARCHAR(100) NULL,
        product_segment VARCHAR(100) NULL,
        sync_batch_id VARCHAR(64) NULL,
        synced_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await connection.query(stockOpeningBalancesSql);
    for (const sql of activitySchema) await connection.query(sql);
    await ensureActivityEventColumns(connection);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS company_settings (
        company_id VARCHAR(36) PRIMARY KEY,
        pricing_config JSON NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
  } finally {
    connection.release(); 
  }
}

let stockOpeningSchema: Promise<unknown> | undefined;
export async function ensureStockOpeningBalancesSchema() {
  if (!stockOpeningSchema) {
    stockOpeningSchema = query(stockOpeningBalancesSql).catch((error) => {
      stockOpeningSchema = undefined;
      throw error;
    });
  }
  await stockOpeningSchema;
}

export async function query<T = any>(sql: string, values: any[] = []): Promise<[T[], any]> {
  const connection = getPool();
  const result = await connection.execute(sql, values);
  return result as [T[], any];
}

/** Run related writes as one unit so a failed bulk import never leaves partial data behind. */
export async function transaction<T>(callback: (connection: PoolConnection) => Promise<T>): Promise<T> {
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const result = await callback(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export function hashPassword(password: string) {
  return createHash('sha256').update(password).digest('hex');
}

export function createId() {
  return randomUUID();
}

function toMysqlDateTime(value: Date) {
  const pad = (part: number) => String(part).padStart(2, '0');
  return [
    value.getUTCFullYear(),
    pad(value.getUTCMonth() + 1),
    pad(value.getUTCDate()),
  ].join('-') + ' ' + [
    pad(value.getUTCHours()),
    pad(value.getUTCMinutes()),
    pad(value.getUTCSeconds()),
  ].join(':');
}

function isIsoDateTime(value: string) {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value);
}

export function serializeValue(value: any) {
  if (value === undefined) return null;
  if (value === null) return null;
  if (value instanceof Date) return toMysqlDateTime(value);
  if (typeof value === 'string' && isIsoDateTime(value)) return toMysqlDateTime(new Date(value));
  if (typeof value === 'object') return JSON.stringify(value);
  return value;
}
