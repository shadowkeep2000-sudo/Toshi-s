'use strict';

// Every action the app can check. Screens and the data layer both use this list.
const PERMISSIONS = [
  'dashboard.view',
  'profit.view',
  'orders.view', 'orders.create', 'orders.edit', 'orders.delete',
  'customers.view', 'customers.create', 'customers.edit', 'customers.delete',
  'payments.record',
  'inventory.view', 'inventory.edit',
  'expenses.view', 'expenses.create', 'expenses.edit', 'expenses.delete',
  'reports.view', 'reports.export',
  'users.view', 'users.manage',
  'permissions.manage',
  'activity.view',
  'settings.manage',
  'stores.manage'
];

const ROLES = ['superadmin', 'admin', 'accountant', 'viewer'];

// Default permissions per role. The Super Admin can change admin, accountant and viewer later.
const DEFAULT_ROLE_PERMISSIONS = {
  superadmin: PERMISSIONS.slice(),
  admin: PERMISSIONS.filter(p => p !== 'permissions.manage'),
  accountant: [
    'dashboard.view', 'profit.view',
    'orders.view', 'orders.create', 'orders.edit',
    'customers.view', 'customers.create', 'customers.edit',
    'payments.record',
    'inventory.view', 'inventory.edit',
    'expenses.view', 'expenses.create', 'expenses.edit',
    'reports.view', 'reports.export'
  ],
  viewer: [
    'dashboard.view', 'orders.view', 'customers.view',
    'inventory.view', 'expenses.view', 'reports.view'
  ]
};

// Work out what one user can really do.
// user.role is the base role. user.grant adds single permissions. user.deny removes single permissions.
function effectivePermissions(user, rolePermissions) {
  if (!user || user.disabled) return [];
  if (user.role === 'superadmin') return PERMISSIONS.slice();
  const base = new Set((rolePermissions && rolePermissions[user.role]) || DEFAULT_ROLE_PERMISSIONS[user.role] || []);
  (user.grant || []).forEach(p => { if (PERMISSIONS.includes(p)) base.add(p); });
  (user.deny || []).forEach(p => base.delete(p));
  // Nobody except the Super Admin may ever manage permissions.
  base.delete('permissions.manage');
  return Array.from(base);
}

function can(user, rolePermissions, permission) {
  return effectivePermissions(user, rolePermissions).includes(permission);
}

// A user may open a store if they are Super Admin or the store is in their list.
function canAccessStore(user, storeId) {
  if (!user || user.disabled) return false;
  if (user.role === 'superadmin') return true;
  return Array.isArray(user.stores) && user.stores.includes(storeId);
}

// Admins may manage only roles below their own, never the Super Admin.
function canManageRole(actor, targetRole) {
  if (!actor) return false;
  if (actor.role === 'superadmin') return true;
  if (actor.role === 'admin') return targetRole === 'accountant' || targetRole === 'viewer';
  return false;
}

module.exports = {
  PERMISSIONS, ROLES, DEFAULT_ROLE_PERMISSIONS,
  effectivePermissions, can, canAccessStore, canManageRole
};
