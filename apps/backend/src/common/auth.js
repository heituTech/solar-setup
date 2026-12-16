'use strict';

const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { verifyAccessToken, keyFromEnv } = require('@solar/service-kit');
const { unauthorized } = require('./http');

const USER_COLUMNS = 'id, username, name, role, store_id, supplier_id, phone, email, status, last_login_at, created_at';

function keyFromConfig(app, field) {
  if (app && app.config && app.config.jwt && app.config.jwt[field]) return app.config.jwt[field];
  return keyFromEnv('JWT_' + field.toUpperCase());
}

function signToken(user, app) {
  const privateKey = keyFromConfig(app, 'privateKey');
  if (privateKey) {
    return jwt.sign(
      { role: user.role, store_id: user.store_id || null, name: user.name },
      privateKey,
      {
        algorithm: 'RS256',
        subject: String(user.id),
        expiresIn: (app && app.config.jwt && app.config.jwt.expiresIn) || process.env.JWT_EXPIRES_IN || '12h',
        issuer: 'solar-identity',
        audience: 'solar-services',
        jwtid: crypto.randomUUID(),
      }
    );
  }
  // 开发环境 fallback：HS256（共享密钥）
  return jwt.sign(
    { role: user.role, store_id: user.store_id || null, name: user.name },
    process.env.ERP_JWT_SECRET || 'erp-local-dev-secret-change-me',
    { subject: String(user.id), expiresIn: process.env.ERP_JWT_EXPIRES_IN || '12h' }
  );
}

function verifyToken(token, app) {
  const publicKey = keyFromConfig(app, 'publicKey');
  if (publicKey) {
    return verifyAccessToken(token, publicKey);
  }
  // fallback：HS256
  return jwt.verify(token, process.env.ERP_JWT_SECRET || 'erp-local-dev-secret-change-me', {
    algorithms: ['HS256'],
  });
}

async function loadUser(db, id) {
  const [rows] = await db.query(`SELECT ${USER_COLUMNS} FROM users WHERE id = ? LIMIT 1`, [id]);
  return rows[0] || null;
}

/**
 * 登录态中间件：每次请求回源校验账号状态，避免禁用账号继续访问。
 * 支持 RS256（生产）和 HS256（开发 fallback）两种算法。
 */
async function auth(ctx, next) {
  const header = ctx.get('authorization') || '';
  if (!header.startsWith('Bearer ')) unauthorized('unauthorized');
  let payload;
  try {
    payload = verifyToken(header.slice(7).trim(), ctx.app);
  } catch {
    unauthorized('unauthorized');
  }
  const user = await loadUser(ctx.app.db, payload.sub);
  if (!user || user.status !== 'active') unauthorized('unauthorized');
  ctx.state.user = user;
  await next();
}

/**
 * 角色守卫：支持数据库权限覆盖。
 * - admin 恒通过；
 * - 有权限目录记录时，以 role_permissions 覆盖或 default_roles 决定；
 * - 目录尚未同步（无记录）时回退到代码中的角色列表。
 */
function roles(...allowed) {
  const list = allowed.flat();
  const guard = async (ctx, next) => {
    const user = ctx.state.user;
    if (!user) unauthorized('unauthorized');
    if (user.role !== 'admin') {
      const permissions = require('./permissions');
      const path = ctx._matchedRoute || ctx.routePath || ctx.path;
      const decision = await permissions.isRoleAllowed(ctx.app.db, user.role, ctx.method, path);
      const granted = decision === null ? list.includes(user.role) : decision;
      if (!granted) {
        const error = new Error('forbidden');
        error.status = 403;
        throw error;
      }
    }
    await next();
  };
  guard.__defaultRoles = list;
  return guard;
}

module.exports = { signToken, verifyToken, loadUser, auth, roles, USER_COLUMNS };
