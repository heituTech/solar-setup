'use strict';

/**
 * 角色权限：页面 + 接口目录，按角色保存覆盖（差异）。
 * - 目录：接口在启动时从路由表自动同步；页面来自 PAGE_CATALOG。
 * - 默认值：default_roles 为 null 表示所有登录用户可用；数组表示仅这些角色（admin 恒可用）。
 * - 覆盖：role_permissions 中有记录则以记录为准，否则回退默认值。
 */

const { withTransaction } = require('./db');
const { record } = require('./audit');
const { fail, badRequest } = require('./http');
const { ROLES } = require('../auth/service');

const API_PREFIX = '/pv/api/erp';
// 供应商自助接口前缀：供应商账号的白名单范围
const SUPPLIER_API_PREFIX = `${API_PREFIX}/supplier/`;

function roleValues() {
  return Array.isArray(ROLES) ? ROLES.slice() : Object.keys(ROLES);
}

// 页面默认权限：null=所有登录用户；[] = 仅管理员
// 角色范围：店长/店员限本店；finance（公司财务）、warehouse（公司仓库）跨门店；admin 不受限
// exclude：该角色不可见（供应商账号只保留供应商自己的产品页）
const PAGE_CATALOG = [
  { code: 'page:dashboard', module: 'dashboard', name: '概览', roles: null, exclude: ['supplier'] },
  { code: 'page:customers', module: 'customers', name: '客户档案', roles: ['store_manager', 'store_clerk'] },
  { code: 'page:customer-levels', module: 'customers', name: '商机等级', roles: ['store_manager', 'store_clerk'] },
  { code: 'page:leads', module: 'project', name: '线索管理', roles: ['store_manager', 'store_clerk'] },
  { code: 'page:prospects', module: 'project', name: '商机管理', roles: ['store_manager', 'store_clerk'] },
  { code: 'page:sales', module: 'sales', name: '门店销售', roles: ['store_manager', 'store_clerk'] },
  { code: 'page:promotions', module: 'promotions', name: '促销管理', roles: ['store_manager', 'store_clerk'] },
  { code: 'page:procurement', module: 'procurement', name: '采购管理', roles: ['procurement_specialist'] },
  { code: 'page:procurement-costs', module: 'procurement', name: '成本价管理', roles: ['procurement_specialist'] },
  { code: 'page:procurement-product-attributes', module: 'procurement', name: '采购业务属性', roles: ['procurement_specialist'] },
  { code: 'page:procurement-suppliers', module: 'procurement', name: '供应商主数据', roles: [] },
  { code: 'page:sales-pricing', module: 'sales', name: '销售状态和价格', roles: [] },
  { code: 'page:order-simulator', module: 'order-simulator', name: '项目订单模拟器', roles: ['store_manager', 'store_clerk', 'electrical_engineer', 'structural_engineer'] },
  { code: 'page:commissions', module: 'sales', name: '提成与成交当量', roles: ['store_manager', 'store_clerk'] },
  // 项目工单与售后服务不对公司仓库开放（仓库只关心库存与发料）
  { code: 'page:projects', module: 'projects', name: '项目工单', roles: ['store_manager', 'store_clerk', 'electrical_engineer', 'structural_engineer', 'construction_captain', 'finance'] },
  { code: 'page:aftersales', module: 'aftersales', name: '售后服务', roles: ['store_manager', 'store_clerk', 'electrical_engineer', 'structural_engineer', 'construction_captain', 'finance'] },
  { code: 'page:inventory', module: 'inventory', name: '库存领料', roles: ['store_manager', 'store_clerk', 'warehouse'] },
  { code: 'page:finance', module: 'finance', name: '财务应收', roles: ['store_manager', 'finance'] },
  { code: 'page:targets', module: 'targets', name: '门店目标', roles: ['store_manager', 'store_clerk'] },
  { code: 'page:approvals', module: 'approvals', name: '审批管理', roles: ['store_manager', 'store_clerk'] },
  { code: 'page:master', module: 'master', name: '主数据', roles: [] },
  { code: 'page:pdm', module: 'product', name: '产品主数据', roles: ['store_manager', 'store_clerk'] },
  { code: 'page:pdm-parameters', module: 'product', name: '产品参数', roles: [] },
  { code: 'page:supplier-approvals', module: 'procurement', name: '供货价审批', roles: [] },
  { code: 'page:users', module: 'users', name: '账号管理', roles: [] },
  { code: 'page:roles', module: 'roles', name: '权限管理', roles: [] },
  { code: 'page:supplier', module: 'supplier', name: '供应商产品', roles: ['supplier'] },
  { code: 'page:agent', module: 'agent', name: 'AI 助手', roles: null, exclude: ['supplier'] },
  { code: 'page:notifications', module: 'notifications', name: '消息中心', roles: null, exclude: ['supplier'] },
];

// 页面级角色排除：供应商账号只有自己的产品页
const PAGE_EXCLUDE = new Map(
  PAGE_CATALOG.filter((page) => Array.isArray(page.exclude)).map((page) => [page.code, page.exclude])
);

// 这些接口不做权限拦截，避免管理员误操作导致所有人无法登录/取权限
const ALWAYS_ALLOW = new Set([
  `${API_PREFIX}/auth/me`,
  `${API_PREFIX}/auth/my-permissions`,
  `${API_PREFIX}/auth/logout`,
  `${API_PREFIX}/auth/password`,
]);

let catalogCache = null; // Map<code, {code,type,module,defaultRoles,method,path,regex}>
let cacheAt = 0;

function parseRoles(value) {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function toRegex(path) {
  const source = path
    .split('/')
    .map((part) => (part.startsWith(':') ? '[^/]+' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    .join('/');
  return new RegExp(`^${source}/?$`);
}

async function reload(db) {
  const [rows] = await db.query(
    'SELECT code, type, module, name, method, path, default_roles FROM permissions'
  );
  catalogCache = new Map();
  for (const row of rows) {
    catalogCache.set(row.code, {
      code: row.code,
      type: row.type,
      module: row.module,
      name: row.name,
      method: row.method,
      path: row.path,
      defaultRoles: parseRoles(row.default_roles),
      regex: row.path ? toRegex(row.path) : null,
    });
  }
  cacheAt = Date.now();
}

async function ensureCache(db) {
  if (catalogCache && Date.now() - cacheAt < 30 * 1000) return;
  await reload(db);
}

function findApiEntry(method, path) {
  if (!catalogCache) return null;
  const key = `api:${method} ${path}`;
  if (catalogCache.has(key)) return catalogCache.get(key);
  for (const entry of catalogCache.values()) {
    if (entry.type !== 'api' || entry.method !== method || !entry.regex) continue;
    if (entry.regex.test(path)) return entry;
  }
  return null;
}

/** 实时读取角色覆盖（多 worker 下不使用进程内缓存，保证立即一致）。 */
async function loadRoleOverrides(db, role) {
  const [rows] = await db.query(
    'SELECT permission_code, allowed FROM role_permissions WHERE role = ?', [role]
  );
  return new Map(rows.map((row) => [row.permission_code, Boolean(row.allowed)]));
}

function isAllowed(role, entry, overrides) {
  if (!entry) return true;
  if (role === 'admin') return true;
  if (overrides && overrides.has(entry.code)) return Boolean(overrides.get(entry.code));
  const excluded = PAGE_EXCLUDE.get(entry.code);
  if (excluded && excluded.includes(role)) return false;
  if (entry.defaultRoles === null || entry.defaultRoles === undefined) return true;
  return entry.defaultRoles.includes(role);
}

/** 全局接口门禁：由 app.auth 包装器在认证后调用。 */
async function checkRequest(ctx) {
  const user = ctx.state.user;
  if (!user || user.role === 'admin') return;
  const path = ctx._matchedRoute || ctx.routePath || ctx.path;
  if (ALWAYS_ALLOW.has(path)) return;
  // 供应商账号只能访问供应商自助接口，禁止访问内部业务接口（售价、客户、订单等）
  if (user.role === 'supplier') {
    if (!String(path).startsWith(SUPPLIER_API_PREFIX)) fail('forbidden', 403);
    return;
  }
  await ensureCache(ctx.app.db);
  const entry = findApiEntry(String(ctx.method).toUpperCase(), path);
  if (!entry) return;
  const overrides = await loadRoleOverrides(ctx.app.db, user.role);
  if (!isAllowed(user.role, entry, overrides)) {
    if (String(path).includes('/order-simulator/')) fail('order_simulation_permission_denied', 403);
    fail('forbidden', 403);
  }
}

/** roles() 的回退检查（未经过全局门禁时使用）；无目录记录时返回 null。 */
async function isRoleAllowed(db, role, method, path) {
  await ensureCache(db);
  const entry = findApiEntry(String(method).toUpperCase(), path);
  if (!entry) return null;
  if (role === 'admin') return true;
  return isAllowed(role, entry, await loadRoleOverrides(db, role));
}

async function upsertPermission(db, row) {
  await db.query(
    `INSERT INTO permissions (code, type, module, name, method, path, default_roles, sort)
     VALUES (?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE type = VALUES(type), module = VALUES(module), name = VALUES(name),
       method = VALUES(method), path = VALUES(path), default_roles = VALUES(default_roles), sort = VALUES(sort)`,
    [row.code, row.type, row.module, row.name, row.method || null, row.path || null,
      row.defaultRoles === null ? null : JSON.stringify(row.defaultRoles), row.sort || 0]
  );
}

const MODULE_LABELS = {
  auth: '账号与权限', master: '主数据', pdm: '产品管理', product: '产品管理', supplier: '供应商产品', project: '项目/客户', sales: '销售', promotions: '促销', procurement: '采购管理',
  inventory: '库存', finance: '财务', targets: '门店目标', aftersales: '售后', notification: '消息',
  'order-simulator': '项目订单模拟器',
  agent: 'AI 助手', common: '公共', 'org-chart': '员工信息',
};

/** 启动时同步目录：页面来自 PAGE_CATALOG，接口来自路由表。 */
async function syncCatalog(app) {
  const db = app.db;
  for (let i = 0; i < PAGE_CATALOG.length; i += 1) {
    const page = PAGE_CATALOG[i];
    await upsertPermission(db, {
      code: page.code, type: 'page', module: page.module, name: page.name,
      defaultRoles: page.roles, sort: i,
    });
  }

  const stack = (app.router && app.router.stack) || [];
  const apis = [];
  for (const layer of stack) {
    const path = layer.path;
    if (!path || !path.startsWith(API_PREFIX)) continue;
    const middlewares = layer.stack || [];
    if (!middlewares.some((fn) => fn && fn.__isAuth)) continue;
    const tagged = middlewares.find((fn) => fn && fn.__defaultRoles);
    const defaultRoles = tagged ? tagged.__defaultRoles : null;
    const module = path.split('/')[4] || 'common';
    const methods = (layer.methods || []).filter((method) => method !== 'HEAD');
    for (const method of methods) {
      apis.push({
        code: `api:${method} ${path}`, type: 'api', module,
        name: `${MODULE_LABELS[module] || module} ${method} ${path}`,
        method, path, defaultRoles,
      });
    }
  }
  for (const api of apis) await upsertPermission(db, api);
  await reload(db);
  const logger = app.logger || console;
  logger.info(`[permissions] catalog synced: pages=${PAGE_CATALOG.length}, apis=${apis.length}`);
  return { pages: PAGE_CATALOG.length, apis: apis.length };
}

async function listMatrix(db) {
  await reload(db);
  const roles = roleValues();
  const entries = [...catalogCache.values()];
  const pages = entries.filter((entry) => entry.type === 'page')
    .sort((a, b) => PAGE_CATALOG.findIndex((p) => p.code === a.code) - PAGE_CATALOG.findIndex((p) => p.code === b.code))
    .map((entry) => ({ code: entry.code, module: entry.module, name: entry.name, default_roles: entry.defaultRoles }));
  const apis = entries.filter((entry) => entry.type === 'api')
    .sort((a, b) => (a.module + a.path + a.method).localeCompare(b.module + b.path + b.method))
    .map((entry) => ({
      code: entry.code, module: entry.module, name: entry.name,
      method: entry.method, path: entry.path, default_roles: entry.defaultRoles,
    }));
  const matrix = {};
  const [overrideRows] = await db.query('SELECT role, permission_code, allowed FROM role_permissions');
  const overrides = new Map();
  for (const row of overrideRows) {
    if (!overrides.has(row.role)) overrides.set(row.role, new Map());
    overrides.get(row.role).set(row.permission_code, Boolean(row.allowed));
  }
  for (const role of roles) {
    matrix[role] = {};
    const roleOverrides = overrides.get(role);
    for (const entry of entries) {
      matrix[role][entry.code] = {
        allowed: isAllowed(role, entry, roleOverrides),
        overridden: Boolean(roleOverrides && roleOverrides.has(entry.code)),
      };
    }
  }
  return { roles, pages, apis, matrix };
}

async function saveMatrix(db, payload, actor) {
  const role = String(payload.role || '');
  if (!roleValues().includes(role)) badRequest('invalid_role');
  if (role === 'admin') badRequest('cannot_modify_admin');

  const result = await withTransaction(db, async (conn) => {
    if (payload.reset) {
      await conn.query('DELETE FROM role_permissions WHERE role = ?', [role]);
      await record(conn, {
        module: 'system', entity: 'role_permission', entityId: 0, action: 'reset',
        actor: { id: actor.id, name: actor.name }, after: { role },
      });
      return { ok: true, role, reset: true };
    }
    const updates = Array.isArray(payload.updates) ? payload.updates : [];
    if (!updates.length) badRequest('permission_updates_required');
    const codes = [...new Set(updates.map((item) => String(item.code || '')))];
    const [exists] = await conn.query(
      `SELECT code FROM permissions WHERE code IN (${codes.map(() => '?').join(',')})`, codes
    );
    const valid = new Set(exists.map((row) => row.code));
    for (const item of updates) {
      const code = String(item.code || '');
      if (!valid.has(code)) badRequest('unknown_permission');
      const salesPricingAdminOnly = code === 'page:sales-pricing'
        || (code.startsWith('api:') && (
          code.includes('/sales/product-pricing') || code.includes('/sales/pricing/quote')
        ));
      if (item.allowed && salesPricingAdminOnly) badRequest('sales_pricing_admin_only');
      await conn.query(
        `INSERT INTO role_permissions (role, permission_code, allowed, updated_by)
         VALUES (?,?,?,?)
         ON DUPLICATE KEY UPDATE allowed = VALUES(allowed), updated_by = VALUES(updated_by)`,
        [role, item.code, item.allowed ? 1 : 0, actor.id]
      );
    }
    await record(conn, {
      module: 'system', entity: 'role_permission', entityId: 0, action: 'update',
      actor: { id: actor.id, name: actor.name },
      after: { role, updates: updates.map((item) => ({ code: item.code, allowed: Boolean(item.allowed) })) },
    });
    return { ok: true, role, count: updates.length };
  });
  await reload(db); // 保存后立即生效，避免 30s 缓存延迟
  return result;
}

async function pageCodesFor(db, role) {
  await ensureCache(db);
  if (role === 'admin') return PAGE_CATALOG.map((page) => page.code);
  // 供应商账号固定只有供应商产品页，忽略权限覆盖，避免误开放内部页面
  if (role === 'supplier') {
    return PAGE_CATALOG
      .filter((page) => Array.isArray(page.roles) && page.roles.includes('supplier'))
      .map((page) => page.code);
  }
  const overrides = await loadRoleOverrides(db, role);
  return PAGE_CATALOG
    // 目录尚未同步（如新增页面后未重启）时按代码内默认值判断，避免新页面被误放出
    .filter((page) => isAllowed(
      role,
      catalogCache.get(page.code) || { code: page.code, defaultRoles: page.roles ?? null },
      overrides
    ))
    .map((page) => page.code);
}

module.exports = {
  PAGE_CATALOG,
  syncCatalog,
  checkRequest,
  isRoleAllowed,
  listMatrix,
  saveMatrix,
  pageCodesFor,
  reload,
};
