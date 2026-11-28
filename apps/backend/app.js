'use strict';

const fs = require('fs/promises');
const { createDatabase, createAuthMiddleware } = require('@solar/service-kit');
const { loadUser } = require('./src/common/auth');

module.exports = (app) => {
  const config = app.config;
  app.db = createDatabase({ connectionLimit: Number(process.env.DB_CONNECTION_LIMIT || 10) });

  // 鉴权中间件：复用 service-kit 的 createAuthMiddleware，
  // loadUser 从 ERP 自己的 users 表查（不走 identity introspect，ERP 是独立业务域）。
  const publicKey = config.jwt && config.jwt.publicKey || undefined;
  if (publicKey) {
    app.auth = createAuthMiddleware({
      serviceName: config.serviceName,
      internalSecret: config.internal.secret,
      publicKey,
      loadUser: async (payload) => loadUser(app.db, payload.sub),
    });
  } else {
    // 开发 fallback：无密钥时用自写 auth（HS256 回源查 DB）
    const { auth: devAuth } = require('./src/common/auth');
    app.auth = devAuth;
  }

  app.beforeStart(async () => {
    await app.db.query('SELECT 1');
    await fs.mkdir(config.erp.uploadDir, { recursive: true });
  });
};
