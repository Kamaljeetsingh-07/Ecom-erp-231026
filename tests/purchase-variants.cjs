// Integration checks use a uniquely named disposable database, never business records.
// Run: node tests/purchase-variants.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { randomUUID } = require('node:crypto');
const ts = require('typescript');
const mysql = require('mysql2/promise');
require('@next/env').loadEnvConfig(process.cwd());

const { loadTs } = require('./helpers.cjs');

async function main() {
  const database = `test_purchase_variants_${randomUUID().replaceAll('-', '')}`;
  const admin = await mysql.createConnection({
    host: process.env.MYSQL_HOST || '127.0.0.1', port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER || 'root', password: process.env.MYSQL_PASSWORD,
  });
  let db;
  let created = false;
  try {
    await admin.query(`CREATE DATABASE \`${database}\``);
    created = true;
    process.env.MYSQL_DATABASE = database;
    db = loadTs('lib/mysql.ts');
    // Reproduce the pre-upgrade schema and a pre-existing material.
    await db.query(`CREATE TABLE companies (
      id VARCHAR(36) PRIMARY KEY, name VARCHAR(255) NOT NULL,
      code VARCHAR(50) NOT NULL UNIQUE, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await db.query("INSERT INTO companies (id, name, code) VALUES ('company-a', 'Test A', 'A'), ('company-b', 'Test B', 'B')");
    await db.query(`CREATE TABLE purchase_items (
      id VARCHAR(36) PRIMARY KEY, company_id VARCHAR(36) NOT NULL, item_code VARCHAR(100) NOT NULL,
      description TEXT NULL, color VARCHAR(100) NULL, default_mrp DECIMAL(12,2) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (company_id) REFERENCES companies(id),
      UNIQUE KEY unique_purchase_item_code (company_id, item_code)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await db.query("INSERT INTO purchase_items (id, company_id, item_code, color) VALUES ('white-id', 'company-a', '501', 'White')");
    await db.ensureSchema();
    await db.ensureSchema();
    const [existing] = await db.query("SELECT id, color FROM purchase_items WHERE item_code = '501'");
    assert.deepEqual(existing, [{ id: 'white-id', color: 'White' }]);
    console.log('PASS legacy migration, repeat initialization and existing IDs preserved');

    await db.query("INSERT INTO app_users (id,email,password_hash) VALUES ('test-admin','admin@example.test',?)", [db.hashPassword('test-password')]);
    await db.query("INSERT INTO user_company_access (id,user_id,company_id,role) VALUES ('access-a','test-admin','company-a','admin'),('access-b','test-admin','company-b','admin')");
    const authRoute = loadTs('app/api/auth/route.ts');
    const login = await authRoute.POST(new Request('http://localhost/api/auth', { method: 'POST', body: JSON.stringify({ operation: 'signIn', email: 'admin@example.test', password: 'test-password' }) }));
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const dbRoute = loadTs('app/api/db/route.ts');
    const importRoute = loadTs('app/api/purchases/import/route.ts');
    const call = async (route, body) => {
      const response = await route.POST(new Request('http://localhost/test', {
        method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify(body),
      }));
      return { status: response.status, body: await response.json() };
    };
    const addItem = (item_code, color, company_id = 'company-a') => call(dbRoute, {
      table: 'purchase_items', operation: 'insert', single: true,
      values: { company_id, item_code, color, default_mrp: 1650 },
    });
    const ivory = await addItem('501', ' Ivory ');
    assert.equal(ivory.status, 200);
    assert.equal(ivory.body.data.color, 'Ivory');
    assert.notEqual(ivory.body.data.id, 'white-id');
    const duplicate = await addItem('501', ' ivory ');
    assert.equal(duplicate.status, 409);
    assert.match(duplicate.body.error, /code and color already exist/);
    assert.equal((await addItem('501', 'Ivory', 'company-b')).status, 200);
    assert.equal((await addItem('502', null)).status, 200);
    assert.equal((await addItem('502', '  ')).status, 409);
    const conflictingEdit = await call(dbRoute, {
      table: 'purchase_items', operation: 'update', values: { color: 'White' },
      filters: [{ column: 'id', value: ivory.body.data.id }],
    });
    assert.equal(conflictingEdit.status, 409);
    console.log('PASS distinct colors, same-color duplicates, blank colors, company isolation and conflicting edits');

    const importItems = (rows) => call(importRoute, { companyId: 'company-a', mode: 'items', rows });
    assert.equal((await importItems([{ 'Item Code': '501', Color: 'Ivory', 'Default MRP': 1700 }])).status, 200);
    assert.equal((await importItems([{ 'Item Code': '502', Color: '', 'Default MRP': 100 }])).status, 200);
    const [materials] = await db.query("SELECT id, item_code, default_mrp FROM purchase_items WHERE company_id = 'company-a'");
    assert.equal(materials.length, 3);
    assert.equal(Number(materials.find((row) => row.id === ivory.body.data.id).default_mrp), 1700);
    assert.equal(materials.find((row) => row.id === 'white-id').default_mrp, null);
    console.log('PASS material imports update only the matching variant, including blank colors');

    await db.query("INSERT INTO vendors (id, company_id, name) VALUES ('vendor-a', 'company-a', 'Test Vendor')");
    const entry = {
      'Purchase Date': '2026-09-08', 'Invoice Number': 'TEST-1', 'Vendor Name': 'Test Vendor',
      'Item Code': '501', Quantity: 1, MRP: 1650, 'Purchase Rate': 1000,
    };
    const importEntries = (rows) => call(importRoute, { companyId: 'company-a', mode: 'entries', rows });
    assert.equal((await importEntries([{ ...entry, Color: ' ivory ' }])).status, 200);
    const ambiguous = await importEntries([entry]);
    assert.equal(ambiguous.status, 400);
    assert.match(ambiguous.body.error, /multiple colors/);
    assert.equal((await importEntries([{ ...entry, Color: 'Blue' }])).status, 400);
    assert.equal((await importEntries([{ ...entry, 'Item Code': '502' }])).status, 200);
    const rolledBack = await importEntries([{ ...entry, Color: 'White' }, entry]);
    assert.equal(rolledBack.status, 400);
    const [entries] = await db.query('SELECT purchase_item_id FROM purchase_entries');
    assert.equal(entries.length, 2);
    assert(entries.some((row) => row.purchase_item_id === ivory.body.data.id));
    assert(!entries.some((row) => row.purchase_item_id === 'white-id'));
    console.log('PASS exact-color invoice links, ambiguous/missing colors, legacy single-color imports and rollback');

    // Exercise simultaneous upgrades from the earlier three-column index too.
    await db.query(`ALTER TABLE purchase_items DROP INDEX unique_purchase_item_code,
      ADD UNIQUE KEY unique_purchase_item_code (company_id, item_code, color)`);
    const { ensurePurchaseItemVariants } = loadTs('lib/purchase-item-schema.ts');
    const connections = await Promise.all([db.getPool().getConnection(), db.getPool().getConnection()]);
    try {
      await Promise.all(connections.map((connection) => ensurePurchaseItemVariants(connection)));
    } finally {
      connections.forEach((connection) => connection.release());
    }
    assert.equal((await addItem('501', 'Ivory')).status, 409);
    console.log('PASS concurrent migration from the previous color index');

    await db.query(`ALTER TABLE purchase_items DROP INDEX unique_purchase_item_code,
      ADD UNIQUE KEY unique_purchase_item_code (company_id, item_code, color)`);
    await db.query("INSERT INTO purchase_items (id, company_id, item_code, color) VALUES ('duplicate-blank', 'company-a', '502', NULL)");
    const connection = await db.getPool().getConnection();
    try {
      await assert.rejects(ensurePurchaseItemVariants(connection), /duplicate item codes with the same color/);
    } finally {
      connection.release();
    }
    const [duplicates] = await db.query("SELECT id FROM purchase_items WHERE company_id = 'company-a' AND item_code = '502'");
    assert.equal(duplicates.length, 2);
    const [indexes] = await db.query('SHOW INDEX FROM purchase_items');
    assert.deepEqual(indexes.filter((row) => row.Key_name === 'unique_purchase_item_code').map((row) => row.Column_name), ['company_id', 'item_code', 'color']);
    console.log('PASS conflicting legacy duplicates stop migration without changing records or the index');
  } finally {
    if (db) await db.getPool().end();
    // Only the exact randomly generated test database may be removed.
    if (created && /^test_purchase_variants_[a-f0-9]{32}$/.test(database)) {
      await admin.query(`DROP DATABASE \`${database}\``);
    }
    await admin.end();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
