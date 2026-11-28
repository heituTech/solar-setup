'use strict';

const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { verifyAccessToken, keyFromEnv } = require('@solar/service-kit');
const { unauthorized } = require('./http');

const USER_COLUMNS = 'id, username, name, role, store_id, phone, email, status, last_login_at, created_at';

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
 * 角色守卫：admin 恒通过（管理员拥有全部业务权限）。
 * 与 service-kit 的 requireRoles 等价，但多了 admin 全权限绕过逻辑。
 */
function roles(...allowed) {
  const list = allowed.flat();
  return async (ctx, next) => {
    const user = ctx.state.user;
    if (!user) unauthorized('unauthorized');
    if (user.role !== 'admin' && !list.includes(user.role)) {
      const error = new Error('forbidden');
      error.status = 403;
      throw error;
    }
    await next();
  };
}

module.exports = { signToken, verifyToken, loadUser, auth, roles, USER_COLUMNS };
