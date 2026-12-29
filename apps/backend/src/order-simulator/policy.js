'use strict';

/**
 * 订单模拟器权限策略（单一权威口径，路由守卫与 Service 行级校验共用）。
 * - admin：全量；
 * - store_manager：本门店读/写/删/延期/恢复以外的管理动作；
 * - electrical_engineer/structural_engineer：本门店可读，本人创建可改/删/延期；
 * - store_clerk：本门店可读，可创建，本人创建可改/删/延期；
 */

const READ_ROLES = Object.freeze([
  'admin', 'store_manager', 'store_clerk', 'electrical_engineer', 'structural_engineer',
]);
const CREATE_ROLES = Object.freeze([
  'admin', 'store_manager', 'store_clerk', 'electrical_engineer', 'structural_engineer',
]);
const MANAGER_ROLES = Object.freeze(['store_manager']);
const ENGINEER_ROLES = Object.freeze(['electrical_engineer', 'structural_engineer']);

const isAdmin = (user) => Boolean(user && user.role === 'admin');
const sameStore = (user, row) => user && row && Number(user.store_id) === Number(row.store_id);
const isCreator = (user, row) => user && row && Number(user.id) === Number(row.created_by);

function deny(action, user, extra = {}) {
  const error = new Error('order_simulation_permission_denied');
  error.status = 403;
  error.details = {
    action,
    role: user?.role || null,
    user_id: user?.id || null,
    ...extra,
  };
  return error;
}

function assertRoleAllowed(user, allowedRoles, action = 'access') {
  if (!user?.id) {
    const error = new Error('unauthorized');
    error.status = 401;
    throw error;
  }
  if (isAdmin(user)) return true;
  if (!allowedRoles.includes(user.role)) throw deny(action, user, { allowed_roles: allowedRoles });
  return true;
}

function canReadSimulation(user, row) {
  if (!user?.id || !row) return false;
  if (isAdmin(user)) return true;
  if (!READ_ROLES.includes(user.role)) return false;
  return sameStore(user, row);
}

function assertReadSimulation(user, row, action = 'view') {
  if (!user?.id) {
    const error = new Error('unauthorized');
    error.status = 401;
    throw error;
  }
  if (!canReadSimulation(user, row)) {
    throw deny(action, user, { simulation_id: row?.id || null, store_id: row?.store_id || null });
  }
  return true;
}

function canCreateSimulation(user) {
  return Boolean(user?.id && CREATE_ROLES.includes(user.role));
}

function assertCreateSimulation(user, action = 'create') {
  if (!user?.id) {
    const error = new Error('unauthorized');
    error.status = 401;
    throw error;
  }
  if (!canCreateSimulation(user)) throw deny(action, user, { allowed_roles: CREATE_ROLES });
  return true;
}

function canUpdateSimulation(user, row) {
  if (!user?.id || !row) return false;
  if (isAdmin(user)) return true;
  if (!canReadSimulation(user, row)) return false;
  if (MANAGER_ROLES.includes(user.role)) return true;
  if (ENGINEER_ROLES.includes(user.role) || user.role === 'store_clerk') return isCreator(user, row);
  return false;
}

function assertUpdateSimulation(user, row, action = 'update') {
  assertReadSimulation(user, row, action);
  if (!canUpdateSimulation(user, row)) {
    throw deny(action, user, {
      simulation_id: row?.id || null,
      created_by: row?.created_by || null,
      store_id: row?.store_id || null,
    });
  }
  return true;
}

function canDeleteSimulation(user, row) {
  return canUpdateSimulation(user, row);
}

function assertDeleteSimulation(user, row, action = 'delete') {
  return assertUpdateSimulation(user, row, action);
}

function canExtendSimulation(user, row) {
  if (!user?.id || !row) return false;
  if (isAdmin(user)) return true;
  if (!canReadSimulation(user, row)) return false;
  if (MANAGER_ROLES.includes(user.role)) return true;
  // 工程师仅本人；店员在新权限下只读，但历史本人记录仍可响应延期提醒。
  return isCreator(user, row) && (ENGINEER_ROLES.includes(user.role) || user.role === 'store_clerk');
}

function assertExtendSimulation(user, row, action = 'extend') {
  assertReadSimulation(user, row, action);
  if (!canExtendSimulation(user, row)) {
    throw deny(action, user, { simulation_id: row?.id || null, created_by: row?.created_by || null });
  }
  return true;
}

function canRestoreSimulation(user) {
  return isAdmin(user);
}

function assertRestoreSimulation(user, row, action = 'restore') {
  if (!user?.id) {
    const error = new Error('unauthorized');
    error.status = 401;
    throw error;
  }
  if (!canRestoreSimulation(user)) throw deny(action, user, { allowed_roles: ['admin'] });
  return true;
}

module.exports = {
  READ_ROLES,
  CREATE_ROLES,
  MANAGER_ROLES,
  ENGINEER_ROLES,
  isAdmin,
  sameStore,
  isCreator,
  assertRoleAllowed,
  canReadSimulation,
  assertReadSimulation,
  canCreateSimulation,
  assertCreateSimulation,
  canUpdateSimulation,
  assertUpdateSimulation,
  canDeleteSimulation,
  assertDeleteSimulation,
  canExtendSimulation,
  assertExtendSimulation,
  canRestoreSimulation,
  assertRestoreSimulation,
};
