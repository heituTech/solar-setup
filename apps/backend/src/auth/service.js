'use strict';

const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const {
  badRequest, conflict, fail, notFound, str, pageParams, paged, sortClause,
} = require('../common/http');
const { sendMail } = require('../common/mailer');
const { normalizePhone, phoneMatchCondition, phoneKeywordCondition } = require('../common/phone');

// 角色分层：门店角色只看本店；公司职能角色（财务、仓库）跨门店；工程角色按指派项目；
// 供应商角色绑定单个供应商，仅可维护自己供应产品的成本价
const ROLES = [
  'admin', 'store_manager', 'store_clerk', 'finance', 'warehouse',
  'electrical_engineer', 'structural_engineer', 'construction_captain', 'supplier', 'procurement_specialist',
];
const STORE_ROLES = ['store_manager', 'store_clerk'];
// 供应商角色：必须绑定一个供应商
const SUPPLIER_ROLE = 'supplier';
// 公司职能角色：不属于任何单店，可处理全部门店业务
const COMPANY_ROLES = ['finance', 'warehouse', 'procurement_specialist'];
// 跨门店资源池角色：工程师与施工队长均可关联多个服务门店
const ENGINEER_ROLES = ['electrical_engineer', 'structural_engineer', 'construction_captain'];
// 自助注册账号的占位角色：待管理员分配真实角色后方可启用
const PENDING_ROLE = 'applicant';

function publicUser(row) {
  if (!row) return null;
  const { password_hash, ...rest } = row;
  return rest;
}

function assertRole(role) {
  if (!ROLES.includes(role)) badRequest('invalid_role');
}

const isEngineerRole = (role) => ENGINEER_ROLES.includes(role);

/** 工程师服务门店：去重并校验门店有效，至少选择一个。 */
async function normalizeEngineerStores(db, input) {
  const ids = Array.isArray(input) ? [...new Set(input.map(Number).filter(Boolean))] : [];
  if (!ids.length) badRequest('engineer_stores_required');
  const [stores] = await db.query(
    `SELECT id FROM stores WHERE status = 'active' AND id IN (${ids.map(() => '?').join(',')})`, ids
  );
  if (stores.length !== ids.length) badRequest('store_not_found');
  return ids;
}

/** 供应商角色必须绑定一个有效供应商 */
async function normalizeSupplier(db, value) {
  const supplierId = Number(value);
  if (!supplierId) badRequest('supplier_required');
  const [rows] = await db.query(
    "SELECT id FROM suppliers WHERE id = ? AND status = 'active' LIMIT 1", [supplierId]
  );
  if (!rows.length) badRequest('supplier_not_found');
  return supplierId;
}

async function attachStoreScopes(db, items) {
  if (!items.length) return items;
  const ids = items.map((item) => item.id);
  const [rows] = await db.query(
    `SELECT user_id, store_id FROM user_stores WHERE user_id IN (${ids.map(() => '?').join(',')})`, ids
  );
  const map = new Map();
  for (const row of rows) {
    if (!map.has(row.user_id)) map.set(row.user_id, []);
    map.get(row.user_id).push(Number(row.store_id));
  }
  return items.map((item) => ({ ...item, store_ids: map.get(item.id) || [] }));
}

async function findByUsername(db, username) {
  const [rows] = await db.query('SELECT * FROM users WHERE username = ? LIMIT 1', [username]);
  return rows[0] || null;
}

async function findByAccount(db, account) {
  const key = String(account || '').trim();
  if (!key) return null;
  const [rows] = await db.query(
    'SELECT * FROM users WHERE username = ? OR phone = ? OR email = ? ORDER BY id LIMIT 1',
    [key, key, key]
  );
  if (rows[0]) return rows[0];
  // 手机号兼容本地 0 开头与国际 +855 写法
  const phoneCond = phoneMatchCondition('phone', key);
  if (phoneCond) {
    const [phoneRows] = await db.query(
      `SELECT * FROM users WHERE ${phoneCond.sql} ORDER BY id LIMIT 1`, phoneCond.params
    );
    if (phoneRows[0]) return phoneRows[0];
  }
  return null;
}

async function assertPhoneAvailable(db, phone, excludeId = null) {
  if (!phone) return;
  const cond = phoneMatchCondition('phone', phone);
  if (!cond) return;
  const where = [cond.sql];
  const params = [...cond.params];
  if (excludeId) { where.push('id <> ?'); params.push(Number(excludeId)); }
  const [rows] = await db.query(
    `SELECT id FROM users WHERE ${where.join(' AND ')} LIMIT 1`, params
  );
  if (rows.length) conflict('phone_exists');
}

async function list(db, query = {}) {
  const { page, pageSize, offset } = pageParams(query);
  const where = [];
  const params = [];
  // 账号管理列表默认隐藏供应商账号；仅当显式 include_supplier=1 时才返回
  const includeSupplier = query.include_supplier === true || query.include_supplier === '1';
  if (!includeSupplier) where.push("role <> 'supplier'");
  if (query.role) { where.push('role = ?'); params.push(query.role); }
  // 门店筛选：包含所属门店账号与多门店服务范围的工程角色
  if (query.store_id) {
    const storeId = Number(query.store_id);
    if (storeId) {
      where.push('(store_id = ? OR id IN (SELECT user_id FROM user_stores WHERE store_id = ?))');
      params.push(storeId, storeId);
    }
  }
  if (query.supplier_id) { where.push('supplier_id = ?'); params.push(Number(query.supplier_id)); }
  if (query.status) { where.push('status = ?'); params.push(query.status); }
  if (query.keyword) {
    const like = `%${query.keyword}%`;
    const phoneCond = phoneKeywordCondition('phone', query.keyword);
    if (phoneCond) {
      where.push(`(username LIKE ? OR name LIKE ? OR phone LIKE ? OR ${phoneCond.sql})`);
      params.push(like, like, like, ...phoneCond.params);
    } else {
      where.push('(username LIKE ? OR name LIKE ? OR phone LIKE ?)');
      params.push(like, like, like);
    }
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const order = sortClause(query, {
    id: 'id',
    username: 'username',
    name: 'name',
    role: 'role',
    store_id: 'store_id',
    phone: 'phone',
    email: 'email',
    status: 'status',
    last_login_at: 'last_login_at',
    created_at: 'created_at',
  }, 'id DESC');
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM users ${clause}`, params);
  const [items] = await db.query(
    `SELECT id, username, name, role, store_id, supplier_id, phone, email, status, last_login_at, created_at
     FROM users ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(await attachStoreScopes(db, items), total, page, pageSize);
}

async function create(db, payload, actor) {
  const username = str(payload.username, { required: true, max: 60, field: 'username' });
  if (!/^[a-zA-Z0-9_.-]{3,60}$/.test(username)) badRequest('invalid_username');
  const name = str(payload.name, { required: true, max: 80, field: 'name' });
  const role = str(payload.role, { required: true, max: 40, field: 'role' });
  assertRole(role);
  const password = String(payload.password || '');
  if (password.length < 6) badRequest('password_too_short');

  let storeId = payload.store_id ? Number(payload.store_id) : null;
  if (STORE_ROLES.includes(role)) {
    if (!storeId) badRequest('store_required');
    const [stores] = await db.query('SELECT id FROM stores WHERE id = ? AND status = ? LIMIT 1', [storeId, 'active']);
    if (!stores.length) badRequest('store_not_found');
  } else {
    storeId = null;
  }
  const engineerStores = isEngineerRole(role)
    ? await normalizeEngineerStores(db, payload.store_ids)
    : [];
  const supplierId = role === SUPPLIER_ROLE
    ? await normalizeSupplier(db, payload.supplier_id)
    : null;

  const [exists] = await db.query('SELECT id FROM users WHERE username = ? LIMIT 1', [username]);
  if (exists.length) conflict('username_exists');
  const phone = normalizePhone(payload.phone);
  await assertPhoneAvailable(db, phone);

  const [inserted] = await db.query(
    `INSERT INTO users (username, password_hash, name, role, store_id, supplier_id, phone, email, status)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [username, bcrypt.hashSync(password, 10), name, role, storeId, supplierId,
      phone, str(payload.email, { max: 120 }), 'active']
  );
  for (const scopeId of engineerStores) {
    await db.query('INSERT IGNORE INTO user_stores (user_id, store_id) VALUES (?,?)', [inserted.insertId, scopeId]);
  }
  const [rows] = await db.query('SELECT * FROM users WHERE id = ?', [inserted.insertId]);
  const user = publicUser(rows[0]);
  user.store_ids = engineerStores;
  const { record } = require('../common/audit');
  await record(db, { module: 'auth', entity: 'user', entityId: user.id, action: 'create', actor, after: user });
  return user;
}

async function update(db, id, payload, actor) {
  const [rows] = await db.query('SELECT * FROM users WHERE id = ? LIMIT 1', [id]);
  if (!rows.length) notFound('user_not_found');
  const before = publicUser(rows[0]);
  const nextRole = payload.role !== undefined ? String(payload.role) : before.role;
  let engineerStores = null;
  if (isEngineerRole(nextRole)) {
    if (payload.store_ids !== undefined) {
      engineerStores = await normalizeEngineerStores(db, payload.store_ids);
    } else if (!isEngineerRole(before.role)) {
      badRequest('engineer_stores_required');
    }
  }

  const sets = [];
  const params = [];
  if (payload.username !== undefined) {
    const username = str(payload.username, { required: true, max: 60, field: 'username' });
    if (!/^[a-zA-Z0-9_.-]{3,60}$/.test(username)) badRequest('invalid_username');
    if (String(before.username).toLowerCase() === 'admin' && username !== before.username) {
      badRequest('cannot_modify_protected_account');
    }
    const [exists] = await db.query(
      'SELECT id FROM users WHERE username = ? AND id <> ? LIMIT 1', [username, id]
    );
    if (exists.length) conflict('username_exists');
    sets.push('username = ?'); params.push(username);
  }
  if (payload.name !== undefined) {
    const name = str(payload.name, { required: true, max: 80, field: 'name' });
    sets.push('name = ?'); params.push(name);
  }
  if (payload.role !== undefined) {
    const role = str(payload.role, { required: true, max: 40, field: 'role' });
    assertRole(role);
    sets.push('role = ?'); params.push(role);
  }
  if (payload.store_id !== undefined || payload.role !== undefined) {
    const role = payload.role ? String(payload.role) : before.role;
    let storeId = payload.store_id !== undefined ? Number(payload.store_id) || null : before.store_id;
    if (STORE_ROLES.includes(role)) {
      if (!storeId) badRequest('store_required');
      const [stores] = await db.query('SELECT id FROM stores WHERE id = ? AND status = ? LIMIT 1', [storeId, 'active']);
      if (!stores.length) badRequest('store_not_found');
    } else {
      storeId = null;
    }
    sets.push('store_id = ?'); params.push(storeId);
  }
  // 供应商角色必须绑定一个供应商；切换为其他角色时自动解绑
  if (payload.supplier_id !== undefined || payload.role !== undefined) {
    const role = payload.role ? String(payload.role) : before.role;
    const supplierId = role === SUPPLIER_ROLE
      ? await normalizeSupplier(
        db,
        payload.supplier_id !== undefined ? payload.supplier_id : before.supplier_id
      )
      : null;
    sets.push('supplier_id = ?'); params.push(supplierId);
  }
  if (payload.phone !== undefined) {
    const phone = normalizePhone(payload.phone);
    await assertPhoneAvailable(db, phone, id);
    sets.push('phone = ?');
    params.push(phone);
  }
  if (payload.email !== undefined) { sets.push('email = ?'); params.push(str(payload.email, { max: 120 })); }
  if (payload.status !== undefined) {
    const status = ['active', 'disabled'].includes(payload.status) ? payload.status : 'active';
    const finalRole = payload.role !== undefined ? String(payload.role) : before.role;
    if (status === 'active' && finalRole === PENDING_ROLE) badRequest('role_required');
    sets.push('status = ?'); params.push(status);
  }
  if (payload.password) {
    if (String(payload.password).length < 6) badRequest('password_too_short');
    sets.push('password_hash = ?'); params.push(bcrypt.hashSync(String(payload.password), 10));
  }
  if (!sets.length && engineerStores === null) badRequest('nothing_to_update');
  if (sets.length) {
    params.push(id);
    await db.query(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, params);
  }
  if (isEngineerRole(nextRole) && engineerStores !== null) {
    await db.query('DELETE FROM user_stores WHERE user_id = ?', [id]);
    for (const scopeId of engineerStores) {
      await db.query('INSERT IGNORE INTO user_stores (user_id, store_id) VALUES (?,?)', [id, scopeId]);
    }
  } else if (!isEngineerRole(nextRole) && isEngineerRole(before.role)) {
    await db.query('DELETE FROM user_stores WHERE user_id = ?', [id]);
  }

  const [afterRows] = await db.query('SELECT * FROM users WHERE id = ?', [id]);
  const after = publicUser(afterRows[0]);
  if (isEngineerRole(nextRole)) {
    const [scopes] = await db.query('SELECT store_id FROM user_stores WHERE user_id = ?', [id]);
    after.store_ids = scopes.map((row) => Number(row.store_id));
  }
  const { record } = require('../common/audit');
  await record(db, { module: 'auth', entity: 'user', entityId: id, action: 'update', actor, before, after });
  return after;
}

async function disable(db, id, actor, payload = {}) {
  const [rows] = await db.query('SELECT * FROM users WHERE id = ? LIMIT 1', [id]);
  if (!rows.length) notFound('user_not_found');
  const target = rows[0];
  // 销售离职/停用前必须先完成线索、商机、客户的离职移交，避免数据无主
  if (STORE_ROLES.includes(target.role) && !payload.force) {
    const [[leadRow]] = await db.query(
      "SELECT COUNT(*) AS total FROM leads WHERE owner_user_id = ? AND status NOT IN ('lost_lead','disqualified')", [id]
    );
    const [[prospectRow]] = await db.query(
      "SELECT COUNT(*) AS total FROM prospects WHERE owner_user_id = ? AND status NOT IN ('won','lost')", [id]
    );
    const [[customerRow]] = await db.query(
      'SELECT COUNT(*) AS total FROM customers WHERE owner_user_id = ?', [id]
    );
    const pending = {
      leads: Number(leadRow.total) || 0,
      prospects: Number(prospectRow.total) || 0,
      customers: Number(customerRow.total) || 0,
    };
    if (pending.leads + pending.prospects + pending.customers > 0) {
      fail('user_handover_required', 409, pending);
    }
  }
  await db.query("UPDATE users SET status = 'disabled' WHERE id = ?", [id]);
  const { record } = require('../common/audit');
  await record(db, {
    module: 'auth', entity: 'user', entityId: id, action: 'disable', actor,
    before: publicUser(rows[0]), after: { status: 'disabled' },
  });
  return { id: Number(id), status: 'disabled' };
}

async function changePassword(db, userId, payload, actor) {
  const oldPassword = String(payload.old_password || '');
  const newPassword = String(payload.new_password || '');
  if (!oldPassword || !newPassword) badRequest('password_required');

  const [rows] = await db.query('SELECT * FROM users WHERE id = ? LIMIT 1', [userId]);
  const user = rows[0];
  if (!user) notFound('user_not_found');
  if (!bcrypt.compareSync(oldPassword, user.password_hash)) badRequest('old_password_invalid');
  if (newPassword.length < 6) badRequest('password_too_short');
  if (newPassword === oldPassword) badRequest('password_unchanged');

  await db.query('UPDATE users SET password_hash = ? WHERE id = ?', [bcrypt.hashSync(newPassword, 10), userId]);
  const { record } = require('../common/audit');
  await record(db, {
    module: 'auth', entity: 'user', entityId: userId, action: 'change_password', actor,
    after: { changed: true },
  });
  return { ok: true };
}

// ---------------------------------------------------------------------------
// 邮箱验证码登录
// ---------------------------------------------------------------------------
const LOGIN_CODE_TTL_MS = 10 * 60 * 1000;
const LOGIN_CODE_COOLDOWN_MS = 60 * 1000;
const LOGIN_CODE_MAX_ATTEMPTS = 5;

async function requestLoginCode(db, account) {
  const key = String(account || '').trim();
  if (!key) badRequest('account_required');
  // 账号不存在或未绑定邮箱时同样返回成功，避免账号枚举
  const user = await findByAccount(db, key);
  if (!user || user.status !== 'active' || !user.email) return { sent: true };

  const [[last]] = await db.query(
    'SELECT created_at FROM login_codes WHERE user_id = ? ORDER BY id DESC LIMIT 1', [user.id]
  );
  if (last && Date.now() - new Date(last.created_at).getTime() < LOGIN_CODE_COOLDOWN_MS) {
    fail('code_too_frequent', 429);
  }
  await db.query('UPDATE login_codes SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL', [user.id]);
  const code = String(crypto.randomInt(100000, 1000000));
  await db.query(
    'INSERT INTO login_codes (user_id, code_hash, expires_at) VALUES (?,?,?)',
    [user.id, bcrypt.hashSync(code, 8), new Date(Date.now() + LOGIN_CODE_TTL_MS)]
  );
  await sendMail({
    to: user.email,
    subject: '【Solar ERP】登录验证码',
    text: `您的登录验证码：${code}，10 分钟内有效。如非本人操作请忽略本邮件。`,
  });
  const dev = String(process.env.MAIL_DEV_MODE || '').toLowerCase() === 'true';
  return {
    sent: true,
    email: maskEmail(user.email),
    expires_in: Math.floor(LOGIN_CODE_TTL_MS / 1000),
    ...(dev ? { dev_code: code } : {}),
  };
}

async function verifyLoginCode(db, account, code) {
  const key = String(account || '').trim();
  const input = String(code || '').trim();
  if (!key) badRequest('account_required');
  if (!/^\d{6}$/.test(input)) badRequest('code_required');

  const user = await findByAccount(db, key);
  if (!user || user.status !== 'active') badRequest('code_invalid');

  const [rows] = await db.query(
    'SELECT * FROM login_codes WHERE user_id = ? AND used_at IS NULL ORDER BY id DESC LIMIT 1', [user.id]
  );
  const item = rows[0];
  if (!item) badRequest('code_not_requested');
  if (new Date(item.expires_at).getTime() < Date.now()) badRequest('code_expired');
  if (Number(item.attempts) >= LOGIN_CODE_MAX_ATTEMPTS) badRequest('code_locked');
  if (!bcrypt.compareSync(input, item.code_hash)) {
    await db.query('UPDATE login_codes SET attempts = attempts + 1 WHERE id = ?', [item.id]);
    badRequest('code_invalid');
  }
  await db.query('UPDATE login_codes SET used_at = NOW() WHERE id = ?', [item.id]);
  await db.query('UPDATE users SET last_login_at = NOW() WHERE id = ?', [user.id]);
  return user;
}

// ---------------------------------------------------------------------------
// 自助注册：邮箱验证码 + 待审核账号
// ---------------------------------------------------------------------------
const REGISTER_CODE_TTL_MS = 10 * 60 * 1000;
const REGISTER_CODE_COOLDOWN_MS = 60 * 1000;
const REGISTER_CODE_MAX_ATTEMPTS = 5;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function requestRegisterCode(db, email) {
  const address = String(str(email, { required: true, max: 120, field: 'email' })).toLowerCase();
  if (!EMAIL_RE.test(address)) badRequest('invalid_email');

  // 注册场景需要明确提示，否则用户无法完成注册
  const [exists] = await db.query('SELECT id FROM users WHERE LOWER(email) = ? LIMIT 1', [address]);
  if (exists.length) conflict('email_exists');

  const [[last]] = await db.query(
    'SELECT created_at FROM register_codes WHERE email = ? ORDER BY id DESC LIMIT 1', [address]
  );
  if (last && Date.now() - new Date(last.created_at).getTime() < REGISTER_CODE_COOLDOWN_MS) {
    fail('code_too_frequent', 429);
  }
  await db.query('UPDATE register_codes SET used_at = NOW() WHERE email = ? AND used_at IS NULL', [address]);
  const code = String(crypto.randomInt(100000, 1000000));
  await db.query(
    'INSERT INTO register_codes (email, code_hash, expires_at) VALUES (?,?,?)',
    [address, bcrypt.hashSync(code, 8), new Date(Date.now() + REGISTER_CODE_TTL_MS)]
  );
  await sendMail({
    to: address,
    subject: '【Solar ERP】注册验证码',
    text: `您的注册验证码：${code}，10 分钟内有效。如非本人操作请忽略本邮件。`,
  });
  const dev = String(process.env.MAIL_DEV_MODE || '').toLowerCase() === 'true';
  return {
    sent: true,
    email: maskEmail(address),
    expires_in: Math.floor(REGISTER_CODE_TTL_MS / 1000),
    ...(dev ? { dev_code: code } : {}),
  };
}

async function register(db, payload) {
  const username = str(payload.username, { required: true, max: 60, field: 'username' });
  if (!/^[a-zA-Z0-9_.-]{3,60}$/.test(username)) badRequest('invalid_username');
  const name = str(payload.name, { required: true, max: 80, field: 'name' });
  const password = String(payload.password || '');
  if (password.length < 6) badRequest('password_too_short');
  const email = String(str(payload.email, { required: true, max: 120, field: 'email' })).toLowerCase();
  if (!EMAIL_RE.test(email)) badRequest('invalid_email');
  const phone = normalizePhone(payload.phone);
  const input = String(payload.code || '').trim();
  if (!/^\d{6}$/.test(input)) badRequest('code_required');

  const [dupUsername] = await db.query('SELECT id FROM users WHERE username = ? LIMIT 1', [username]);
  if (dupUsername.length) conflict('username_exists');
  const [dupEmail] = await db.query('SELECT id FROM users WHERE LOWER(email) = ? LIMIT 1', [email]);
  if (dupEmail.length) conflict('email_exists');
  await assertPhoneAvailable(db, phone);

  const [rows] = await db.query(
    'SELECT * FROM register_codes WHERE email = ? AND used_at IS NULL ORDER BY id DESC LIMIT 1', [email]
  );
  const item = rows[0];
  if (!item) badRequest('code_not_requested');
  if (new Date(item.expires_at).getTime() < Date.now()) badRequest('code_expired');
  if (Number(item.attempts) >= REGISTER_CODE_MAX_ATTEMPTS) badRequest('code_locked');
  if (!bcrypt.compareSync(input, item.code_hash)) {
    await db.query('UPDATE register_codes SET attempts = attempts + 1 WHERE id = ?', [item.id]);
    badRequest('code_invalid');
  }
  await db.query('UPDATE register_codes SET used_at = NOW() WHERE id = ?', [item.id]);

  const [inserted] = await db.query(
    `INSERT INTO users (username, password_hash, name, role, store_id, phone, email, status)
     VALUES (?,?,?,?,?,?,?,?)`,
    [username, bcrypt.hashSync(password, 10), name, PENDING_ROLE, null, phone, email, 'pending']
  );
  const [created] = await db.query('SELECT * FROM users WHERE id = ?', [inserted.insertId]);
  const user = publicUser(created[0]);
  const { record } = require('../common/audit');
  await record(db, {
    module: 'auth', entity: 'user', entityId: user.id, action: 'register',
    actor: { id: null, name: 'self_register' }, after: user,
  });
  await db.query('DELETE FROM register_codes WHERE email = ?', [email]);
  return { id: user.id, username: user.username, name: user.name, status: user.status };
}

// ---------------------------------------------------------------------------
// 账号硬删除：邮箱验证码确认
// ---------------------------------------------------------------------------
const DELETE_CODE_TTL_MS = 10 * 60 * 1000;
const DELETE_CODE_COOLDOWN_MS = 60 * 1000;

function deleteVerifyEmail() {
  return process.env.DELETE_VERIFY_EMAIL || 'mincanzhang@gmail.com';
}

function maskEmail(email) {
  const [name, domain] = String(email).split('@');
  if (!domain) return String(email);
  const head = name.slice(0, 2);
  return `${head}${'*'.repeat(Math.max(1, Math.min(6, name.length - head.length)))}@${domain}`;
}

/** 内置账号受保护，任何角色（含管理员）都不能删除 */
const PROTECTED_USERNAMES = ['admin'];

async function assertDeletable(db, id, actor) {
  const [rows] = await db.query('SELECT * FROM users WHERE id = ? LIMIT 1', [id]);
  const target = rows[0];
  if (!target) notFound('user_not_found');
  // admin 根账号永久保留：误删会导致系统失控且无法自助恢复
  if (PROTECTED_USERNAMES.includes(String(target.username).toLowerCase())) {
    fail('cannot_delete_protected_account', 400);
  }
  if (Number(id) === Number(actor.id)) badRequest('cannot_delete_self');
  if (target.role === 'admin') {
    const [[{ total }]] = await db.query(
      "SELECT COUNT(*) AS total FROM users WHERE role = 'admin' AND status = 'active' AND id <> ?", [id]
    );
    if (Number(total) === 0) badRequest('cannot_delete_last_admin');
  }
  return target;
}

async function requestDeleteCode(db, id, actor) {
  const target = await assertDeletable(db, id, actor);
  const [[last]] = await db.query(
    'SELECT created_at FROM user_delete_codes WHERE user_id = ? ORDER BY id DESC LIMIT 1', [id]
  );
  if (last && Date.now() - new Date(last.created_at).getTime() < DELETE_CODE_COOLDOWN_MS) {
    fail('code_too_frequent', 429);
  }
  await db.query('UPDATE user_delete_codes SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL', [id]);
  const code = String(crypto.randomInt(100000, 1000000));
  await db.query(
    'INSERT INTO user_delete_codes (user_id, code_hash, expires_at, requested_by) VALUES (?,?,?,?)',
    [id, bcrypt.hashSync(code, 8), new Date(Date.now() + DELETE_CODE_TTL_MS), actor.id]
  );
  const to = deleteVerifyEmail();
  await sendMail({
    to,
    subject: '【Solar ERP】删除账号验证码',
    text: `账号 ${target.username}（${target.name}）即将被永久删除，验证码：${code}，10 分钟内有效。如非本人操作请忽略本邮件。`,
  });
  const dev = String(process.env.MAIL_DEV_MODE || '').toLowerCase() === 'true';
  return {
    sent: true,
    email: maskEmail(to),
    expires_in: Math.floor(DELETE_CODE_TTL_MS / 1000),
    ...(dev ? { dev_code: code } : {}),
  };
}

async function hardDelete(db, id, code, actor) {
  const target = await assertDeletable(db, id, actor);
  const input = String(code || '').trim();
  if (!/^\d{6}$/.test(input)) badRequest('code_required');

  const [rows] = await db.query(
    'SELECT * FROM user_delete_codes WHERE user_id = ? AND used_at IS NULL ORDER BY id DESC LIMIT 1', [id]
  );
  const item = rows[0];
  if (!item) badRequest('code_not_requested');
  if (new Date(item.expires_at).getTime() < Date.now()) badRequest('code_expired');
  if (!bcrypt.compareSync(input, item.code_hash)) badRequest('code_invalid');
  await db.query('UPDATE user_delete_codes SET used_at = NOW() WHERE id = ?', [item.id]);

  const { record } = require('../common/audit');
  await record(db, {
    module: 'auth', entity: 'user', entityId: id, action: 'hard_delete', actor,
    before: publicUser(target), after: { deleted: true },
  });
  await db.query('DELETE FROM notifications WHERE user_id = ?', [id]);
  await db.query('DELETE FROM users WHERE id = ?', [id]);
  await db.query('DELETE FROM user_delete_codes WHERE user_id = ?', [id]);
  return { id: Number(id), deleted: true };
}

module.exports = {
  ROLES, STORE_ROLES, COMPANY_ROLES, PENDING_ROLE, SUPPLIER_ROLE, ENGINEER_ROLES,
  publicUser, findByUsername, findByAccount, list, create, update, disable,
  changePassword, requestLoginCode, verifyLoginCode, requestRegisterCode, register,
  requestDeleteCode, hardDelete,
};
