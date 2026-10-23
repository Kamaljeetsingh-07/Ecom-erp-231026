export const MODULES = [
  { id: 'reports', label: 'Activity Reports', path: '/reports', actions: ['view', 'view_all'] },
  { id: 'dashboard', label: 'Dashboard', path: '/dashboard', actions: ['view'] },
  { id: 'skus', label: 'SKU Management', path: '/skus', actions: ['view', 'edit', 'delete', 'import'] },
  { id: 'pricing', label: 'Pricing Calculator', path: '/pricing', actions: ['view', 'edit', 'import'] },
  { id: 'pricing_policy', label: 'Pricing Policy', path: '/pricing/policy', actions: ['view', 'edit'] },
  { id: 'cms', label: 'Content (CMS)', path: '/cms', actions: ['view', 'edit', 'delete', 'import', 'approve'] },
  { id: 'images', label: 'Image Management', path: '/images', actions: ['view', 'edit', 'delete', 'approve'] },
  { id: 'purchases', label: 'Purchase', path: '/purchases', actions: ['view', 'edit', 'delete', 'import'] },
  { id: 'procurement', label: 'Procurement Tracker', path: '/procurement', actions: ['view', 'edit', 'delete', 'import'] },
  { id: 'inventory', label: 'Live Inventory', path: '/inventory', actions: ['view'] },
  { id: 'net_stock', label: 'Net Stock', path: '/net-stock', actions: ['view', 'edit', 'import'] },
  { id: 'payments', label: 'Payments', path: '/payments', actions: ['view', 'edit', 'delete'] },
  { id: 'ledger', label: 'Ledger', path: '/ledger', actions: ['view'] },
  { id: 'mrledger', label: 'Merged Ledger', path: '/mrledger', actions: ['view'] },
  { id: 'receipts', label: 'Party Receipts', path: '/receipts', actions: ['view', 'edit', 'delete'] },
  { id: 'sales', label: 'Sales Analysis', path: '/sales', actions: ['view'] },
  { id: 'ai', label: 'AI Reporter', path: '/ai', actions: ['view'], adminOnly: true },
  { id: 'admin', label: 'User Management', path: '/admin', actions: ['view', 'edit'], adminOnly: true },
] as const;
export type ModuleId = typeof MODULES[number]['id'];
export type ModuleAction = 'view' | 'edit' | 'delete' | 'import' | 'approve' | 'view_all';
export type ModulePermissions = Record<ModuleId, Record<ModuleAction, boolean>>;
export type PermissionSession = { roles?: string[]; modulePermissions?: ModulePermissions | null } | null | undefined;
export const splitRoles = (role: string) => role.split(',').map((value) => value.trim()).filter(Boolean);

export function emptyPermissions(): ModulePermissions {
  return Object.fromEntries(MODULES.map((feature) => [feature.id, { view: false, edit: false, delete: false, import: false, approve: false, view_all: false }])) as ModulePermissions;
}
export function presetPermissions(role: string): ModulePermissions {
  const roles = splitRoles(role);
  const admin = roles.includes('admin');
  const permissions = emptyPermissions();
  for (const feature of MODULES) {
    const adminOnly = 'adminOnly' in feature && feature.adminOnly;
    permissions[feature.id].view = !adminOnly || admin;
    permissions[feature.id].approve = admin && ['images', 'cms'].includes(feature.id);
    permissions[feature.id].view_all = admin && feature.id === 'reports';
    const operational = ['purchases', 'procurement', 'payments', 'receipts', 'skus', 'pricing', 'net_stock'].includes(feature.id);
    const content = ['cms', 'images'].includes(feature.id);
    const edit = admin
      || (roles.includes('manager') &&
          feature.id !== 'pricing_policy' && !adminOnly)
      || (roles.includes('data_executive') && operational)
      || (roles.includes('content_executive') && content)
      || (roles.includes('image_executive') &&
          feature.id === 'images');
    for (const action of ['edit', 'delete', 'import'] as const) permissions[feature.id][action] = edit && (feature.actions as readonly string[]).includes(action);
    if (feature.id === 'skus') permissions.skus.delete = admin;
  }
  return permissions;
}
/** Stored custom rights replace a role preset. Missing rights are denied. */
export function parseModulePermissions(raw: unknown): ModulePermissions | null {
  if (raw == null) return null;
  const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid feature permissions.');
  const result = emptyPermissions();
  for (const [key, rights] of Object.entries(parsed)) {
    const feature = MODULES.find((item) => item.id === key);
    if (!feature || !rights || typeof rights !== 'object' || Array.isArray(rights)) throw new Error('Invalid feature permissions.');
    for (const [action, enabled] of Object.entries(rights)) {
      if (!['view', 'edit', 'delete', 'import', 'approve', 'view_all'].includes(action) || typeof enabled !== 'boolean') throw new Error('Invalid feature permission action.');
      if (enabled && !(feature.actions as readonly string[]).includes(action)) throw new Error(`The ${feature.label} feature does not support ${action}.`);
      result[feature.id][action as ModuleAction] = enabled;
    }
    if (!result[feature.id].view && (result[feature.id].edit || result[feature.id].delete || result[feature.id].import || result[feature.id].approve || result[feature.id].view_all)) throw new Error('View access is required before enabling other rights.');
    if (result[feature.id].import && !result[feature.id].edit) throw new Error('Add/Edit access is required for imports.');
  }
  return result;
}

// Older installations can retain permissions for retired modules or actions.
// Ignore those stale keys and keep only valid current grants; malformed stored
// values resolve to no permissions rather than falling back to a role preset.
export function normalizeStoredModulePermissions(raw: unknown): ModulePermissions | null {
  if (raw == null) return null;
  let parsed = raw;
  if (typeof raw === 'string') {
    try { parsed = JSON.parse(raw); } catch { return emptyPermissions(); }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return emptyPermissions();
  const result = emptyPermissions();
  for (const [key, rights] of Object.entries(parsed)) {
    const feature = MODULES.find((item) => item.id === key);
    if (!feature || !rights || typeof rights !== 'object' || Array.isArray(rights)) continue;
    for (const [action, enabled] of Object.entries(rights)) {
      if (typeof enabled === 'boolean' && (feature.actions as readonly string[]).includes(action)) {
        result[feature.id][action as ModuleAction] = enabled;
      }
    }
    const moduleRights = result[feature.id];
    if (!moduleRights.view) result[feature.id] = emptyPermissions()[feature.id];
    else if (!moduleRights.edit) moduleRights.import = false;
  }
  return result;
}
export function canModule(session: PermissionSession, feature: ModuleId, action: ModuleAction = 'view') {
  if (!session) return false;
  if (session.roles?.includes('admin')) return true;
  if (feature === 'skus' && action === 'delete') return false;
  if (feature === 'admin' || feature === 'ai') return false;
  // Explicit per-user/company permissions replace role presets. Do not apply
  // role-based denials here: an administrator may intentionally grant CMS to
  // an image executive. The default image_executive preset still denies CMS.
  const permissions = session.modulePermissions ?? presetPermissions((session.roles || []).join(','));
  return permissions[feature]?.view === true && permissions[feature]?.[action] === true;
}
export function moduleForPath(path: string): ModuleId | undefined {
  if (path === '/overall-analysis') return 'dashboard';
  return [...MODULES].sort((a, b) => b.path.length - a.path.length).find((feature) => path === feature.path || path.startsWith(`${feature.path}/`))?.id;
}

// Some modules need read access to supporting master/document tables.
export const TABLE_MODULES: Record<string, { read: ModuleId[]; write: ModuleId[] }> = {
  skus: { read: ['skus', 'pricing', 'cms', 'images', 'procurement', 'inventory', 'net_stock'], write: ['skus', 'pricing'] },
  price_history: { read: ['skus', 'pricing'], write: ['skus', 'pricing'] },
  cms_content: { read: ['cms'], write: ['cms'] }, cms_reviews: { read: ['cms'], write: [] }, images: { read: ['images'], write: ['images'] },
  company_settings: { read: ['pricing', 'pricing_policy'], write: ['pricing_policy'] },
  vendors: { read: ['purchases', 'procurement', 'payments', 'ledger', 'mrledger'], write: ['purchases'] },
  purchase_items: { read: ['purchases', 'net_stock'], write: ['purchases'] },
  purchase_entries: { read: ['purchases', 'payments', 'ledger', 'mrledger', 'net_stock'], write: ['purchases'] },
  vendor_payments: { read: ['payments', 'ledger', 'mrledger'], write: ['payments'] },
  vendor_opening_balances: { read: ['payments', 'ledger', 'mrledger'], write: ['payments'] },
  vendor_debit_notes: { read: ['payments', 'ledger', 'mrledger'], write: ['payments'] },
  vendor_credit_notes: { read: ['payments', 'ledger', 'mrledger'], write: ['payments'] },
  parties: { read: ['receipts'], write: ['receipts'] }, payment_receipts: { read: ['receipts'], write: ['receipts'] },
  sales_orders: { read: ['sales', 'net_stock'], write: [] },
  stock_opening_balances: { read: ['net_stock'], write: ['net_stock'] },
  stock_requirements: { read: ['procurement'], write: ['procurement'] }, stock_requirement_lines: { read: ['procurement'], write: ['procurement'] },
  procurement_orders: { read: ['procurement'], write: ['procurement'] }, procurement_documents: { read: ['procurement'], write: ['procurement'] },
  material_receipts: { read: ['procurement'], write: ['procurement'] }, material_receipt_lines: { read: ['procurement'], write: ['procurement'] },
};
