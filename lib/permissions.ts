import { canModule, PermissionSession } from './module-permissions';
// Lightweight session shape used for permission checks
type SessionLike = PermissionSession;

// Default mapping of roles to permissions. Admin and manager are full-permission.
const ROLE_PERMISSIONS: Record<string, string[]> = {
  admin: ['view_all', 'manage_users', 'edit_content', 'label_posts', 'import_data', 'export_data', 'view_purchases', 'edit_purchases'],
  manager: ['view_all', 'edit_content', 'label_posts', 'import_data', 'export_data'],
  content_executive: ['edit_content', 'label_posts'],
  // Image executives manage image assets only. CMS editing is reserved for
  // content executives, managers, and admins through the module permission map.
  image_executive: [],
  data_executive: ['import_data', 'export_data', 'view_purchases', 'edit_purchases'],
  data_viewer: ['view_all'],
};

export function permissionsForRole(role: string) {
  return ROLE_PERMISSIONS[role] ?? [];
}

export function hasPermission(session: SessionLike, permission: string) {
  if (!session) return false;
  if (session.modulePermissions != null) {
    if (permission === 'edit_content' || permission === 'label_posts') return canModule(session, 'cms', 'edit');
    if (permission === 'view_purchases') return canModule(session, 'purchases');
    if (permission === 'edit_purchases') return canModule(session, 'purchases', 'edit');
    if (permission === 'manage_users') return canModule(session, 'admin', 'edit');
  }
  if (session.roles?.includes('admin')) return true;
  for (const r of session.roles || []) {
    const perms = permissionsForRole(r);
    if (perms.includes(permission)) return true;
  }
  return false;
}

export function listPermissions(session: SessionLike) {
  if (!session) return [];
  const set = new Set<string>();
  for (const r of session.roles || []) {
    permissionsForRole(r).forEach((p) => set.add(p));
  }
  return Array.from(set);
}
