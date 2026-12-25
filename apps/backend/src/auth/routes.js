'use strict';

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { roles, signToken } = require('../common/auth');
const { badRequest, unauthorized, actorOf } = require('../common/http');
const permissions = require('../common/permissions');
const service = require('./service');

// 可选验证码：进程内保存，5 分钟有效；关闭时登录不校验。
const captchas = new Map();

function issueCaptcha(ctx) {
  const a = crypto.randomInt(1, 10);
  const b = crypto.randomInt(1, 10);
  const id = crypto.randomUUID();
  captchas.set(id, { answer: a + b, expiresAt: Date.now() + 5 * 60 * 1000 });
  for (const [key, value] of captchas) if (value.expiresAt <= Date.now()) captchas.delete(key);
  ctx.body = { captcha_id: id, question: `${a} + ${b} = ?`, enabled: ctx.app.config.erp.captchaEnabled };
}

function checkCaptcha(ctx, id, code) {
  if (!ctx.app.config.erp.captchaEnabled) return;
  const item = captchas.get(id);
  if (!item || item.expiresAt <= Date.now()) badRequest('captcha_expired');
  if (Number(code) !== item.answer) badRequest('captcha_invalid');
  captchas.delete(id);
}

async function sessionUser(db, user) {
  const pages = await permissions.pageCodesFor(db, user.role);
  // 该角色经权限页「单独授权」(role_permissions.allowed=1) 的接口权限码。
  // 页面码走 permissions；API 级覆盖授权通过 api_permissions 下发，供前端按钮级判定（如线索/商机移交）。
  let apiPermissions = [];
  try {
    const [apiRows] = await db.query(
      `SELECT permission_code FROM role_permissions
       WHERE role = ? AND allowed = 1 AND permission_code LIKE 'api:%'`,
      [user.role]
    );
    apiPermissions = apiRows.map((row) => row.permission_code);
  } catch (_) { /* 权限表未迁移时按空集合处理，默认角色（admin/店长）不受影响 */ }
  const session = { ...service.publicUser(user), permissions: pages, api_permissions: apiPermissions };
  // 跨门店角色（工程师/队长）补充其负责的门店 ID 列表，供看板门店选择器使用
  if (['electrical_engineer', 'structural_engineer', 'construction_captain'].includes(user.role)) {
    const ids = new Set();
    if (user.store_id) ids.add(Number(user.store_id));
    try {
      const [rows] = await db.query('SELECT store_id FROM user_stores WHERE user_id = ?', [Number(user.id)]);
      rows.forEach((r) => ids.add(Number(r.store_id)));
    } catch (_) { /* user_stores 缺失时退回 users.store_id */ }
    session.store_ids = [...ids];
  }
  return session;
}

async function login(ctx) {
  const body = ctx.request.body || {};
  const account = String(body.account || body.username || '').trim();
  const password = String(body.password || '');
  if (!account || !password) badRequest('credentials_required');
  checkCaptcha(ctx, body.captcha_id, body.captcha_code);

  const user = await service.findByAccount(ctx.app.db, account);
  if (!user || user.status !== 'active' || !bcrypt.compareSync(password, user.password_hash)) {
    unauthorized('invalid_credentials');
  }
  await ctx.app.db.query('UPDATE users SET last_login_at = NOW() WHERE id = ?', [user.id]);
  ctx.body = { token: signToken(user, ctx.app), user: await sessionUser(ctx.app.db, user) };
}

async function requestLoginCode(ctx) {
  const { account } = ctx.request.body || {};
  ctx.body = await service.requestLoginCode(ctx.app.db, account);
}

async function loginByCode(ctx) {
  const { account, code } = ctx.request.body || {};
  const user = await service.verifyLoginCode(ctx.app.db, account, code);
  ctx.body = { token: signToken(user, ctx.app), user: await sessionUser(ctx.app.db, user) };
}

async function me(ctx) {
  ctx.body = { user: await sessionUser(ctx.app.db, ctx.state.user) };
}

async function listPermissions(ctx) {
  ctx.body = await permissions.listMatrix(ctx.app.db);
}

async function savePermissions(ctx) {
  ctx.body = await permissions.saveMatrix(ctx.app.db, ctx.request.body || {}, ctx.state.user);
}

async function myPermissions(ctx) {
  ctx.body = { pages: await permissions.pageCodesFor(ctx.app.db, ctx.state.user.role) };
}

async function logout(ctx) {
  ctx.body = { ok: true };
}

async function listUsers(ctx) {
  ctx.body = await service.list(ctx.app.db, ctx.query);
}

async function createUser(ctx) {
  ctx.body = await service.create(ctx.app.db, ctx.request.body || {}, actorOf(ctx));
  ctx.status = 201;
}

async function updateUser(ctx) {
  ctx.body = await service.update(ctx.app.db, ctx.params.id, ctx.request.body || {}, actorOf(ctx));
}

async function disableUser(ctx) {
  if (Number(ctx.params.id) === Number(ctx.state.user.id)) badRequest('cannot_disable_self');
  ctx.body = await service.disable(ctx.app.db, ctx.params.id, actorOf(ctx), ctx.request.body || {});
}

async function requestDeleteCode(ctx) {
  ctx.body = await service.requestDeleteCode(ctx.app.db, ctx.params.id, actorOf(ctx));
}

async function changePassword(ctx) {
  ctx.body = await service.changePassword(ctx.app.db, ctx.state.user.id, ctx.request.body || {}, actorOf(ctx));
}

async function hardDeleteUser(ctx) {
  const { code } = ctx.request.body || {};
  ctx.body = await service.hardDelete(ctx.app.db, ctx.params.id, code, actorOf(ctx));
}

async function requestRegisterCode(ctx) {
  const { email } = ctx.request.body || {};
  ctx.body = await service.requestRegisterCode(ctx.app.db, email);
}

async function register(ctx) {
  ctx.body = await service.register(ctx.app.db, ctx.request.body || {});
  ctx.status = 201;
}

function mount(router, app) {
  router.get('/pv/api/erp/auth/captcha', issueCaptcha);
  router.post('/pv/api/erp/auth/login', login);
  router.post('/pv/api/erp/auth/login-code', requestLoginCode);
  router.post('/pv/api/erp/auth/login-code/verify', loginByCode);
  router.post('/pv/api/erp/auth/register-code', requestRegisterCode);
  router.post('/pv/api/erp/auth/register', register);
  router.get('/pv/api/erp/auth/me', app.auth, me);
  router.get('/pv/api/erp/auth/my-permissions', app.auth, myPermissions);
  router.post('/pv/api/erp/auth/logout', app.auth, logout);
  router.post('/pv/api/erp/auth/password', app.auth, changePassword);
  router.get('/pv/api/erp/auth/permissions', app.auth, roles('admin'), listPermissions);
  router.put('/pv/api/erp/auth/permissions', app.auth, roles('admin'), savePermissions);

  router.get('/pv/api/erp/auth/users', app.auth, roles('admin'), listUsers);
  router.post('/pv/api/erp/auth/users', app.auth, roles('admin'), createUser);
  router.patch('/pv/api/erp/auth/users/:id', app.auth, roles('admin'), updateUser);
  router.delete('/pv/api/erp/auth/users/:id', app.auth, roles('admin'), disableUser);
  router.post('/pv/api/erp/auth/users/:id/delete-code', app.auth, roles('admin'), requestDeleteCode);
  router.delete('/pv/api/erp/auth/users/:id/hard', app.auth, roles('admin'), hardDeleteUser);

  router.get('/pv/api/erp/auth/roles', app.auth, (ctx) => {
    ctx.body = { items: service.ROLES };
  });
}

module.exports = { mount };
