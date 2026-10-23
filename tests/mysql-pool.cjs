const assert = require('node:assert/strict');
const { test } = require('node:test');
const mysql = require('mysql2/promise');
const { loadTs } = require('./helpers.cjs');

test('shared pool bounds connections and schema runs once concurrently, retries failures, and releases connections', async () => {
  const original = mysql.createPool;
  const oldLimit = process.env.MYSQL_CONNECTION_LIMIT;
  delete process.env.MYSQL_CONNECTION_LIMIT;
  let creations = 0, acquired = 0, released = 0, queries = 0;
  let fail = true;
  let config;
  const connection = {
    query: async sql => {
      queries++;
      if (fail) throw new Error('test schema failure');
      if (sql.includes('INFORMATION_SCHEMA.STATISTICS')) {
        return [[{ COLUMN_NAME: 'company_id' }, { COLUMN_NAME: 'item_code' }, { COLUMN_NAME: 'color_key' }]];
      }
      return [[]];
    },
    release: () => { released++; },
    beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {},
  };
  const pool = { getConnection: async () => { acquired++; return connection; } };
  mysql.createPool = options => { creations++; config = options; return pool; };
  try {
    const db = loadTs('lib/mysql.ts');
    assert.equal(db.getPool(), db.getPool());
    assert.equal(creations, 1);
    assert.equal(config.connectionLimit, 5);
    assert.equal(config.queueLimit, 100);
    assert.ok(config.maxIdle < config.connectionLimit);
    const failed = await Promise.allSettled([db.ensureSchema(), db.ensureSchema(), db.ensureSchema()]);
    assert.ok(failed.every(result => result.status === 'rejected'));
    assert.equal(acquired, 1); assert.equal(released, 1);
    fail = false;
    await Promise.all([db.ensureSchema(), db.ensureSchema()]);
    assert.equal(acquired, 2); assert.equal(released, 2);
    const initialQueries = queries;
    await db.ensureSchema();
    assert.equal(queries, initialQueries); assert.equal(acquired, 2);
    await assert.rejects(db.transaction(async () => { throw Error('test write failure'); }));
    assert.equal(acquired, 3); assert.equal(released, 3);
  } finally {
    mysql.createPool = original;
    if (oldLimit === undefined) delete process.env.MYSQL_CONNECTION_LIMIT;
    else process.env.MYSQL_CONNECTION_LIMIT = oldLimit;
    delete global.erpMysql;
  }
});
