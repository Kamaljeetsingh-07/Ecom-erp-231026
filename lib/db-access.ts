import { canModule } from './module-permissions';
import { skuActivityDetails } from './sku-activity';
import { logActivity } from './activity-log';
import { imageActivityDetails } from './image-activity';
import type { ImageActivityDetails } from './image-activity';
import { activityReference } from './activity-reference';
import type { AccessAction } from './server-auth';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { createId, serializeValue, transaction } from './mysql';
import { allowedCompanies, BUSINESS_TABLES, HttpError, LOOKUP_TABLES, Principal, requireCompany, requireCompanyAdmin, requireGlobalAdmin, roleList, validateRoles } from './server-auth';
type Filter = { column: string; operator?: string; value: unknown };
type Column = { COLUMN_NAME: string; EXTRA: string };
const allowedTables = new Set([...BUSINESS_TABLES, ...LOOKUP_TABLES, 'companies', 'app_users', 'user_company_access']);
const ident = (name: string) => {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) throw new HttpError(400, 'Invalid column name.');
  return `\`${name}\``;
};
const marks = (items: unknown[]) => items.map(() => '?').join(',');
async function columnsFor(connection: PoolConnection, table: string) {
  const [columns] = await connection.query<RowDataPacket[]>('SELECT COLUMN_NAME, EXTRA FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION', [table]);
  return columns as unknown as Column[];
}
function visibleColumns(table: string, columns: Column[]) {
  return columns.map((column) => column.COLUMN_NAME).filter((name) => table !== 'app_users' || ['id', 'email', 'full_name', 'created_at'].includes(name));
}
function scope(user: Principal, table: string, write: AccessAction): { sql: string; params: unknown[] } {
  if (BUSINESS_TABLES.has(table)) {
    const ids = allowedCompanies(user, table, write);
    return { sql: ids.length ? `company_id IN (${marks(ids)})` : '1 = 0', params: ids };
  }
  if (table === 'companies') {
    if (write) { requireGlobalAdmin(user); return { sql: '1 = 1', params: [] }; }
    const ids = allowedCompanies(user, 'companies');
    return { sql: ids.length ? `id IN (${marks(ids)})` : '1 = 0', params: ids };
  }
  if (table === 'app_users') {
    if (write) requireGlobalAdmin(user);
    if (user.globalAdmin) return { sql: '1 = 1', params: [] };
    const managed = user.accesses.filter((access) => roleList(access.role).includes('admin')).map((access) => access.company_id);
    return { sql: managed.length ? `(id = ? OR id IN (SELECT user_id FROM user_company_access WHERE company_id IN (${marks(managed)})))` : 'id = ?', params: [user.id, ...managed] };
  }
  if (table === 'user_company_access') {
    if (user.globalAdmin) return { sql: '1 = 1', params: [] };
    const managed = user.accesses.filter((access) => roleList(access.role).includes('admin')).map((access) => access.company_id);
    const managedSql = managed.length ? `company_id IN (${marks(managed)})` : '1 = 0';
    return { sql: write ? managedSql : `(user_id = ? OR ${managedSql})`, params: write ? managed : [user.id, ...managed] };
  }
  if (write) requireGlobalAdmin(user);
  return { sql: user.accesses.length ? '1 = 1' : '1 = 0', params: [] };
}
function parseColumns(raw: unknown) {
  if (raw == null || raw === '*') return ['*'];
  if (typeof raw !== 'string' || raw.length > 2000) throw new HttpError(400, 'Invalid selected columns.');
  const parts: string[] = [];
  let depth = 0, start = 0;
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === '(') depth++;
    if (raw[i] === ')') depth--;
    if (depth < 0 || depth > 1) throw new HttpError(400, 'Invalid relation selection.');
    if (raw[i] === ',' && depth === 0) { parts.push(raw.slice(start, i).trim()); start = i + 1; }
  }
  if (depth !== 0) throw new HttpError(400, 'Invalid relation selection.');
  parts.push(raw.slice(start).trim());
  return parts;
}
async function foreignKeys(connection: PoolConnection, table: string) {
  const [rows] = await connection.query<RowDataPacket[]>(`SELECT COLUMN_NAME, REFERENCED_TABLE_NAME FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND REFERENCED_TABLE_NAME IS NOT NULL`, [table]);
  return rows;
}
async function validateLinks(connection: PoolConnection, table: string, row: Record<string, any>) {
  if (!row.company_id || !BUSINESS_TABLES.has(table)) return;
  for (const foreign of await foreignKeys(connection, table)) {
    const parent = foreign.REFERENCED_TABLE_NAME;
    const value = row[foreign.COLUMN_NAME];
    if (value == null || !BUSINESS_TABLES.has(parent)) continue;
    const [matches] = await connection.query<RowDataPacket[]>(`SELECT id FROM ${ident(parent)} WHERE id = ? AND company_id = ? LIMIT 1`, [value, row.company_id]);
    if (!matches.length) throw new HttpError(400, 'Linked records must belong to the same company.');
  }
  if (['cms_content', 'images'].includes(table) && row.sku_id) {
    const [skus] = await connection.query<RowDataPacket[]>('SELECT is_enabled FROM skus WHERE id = ? AND company_id = ? LIMIT 1', [row.sku_id, row.company_id]);
    if (!skus.length || Number(skus[0].is_enabled) !== 1) throw new HttpError(400, 'Disabled SKUs cannot be used in CMS or Images.');
  }
  if (table === 'procurement_documents' && row.linked_order_ids) {
    const ids = typeof row.linked_order_ids === 'string' ? JSON.parse(row.linked_order_ids) : row.linked_order_ids;
    if (!Array.isArray(ids) || ids.length > 1000) throw new HttpError(400, 'Invalid linked orders.');
    for (const id of ids) {
      const [matches] = await connection.query<RowDataPacket[]>('SELECT id FROM procurement_orders WHERE id = ? AND company_id = ? AND requirement_id = ?', [id, row.company_id, row.requirement_id]);
      if (!matches.length) throw new HttpError(400, 'Linked order does not belong to this company and requirement.');
    }
  }
}
/ All browser-driven database operations pass through the same authorization boundary. */
export async function executeDatabaseRequest(user: Principal, body: any) {
  const { table, operation = 'select', order, limit, single, maybeSingle } = body;
  if (!allowedTables.has(table) || body.rawQuery) throw new HttpError(400, 'Table or operation is not available.');
  if (!['select', 'insert', 'update', 'delete'].includes(operation)) throw new HttpError(400, 'Unsupported database operation.');
  const write: AccessAction = operation === 'delete' ? 'delete' : operation !== 'select';
  if (table === 'user_company_access' && operation !== 'select') throw new HttpError(403, 'Use User Management to change access.');
  if (table === 'cms_reviews' && operation !== 'select') throw new HttpError(403, 'Use the CMS review endpoint to change approval.');
  if (!user.accesses.length) throw new HttpError(403, 'Company access is required.');
  if (table === 'audit_log' && ['update', 'delete'].includes(operation)) throw new HttpError(403, 'Audit entries cannot be modified.');
  if (table === 'app_users' && ['insert', 'update'].includes(operation)) throw new HttpError(403, 'Use the account management endpoint.');
  const filters: Filter[] = body.filters ?? [];
  if (!Array.isArray(filters) || filters.length > 30) throw new HttpError(400, 'Invalid filters.');
  if (['update', 'delete'].includes(operation) && !filters.length) throw new HttpError(400, 'An explicit record filter is required for update or delete.');
  const values = { ...(body.values || {}) };
  if (table === 'skus') for (const key of ['amazon_status', 'flipkart_status']) {
    if (values[key] !== undefined && !['active', 'inactive', 'unknown'].includes(values[key])) throw new HttpError(400, 'Listing status must be active, inactive or unknown.');
  }
  if (table === 'skus' && values.is_enabled !== undefined && ![true, false, 0, 1].includes(values.is_enabled)) throw new HttpError(400, 'SKU enabled status must be true or false.');
  if (body.values && (typeof body.values !== 'object' || Array.isArray(body.values))) throw new HttpError(400, 'Invalid record.');
  if (table === 'images' && ['insert', 'update'].includes(operation)) {
    if (['approval_status', 'approval_remarks', 'reviewed_by', 'reviewed_at'].some((key) => key in values)) {
      throw new HttpError(403, 'Use the image review endpoint to change approval.');
    }
    // A changed asset or SKU/platform needs a fresh review.
    if (operation === 'update' && ['storage_path', 'sku_id', 'platform'].some((key) => key in values)) {
      values.approval_status = 'pending';
      values.approval_remarks = null;
      values.reviewed_by = null;
      values.reviewed_at = null;
    }
  }
  if (BUSINESS_TABLES.has(table)) {
    if (operation === 'insert' || values.company_id !== undefined) requireCompany(user, values.company_id, table, write);
    for (const filter of filters) if (filter.column === 'company_id' && filter.operator !== 'is') requireCompany(user, filter.value, table, write);
    if (write && !allowedCompanies(user, table, write).length) throw new HttpError(403, 'Your role cannot change these records.');
  }
  const permitted = scope(user, table, write);
  return transaction(async (connection) => {
    const metadata = await columnsFor(connection, table);
    const visible = visibleColumns(table, metadata);
    const checkColumn = (name: string) => { if (!visible.includes(name)) throw new HttpError(400, 'Column is not available.'); return ident(name); };
    const where = [permitted.sql];
    const params: unknown[] = [...permitted.params];
    if (table === 'skus' && operation === 'select') {
      const canViewDisabled = user.accesses.some((access) => canModule({ roles: roleList(access.role), modulePermissions: access.module_permissions }, 'skus', 'edit'));
      if (!canViewDisabled) where.push('is_enabled = 1');
    }
    for (const filter of filters) {
      if (!filter || !['eq', 'is'].includes(filter.operator || 'eq')) throw new HttpError(400, 'Unsupported filter.');
      const col = checkColumn(filter.column);
      if (filter.operator === 'is') {
        if (filter.value !== null) throw new HttpError(400, 'IS filters only accept null.');
        where.push(`${col} IS NULL`);
      } else {
        if (filter.value !== null && !['string', 'number', 'boolean'].includes(typeof filter.value)) throw new HttpError(400, 'Invalid filter value.');
        where.push(`${col} = ?`); params.push(filter.value);
      }
    }
    const whereSql = ` WHERE ${where.join(' AND ')}`;
    const safeRow = (row: any) => row && Object.fromEntries(Object.entries(row).filter(([key]) => visible.includes(key)));
    if (operation === 'select') {
      const fields: string[] = [];
      const relations: Array<{ table: string; column: string; fields: string[] }> = [];
      for (const part of parseColumns(body.columns)) {
        if (part === '*') { fields.push(...visible); continue; }
        const relation = part.match(/^([a-zA-Z_][a-zA-Z0-9_]*)(?::([a-zA-Z_][a-zA-Z0-9_]*))?\s*\(([a-zA-Z0-9_,\s]+)\)$/);
        if (!relation) { checkColumn(part); fields.push(part); continue; }
        const [, relatedTable, suppliedColumn, rawFields] = relation;
        if (!allowedTables.has(relatedTable)) throw new HttpError(400, 'Invalid relation table.');
        const column = suppliedColumn || `${relatedTable.replace(/s$/, '')}_id`;
        checkColumn(column);
        const keys = await foreignKeys(connection, table);
        if (!keys.some((key) => key.COLUMN_NAME === column && key.REFERENCED_TABLE_NAME === relatedTable)) throw new HttpError(400, 'Invalid relation.');
        const relatedVisible = visibleColumns(relatedTable, await columnsFor(connection, relatedTable));
        const relatedFields = rawFields.split(',').map((field) => field.trim());
        if (relatedFields.some((field) => !relatedVisible.includes(field))) throw new HttpError(400, 'Invalid related column.');
        relations.push({ table: relatedTable, column, fields: relatedFields });
      }
      const selected = [...new Set([...fields, ...relations.map((relation) => relation.column)])];
      if (!selected.length) throw new HttpError(400, 'Select at least one column.');
      let sql = `SELECT ${selected.map(ident).join(',')} FROM ${ident(table)}${whereSql}`;
      if (order) sql += ` ORDER BY ${checkColumn(order.column)} ${order.ascending === false ? 'DESC' : 'ASC'}`;
      // Legacy CMS imports could create duplicate logical records. Always use
      // the same newest row in both the grid and single-record editor reads.
      else if (table === 'cms_content') sql += ' ORDER BY `updated_at` DESC, `id` DESC';
      if (limit != null) {
        if (!Number.isInteger(limit) || limit < 1 || limit > 100000) throw new HttpError(400, 'Invalid limit.');
        sql += ' LIMIT ?'; params.push(limit);
      }
      const [rows] = await connection.query<RowDataPacket[]>(sql, params);
      for (const row of rows) for (const relation of relations) {
        const relatedScope = scope(user, relation.table, false);
        const [matches] = await connection.query<RowDataPacket[]>(`SELECT ${relation.fields.map(ident).join(',')} FROM ${ident(relation.table)} WHERE id = ? AND (${relatedScope.sql}) LIMIT 1`, [row[relation.column], ...relatedScope.params]);
        row[relation.table] = matches[0] || null;
        if (!fields.includes(relation.column)) delete row[relation.column];
      }
      return single || maybeSingle ? rows[0] || null : rows;
    }
    for (const key of Object.keys(values)) {
  const meta = metadata.find((column) => column.COLUMN_NAME === key);
  const extra = (meta?.EXTRA ?? '').toUpperCase();
  const isComputedColumn =
    extra.includes('STORED GENERATED') ||
    extra.includes('VIRTUAL GENERATED');
  if (key === 'id' || key === 'created_by' || isComputedColumn) {
    delete values[key];
    continue;
  }
  checkColumn(key);
}
    if (table === 'purchase_items') {
      if ('color' in values) values.color = String(values.color ?? '').trim() || null;
      if ('item_code' in values) values.item_code = String(values.item_code ?? '').trim();
    }
    for (const key of ['updated_by', 'changed_by']) if (visible.includes(key)) values[key] = user.email;
    if (operation === 'insert' && visible.includes('created_by')) values.created_by = user.email;
    if (table === 'user_company_access') {
      if ('role' in values) values.role = validateRoles(values.role);
      if ('company_id' in values) requireCompanyAdmin(user, values.company_id);
    }
    const primary = table === 'company_settings' ? 'company_id' : 'id';
    if (operation === 'insert') {
      if (table === 'skus' && !user.accesses.some((access) => access.company_id === values.company_id && (access.module_permissions == null || canModule({ roles: roleList(access.role), modulePermissions: access.module_permissions }, 'skus', 'edit')))) throw new HttpError(403, 'SKU Add/Edit access is required.');
      if (table === 'companies' || LOOKUP_TABLES.has(table)) requireGlobalAdmin(user);
      if (table === 'user_company_access') { requireCompanyAdmin(user, values.company_id); validateRoles(values.role); }
      if (primary === 'id') values.id = createId();
      await validateLinks(connection, table, values);
      const cols = Object.keys(values);
      await connection.execute(`INSERT INTO ${ident(table)} (${cols.map(ident).join(',')}) VALUES (${marks(cols)})`, cols.map((col) => serializeValue(values[col])));
      if (BUSINESS_TABLES.has(table) && table !== 'audit_log') {
        const details = table === 'images' ? await imageActivityDetails(connection, values.company_id, values) : null;
        await logActivity(connection, user, values.company_id, table, 'create', await activityReference(connection, values.company_id, values), 1, details);
      }
      if (table === 'companies') await connection.execute('INSERT INTO user_company_access (id,user_id,company_id,role,can_switch_company) VALUES (?,?,?,?,?)', [createId(), user.id, values.id, 'admin', 1]);
      const [rows] = await connection.query<RowDataPacket[]>(`SELECT * FROM ${ident(table)} WHERE ${ident(primary)} = ?`, [values[primary]]);
      return single || maybeSingle ? safeRow(rows[0]) : null;
    }
    const [existing] = await connection.query<RowDataPacket[]>(`SELECT * FROM ${ident(table)}${whereSql} FOR UPDATE`, params);
    if (!existing.length) throw new HttpError(404, 'Record not found or not accessible.');
    for (const row of existing) {
      if (table === 'skus') {
        if (operation === 'delete') requireCompanyAdmin(user, row.company_id);
        const accesses = user.accesses.filter((access) => access.company_id === row.company_id);
        const hasCatalogRights = accesses.some((access) => access.module_permissions == null || canModule({ roles: roleList(access.role), modulePermissions: access.module_permissions }, 'skus', operation === 'delete' ? 'delete' : 'edit'));
        if (!hasCatalogRights && (operation !== 'update' || Object.keys(values).some((key) => !['current_mrp', 'current_selling_price', 'prayag_mrp', 'updated_at'].includes(key)))) throw new HttpError(403, 'Pricing access only allows price changes.');
      }
      if (values.company_id !== undefined && values.company_id !== row.company_id) throw new HttpError(400, 'A record cannot be moved to another company.');
      if (table === 'app_users' && row.id === user.id) throw new HttpError(400, 'You cannot delete your own account.');
      if (table === 'user_company_access') {
        requireCompanyAdmin(user, row.company_id);
        if (row.user_id === user.id) throw new HttpError(400, 'Ask another administrator to change your own access.');
        if (values.user_id !== undefined && values.user_id !== row.user_id) throw new HttpError(400, 'An access record cannot be reassigned.');
      }
      if (operation === 'update') await validateLinks(connection, table, { ...row, ...values });
    }
    if (operation === 'delete') {
      // Capture every reference and raw-photo snapshot before a bulk delete.
      const snapshots: Array<{ companyId: string; reference: string; details: ImageActivityDetails | null }> = [];
      if (BUSINESS_TABLES.has(table) && table !== 'audit_log') {
        for (const row of existing) snapshots.push({
          companyId: row.company_id,
          reference: await activityReference(connection, row.company_id, row),
          details: table === 'images' ? await imageActivityDetails(connection, row.company_id, row) : null,
        });
      }
      await connection.execute(`DELETE FROM ${ident(table)}${whereSql}`, params.map(serializeValue));
      for (const snapshot of snapshots) await logActivity(connection, user, snapshot.companyId, table, 'delete', snapshot.reference, 1, snapshot.details);
      if (table === 'app_users') for (const row of existing) await connection.execute('DELETE FROM app_sessions WHERE user_id = ?', [row.id]);
      return null;
    }
    const updates = Object.keys(values);
    if (!updates.length) throw new HttpError(400, 'No editable fields were supplied.');
    await connection.execute(`UPDATE ${ident(table)} SET ${updates.map((col) => `${ident(col)} = ?`).join(',')}${whereSql}`, [...updates.map((col) => serializeValue(values[col])), ...params]);
    if (table === 'cms_content' && 'content' in values) {
      for (const row of existing) await connection.execute(`UPDATE cms_reviews SET approval_status = 'pending', approval_remarks = NULL,
        reviewed_by = NULL, reviewed_at = NULL WHERE company_id = ? AND sku_id = ? AND platform = ?`, [row.company_id, row.sku_id, row.platform]);
    }
    if (BUSINESS_TABLES.has(table) && table !== 'audit_log') for (const row of existing) {
      const skuDetails = table === 'skus' ? skuActivityDetails(row, values) : null;
      // Saving identical prices/statuses or only metadata is not a business change.
      if (skuDetails && !skuDetails.changes.length) continue;
      const details = table === 'images' ? await imageActivityDetails(connection, row.company_id, { ...row, ...values }, {
        previous: row,
        changedFields: updates.filter(key => String(row[key] ?? '') !== String(values[key] ?? '')),
      }) : skuDetails;
      await logActivity(connection, user, row.company_id, table, 'update', await activityReference(connection, row.company_id, { ...row, ...values }), 1, details);
    }
    const [updated] = await connection.query<RowDataPacket[]>(`SELECT * FROM ${ident(table)} WHERE ${ident(primary)} = ?`, [existing[0][primary]]);
    return single || maybeSingle ? safeRow(updated[0]) : null;
  });
}
