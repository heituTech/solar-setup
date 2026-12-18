'use strict';

const { isAdmin } = require('../../src/common/scope');

// 成本类字段：进价、成本、毛利只对系统管理员返回，售价保持不变
// 唯一例外：供应商在供应商门户维护自有产品售价，仅该门户接口保留成本字段
const COST_KEY = /cost|margin/i;
const SUPPLIER_PORTAL = /^\/pv\/api\/erp\/supplier\//;

function isPlainObject(value) {
  return value !== null && typeof value === 'object'
    && Object.getPrototypeOf(value) === Object.prototype;
}

function scrub(value) {
  if (Array.isArray(value)) return value.map(scrub);
  if (!isPlainObject(value)) return value;
  const clone = {};
  for (const [key, child] of Object.entries(value)) {
    if (COST_KEY.test(key)) continue;
    clone[key] = scrub(child);
  }
  return clone;
}

/**
 * 统一成本可见性守卫：响应回到客户端前剥离成本字段，避免各接口遗漏。
 * 依赖路由鉴权写入的 ctx.state.user；未登录接口（登录、注册）不受影响。
 */
module.exports = () => async function costVisibility(ctx, next) {
  await next();
  const user = ctx.state && ctx.state.user;
  if (!user || isAdmin(user)) return;
  // 供应商仅在自有门户内可见成本，产品主数据等其他接口照常剥离
  if (user.role === 'supplier' && SUPPLIER_PORTAL.test(ctx.path)) return;
  const body = ctx.body;
  if (!body || typeof body !== 'object' || Buffer.isBuffer(body)) return;
  ctx.body = scrub(body);
};
