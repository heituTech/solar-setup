'use strict';

const { withTransaction } = require('../common/db');
const { nextCode, dayPeriod, monthPeriod } = require('../common/codes');
const { record } = require('../common/audit');
const {
  normalizePhone, phoneMatchCondition, phoneKeywordCondition,
} = require('../common/phone');
const {
  badRequest, notFound, fail, conflict, money, qty, str, pageParams, paged, today, sortClause,
} = require('../common/http');
const {
  storeFilter, projectFilter, assertProject, isAdmin, isEngineer, isCaptain,
  leadFilter, assertLead, assertLeadWritable,
} = require('../common/scope');
const pdmService = require('../pdm/service');
const productAvailability = require('../common/productAvailability');
const stages = require('./stages');
const commissionService = require('./commission-service');
const salesRules = require('./sales-rules');
const settlementRules = require('./settlement-rules');
const {
  normalizeReferrerInput,
  isCustomerInfoComplete,
  isReferrerInfoComplete,
  hasCompleteLeadContact,
  leadCompleteness,
} = require('./lead-referrer');

/** 项目工单状态机（顺序即主链路） */
const STATUS = {
  CREATED: 'created',                 // 待勘测
  SURVEYING: 'surveying',             // 勘测中
  SURVEYED: 'surveyed',               // 已勘测
  QUOTED: 'quoted',                   // 已报价
  CONTRACTED: 'contracted',           // 已签约
  MATERIAL_ISSUED: 'material_issued', // 已领料
  CONSTRUCTING: 'constructing',       // 施工中
  CONSTRUCTED: 'constructed',         // 施工完成
  ACCEPTED: 'accepted',               // 已验收（待并网）
  GRID_CONNECTED: 'grid_connected',   // 已并网
  SETTLED: 'settled',                 // 已结清
  CLOSED: 'closed',                   // 已闭环
  CANCELLED: 'cancelled',             // 已作废（软删除）
};

/** 列表查询是否显式要求包含已作废数据 */
const includesCancelled = (query = {}) =>
  ['1', 'true', 'yes'].includes(String(query.include_cancelled || '').toLowerCase());

function assertStatus(project, allowed) {
  if (!allowed.includes(project.status)) {
    fail('invalid_project_status', 409, { current: project.status, allowed });
  }
}

// 结构工程报价明细类型：人天 / 外购材料 / 库存材料
const STRUCTURAL_ITEM_TYPES = ['labor', 'purchased_material', 'inventory_material'];
const STRUCTURAL_EDIT_STATUS = [STATUS.CREATED, STATUS.SURVEYING, STATUS.SURVEYED, STATUS.QUOTED];

// ---------------------------------------------------------------------------
// 客户（project 域）
// ---------------------------------------------------------------------------
/**
 * 客户列表：Customer Profile 对所有销售人员（admin / store_manager / store_clerk）
 * 全局可见，不按门店或所属销售过滤；客户的写、删、审批权限仍由各自接口控制。
 */
async function listCustomers(db, query, user) {
  const { page, pageSize, offset } = pageParams(query);
  const where = [];
  const params = [];
  if (query.tier) { where.push('c.tier = ?'); params.push(String(query.tier)); }
  if (query.customer_type) { where.push('c.customer_type = ?'); params.push(String(query.customer_type)); }
  if (query.grid_type) { where.push('c.grid_type = ?'); params.push(String(query.grid_type)); }
  if (query.risk_level) { where.push('c.risk_level = ?'); params.push(String(query.risk_level)); }
  // 客户档案全局唯一：不再支持按所属销售过滤（owner_user_id 列仅保留历史审计）
  if (query.keyword) {
    const keyword = String(query.keyword);
    const like = `%${keyword}%`;
    const phoneCond = phoneKeywordCondition('c.phone', keyword);
    if (phoneCond) {
      where.push(`(c.code LIKE ? OR c.name LIKE ? OR c.phone LIKE ? OR ${phoneCond.sql})`);
      params.push(like, like, like, ...phoneCond.params);
    } else {
      where.push('(c.code LIKE ? OR c.name LIKE ? OR c.phone LIKE ?)');
      params.push(like, like, like);
    }
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const order = sortClause(query, {
    id: 'c.id',
    code: 'c.code',
    name: 'c.name',
    phone: 'c.phone',
    email: 'c.email',
    address: 'c.address',
    telegram: 'c.telegram',
    whatsapp: 'c.whatsapp',
    wechat: 'c.wechat',
    source: 'c.source',
    tier: 'c.tier',
    total_won_amount: 'c.total_won_amount',
    order_count: 'c.order_count',
    order_amount: 'c.order_amount',
    owner_user_name: 'c.owner_user_name',
    created_by_name: 'c.created_by_name',
    created_at: 'c.created_at',
  }, 'c.id DESC');
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM customers c ${clause}`, params);
  const [items] = await db.query(
    `SELECT c.id, c.code, c.store_id, c.name, c.phone, c.email, c.telegram, c.whatsapp, c.wechat,
            c.address, c.source, c.tier, c.tier_name, c.tier_updated_at,
            c.total_won_amount, c.order_count, c.order_amount,
            c.customer_type, c.partner_type, c.grid_type, c.risk_level, c.owner_user_id, c.owner_user_name,
            c.created_by, c.created_by_name, c.remark, c.created_at, c.updated_at, s.name AS store_name,
            (SELECT r.status FROM customer_delete_requests r
             WHERE r.customer_id = c.id AND r.status IN ('pending_manager','pending_admin')
             ORDER BY r.id DESC LIMIT 1) AS delete_request_status,
            (SELECT r.status FROM customer_owner_change_requests r
             WHERE r.customer_id = c.id AND r.status = 'pending_admin'
             ORDER BY r.id DESC LIMIT 1) AS owner_request_status
     FROM customers c
     LEFT JOIN stores s ON s.id = c.store_id
     ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(items, total, page, pageSize);
}

// ---------------------------------------------------------------------------
// 客户删除申请与审批
// ---------------------------------------------------------------------------
/**
 * 店员/店长/管理员均可对任意全局客户档案申请硬删除；
 * 店员需店长+管理员两级审批，店长/管理员直接进入管理员审批。
 * 申请单的 store_id 记录提交人门店上下文，用于店长审批路由（不再取客户门店）。
 */
async function requestCustomerDelete(db, id, payload, user) {
  if (!['store_clerk', 'store_manager', 'admin'].includes(user.role)) fail('delete_request_forbidden', 403);
  const [rows] = await db.query('SELECT * FROM customers WHERE id = ? LIMIT 1', [id]);
  if (!rows.length) notFound('customer_not_found');
  const customer = rows[0];
  const [pending] = await db.query(
    "SELECT id FROM customer_delete_requests WHERE customer_id = ? AND status IN ('pending_manager','pending_admin') LIMIT 1", [id]
  );
  if (pending.length) fail('delete_request_exists', 409);
  const reason = str(payload.reason, { max: 500 });
  const status = user.role === 'store_clerk' ? 'pending_manager' : 'pending_admin';
  const requestStoreId = user.store_id ? Number(user.store_id) : null;
  return withTransaction(db, async (conn) => {
    const [inserted] = await conn.query(
      `INSERT INTO customer_delete_requests
       (customer_id, customer_code, customer_name, store_id, reason, requested_by, requested_by_name, status)
       VALUES (?,?,?,?,?,?,?,?)`,
      [customer.id, customer.code, customer.name, requestStoreId, reason, user.id, user.name, status]
    );
    await record(conn, {
      module: 'project', entity: 'customer', entityId: customer.id, action: 'delete_request',
      actor: { id: user.id, name: user.name }, before: customer, after: { reason },
    });
    return {
      id: inserted.insertId,
      status,
      customer_id: Number(customer.id),
      customer_name: customer.name,
      store_id: requestStoreId,
    };
  });
}

/** 删除申请列表：店长仅本店，管理员全部。 */
async function listCustomerDeleteRequests(db, query, user) {
  const { page, pageSize, offset } = pageParams(query);
  const where = [];
  const params = [];
  const filter = storeFilter(user, 'r.store_id');
  if (filter.sql) { where.push(filter.sql); params.push(...filter.params); }
  const status = str(query.status, { max: 20 })
    || (user.role === 'admin' ? 'pending_admin' : 'pending_manager');
  where.push('r.status = ?');
  params.push(status);
  if (query.keyword) {
    where.push('(r.customer_code LIKE ? OR r.customer_name LIKE ? OR r.requested_by_name LIKE ?)');
    const like = `%${query.keyword}%`;
    params.push(like, like, like);
  }
  const clause = `WHERE ${where.join(' AND ')}`;
  const order = sortClause(query, {
    id: 'r.id',
    customer_code: 'r.customer_code',
    customer_name: 'r.customer_name',
    requested_by_name: 'r.requested_by_name',
    created_at: 'r.created_at',
  }, 'r.id DESC');
  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total FROM customer_delete_requests r ${clause}`, params
  );
  const [items] = await db.query(
    `SELECT r.*, s.name AS store_name FROM customer_delete_requests r
     LEFT JOIN stores s ON s.id = r.store_id
     ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(items, total, page, pageSize);
}

/** 两级审批：店长先审批（限本店），通过后转管理员终审并硬删除客户；任一级驳回即关闭申请。 */
async function reviewCustomerDeleteRequest(db, id, approve, payload, user) {
  const remark = str(payload.remark, { max: 500 });
  const result = await withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      'SELECT * FROM customer_delete_requests WHERE id = ? FOR UPDATE', [id]
    );
    if (!rows.length) notFound('delete_request_not_found');
    const request = rows[0];
    if (!['pending_manager', 'pending_admin'].includes(request.status)) {
      fail('delete_request_processed', 409);
    }
    const isAdmin = user.role === 'admin';
    if (isAdmin) {
      if (request.status !== 'pending_admin') fail('delete_request_manager_approval_required', 409);
    } else {
      if (request.status !== 'pending_manager') fail('delete_request_admin_approval_required', 409);
      if (Number(request.store_id) !== Number(user.store_id)) fail('store_forbidden', 403);
    }
    const [customers] = await conn.query('SELECT * FROM customers WHERE id = ? LIMIT 1', [request.customer_id]);
    const customer = customers[0] || null;

    if (isAdmin) {
      // 管理员终审：通过后硬删除客户
      if (approve && customer) {
        await conn.query('DELETE FROM customers WHERE id = ?', [request.customer_id]);
        await record(conn, {
          module: 'project', entity: 'customer', entityId: request.customer_id, action: 'delete',
          actor: { id: user.id, name: user.name }, before: customer,
          remark: remark || request.reason || null,
        });
      }
      const status = approve ? 'approved' : 'rejected';
      await conn.query(
        `UPDATE customer_delete_requests
         SET status = ?, reviewed_by = ?, reviewed_by_name = ?, reviewed_at = NOW(), review_remark = ?
         WHERE id = ?`,
        [status, user.id, user.name, remark || null, id]
      );
      await record(conn, {
        module: 'project', entity: 'customer', entityId: request.customer_id,
        action: approve ? 'delete_approve' : 'delete_reject',
        actor: { id: user.id, name: user.name },
        after: { request_id: Number(id), stage: 'admin', status, remark: remark || null },
      });
      return { request, status, stage: 'admin' };
    }

    // 店长审批：通过后流转至待管理员审批
    const status = approve ? 'pending_admin' : 'rejected';
    await conn.query(
      `UPDATE customer_delete_requests
       SET status = ?, manager_reviewed_by = ?, manager_reviewed_by_name = ?,
           manager_reviewed_at = NOW(), manager_review_remark = ?
       WHERE id = ?`,
      [status, user.id, user.name, remark || null, id]
    );
    await record(conn, {
      module: 'project', entity: 'customer', entityId: request.customer_id,
      action: approve ? 'delete_manager_approve' : 'delete_manager_reject',
      actor: { id: user.id, name: user.name },
      after: { request_id: Number(id), stage: 'manager', status, remark: remark || null },
    });
    return { request, status, stage: 'manager' };
  });
  return {
    id: Number(id),
    status: result.status,
    stage: result.stage,
    customer_id: Number(result.request.customer_id),
    customer_name: result.request.customer_name,
    store_id: result.request.store_id ? Number(result.request.store_id) : null,
    requested_by: Number(result.request.requested_by),
  };
}

// ---------------------------------------------------------------------------
// 客户分级变更审批（店员申请，店长/管理员审批）
// ---------------------------------------------------------------------------
async function listCustomerLevelChangeRequests(db, query, user) {
  const { page, pageSize, offset } = pageParams(query);
  const where = [];
  const params = [];
  const filter = storeFilter(user, 'r.store_id');
  if (filter.sql) { where.push(filter.sql); params.push(...filter.params); }
  const status = str(query.status, { max: 20 }) || 'pending_manager';
  where.push('r.status = ?');
  params.push(status);
  if (query.keyword) {
    where.push('(r.customer_code LIKE ? OR r.customer_name LIKE ? OR r.requested_by_name LIKE ?)');
    const like = `%${query.keyword}%`;
    params.push(like, like, like);
  }
  const clause = `WHERE ${where.join(' AND ')}`;
  const order = sortClause(query, {
    id: 'r.id',
    customer_code: 'r.customer_code',
    customer_name: 'r.customer_name',
    requested_by_name: 'r.requested_by_name',
    created_at: 'r.created_at',
  }, 'r.id DESC');
  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total FROM customer_level_change_requests r ${clause}`, params
  );
  const [items] = await db.query(
    `SELECT r.*, s.name AS store_name FROM customer_level_change_requests r
     LEFT JOIN stores s ON s.id = r.store_id
     ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(items, total, page, pageSize);
}

async function reviewCustomerLevelChangeRequest(db, id, approve, payload, user) {
  const remark = str(payload.remark, { max: 500 });
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      'SELECT * FROM customer_level_change_requests WHERE id = ? FOR UPDATE', [id]
    );
    if (!rows.length) notFound('level_change_request_not_found');
    const request = rows[0];
    if (request.status !== 'pending_manager') fail('level_change_request_processed', 409);
    if (user.role !== 'admin' && Number(request.store_id) !== Number(user.store_id)) {
      fail('store_forbidden', 403);
    }
    const status = approve ? 'approved' : 'rejected';
    if (approve) {
      await conn.query(
        'UPDATE customers SET customer_level_id = ?, customer_level_name = ? WHERE id = ?',
        [request.new_level_id, request.new_level_name, request.customer_id]
      );
    }
    await conn.query(
      `UPDATE customer_level_change_requests
       SET status = ?, reviewed_by = ?, reviewed_by_name = ?, reviewed_at = NOW(), review_remark = ?
       WHERE id = ?`,
      [status, user.id, user.name, remark || null, id]
    );
    await record(conn, {
      module: 'project', entity: 'customer', entityId: request.customer_id,
      action: approve ? 'level_change_approve' : 'level_change_reject',
      actor: { id: user.id, name: user.name },
      after: { request_id: Number(id), status, level: request.new_level_name, remark: remark || null },
    });
    return { ...request, status, customer_name: request.customer_name, requested_by: request.requested_by };
  });
}

// ---------------------------------------------------------------------------
// 客户所属销售变更审批（店长申请，管理员审批）
// ---------------------------------------------------------------------------
async function listCustomerOwnerChangeRequests(db, query) {
  const { page, pageSize, offset } = pageParams(query);
  const where = [];
  const params = [];
  const status = str(query.status, { max: 20 }) || 'pending_admin';
  where.push('r.status = ?');
  params.push(status);
  if (query.keyword) {
    where.push('(r.customer_code LIKE ? OR r.customer_name LIKE ? OR r.requested_by_name LIKE ?)');
    const like = `%${query.keyword}%`;
    params.push(like, like, like);
  }
  const clause = `WHERE ${where.join(' AND ')}`;
  const order = sortClause(query, {
    id: 'r.id',
    customer_code: 'r.customer_code',
    customer_name: 'r.customer_name',
    requested_by_name: 'r.requested_by_name',
    created_at: 'r.created_at',
  }, 'r.id DESC');
  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total FROM customer_owner_change_requests r ${clause}`, params
  );
  const [items] = await db.query(
    `SELECT r.*, s.name AS store_name FROM customer_owner_change_requests r
     LEFT JOIN stores s ON s.id = r.store_id
     ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(items, total, page, pageSize);
}

async function reviewCustomerOwnerChangeRequest(db, id, approve, payload, user) {
  const remark = str(payload.remark, { max: 500 });
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      'SELECT * FROM customer_owner_change_requests WHERE id = ? FOR UPDATE', [id]
    );
    if (!rows.length) notFound('owner_change_request_not_found');
    const request = rows[0];
    if (request.status !== 'pending_admin') fail('owner_change_request_processed', 409);
    const status = approve ? 'approved' : 'rejected';
    if (approve) {
      await conn.query(
        'UPDATE customers SET owner_user_id = ?, owner_user_name = ? WHERE id = ?',
        [request.new_owner_id, request.new_owner_name, request.customer_id]
      );
    }
    await conn.query(
      `UPDATE customer_owner_change_requests
       SET status = ?, reviewed_by = ?, reviewed_by_name = ?, reviewed_at = NOW(), review_remark = ?
       WHERE id = ?`,
      [status, user.id, user.name, remark || null, id]
    );
    await record(conn, {
      module: 'project', entity: 'customer', entityId: request.customer_id,
      action: approve ? 'owner_change_approve' : 'owner_change_reject',
      actor: { id: user.id, name: user.name },
      after: { request_id: Number(id), status, owner: request.new_owner_name, remark: remark || null },
    });
    return { ...request, status, customer_name: request.customer_name, requested_by: request.requested_by };
  });
}

/** 客户所属销售候选：管理员按门店查询，门店角色固定本店。 */
async function listCustomerOwners(db, query, user) {
  const storeId = isAdmin(user) ? Number(query.store_id || 0) : Number(user.store_id || 0);
  if (!storeId) badRequest('store_required');
  const [items] = await db.query(
    `SELECT u.id, u.name, u.username, u.role, u.store_id, s.name AS store_name
     FROM users u LEFT JOIN stores s ON s.id = u.store_id
     WHERE u.role IN ('store_manager','store_clerk') AND u.status = 'active' AND u.store_id = ?
     ORDER BY u.role DESC, u.id`,
    [storeId]
  );
  return { items };
}

async function createCustomer(conn, payload, actor) {
  const name = str(payload.name, { required: true, max: 120, field: 'name' });
  // 客户档案全局唯一：不绑定门店/所属销售，store_id/owner_user_id 统一写 NULL（列保留做历史审计）

  const customerType = tagValue(payload, 'customer_type', CUSTOMER_TYPES, {}, 'invalid_customer_type');
  const gridType = tagValue(payload, 'grid_type', GRID_TYPES, {}, 'invalid_grid_type');
  const riskLevel = tagValue(payload, 'risk_level', RISK_LEVELS, {}, 'invalid_risk_level');
  const partnerType = tagValue(payload, 'partner_type', PARTNER_TYPES, { partner_type: 'none' }, 'invalid_partner_type');
  const phone = normalizePhone(payload.phone);
  if (phone) {
    const existing = await findCustomerByPhone(conn, phone);
    if (existing) {
      fail('customer_phone_exists', 409, {
        customer_id: Number(existing.id), customer_code: existing.code, customer_name: existing.name,
      });
    }
  }
  const code = await nextCode(conn, 'customer', 'CUS', { width: 4 });
  const [inserted] = await conn.query(
    `INSERT INTO customers
     (code, name, phone, email, telegram, whatsapp, wechat,
      address, source, tier, tier_name, tier_updated_at,
      customer_type, partner_type, grid_type, risk_level,
      store_id, owner_user_id, owner_user_name, created_by, created_by_name, remark)
     VALUES (?,?,?,?,?,?,?,?,?,'dormant','沉睡客户',NOW(),?,?,?,?,NULL,NULL,NULL,?,?,?)`,
    [code, name, phone, str(payload.email, { max: 120 }),
      str(payload.telegram, { max: 120 }),
      str(payload.whatsapp, { max: 120 }),
      str(payload.wechat, { max: 120 }),
      str(payload.address, { max: 255 }), str(payload.source, { max: 40 }) || 'store',
      customerType, partnerType, gridType, riskLevel,
      actor.id || null, actor.name || null,
      str(payload.remark, { max: 500 })]
  );
  const [rows] = await conn.query('SELECT * FROM customers WHERE id = ?', [inserted.insertId]);
  await record(conn, {
    module: 'project', entity: 'customer', entityId: inserted.insertId,
    action: 'create', actor, after: rows[0],
  });
  return rows[0];
}

// 客户档案同步字段：仅同步非空且发生变化的客户信息项
const CUSTOMER_PROFILE_FIELDS = ['name', 'phone', 'email', 'telegram', 'whatsapp', 'wechat', 'address'];

function normalizeProfileValue(field, value) {
  if (field === 'phone') {
    const raw = str(value, { max: 40 });
    return raw ? (normalizePhone(raw) || raw) : null;
  }
  const max = field === 'address' ? 255 : 120;
  return str(value, { max });
}

/** 用最新客户信息更新客户档案：只写入非空且有变更的字段。 */
async function updateCustomerProfile(conn, customer, incoming, actor) {
  const sets = [];
  const params = [];
  for (const field of CUSTOMER_PROFILE_FIELDS) {
    const value = normalizeProfileValue(field, incoming[field]);
    if (value && value !== (customer[field] || '')) {
      sets.push(`${field} = ?`);
      params.push(value);
    }
  }
  if (!sets.length) return customer;
  params.push(customer.id);
  await conn.query(`UPDATE customers SET ${sets.join(', ')}, updated_at = NOW() WHERE id = ?`, params);
  const [rows] = await conn.query('SELECT * FROM customers WHERE id = ? LIMIT 1', [customer.id]);
  await record(conn, {
    module: 'project', entity: 'customer', entityId: customer.id, action: 'profile_sync',
    actor: { id: actor.id, name: actor.name }, before: customer, after: rows[0],
  });
  return rows[0];
}

/** 按线索/商机信息新建客户档案（无状态，仅客户资料；全局档案，不写门店/所属销售）。 */
async function createCustomerProfile(conn, data, actor) {
  const name = str(data.name, { required: true, max: 120, field: 'name' });
  const code = await nextCode(conn, 'customer', 'CUS', { width: 4 });
  const [inserted] = await conn.query(
    `INSERT INTO customers
     (code, name, phone, email, telegram, whatsapp, wechat, address,
      source, tier, tier_name, tier_updated_at,
      store_id, owner_user_id, owner_user_name,
      created_by, created_by_name, remark)
     VALUES (?,?,?,?,?,?,?,?,?,'dormant','沉睡客户',NOW(),NULL,NULL,NULL,?,?,?)`,
    [code, name,
      normalizeProfileValue('phone', data.phone) || null,
      normalizeProfileValue('email', data.email) || null,
      normalizeProfileValue('telegram', data.telegram) || null,
      normalizeProfileValue('whatsapp', data.whatsapp) || null,
      normalizeProfileValue('wechat', data.wechat) || null,
      normalizeProfileValue('address', data.address) || null,
      str(data.source, { max: 40 }) || 'lead',
      actor.id || null, actor.name || null,
      str(data.remark, { max: 500 }) || null]
  );
  const [rows] = await conn.query('SELECT * FROM customers WHERE id = ? LIMIT 1', [inserted.insertId]);
  await record(conn, {
    module: 'project', entity: 'customer', entityId: inserted.insertId,
    action: 'create', actor: { id: actor.id, name: actor.name }, after: rows[0],
  });
  return rows[0];
}

/**
 * 线索客户资料同步到客户档案：
 * 已关联（或同门店手机号匹配）则更新新增/变更的客户信息项，未关联则新建客户档案。
 */
async function syncLeadCustomerProfile(conn, lead, actor, extra = {}) {
  const storeId = Number(lead.store_id || actor.store_id || 0);
  if (!storeId) badRequest('store_required');
  const incoming = {
    name: extra.name !== undefined ? extra.name : lead.contact_name,
    phone: extra.phone !== undefined ? extra.phone : lead.phone,
    email: extra.email,
    telegram: extra.telegram !== undefined ? extra.telegram : lead.telegram,
    whatsapp: extra.whatsapp !== undefined ? extra.whatsapp : lead.whatsapp,
    wechat: extra.wechat !== undefined ? extra.wechat : lead.wechat,
    address: extra.address,
  };
  let customer = null;
  if (lead.customer_id) {
    const [rows] = await conn.query('SELECT * FROM customers WHERE id = ? LIMIT 1', [lead.customer_id]);
    customer = rows[0] || null;
  }
  if (!customer && incoming.phone) customer = await matchCustomerByPhone(conn, storeId, incoming.phone);
  let result;
  if (customer) {
    result = await updateCustomerProfile(conn, customer, incoming, actor);
  } else {
    // 客户档案全局化：不再随线索写入 owner/门店
    result = await createCustomerProfile(conn, {
      ...incoming, source: 'lead',
    }, actor);
  }
  if (lead.id && Number(lead.customer_id || 0) !== Number(result.id)) {
    await conn.query('UPDATE leads SET customer_id = ? WHERE id = ?', [result.id, lead.id]);
  }
  return result;
}

/**
 * 线索管理「同步」：将线索客户信息同步到客户档案。
 * 查重：优先按规范化手机号全局查重（电话号码唯一），其次按线索已关联的客户；
 * 已有客户只补齐缺失字段，不覆盖已有内容；查无客户则新建并回写线索关联。
 */
async function syncLeadToCustomerProfile(db, id, user) {
  const lead = await getLeadRaw(db, id);
  assertLeadWritable(user, lead);
  const actor = { id: user.id || null, name: user.name || null };
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM leads WHERE id = ? FOR UPDATE', [lead.id]);
    if (!rows.length) notFound('lead_not_found');
    const current = rows[0];
    const storeId = Number(current.store_id || user.store_id || 0);
    if (!storeId) badRequest('store_required');
    const phone = normalizePhone(current.phone);
    const incoming = {
      name: normalizeProfileValue('name', current.contact_name),
      phone,
      telegram: normalizeProfileValue('telegram', current.telegram),
      whatsapp: normalizeProfileValue('whatsapp', current.whatsapp),
      wechat: normalizeProfileValue('wechat', current.wechat),
    };
    let customer = null;
    let matchedBy = null;
    if (phone) {
      customer = await findCustomerByPhone(conn, phone, storeId);
      if (customer) matchedBy = 'phone';
    }
    if (!customer && current.customer_id) {
      const [linked] = await conn.query('SELECT * FROM customers WHERE id = ? LIMIT 1', [current.customer_id]);
      if (linked.length) {
        customer = linked[0];
        matchedBy = 'id';
      }
    }
    let action;
    let customerRow;
    let filledFields = [];
    if (customer) {
      const sets = [];
      const params = [];
      const profileFields = ['name', 'phone', 'telegram', 'whatsapp', 'wechat'];
      for (const field of profileFields) {
        const value = field === 'phone' ? normalizePhone(incoming.phone) : incoming[field];
        if (!value) continue;
        const currentValue = field === 'phone'
          ? normalizeProfileValue('phone', customer.phone)
          : normalizeProfileValue(field, customer[field]);
        if (!currentValue) {
          sets.push(`${field} = ?`);
          params.push(value);
          filledFields.push(field);
        } else if (field === 'phone') {
          // 已有电话仅统一为国际格式，号码本身不变，且避免与其他客户档案冲突
          const normalizedExisting = normalizePhone(currentValue);
          if (normalizedExisting && normalizedExisting !== customer.phone) {
            const conflictCustomer = await findCustomerByPhone(conn, normalizedExisting, storeId, customer.id);
            if (!conflictCustomer) {
              sets.push('phone = ?');
              params.push(normalizedExisting);
            }
          }
        }
      }
      if (sets.length) {
        params.push(customer.id);
        await conn.query(
          `UPDATE customers SET ${sets.join(', ')}, updated_at = NOW() WHERE id = ?`, params
        );
        const [updated] = await conn.query('SELECT * FROM customers WHERE id = ? LIMIT 1', [customer.id]);
        customerRow = updated[0];
        action = 'updated';
        await record(conn, {
          module: 'project', entity: 'customer', entityId: customer.id, action: 'profile_sync',
          actor, before: customer, after: customerRow,
          remark: `线索 ${current.lead_no || current.id} 同步补齐`,
        });
      } else {
        customerRow = customer;
        action = 'unchanged';
      }
    } else {
      // 客户档案全局化：不再随线索写入 owner/门店
      customerRow = await createCustomerProfile(conn, {
        ...incoming,
        source: 'lead',
      }, actor);
      action = 'created';
      filledFields = ['name', 'phone', 'telegram', 'whatsapp', 'wechat']
        .filter((field) => Boolean(incoming[field]));
    }
    if (Number(current.customer_id || 0) !== Number(customerRow.id)) {
      await conn.query('UPDATE leads SET customer_id = ? WHERE id = ?', [customerRow.id, current.id]);
    }
    return {
      action,
      matched_by: matchedBy,
      filled_fields: filledFields,
      lead_id: Number(current.id),
      customer_id: Number(customerRow.id),
      customer_code: customerRow.code,
      customer_name: customerRow.name,
      customer_phone: customerRow.phone || null,
    };
  });
}

async function upsertOwnerChangeRequest(conn, customer, owner, user) {
  const [existing] = await conn.query(
    "SELECT id FROM customer_owner_change_requests WHERE customer_id = ? AND status = 'pending_admin' LIMIT 1",
    [customer.id]
  );
  if (existing.length) {
    await conn.query(
      `UPDATE customer_owner_change_requests
       SET new_owner_id = ?, new_owner_name = ?, requested_by = ?, requested_by_name = ?,
           created_at = NOW()
       WHERE id = ?`,
      [owner.id, owner.name, user.id, user.name, existing[0].id]
    );
    return existing[0].id;
  }
  const [inserted] = await conn.query(
    `INSERT INTO customer_owner_change_requests
     (customer_id, customer_code, customer_name, store_id, old_owner_id, old_owner_name,
      new_owner_id, new_owner_name, requested_by, requested_by_name)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [customer.id, customer.code, customer.name, customer.store_id,
      customer.owner_user_id, customer.owner_user_name, owner.id, owner.name,
      user.id, user.name]
  );
  return inserted.insertId;
}

async function updateCustomer(db, id, payload, user) {
  const [rows] = await db.query('SELECT * FROM customers WHERE id = ? LIMIT 1', [id]);
  if (!rows.length) notFound('customer_not_found');
  const before = rows[0];
  // 客户档案全局唯一：门店/所属销售不再作为编辑权限边界，通用更新也不再写这两列

  const allow = ['name', 'phone', 'email', 'telegram', 'whatsapp', 'wechat', 'address', 'remark'];
  const sets = [];
  const params = [];
  let normalizedPhone = null;
  for (const field of allow) {
    if (payload[field] !== undefined) {
      if (field === 'phone') {
        normalizedPhone = normalizePhone(payload.phone);
        sets.push('phone = ?');
        params.push(normalizedPhone);
      } else {
        sets.push(`${field} = ?`);
        params.push(str(payload[field], { max: field === 'address' ? 255 : 120, field }));
      }
    }
  }
  if (normalizedPhone) {
    const existing = await findCustomerByPhone(db, normalizedPhone, before.store_id, id);
    if (existing) {
      fail('customer_phone_exists', 409, {
        customer_id: Number(existing.id), customer_code: existing.code, customer_name: existing.name,
      });
    }
  }
  if (payload.customer_type !== undefined) {
    sets.push('customer_type = ?');
    params.push(tagValue(payload, 'customer_type', CUSTOMER_TYPES, before, 'invalid_customer_type'));
  }
  if (payload.partner_type !== undefined) {
    sets.push('partner_type = ?');
    params.push(tagValue(payload, 'partner_type', PARTNER_TYPES, before, 'invalid_partner_type'));
  }
  if (payload.grid_type !== undefined) {
    sets.push('grid_type = ?');
    params.push(tagValue(payload, 'grid_type', GRID_TYPES, before, 'invalid_grid_type'));
  }
  if (payload.risk_level !== undefined) {
    sets.push('risk_level = ?');
    params.push(tagValue(payload, 'risk_level', RISK_LEVELS, before, 'invalid_risk_level'));
  }
  if (!sets.length) badRequest('nothing_to_update');

  // 客户主信息变更后同步刷新所有关联线索
  const syncLeadInfo = ['name', 'phone', 'telegram', 'whatsapp', 'wechat']
    .some((field) => payload[field] !== undefined);

  const afterRow = await withTransaction(db, async (conn) => {
    if (sets.length) {
      params.push(id);
      await conn.query(`UPDATE customers SET ${sets.join(', ')} WHERE id = ?`, params);
    }
    const [afterRows] = await conn.query('SELECT * FROM customers WHERE id = ?', [id]);
    if (syncLeadInfo) {
      const customer = afterRows[0];
      await conn.query(
        `UPDATE leads SET contact_name = ?, phone = ?, telegram = ?, whatsapp = ?, wechat = ?
         WHERE customer_id = ?`,
        [customer.name, customer.phone, customer.telegram, customer.whatsapp, customer.wechat, id]
      );
    }
    await record(conn, {
      module: 'project', entity: 'customer', entityId: id,
      action: 'update', actor: { id: user.id, name: user.name }, before, after: afterRows[0],
    });
    return afterRows[0];
  });
  return afterRow;
}

/** 客户档案详情：档案全局可见，任意门店角色均可查看客户详情、订单与关联线索（线索仍按本人/本店范围过滤）。 */
async function getCustomerOrders(db, id, user) {
  const [rows] = await db.query(
    `SELECT id, code, store_id, name, phone, email, telegram, whatsapp, wechat, address, source,
            tier, tier_name, tier_updated_at, total_won_amount, order_count, order_amount,
            customer_type, partner_type, grid_type, risk_level, owner_user_id, owner_user_name,
            created_by, created_by_name, remark, created_at, updated_at
     FROM customers WHERE id = ? LIMIT 1`,
    [id]
  );
  if (!rows.length) notFound('customer_not_found');
  const customer = rows[0];
  // Customer Profile 全局可见：销售人员可查看任意门店客户的档案、订单与关联线索
  const [orders] = await db.query(
    `SELECT o.id, o.order_no, o.status, o.total_amount, o.deposit_amount, o.paid_amount,
            o.created_at, p.project_no, p.status AS project_status
     FROM sales_orders o
     LEFT JOIN projects p ON p.sales_order_id = o.id
     WHERE o.customer_id = ?
     ORDER BY o.id DESC`,
    [id]
  );
  const leadScope = leadFilter(user, 'l');
  const leadWhere = ['l.customer_id = ?'];
  const leadParams = [id];
  if (leadScope.sql) { leadWhere.push(leadScope.sql); leadParams.push(...leadScope.params); }
  const [leads] = await db.query(
    `SELECT l.id, l.lead_no, l.contact_name, l.phone, l.intent, l.status,
            l.owner_user_id, l.owner_user_name, l.created_at
     FROM leads l
     WHERE ${leadWhere.join(' AND ')}
     ORDER BY l.id DESC`,
    leadParams
  );
  return { customer, orders, leads };
}

/** 管理员硬删除客户档案（历史项目/订单保留当时的客户快照）。 */
async function deleteCustomer(db, id, user) {
  const [rows] = await db.query('SELECT * FROM customers WHERE id = ? LIMIT 1', [id]);
  if (!rows.length) notFound('customer_not_found');
  await withTransaction(db, async (conn) => {
    await conn.query('DELETE FROM customers WHERE id = ?', [id]);
    await record(conn, {
      module: 'project', entity: 'customer', entityId: id, action: 'delete',
      actor: { id: user.id, name: user.name }, before: rows[0],
    });
  });
  return { ok: true };
}

// ---------------------------------------------------------------------------
// 商机等级（字典表 prospect_levels，原客户分级字典）
// ---------------------------------------------------------------------------
const LEVEL_STATUS = ['active', 'inactive'];

function parseGridConnectionFlag(value, { required = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) badRequest('grid_connection_required');
    return null;
  }
  if (typeof value === 'boolean') return value ? 1 : 0;
  const text = String(value).trim().toLowerCase();
  if (['1', 'true', 'yes', '是', '有'].includes(text)) return 1;
  if (['0', 'false', 'no', '否', '无'].includes(text)) return 0;
  badRequest('invalid_grid_connection');
  return null;
}

function parseId(value) {
  const num = Number(value);
  return Number.isInteger(num) && num > 0 ? num : null;
}

function levelStatus(value, fallback = 'active') {
  const status = str(value, { max: 20 });
  return LEVEL_STATUS.includes(status) ? status : fallback;
}

// 客户价值分层：按累计成交额自动计算，销售不可手工指定
const CUSTOMER_TYPES = ['residential', 'commercial'];
// 客户合作类型：无 / 其他光伏安装商 / 经销商
const PARTNER_TYPES = ['none', 'installer', 'dealer'];
const GRID_TYPES = ['on_grid', 'off_grid', 'hybrid'];
const RISK_LEVELS = ['low', 'medium', 'high'];

const CUSTOMER_TIERS = {
  strategic: '战略客户',
  key: '重点客户',
  normal: '普通客户',
  dormant: '沉睡客户',
};

/** 订单量与订单总额 → 客户重要性分层（同时满足任一条件即升级） */
function tierOfAmount(amount, orderCount = 0) {
  const total = Number(amount) || 0;
  const count = Number(orderCount) || 0;
  if (total >= 100000 || count >= 10) return 'strategic';
  if (total >= 30000 || count >= 5) return 'key';
  if (count >= 1 || total > 0) return 'normal';
  return 'dormant';
}

/** 按订单记录重算客户订单量、订单总额与重要性分层，订单新增/作废后调用。 */
async function recomputeCustomerTier(conn, customerId) {
  const [[row]] = await conn.query(
    `SELECT COUNT(*) AS cnt, COALESCE(SUM(total_amount), 0) AS amount
     FROM sales_orders WHERE customer_id = ? AND status <> 'cancelled'`,
    [customerId]
  );
  const count = Number(row.cnt) || 0;
  const amount = Number(row.amount) || 0;
  const tier = tierOfAmount(amount, count);
  await conn.query(
    `UPDATE customers SET order_count = ?, order_amount = ?, total_won_amount = ?,
       tier = ?, tier_name = ?, tier_updated_at = NOW()
     WHERE id = ?`,
    [count, amount, amount, tier, CUSTOMER_TIERS[tier], customerId]
  );
  return { order_count: count, order_amount: amount, tier, tier_name: CUSTOMER_TIERS[tier] };
}

/** 线索问卷总分 → 线索质量分级（与商机等级口径一致：80/60/40） */
function quizGradeOf(total) {
  const score = Number(total) || 0;
  if (score >= 80) return 'A';
  if (score >= 60) return 'B';
  if (score >= 40) return 'C';
  return 'D';
}

// 线索资料完善度 / 可转商机判定统一收敛在 ./lead-referrer 的 leadCompleteness（含纯函数单测）。

function tagValue(payload, field, allowed, before, errorCode) {
  if (payload[field] === undefined) return before[field] || null;
  const value = str(payload[field], { max: 20 });
  if (value && !allowed.includes(value)) badRequest(errorCode);
  return value || null;
}

function optionalInt(value, min, max, errorCode) {
  if (value === undefined || value === null || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num)) badRequest(errorCode);
  const int = Math.trunc(num);
  if (int < min || int > max) badRequest(errorCode);
  return int;
}

async function listProspectLevels(db, query = {}) {
  const { page, pageSize, offset } = pageParams(query);
  const where = [];
  const params = [];
  if (query.keyword) {
    where.push(`(l.code LIKE ? OR l.name LIKE ? OR l.name_en LIKE ? OR l.name_km LIKE ?
      OR l.description LIKE ? OR l.description_zh LIKE ? OR l.description_en LIKE ? OR l.description_km LIKE ?)`);
    const like = `%${query.keyword}%`;
    params.push(like, like, like, like, like, like, like, like);
  }
  if (query.status) { where.push('l.status = ?'); params.push(String(query.status)); }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const order = sortClause(query, {
    id: 'l.id', code: 'l.code', name: 'l.name', sort: 'l.sort',
    min_score: 'l.min_score', max_score: 'l.max_score',
    prospect_count: 'prospect_count', status: 'l.status', created_at: 'l.created_at',
  }, 'l.sort ASC, l.id ASC');
  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total FROM prospect_levels l ${clause}`, params
  );
  const [items] = await db.query(
    `SELECT l.*, (SELECT COUNT(*) FROM prospects p WHERE p.level_id = l.id) AS prospect_count
     FROM prospect_levels l ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(items, total, page, pageSize);
}

async function prospectLevelOptions(db) {
  const [items] = await db.query(
    `SELECT id, code, name, name_en, name_km, description, description_zh, description_en, description_km,
            min_score, max_score, recommended_package, response_hours, schedule_policy
     FROM prospect_levels
     WHERE status = 'active' ORDER BY sort ASC, id ASC`
  );
  return { items };
}

/** 商机等级推荐套餐可选列表：仅返回产品主数据中当前启用且在售的套餐 */
async function prospectLevelPackageOptions(db) {
  const [items] = await db.query(
    `SELECT id, code, name, name_en, name_km, spec, sale_price
     FROM products
     WHERE product_type = 'package' AND status = 'active' AND package_status = 'on_sale'
     ORDER BY code ASC, id ASC`
  );
  return { items };
}

async function normalizeRecommendedPackage(executor, value) {
  const code = str(value, { max: 80, field: 'recommended_package' });
  if (!code) return null;
  const [rows] = await executor.query(
    `SELECT code FROM products
     WHERE code = ? AND product_type = 'package' AND status = 'active' AND package_status = 'on_sale'
     LIMIT 1`,
    [code]
  );
  if (!rows.length) badRequest('invalid_recommended_package');
  return rows[0].code;
}

async function createProspectLevel(db, payload, user) {
  const name = str(payload.name, { required: true, max: 80, field: 'name' });
  const nameEn = str(payload.name_en, { max: 120, field: 'name_en' });
  const nameKm = str(payload.name_km, { max: 120, field: 'name_km' });
  const description = str(payload.description, { max: 500, field: 'description' });
  const descriptionZh = str(payload.description_zh, { max: 500, field: 'description_zh' });
  const descriptionEn = str(payload.description_en, { max: 500, field: 'description_en' });
  const descriptionKm = str(payload.description_km, { max: 500, field: 'description_km' });
  const status = levelStatus(payload.status);
  const sort = Number.isFinite(Number(payload.sort)) ? Math.trunc(Number(payload.sort)) : 0;
  const minScore = optionalInt(payload.min_score, 0, 100, 'invalid_score_range');
  const maxScore = optionalInt(payload.max_score, 0, 100, 'invalid_score_range');
  if (minScore !== null && maxScore !== null && minScore > maxScore) badRequest('invalid_score_range');
  const recommendedPackageInput = str(payload.recommended_package, { max: 80, field: 'recommended_package' });
  const responseHours = optionalInt(payload.response_hours, 0, 720, 'invalid_response_hours');
  const schedulePolicy = str(payload.schedule_policy, { max: 255, field: 'schedule_policy' });

  return withTransaction(db, async (conn) => {
    const [dup] = await conn.query('SELECT id FROM prospect_levels WHERE name = ? LIMIT 1', [name]);
    if (dup.length) conflict('prospect_level_exists');
    const recommendedPackage = await normalizeRecommendedPackage(conn, recommendedPackageInput);
    const code = await nextCode(conn, 'prospect_level', 'LV', { width: 4 });
    const [inserted] = await conn.query(
      `INSERT INTO prospect_levels
       (code, name, name_en, name_km, description, description_zh, description_en, description_km,
        sort, min_score, max_score, recommended_package, response_hours, schedule_policy,
        status, created_by, created_by_name)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [code, name, nameEn, nameKm, description, descriptionZh, descriptionEn, descriptionKm,
        sort, minScore, maxScore, recommendedPackage, responseHours, schedulePolicy,
        status, user.id || null, user.name || null]
    );
    const [rows] = await conn.query('SELECT * FROM prospect_levels WHERE id = ?', [inserted.insertId]);
    await record(conn, {
      module: 'project', entity: 'prospect_level', entityId: inserted.insertId,
      action: 'create', actor: { id: user.id, name: user.name }, after: rows[0],
    });
    return rows[0];
  });
}

async function updateProspectLevel(db, id, payload, user) {
  const levelId = parseId(id);
  if (!levelId) notFound('prospect_level_not_found');
  const [rows] = await db.query('SELECT * FROM prospect_levels WHERE id = ? LIMIT 1', [levelId]);
  if (!rows.length) notFound('prospect_level_not_found');
  const before = rows[0];

  const sets = [];
  const params = [];
  let nextName = null;
  if (payload.name !== undefined) {
    nextName = str(payload.name, { required: true, max: 80, field: 'name' });
    sets.push('name = ?');
    params.push(nextName);
  }
  if (payload.name_en !== undefined) {
    sets.push('name_en = ?');
    params.push(str(payload.name_en, { max: 120, field: 'name_en' }));
  }
  if (payload.name_km !== undefined) {
    sets.push('name_km = ?');
    params.push(str(payload.name_km, { max: 120, field: 'name_km' }));
  }
  if (payload.description !== undefined) {
    sets.push('description = ?');
    params.push(str(payload.description, { max: 500, field: 'description' }));
  }
  if (payload.description_zh !== undefined) {
    sets.push('description_zh = ?');
    params.push(str(payload.description_zh, { max: 500, field: 'description_zh' }));
  }
  if (payload.description_en !== undefined) {
    sets.push('description_en = ?');
    params.push(str(payload.description_en, { max: 500, field: 'description_en' }));
  }
  if (payload.description_km !== undefined) {
    sets.push('description_km = ?');
    params.push(str(payload.description_km, { max: 500, field: 'description_km' }));
  }
  if (payload.min_score !== undefined || payload.max_score !== undefined) {
    const minScore = payload.min_score !== undefined
      ? optionalInt(payload.min_score, 0, 100, 'invalid_score_range') : before.min_score;
    const maxScore = payload.max_score !== undefined
      ? optionalInt(payload.max_score, 0, 100, 'invalid_score_range') : before.max_score;
    if (minScore !== null && maxScore !== null && Number(minScore) > Number(maxScore)) {
      badRequest('invalid_score_range');
    }
    if (payload.min_score !== undefined) { sets.push('min_score = ?'); params.push(minScore); }
    if (payload.max_score !== undefined) { sets.push('max_score = ?'); params.push(maxScore); }
  }
  if (payload.recommended_package !== undefined) {
    sets.push('recommended_package = ?');
    params.push(await normalizeRecommendedPackage(db, payload.recommended_package));
  }
  if (payload.response_hours !== undefined) {
    sets.push('response_hours = ?');
    params.push(optionalInt(payload.response_hours, 0, 720, 'invalid_response_hours'));
  }
  if (payload.schedule_policy !== undefined) {
    sets.push('schedule_policy = ?');
    params.push(str(payload.schedule_policy, { max: 255, field: 'schedule_policy' }));
  }
  if (payload.sort !== undefined) {
    sets.push('sort = ?');
    params.push(Number.isFinite(Number(payload.sort)) ? Math.trunc(Number(payload.sort)) : 0);
  }
  if (payload.status !== undefined) {
    sets.push('status = ?');
    params.push(levelStatus(payload.status, before.status));
  }
  if (!sets.length) badRequest('nothing_to_update');
  params.push(levelId);

  return withTransaction(db, async (conn) => {
    if (nextName) {
      const [dup] = await conn.query(
        'SELECT id FROM prospect_levels WHERE name = ? AND id <> ? LIMIT 1', [nextName, levelId]
      );
      if (dup.length) conflict('prospect_level_exists');
    }
    await conn.query(`UPDATE prospect_levels SET ${sets.join(', ')} WHERE id = ?`, params);
    // 名称冗余在商机上，改名时同步，保证列表/详情展示一致
    if (nextName) {
      await conn.query(
        'UPDATE prospects SET level_name = ? WHERE level_id = ?', [nextName, levelId]
      );
    }
    // 分数区间调整后，按问卷总分重新映射所有商机等级，保持等级可维护
    if (payload.min_score !== undefined || payload.max_score !== undefined) {
      await conn.query('UPDATE prospects SET level_id = NULL, level_name = NULL WHERE level_score IS NOT NULL');
      await conn.query(
        `UPDATE prospects p
         JOIN prospect_levels pl
           ON pl.status = 'active' AND pl.min_score IS NOT NULL AND pl.max_score IS NOT NULL
          AND p.level_score BETWEEN pl.min_score AND pl.max_score
         SET p.level_id = pl.id, p.level_name = pl.name
         WHERE p.level_score IS NOT NULL`
      );
    }
    const [afterRows] = await conn.query('SELECT * FROM prospect_levels WHERE id = ?', [levelId]);
    await record(conn, {
      module: 'project', entity: 'prospect_level', entityId: levelId,
      action: 'update', actor: { id: user.id, name: user.name }, before, after: afterRows[0],
    });
    return afterRows[0];
  });
}

async function deleteProspectLevel(db, id, user) {
  const levelId = parseId(id);
  if (!levelId) notFound('prospect_level_not_found');
  const [rows] = await db.query('SELECT * FROM prospect_levels WHERE id = ? LIMIT 1', [levelId]);
  if (!rows.length) notFound('prospect_level_not_found');
  const [[{ total }]] = await db.query(
    'SELECT COUNT(*) AS total FROM prospects WHERE level_id = ?', [levelId]
  );
  if (Number(total) > 0) conflict('prospect_level_in_use');
  await withTransaction(db, async (conn) => {
    await conn.query('DELETE FROM prospect_levels WHERE id = ?', [levelId]);
    await record(conn, {
      module: 'project', entity: 'prospect_level', entityId: levelId,
      action: 'delete', actor: { id: user.id, name: user.name }, before: rows[0],
    });
  });
  return { ok: true };
}

// ---------------------------------------------------------------------------
// 线索
// ---------------------------------------------------------------------------
// 线索可写入状态（2026-12-27 起历史初始态 new/新建 不再允许经接口写入：
// 新线索初始状态由负责人有无自动归一为 unassigned/assigned；存量 new 由迁移 130 收敛。
// 读取/统计侧的兼容白名单见 lead-prospect-stats.js，仍包含 new 以兼容未迁移环境的历史行。）
const LEAD_STATUS = ['unassigned', 'assigned', 'contacted', 'qualified', 'disqualified', 'lost_lead'];
// 旧状态仅作为入参兼容别名
const LEGACY_LEAD_STATUS = { following: 'contacted', converted: 'qualified', lost: 'lost_lead' };

function leadStatusOf(value, fallback = null) {
  const raw = str(value, { max: 20 });
  const status = LEGACY_LEAD_STATUS[raw] || raw;
  return LEAD_STATUS.includes(status) ? status : fallback;
}

async function getLeadRaw(db, id) {
  const leadId = parseId(id);
  if (!leadId) notFound('lead_not_found');
  const [rows] = await db.query('SELECT * FROM leads WHERE id = ? LIMIT 1', [leadId]);
  if (!rows.length) notFound('lead_not_found');
  return rows[0];
}

const LEAD_SOURCES = ['public_pool', 'store_visit', 'field', 'referral', 'online', 'other'];

// 线索意向问卷：5 个维度单选计分，每项 0-20 分，总分 100，自动匹配 A/B/C/D 等级
const QUIZ_FIELDS = ['quiz_willingness', 'quiz_requirement', 'quiz_budget', 'quiz_timeline', 'quiz_authority'];
const QUIZ_MAX_PER_ITEM = 20;

function clampQuizScore(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.min(QUIZ_MAX_PER_ITEM, Math.max(0, Math.round(num)));
}

function hasQuizInput(payload) {
  return QUIZ_FIELDS.some((field) => payload[field] !== undefined
    && payload[field] !== null && payload[field] !== '');
}

/** 汇总问卷分项得分；未作答的维度按 0 分处理，仅 5 题全部作答才输出等级。 */
function quizPayload(payload, before = {}) {
  const values = {};
  let total = 0;
  let answered = 0;
  for (const field of QUIZ_FIELDS) {
    const raw = payload[field] !== undefined ? payload[field] : before[field];
    if (raw !== undefined && raw !== null && raw !== '') answered += 1;
    values[field] = clampQuizScore(raw);
    total += values[field];
  }
  values.quiz_total = total;
  values.quiz_complete = answered === QUIZ_FIELDS.length;
  return values;
}

/** 问卷等级/总分/维度筛选条件，列表与统计接口共用。 */
function quizConditions(query, alias = 'l') {
  const conds = [];
  const params = [];
  if (query.quiz_grade) {
    conds.push(`${alias}.quiz_grade = ?`);
    params.push(String(query.quiz_grade));
  }
  if (query.quiz_min !== undefined && String(query.quiz_min) !== '') {
    conds.push(`${alias}.quiz_total >= ?`);
    params.push(Number(query.quiz_min));
  }
  if (query.quiz_max !== undefined && String(query.quiz_max) !== '') {
    conds.push(`${alias}.quiz_total <= ?`);
    params.push(Number(query.quiz_max));
  }
  // 维度名称白名单校验，避免动态拼接列名被注入
  const dimension = String(query.quiz_dimension || '');
  if (QUIZ_FIELDS.includes(dimension)) {
    if (query.quiz_dim_min !== undefined && String(query.quiz_dim_min) !== '') {
      conds.push(`${alias}.${dimension} >= ?`);
      params.push(Number(query.quiz_dim_min));
    }
    if (query.quiz_dim_max !== undefined && String(query.quiz_dim_max) !== '') {
      conds.push(`${alias}.${dimension} <= ?`);
      params.push(Number(query.quiz_dim_max));
    }
  }
  return { conds, params };
}

function leadSourceOf(payload, fallback = 'store_visit') {
  const source = str(payload.source, { max: 40 }) || fallback;
  if (!LEAD_SOURCES.includes(source)) badRequest('invalid_lead_source');
  return source;
}

/** 负责人必须是本门店的店长/店员；店员只能把线索指定给本人。 */
async function resolveLeadOwner(db, payload, user) {
  let ownerId = parseId(payload.owner_user_id);
  if (user.role === 'store_clerk') ownerId = user.id;
  else if (!ownerId) ownerId = user.id;
  const [rows] = await db.query(
    "SELECT id, name, store_id, role FROM users WHERE id = ? AND status = 'active' LIMIT 1", [ownerId]
  );
  if (!rows.length) badRequest('lead_owner_not_found');
  const owner = rows[0];
  if (!['store_manager', 'store_clerk'].includes(owner.role)) badRequest('invalid_lead_owner');
  if (user.role === 'store_manager' && Number(owner.store_id) !== Number(user.store_id)) {
    fail('store_forbidden', 403);
  }
  return owner;
}

/** 线索提供人必须是同门店有效店员/店长。 */
async function resolveLeadProvider(db, providerUserId, storeId) {
  const providerId = parseId(providerUserId);
  if (!providerId) badRequest('lead_provider_required');
  const [rows] = await db.query(
    "SELECT id, name, store_id, role FROM users WHERE id = ? AND status = 'active' LIMIT 1",
    [providerId]
  );
  if (!rows.length) notFound('lead_provider_not_found');
  const provider = rows[0];
  if (!['store_manager', 'store_clerk'].includes(provider.role)) badRequest('invalid_lead_provider');
  if (Number(provider.store_id) !== Number(storeId)) badRequest('lead_provider_store_mismatch');
  return provider;
}

/** 提供人或跟进负责人发生变化时写系统移交日志；仅角色真实变化才记录。 */
async function writeLeadTransfer(conn, before, after, reason, user) {
  const providerChanged = Number(before.provider_user_id || 0) !== Number(after.provider_user_id || 0);
  const ownerChanged = Number(before.owner_user_id || 0) !== Number(after.owner_user_id || 0);
  if (!providerChanged && !ownerChanged) return;
  await conn.query(
    `INSERT INTO lead_transfers
     (lead_id, store_id, from_provider_id, from_provider_name, to_provider_id, to_provider_name,
      from_owner_id, from_owner_name, to_owner_id, to_owner_name, reason, created_by, created_by_name)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [before.id, after.store_id || before.store_id,
      before.provider_user_id || null, before.provider_user_name || null,
      after.provider_user_id || null, after.provider_user_name || null,
      before.owner_user_id || null, before.owner_user_name || null,
      after.owner_user_id || null, after.owner_user_name || null,
      reason || null, user.id, user.name]
  );
}

/** 管理员创建线索必须指定门店；店长/店员固定归属本人门店。 */
async function resolveLeadStore(conn, storeId, user) {
  if (!isAdmin(user)) return Number(user.store_id);
  const target = Number(storeId || 0);
  if (!target) badRequest('store_required');
  const [rows] = await conn.query('SELECT id FROM stores WHERE id = ? LIMIT 1', [target]);
  if (!rows.length) badRequest('store_not_found');
  return target;
}

/**
 * 线索创建按角色自动进入认领流程：
 *   管理员创建 → 待店长认领；店长创建 → 本店店员认领池；店员创建 → 直接归属本人。
 */
async function createLead(db, payload, user) {
  const contactName = str(payload.contact_name, { max: 120 });
  const phone = normalizePhone(payload.phone);
  const telegram = str(payload.telegram, { max: 120 });
  const whatsapp = str(payload.whatsapp, { max: 120 });
  const wechat = str(payload.wechat, { max: 120 });
  const referrer = normalizeReferrerInput(payload, { partial: true });
  const contactPayload = {
    contact_name: contactName, phone, telegram, whatsapp, wechat, ...referrer,
  };
  if (!hasCompleteLeadContact(contactPayload)) badRequest('lead_contact_info_required');
  const customerInfoComplete = isCustomerInfoComplete(contactPayload);
  // leads.contact_name 为 NOT NULL：仅登记中间人时，用中间人姓名作为线索列表显示名。
  const leadDisplayName = contactName || referrer.referrer_name;
  const intent = str(payload.intent, { max: 1000, field: 'intent' });
  const requestedStatus = leadStatusOf(payload.status);
  const remark = str(payload.remark, { max: 500 });
  const source = leadSourceOf(payload);
  const isClerk = user.role === 'store_clerk';
  // 线索阶段不做问卷：问卷在转商机时填写，用于确定商机等级
  const quiz = null;

  return withTransaction(db, async (conn) => {
    const storeId = await resolveLeadStore(conn, payload.store_id, user);
    if (!storeId) badRequest('store_required');
    // 2026-12-27 起线索不再由界面单独维护「提供人」：provider_user_id 始终默认记为创建人，
    // 仅保留字段用于历史数据/通知受众兼容；线索提成主体统一为线索负责人（owner）或转化操作人。
    const provider = { id: user.id, name: user.name };
    // 5 题全部作答后才根据总分自动输出线索质量分级
    const quizGrade = quiz && quiz.quiz_complete ? quizGradeOf(quiz.quiz_total) : null;
    let claimStage = isClerk ? 'claimed' : (isAdmin(user) ? 'manager' : 'clerk');
    const mode = isClerk ? 'self' : 'public';
    // 销售店员创建：负责人默认本人，线索直接已分配。
    let owner = isClerk ? { id: user.id, name: user.name, store_id: user.store_id } : null;
    // 店长/系统管理员创建时可直接指定线索负责人：指定后立即归属并进入已分配，
    // 不再需要创建后再走一次「分配」编辑；未指定则维持门店认领池流程。
    if (!isClerk && payload.owner_user_id !== undefined
      && payload.owner_user_id !== null && payload.owner_user_id !== '') {
      const assignedOwner = await resolveLeadOwner(conn, payload, user);
      if (Number(assignedOwner.store_id) !== Number(storeId)) fail('store_forbidden', 403);
      owner = { id: assignedOwner.id, name: assignedOwner.name, store_id: assignedOwner.store_id };
      claimStage = 'claimed';
    }
    // 状态不变量：已有负责人时新建/未分配/空状态统一纠正为已分配；
    // 显式选择的推进状态（已联系/已合格/不合格/流失）予以保留。
    let status = requestedStatus;
    if (owner && (!status || status === 'new' || status === 'unassigned')) status = 'assigned';
    if (!status) status = owner ? 'assigned' : 'unassigned';
    if (status === 'qualified' && !owner) badRequest('lead_owner_required');

    // 客户资料唯一：优先按 customer_id 关联；未指定时按同门店手机号自动匹配已有客户并回填资料。
    // 同一客户允许存在多条独立线索（可归属不同销售），因此不再按电话硬性拦截。
    let customer = await resolveLeadCustomer(conn, payload.customer_id, user);
    if (!customer && phone) customer = await matchCustomerByPhone(conn, storeId, phone);
    // 创建线索时由销售人员选择是否把线索中的客户数据同步到客户档案；
    // 仅中间人信息齐全、客户信息不齐全时不创建/更新客户档案。
    const syncProfile = customerInfoComplete
      && Boolean(payload.sync_customer_profile ?? payload.create_customer);
    if (syncProfile) {
      const customerOwnerId = owner ? owner.id : (user.role === 'store_manager' ? user.id : null);
      const customerOwnerName = owner ? owner.name : (customerOwnerId ? user.name : null);
      if (customer || customerOwnerId) {
        customer = await syncLeadCustomerProfile(conn, {
          id: null, store_id: storeId, customer_id: customer ? customer.id : null,
          contact_name: contactName, phone, telegram, whatsapp, wechat,
          owner_user_id: customerOwnerId, owner_user_name: customerOwnerName,
        }, user);
      }
    }
    const finalName = customer ? customer.name : leadDisplayName;
    const finalPhone = customer ? (customer.phone || '') : (phone || '');
    const finalTelegram = customer ? customer.telegram : telegram;
    const finalWhatsapp = customer ? customer.whatsapp : whatsapp;
    const finalWechat = customer ? customer.wechat : wechat;

    const leadNo = await nextCode(conn, 'lead', 'LD', { period: dayPeriod(), separator: '-', width: 4 });
    const [inserted] = await conn.query(
      `INSERT INTO leads
       (lead_no, store_id, contact_name, phone, telegram, whatsapp, wechat,
        referrer_name, referrer_contact, referrer_relationship,
        intent, status, lead_mode, claim_stage, source,
        owner_user_id, owner_user_name, provider_user_id, provider_user_name, claimed_by, claimed_by_name, claimed_at,
        quiz_willingness, quiz_requirement, quiz_budget, quiz_timeline, quiz_authority, quiz_total, quiz_grade,
        customer_id, remark, created_by, created_by_name)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [leadNo, storeId, finalName, finalPhone, finalTelegram, finalWhatsapp, finalWechat,
        referrer.referrer_name, referrer.referrer_contact, referrer.referrer_relationship,
        intent, status, mode, claimStage, source,
        owner ? owner.id : null, owner ? owner.name : null, provider.id, provider.name,
        isClerk ? user.id : null, isClerk ? user.name : null, isClerk ? new Date() : null,
        quiz ? quiz.quiz_willingness : null, quiz ? quiz.quiz_requirement : null,
        quiz ? quiz.quiz_budget : null, quiz ? quiz.quiz_timeline : null,
        quiz ? quiz.quiz_authority : null, quiz ? quiz.quiz_total : null, quizGrade,
        customer ? customer.id : null, remark, user.id, user.name]
    );
    const [rows] = await conn.query('SELECT * FROM leads WHERE id = ?', [inserted.insertId]);
    if (Number(provider.id) !== Number(user.id)) {
      await conn.query(
        `INSERT INTO lead_transfers
         (lead_id, store_id, to_provider_id, to_provider_name, to_owner_id, to_owner_name,
          reason, created_by, created_by_name)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        [inserted.insertId, storeId, provider.id, provider.name,
          owner ? owner.id : null, owner ? owner.name : null,
          '创建线索时指定线索提供人', user.id, user.name]
      );
    }
    await record(conn, {
      module: 'project', entity: 'lead', entityId: inserted.insertId,
      action: 'create', actor: { id: user.id, name: user.name }, after: rows[0],
    });
    return rows[0];
  });
}

/**
 * 认领线索：
 *   店长认领管理员创建的线索 → 流转到本店店员认领池；
 *   店员认领本店待店员认领的线索 → 负责人变为本人。
 */
/**
 * 认领线索：
 *   - 店长：把自己门店待店长认领的线索释放到店员认领池（不直接归属）
 *   - 店员：提交认领申请，等待店长审批通过后才完成归属
 */
async function claimLead(db, id, user) {
  if (!['store_manager', 'store_clerk'].includes(user.role)) fail('lead_claim_forbidden', 403);
  const leadId = parseId(id);
  if (!leadId) notFound('lead_not_found');
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM leads WHERE id = ? FOR UPDATE', [leadId]);
    if (!rows.length) notFound('lead_not_found');
    const lead = rows[0];
    if (Number(lead.store_id) !== Number(user.store_id)) fail('store_forbidden', 403);
    if (lead.owner_user_id) fail('lead_already_claimed', 409);
    if (['qualified', 'lost_lead', 'disqualified'].includes(lead.status)) fail('lead_claim_unavailable', 409);

    if (user.role === 'store_manager') {
      if (lead.claim_stage !== 'manager') fail('lead_claim_stage_invalid', 409);
      await conn.query(
        `UPDATE leads SET claim_stage = 'clerk', status = 'unassigned',
          claimed_by = ?, claimed_by_name = ?, claimed_at = NOW()
         WHERE id = ? AND claim_stage = 'manager' AND owner_user_id IS NULL`,
        [user.id, user.name, leadId]
      );
      const [afterRows] = await conn.query('SELECT * FROM leads WHERE id = ?', [leadId]);
      await record(conn, {
        module: 'project', entity: 'lead', entityId: leadId, action: 'claim',
        actor: { id: user.id, name: user.name },
        before: { owner_user_id: null, claim_stage: lead.claim_stage },
        after: { owner_user_id: null, claim_stage: afterRows[0].claim_stage },
      });
      return afterRows[0];
    }

    if (lead.claim_stage !== 'clerk') fail('lead_claim_stage_invalid', 409);
    const [pending] = await conn.query(
      "SELECT id FROM lead_claim_requests WHERE lead_id = ? AND status = 'pending' LIMIT 1", [leadId]
    );
    if (pending.length) fail('lead_claim_pending', 409);
    const [inserted] = await conn.query(
      `INSERT INTO lead_claim_requests
         (lead_id, lead_no, store_id, contact_name, phone, requested_by, requested_by_name)
       VALUES (?,?,?,?,?,?,?)`,
      [lead.id, lead.lead_no, lead.store_id, lead.contact_name, lead.phone || null, user.id, user.name]
    );
    await record(conn, {
      module: 'project', entity: 'lead', entityId: leadId, action: 'claim_request',
      actor: { id: user.id, name: user.name },
      after: { claim_request_id: inserted.insertId, store_id: Number(lead.store_id) },
    });
    return {
      id: Number(lead.id),
      lead_id: Number(lead.id),
      claim_request_id: Number(inserted.insertId),
      status: 'pending',
      lead_no: lead.lead_no,
      contact_name: lead.contact_name,
      store_id: Number(lead.store_id),
      requested_by: Number(user.id),
      requested_by_name: user.name,
    };
  });
}

/** 店长审批线索认领申请：通过后线索归属申请人；同线索其他待审批申请一并驳回。 */
async function reviewLeadClaimRequest(db, id, approve, payload, user) {
  if (!['admin', 'store_manager'].includes(user.role)) fail('approval_forbidden', 403);
  const requestId = Number(id);
  if (!requestId) notFound('lead_claim_request_not_found');
  const remark = str(payload.remark, { max: 255 });
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      'SELECT * FROM lead_claim_requests WHERE id = ? FOR UPDATE', [requestId]
    );
    if (!rows.length) notFound('lead_claim_request_not_found');
    const request = rows[0];
    if (request.status !== 'pending') fail('lead_claim_request_processed', 409);
    if (user.role !== 'admin' && Number(request.store_id) !== Number(user.store_id)) {
      fail('store_forbidden', 403);
    }
    const [leads] = await conn.query('SELECT * FROM leads WHERE id = ? FOR UPDATE', [request.lead_id]);
    if (!leads.length) notFound('lead_not_found');
    const lead = leads[0];

    if (approve) {
      if (lead.owner_user_id) fail('lead_already_claimed', 409);
      if (['qualified', 'lost_lead', 'disqualified'].includes(lead.status)) fail('lead_claim_unavailable', 409);
      await conn.query(
        `UPDATE leads SET owner_user_id = ?, owner_user_name = ?, claim_stage = 'claimed',
           status = 'assigned',
           claimed_by = ?, claimed_by_name = ?, claimed_at = NOW()
         WHERE id = ? AND owner_user_id IS NULL`,
        [request.requested_by, request.requested_by_name,
          request.requested_by, request.requested_by_name, lead.id]
      );
      await writeLeadTransfer(conn, lead, {
        ...lead, owner_user_id: request.requested_by, owner_user_name: request.requested_by_name,
      }, '线索认领审批通过', user);
      await conn.query(
        `UPDATE lead_claim_requests
         SET status = 'rejected', reviewed_by = ?, reviewed_by_name = ?, reviewed_at = NOW(),
             review_remark = '线索已归属其他申请人'
         WHERE lead_id = ? AND status = 'pending' AND id <> ?`,
        [user.id, user.name, lead.id, requestId]
      );
    }
    await conn.query(
      `UPDATE lead_claim_requests
       SET status = ?, reviewed_by = ?, reviewed_by_name = ?, reviewed_at = NOW(), review_remark = ?
       WHERE id = ?`,
      [approve ? 'approved' : 'rejected', user.id, user.name, remark || null, requestId]
    );
    await record(conn, {
      module: 'project', entity: 'lead_claim_request', entityId: requestId,
      action: approve ? 'approve' : 'reject',
      actor: { id: user.id, name: user.name },
      before: { status: 'pending' },
      after: { status: approve ? 'approved' : 'rejected', lead_id: Number(lead.id) },
    });
    return {
      request_id: requestId,
      lead_id: Number(lead.id),
      lead_no: lead.lead_no,
      contact_name: lead.contact_name,
      status: approve ? 'approved' : 'rejected',
      requested_by: Number(request.requested_by),
      requested_by_name: request.requested_by_name,
      store_id: Number(request.store_id),
      provider_user_id: lead.provider_user_id || null,
      created_by: lead.created_by || null,
      owner_user_id: approve ? Number(request.requested_by) : (lead.owner_user_id ? Number(lead.owner_user_id) : null),
      owner_user_name: approve ? request.requested_by_name : lead.owner_user_name,
    };
  });
}

async function listLeads(db, query, user) {
  const { page, pageSize, offset } = pageParams(query);
  const filter = leadFilter(user, 'l');
  const where = [];
  const params = [];
  if (filter.sql) { where.push(filter.sql); params.push(...filter.params); }
  if (query.status) { where.push('l.status = ?'); params.push(String(query.status)); }
  // 默认隐藏已流失线索；显式 status=lost_lead 或 include_lost=1 时可手动查询
  else if (String(query.include_lost || '') !== '1') { where.push("l.status <> 'lost_lead'"); }
  if (query.owner_user_id) { where.push('l.owner_user_id = ?'); params.push(Number(query.owner_user_id)); }
  if (query.provider_user_id) { where.push('l.provider_user_id = ?'); params.push(Number(query.provider_user_id)); }
  if (query.lead_mode) { where.push('l.lead_mode = ?'); params.push(String(query.lead_mode)); }
  if (query.claim_stage) { where.push('l.claim_stage = ?'); params.push(String(query.claim_stage)); }
  if (query.source) { where.push('l.source = ?'); params.push(String(query.source)); }
  if (String(query.unassigned || '') === '1') where.push('l.owner_user_id IS NULL');
  // 仅看可转商机：与 leadCompleteness 的五个计分项同口径（客户/中间人信息组、意向、来源、负责人、备注）。
  // 「状态=已合格」是转化动作门禁而非资料门禁：前端点 Convert 时会自动补置 qualified，
  // 故筛选不再强制状态，避免出现“资料 100% 却在可转列表中查不到”的矛盾。
  if (String(query.convertible || '') === '1') {
    where.push(`(
      (CHAR_LENGTH(TRIM(COALESCE(l.contact_name, ''))) > 0
        AND (CHAR_LENGTH(TRIM(COALESCE(l.phone, ''))) > 0
          OR CHAR_LENGTH(TRIM(COALESCE(l.telegram, ''))) > 0
          OR CHAR_LENGTH(TRIM(COALESCE(l.whatsapp, ''))) > 0
          OR CHAR_LENGTH(TRIM(COALESCE(l.wechat, ''))) > 0))
      OR (CHAR_LENGTH(TRIM(COALESCE(l.referrer_name, ''))) > 0
        AND CHAR_LENGTH(TRIM(COALESCE(l.referrer_contact, ''))) > 0
        AND CHAR_LENGTH(TRIM(COALESCE(l.referrer_relationship, ''))) > 0)
    )`);
    where.push("CHAR_LENGTH(TRIM(COALESCE(l.intent, ''))) >= 5");
    where.push("CHAR_LENGTH(TRIM(COALESCE(l.source, ''))) > 0");
    where.push('l.owner_user_id IS NOT NULL');
    where.push("CHAR_LENGTH(TRIM(COALESCE(l.remark, ''))) >= 1");
  }
  if (query.store_id && isAdmin(user)) { where.push('l.store_id = ?'); params.push(Number(query.store_id)); }
  // 问卷等级 / 总分 / 维度得分筛选
  const quizCond = quizConditions(query, 'l');
  where.push(...quizCond.conds);
  params.push(...quizCond.params);
  if (query.keyword) {
    const keyword = String(query.keyword);
    const like = `%${keyword}%`;
    // 介绍人（外部引荐人）姓名/联系方式同样可检索，方便按介绍来源反查线索
    const phoneCond = phoneKeywordCondition('l.phone', keyword);
    if (phoneCond) {
      where.push(`(l.lead_no LIKE ? OR l.contact_name LIKE ? OR l.phone LIKE ? OR l.intent LIKE ?
        OR l.referrer_name LIKE ? OR l.referrer_contact LIKE ?
        OR ${phoneCond.sql})`);
      params.push(like, like, like, like, like, like, ...phoneCond.params);
    } else {
      where.push(`(l.lead_no LIKE ? OR l.contact_name LIKE ? OR l.phone LIKE ? OR l.intent LIKE ?
        OR l.referrer_name LIKE ? OR l.referrer_contact LIKE ?)`);
      params.push(like, like, like, like, like, like);
    }
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const order = sortClause(query, {
    id: 'l.id', lead_no: 'l.lead_no', contact_name: 'l.contact_name', phone: 'l.phone',
    telegram: 'l.telegram',
    whatsapp: 'l.whatsapp',
    wechat: 'l.wechat',
    quiz_total: 'l.quiz_total', quiz_grade: 'l.quiz_grade',
    status: 'l.status', owner_user_name: 'l.owner_user_name', provider_user_name: 'l.provider_user_name',
    created_at: 'l.created_at',
  }, 'l.id DESC');
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM leads l ${clause}`, params);
  const [items] = await db.query(
    `SELECT l.*, s.name AS store_name, c.code AS customer_code,
            (SELECT pr.id FROM prospects pr WHERE pr.lead_id = l.id LIMIT 1) AS prospect_id,
            (SELECT r.id FROM lead_claim_requests r
             WHERE r.lead_id = l.id AND r.status = 'pending'
             ORDER BY r.id DESC LIMIT 1) AS pending_claim_request_id,
            (SELECT r.requested_by_name FROM lead_claim_requests r
             WHERE r.lead_id = l.id AND r.status = 'pending'
             ORDER BY r.id DESC LIMIT 1) AS pending_claim_by_name,
            (SELECT cr.id FROM prospect_conversion_requests cr
             WHERE cr.lead_id = l.id AND cr.status = 'pending'
             ORDER BY cr.id DESC LIMIT 1) AS pending_conversion_id,
            (SELECT cr.request_no FROM prospect_conversion_requests cr
             WHERE cr.lead_id = l.id AND cr.status = 'pending'
             ORDER BY cr.id DESC LIMIT 1) AS pending_conversion_no
     FROM leads l
     LEFT JOIN stores s ON s.id = l.store_id
     LEFT JOIN customers c ON c.id = l.customer_id
     ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  // 附带资料完整度与可转商机判断，供列表/详情提示销售完善
  const decorated = items.map((item) => ({ ...item, ...leadCompleteness(item) }));
  return paged(decorated, total, page, pageSize);
}

/**
 * 录线索时检查疑似重复（仅提醒不拦截，保存前前端二次确认）：
 *  - 线索：销售可见范围内（店员为本店）按规范化电话 / Telegram / WhatsApp / 微信 / 联系人姓名
 *    匹配未流失、未判不合格的线索；
 *  - 客户档案：Customer Profile 已对销售全局开放，按电话与各联系方式跨门店命中已有客户，
 *    便于销售直接复用档案、避免重复录入。
 */
async function checkDuplicateLeads(db, query, user) {
  const phoneRaw = str(query.phone, { max: 40 });
  const contactName = str(query.contact_name, { max: 120 });
  const telegram = str(query.telegram, { max: 120 });
  const whatsapp = str(query.whatsapp, { max: 120 });
  const wechat = str(query.wechat, { max: 120 });
  const excludeId = Number(query.exclude_id || 0);
  if (!phoneRaw && !contactName && !telegram && !whatsapp && !wechat) {
    return { items: [], customers: [], total: 0 };
  }
  const storeId = isAdmin(user) ? Number(query.store_id || 0) : Number(user.store_id || 0);
  if (!storeId && !isAdmin(user)) return { items: [], customers: [], total: 0 };

  // 联系方式归一化：忽略大小写、首尾空白与 @ 前缀
  const channelCond = (column, value) => [
    `LOWER(REPLACE(TRIM(${column}), '@', '')) = LOWER(REPLACE(TRIM(?), '@', ''))`,
    [value],
  ];

  const where = [];
  const params = [];
  if (storeId) { where.push('l.store_id = ?'); params.push(storeId); }
  if (excludeId) { where.push('l.id <> ?'); params.push(excludeId); }
  where.push("l.status NOT IN ('lost_lead', 'disqualified')");
  const matches = [];
  if (phoneRaw) {
    const phoneCond = phoneMatchCondition('l.phone', phoneRaw);
    if (phoneCond) {
      matches.push(phoneCond.sql);
      params.push(...phoneCond.params);
    }
  }
  for (const [column, value] of [['l.telegram', telegram], ['l.whatsapp', whatsapp], ['l.wechat', wechat]]) {
    if (value) {
      const [sql, p] = channelCond(column, value);
      matches.push(sql);
      params.push(...p);
    }
  }
  if (contactName) {
    matches.push('l.contact_name = ?');
    params.push(contactName);
  }
  let items = [];
  if (matches.length) {
    where.push(`(${matches.join(' OR ')})`);
    const [rows] = await db.query(
      `SELECT l.id, l.lead_no, l.contact_name, l.phone, l.telegram, l.whatsapp, l.wechat,
              l.status, l.source, l.owner_user_name, l.provider_user_name, l.store_id,
              s.name AS store_name, l.created_at
       FROM leads l LEFT JOIN stores s ON s.id = l.store_id
       WHERE ${where.join(' AND ')} ORDER BY l.id DESC LIMIT 10`,
      params
    );
    items = rows;
  }

  // 全局客户档案命中（跨门店，不限定 store_id）
  const customerConds = [];
  const customerParams = [];
  if (phoneRaw) {
    const phoneCond = phoneMatchCondition('c.phone', phoneRaw);
    if (phoneCond) {
      customerConds.push(phoneCond.sql);
      customerParams.push(...phoneCond.params);
    }
  }
  for (const [column, value] of [['c.telegram', telegram], ['c.whatsapp', whatsapp], ['c.wechat', wechat]]) {
    if (value) {
      const [sql, p] = channelCond(column, value);
      customerConds.push(sql);
      customerParams.push(...p);
    }
  }
  let customers = [];
  if (customerConds.length) {
    const [rows] = await db.query(
      `SELECT c.id, c.code, c.name, c.phone, c.telegram, c.whatsapp, c.wechat,
              c.store_id, c.owner_user_name, s.name AS store_name
       FROM customers c LEFT JOIN stores s ON s.id = c.store_id
       WHERE ${customerConds.join(' OR ')} ORDER BY c.id DESC LIMIT 5`,
      customerParams
    );
    customers = rows;
  }
  return { items, customers, total: items.length + customers.length };
}

/** 线索问卷统计：按等级分布 + 各维度平均/最高/最低分，支持等级与维度筛选。 */
async function leadQuizStats(db, query, user) {
  const filter = leadFilter(user, 'l');
  const where = ['l.quiz_total IS NOT NULL'];
  const params = [];
  if (filter.sql) { where.push(filter.sql); params.push(...filter.params); }
  const quizCond = quizConditions(query, 'l');
  where.push(...quizCond.conds);
  params.push(...quizCond.params);
  const clause = `WHERE ${where.join(' AND ')}`;

  const [[summary]] = await db.query(
    `SELECT COUNT(*) AS total, AVG(l.quiz_total) AS avg_total FROM leads l ${clause}`, params
  );
  const [gradeRows] = await db.query(
    `SELECT l.quiz_grade AS grade, COUNT(*) AS total
     FROM leads l ${clause}
     GROUP BY l.quiz_grade
     ORDER BY l.quiz_grade IS NULL, l.quiz_grade`, params
  );
  const [dimRow] = await db.query(
    `SELECT ${QUIZ_FIELDS.map((field) => `AVG(l.${field}) AS ${field}_avg,
        MIN(l.${field}) AS ${field}_min, MAX(l.${field}) AS ${field}_max`).join(', ')}
     FROM leads l ${clause}`, params
  );
  const round = (value) => (value === null || value === undefined ? null : Number(Number(value).toFixed(1)));
  return {
    total: Number(summary.total || 0),
    avg_total: round(summary.avg_total),
    grades: gradeRows.map((row) => ({
      grade: row.grade || null,
      total: Number(row.total),
    })),
    dimensions: QUIZ_FIELDS.map((field) => ({
      key: field,
      avg: round(dimRow[0][`${field}_avg`]),
      min: dimRow[0][`${field}_min`],
      max: dimRow[0][`${field}_max`],
    })),
  };
}

async function listLeadOwners(db, user) {
  const params = [];
  let storeWhere = '';
  if (!isAdmin(user)) { storeWhere = 'AND u.store_id = ?'; params.push(user.store_id); }
  const [items] = await db.query(
    `SELECT u.id, u.name, u.username, u.role, u.store_id, s.name AS store_name
     FROM users u LEFT JOIN stores s ON s.id = u.store_id
     WHERE u.role IN ('store_manager','store_clerk') AND u.status = 'active' ${storeWhere}
     ORDER BY u.id`, params
  );
  return { items };
}

/** 线索关联的客户必须存在于当前用户可访问的客户范围内。 */
async function resolveLeadCustomer(db, customerId, user) {
  const id = parseId(customerId);
  if (!id) return null;
  const [rows] = await db.query(
    `SELECT id, code, name, phone, email, telegram, whatsapp, wechat, address,
            store_id, owner_user_id, created_by
     FROM customers WHERE id = ? LIMIT 1`,
    [id]
  );
  if (!rows.length) badRequest('customer_not_found');
  const customer = rows[0];
  // Customer Profile 已对所有销售人员全局开放：线索可关联任意门店的已有客户档案
  return customer;
}

/**
 * 按规范化手机号查重客户档案（电话号码唯一）：兼容本地 0 开头与国际 +855 写法。
 * storeId 仅作为多门店命中时的优先排序，不限制跨门店查重。
 */
/**
 * 客户档案查重：优先按规范化手机号全局匹配；未填写手机号时按姓名精确匹配（同门店优先）。
 * 用于门店开单手动填写客户信息时判断是否已有客户档案，避免重复建档。
 */
async function findCustomerDuplicate(db, data = {}) {
  const phone = normalizePhone(data.phone);
  const storeId = Number(data.store_id || 0) || null;
  if (phone) return findCustomerByPhone(db, phone, storeId);
  const name = str(data.name, { max: 120 });
  if (!name) return null;
  const params = [name];
  let order = 'ORDER BY id';
  if (storeId) {
    order = 'ORDER BY (store_id = ?) DESC, id';
    params.push(storeId);
  }
  const [rows] = await db.query(
    `SELECT id, code, name, phone, email, address, store_id, owner_user_id, created_by
     FROM customers WHERE LOWER(TRIM(name)) = LOWER(?) ${order} LIMIT 1`,
    params
  );
  return rows[0] || null;
}

async function checkCustomerDuplicates(db, query = {}, user = {}) {
  const storeId = Number(query.store_id || user.store_id || 0) || null;
  const customer = await findCustomerDuplicate(db, {
    name: query.name,
    phone: query.phone,
    store_id: storeId,
  });
  if (!customer) return { matched: false, customer: null };
  const [stores] = await db.query('SELECT name FROM stores WHERE id = ? LIMIT 1', [customer.store_id]);
  return {
    matched: true,
    customer: { ...customer, store_name: stores[0]?.name || '' },
  };
}

async function findCustomerByPhone(db, phone, storeId = null, excludeId = null) {
  const condition = phoneMatchCondition('phone', phone);
  if (!condition) return null;
  const where = [condition.sql];
  const params = [...condition.params];
  if (excludeId) { where.push('id <> ?'); params.push(Number(excludeId)); }
  let order = 'ORDER BY id';
  if (storeId) {
    order = 'ORDER BY (store_id = ?) DESC, id';
    params.push(Number(storeId));
  }
  const [rows] = await db.query(
    `SELECT id, code, name, phone, email, telegram, whatsapp, wechat, address,
            store_id, owner_user_id, created_by
     FROM customers WHERE ${where.join(' AND ')} ${order} LIMIT 1`,
    params
  );
  return rows[0] || null;
}

/**
 * 按规范化手机号全局匹配唯一客户档案（客户档案跨门店全局唯一），用于录线索时自动回填客户资料。
 * storeId 入参仅为兼容旧调用签名，不再参与过滤。
 */
async function matchCustomerByPhone(db, storeId, phone) {
  const condition = phoneMatchCondition('phone', phone);
  if (!condition) return null;
  const [rows] = await db.query(
    `SELECT id, code, name, phone, email, telegram, whatsapp, wechat, address,
            store_id, owner_user_id, created_by
     FROM customers WHERE ${condition.sql} ORDER BY id LIMIT 1`,
    condition.params
  );
  return rows[0] || null;
}

// ---------------------------------------------------------------------------
// 重复机会仲裁：同一客户多条线索中，只有被判定为独立机会的线索才能转商机、
// 计业绩；判定重复则关闭新线索，避免同一业务机会被重复计入业绩。
// ---------------------------------------------------------------------------
async function listDuplicateArbitrations(db, query, user) {
  const { page, pageSize, offset } = pageParams(query);
  const where = [];
  const params = [];
  const filter = storeFilter(user, 'a.store_id');
  if (filter.sql) { where.push(filter.sql); params.push(...filter.params); }
  const status = str(query.status, { max: 20 }) || 'pending';
  if (status !== 'all') { where.push('a.status = ?'); params.push(status); }
  if (query.keyword) {
    where.push('(a.lead_no LIKE ? OR a.prospect_no LIKE ? OR a.customer_name LIKE ? OR a.customer_code LIKE ?)');
    const like = `%${query.keyword}%`;
    params.push(like, like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const order = sortClause(query, {
    id: 'a.id', lead_no: 'a.lead_no', prospect_no: 'a.prospect_no',
    status: 'a.status', created_at: 'a.created_at',
  }, 'a.id DESC');
  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total FROM lead_duplicate_arbitrations a ${clause}`, params
  );
  const [items] = await db.query(
    `SELECT a.*, s.name AS store_name
     FROM lead_duplicate_arbitrations a
     LEFT JOIN stores s ON s.id = a.store_id
     ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(items, total, page, pageSize);
}

/** 店长/管理员判定：duplicate=关闭重复线索；independent=允许作为独立机会继续推进。 */
async function reviewDuplicateArbitration(db, id, decision, payload, user) {
  if (!['store_manager', 'admin'].includes(user.role)) fail('arbitration_forbidden', 403);
  if (!['duplicate', 'independent'].includes(decision)) badRequest('invalid_arbitration_decision');
  const arbitrationId = Number(id);
  if (!arbitrationId) notFound('arbitration_not_found');
  const remark = str(payload.remark, { max: 500 });

  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      'SELECT * FROM lead_duplicate_arbitrations WHERE id = ? FOR UPDATE', [arbitrationId]
    );
    if (!rows.length) notFound('arbitration_not_found');
    const arbitration = rows[0];
    if (arbitration.status !== 'pending') fail('arbitration_processed', 409);
    if (!isAdmin(user) && Number(arbitration.store_id) !== Number(user.store_id)) {
      fail('store_forbidden', 403);
    }
    const status = decision === 'duplicate' ? 'closed_duplicate' : 'independent';
    await conn.query(
      `UPDATE lead_duplicate_arbitrations
       SET status = ?, reviewed_by = ?, reviewed_by_name = ?, reviewed_at = NOW(), review_remark = ?
       WHERE id = ?`,
      [status, user.id, user.name, remark || null, arbitrationId]
    );
    if (decision === 'duplicate') {
      await conn.query(
        `UPDATE leads SET status = 'disqualified', remark = CONCAT(COALESCE(remark, ''), ?)
         WHERE id = ? AND status NOT IN ('lost_lead', 'disqualified')
           AND NOT EXISTS (SELECT 1 FROM prospects p WHERE p.lead_id = leads.id)`,
        [`；重复机会仲裁关闭（仲裁单 #${arbitrationId}）`, arbitration.lead_id]
      );
    }
    await record(conn, {
      module: 'project', entity: 'lead_duplicate_arbitration', entityId: arbitrationId,
      action: decision === 'duplicate' ? 'close_duplicate' : 'allow_independent',
      actor: { id: user.id, name: user.name },
      before: { status: 'pending' },
      after: {
        status, lead_id: Number(arbitration.lead_id),
        prospect_id: arbitration.prospect_id ? Number(arbitration.prospect_id) : null,
        remark: remark || null,
      },
    });
    return {
      id: arbitrationId, status, decision,
      lead_id: Number(arbitration.lead_id), lead_no: arbitration.lead_no,
      prospect_id: arbitration.prospect_id ? Number(arbitration.prospect_id) : null,
      store_id: Number(arbitration.store_id),
      new_owner_user_id: arbitration.new_owner_user_id ? Number(arbitration.new_owner_user_id) : null,
    };
  });
}

// ---------------------------------------------------------------------------
// 销售离职移交：未完成线索/商机与在服务客户批量转给同店接任销售。
// 已成交商机、已关闭/已退款客户保留在原销售名下，保证历史业绩不漂移。
// ---------------------------------------------------------------------------
const HANDOVER_LEAD_EXCLUDE = ['lost_lead', 'disqualified'];
const HANDOVER_PROSPECT_EXCLUDE = ['won', 'lost'];

async function resolveHandoverUser(db, userId, user) {
  const targetId = Number(userId || 0);
  if (!targetId) badRequest('user_required');
  const [rows] = await db.query(
    'SELECT id, name, role, store_id, status FROM users WHERE id = ? LIMIT 1', [targetId]
  );
  if (!rows.length) notFound('user_not_found');
  const target = rows[0];
  if (!['store_manager', 'store_clerk'].includes(target.role)) badRequest('invalid_handover_role');
  if (!isAdmin(user) && Number(target.store_id) !== Number(user.store_id)) fail('store_forbidden', 403);
  return target;
}

/** 离职移交前核对：待移交线索/商机/客户数量。 */
async function getUserHandoverSummary(db, userId, user) {
  const target = await resolveHandoverUser(db, userId, user);
  const [leadRows] = await db.query(
    `SELECT COUNT(*) AS total FROM leads
     WHERE owner_user_id = ? AND status NOT IN (${HANDOVER_LEAD_EXCLUDE.map(() => '?').join(',')})`,
    [target.id, ...HANDOVER_LEAD_EXCLUDE]
  );
  const [prospectRows] = await db.query(
    `SELECT COUNT(*) AS total FROM prospects
     WHERE owner_user_id = ? AND status NOT IN (${HANDOVER_PROSPECT_EXCLUDE.map(() => '?').join(',')})`,
    [target.id, ...HANDOVER_PROSPECT_EXCLUDE]
  );
  const [customerRows] = await db.query(
    'SELECT COUNT(*) AS total FROM customers WHERE owner_user_id = ?',
    [target.id]
  );
  return {
    user: target,
    leads: Number(leadRows[0].total) || 0,
    prospects: Number(prospectRows[0].total) || 0,
    customers: Number(customerRows[0].total) || 0,
  };
}

async function transferUserOwnership(db, payload, user) {
  if (!isAdmin(user) && user.role !== 'store_manager') fail('transfer_forbidden', 403);
  const from = await resolveHandoverUser(db, payload.from_user_id, user);
  const toId = Number(payload.to_user_id || 0);
  if (!toId) badRequest('handover_target_required');
  if (toId === Number(from.id)) badRequest('handover_target_same');
  const [toRows] = await db.query(
    "SELECT id, name, role, store_id, status FROM users WHERE id = ? AND status = 'active' LIMIT 1", [toId]
  );
  if (!toRows.length) notFound('handover_target_not_found');
  const to = toRows[0];
  if (!['store_manager', 'store_clerk'].includes(to.role)) badRequest('invalid_handover_role');
  if (Number(to.store_id) !== Number(from.store_id)) fail('handover_store_mismatch', 403);
  if (!isAdmin(user) && Number(to.store_id) !== Number(user.store_id)) fail('store_forbidden', 403);

  return withTransaction(db, async (conn) => {
    await conn.query(
      `INSERT INTO lead_transfers
       (lead_id, store_id, from_provider_id, from_provider_name, to_provider_id, to_provider_name,
        from_owner_id, from_owner_name, to_owner_id, to_owner_name, reason, created_by, created_by_name)
       SELECT id, store_id, provider_user_id, provider_user_name, provider_user_id, provider_user_name,
              owner_user_id, owner_user_name, ?, ?, ?, ?, ?
       FROM leads
       WHERE owner_user_id = ? AND status NOT IN (${HANDOVER_LEAD_EXCLUDE.map(() => '?').join(',')})`,
      [to.id, to.name, '销售离职移交', user.id, user.name, from.id, ...HANDOVER_LEAD_EXCLUDE]
    );
    const [leads] = await conn.query(
      `UPDATE leads SET owner_user_id = ?, owner_user_name = ?
       WHERE owner_user_id = ? AND status NOT IN (${HANDOVER_LEAD_EXCLUDE.map(() => '?').join(',')})`,
      [to.id, to.name, from.id, ...HANDOVER_LEAD_EXCLUDE]
    );
    const [prospects] = await conn.query(
      `UPDATE prospects SET owner_user_id = ?, owner_user_name = ?
       WHERE owner_user_id = ? AND status NOT IN (${HANDOVER_PROSPECT_EXCLUDE.map(() => '?').join(',')})`,
      [to.id, to.name, from.id, ...HANDOVER_PROSPECT_EXCLUDE]
    );
    const [customers] = await conn.query(
      'UPDATE customers SET owner_user_id = ?, owner_user_name = ? WHERE owner_user_id = ?',
      [to.id, to.name, from.id]
    );
    const transferred = {
      leads: Number(leads.affectedRows) || 0,
      prospects: Number(prospects.affectedRows) || 0,
      customers: Number(customers.affectedRows) || 0,
    };
    await record(conn, {
      module: 'project', entity: 'user_handover', entityId: from.id,
      action: 'transfer', actor: { id: user.id, name: user.name },
      before: { from_user_id: Number(from.id), from_user_name: from.name },
      after: { to_user_id: Number(to.id), to_user_name: to.name, ...transferred },
    });
    return {
      from: { id: Number(from.id), name: from.name },
      to: { id: Number(to.id), name: to.name },
      transferred,
    };
  });
}


async function getLeadDetail(db, id, user) {
  const lead = await getLeadRaw(db, id);
  assertLead(user, lead);
  const [followups] = await db.query(
    `SELECT id, content, status, next_follow_at, created_by, created_by_name, created_at
     FROM lead_followups WHERE lead_id = ? ORDER BY id DESC`, [lead.id]
  );
  const [transfers] = await db.query(
    'SELECT * FROM lead_transfers WHERE lead_id = ? ORDER BY id DESC', [lead.id]
  );
  const [stores] = lead.store_id
    ? await db.query('SELECT name FROM stores WHERE id = ? LIMIT 1', [lead.store_id])
    : [[]];
  const [prospects] = await db.query(
    'SELECT id, prospect_no, status FROM prospects WHERE lead_id = ? LIMIT 1', [lead.id]
  );
  const [conversionRequests] = await db.query(
    `SELECT id, request_no, status, quiz_total, expected_amount, review_remark, created_at, reviewed_at
     FROM prospect_conversion_requests WHERE lead_id = ? ORDER BY id DESC LIMIT 1`,
    [lead.id]
  );
  let customer = null;
  if (lead.customer_id) {
    const [rows] = await db.query(
      'SELECT id, code, name, phone, email, address FROM customers WHERE id = ? LIMIT 1', [lead.customer_id]
    );
    customer = rows[0] || null;
  }
  return {
    lead: { ...lead, store_name: stores[0] ? stores[0].name : null, ...leadCompleteness(lead) },
    followups,
    transfers,
    customer,
    prospect: prospects[0] || null,
    conversion_request: conversionRequests[0] || null,
  };
}

async function updateLead(db, id, payload, user) {
  const lead = await getLeadRaw(db, id);
  assertLeadWritable(user, lead);

  if (payload.provider_user_id !== undefined) badRequest('lead_provider_transfer_required');
  const sets = [];
  const params = [];
  if (payload.contact_name !== undefined) {
    const nextContactName = str(payload.contact_name, { max: 120 });
    if (nextContactName) {
      sets.push('contact_name = ?');
      params.push(nextContactName);
    }
  }
  if (payload.phone !== undefined) {
    sets.push('phone = ?');
    params.push(normalizePhone(payload.phone));
  }
  if (payload.telegram !== undefined) {
    sets.push('telegram = ?');
    params.push(str(payload.telegram, { max: 120 }));
  }
  if (payload.whatsapp !== undefined) {
    sets.push('whatsapp = ?');
    params.push(str(payload.whatsapp, { max: 120 }));
  }
  if (payload.wechat !== undefined) {
    sets.push('wechat = ?');
    params.push(str(payload.wechat, { max: 120 }));
  }
  const referrer = normalizeReferrerInput(payload, { partial: true });
  for (const field of ['referrer_name', 'referrer_contact', 'referrer_relationship']) {
    if (referrer[field] !== undefined) {
      sets.push(`${field} = ?`);
      params.push(referrer[field]);
    }
  }
  if (payload.intent !== undefined) {
    sets.push('intent = ?');
    params.push(str(payload.intent, { max: 1000, field: 'intent' }));
  }
  // 预判本次 PATCH 是否为「无主线索直接分配负责人」（与下方 owner 变更块同口径）。
  // 门店变更会把负责人清空并回到认领池，不属于分配。
  const storeChanging = payload.store_id !== undefined
    && Number(payload.store_id) !== Number(lead.store_id);
  const incomingOwnerId = payload.owner_user_id === undefined
    || payload.owner_user_id === null || payload.owner_user_id === ''
    ? null : Number(payload.owner_user_id);
  const assigningOwner = !storeChanging && incomingOwnerId !== null
    && !lead.owner_user_id && incomingOwnerId !== Number(lead.owner_user_id);
  if (payload.status !== undefined) {
    let status = leadStatusOf(payload.status, lead.status);
    // 分配负责人与分配前状态互斥：只要本次把无主线索指派给人，仍传新建/未分配/空时
    // 统一纠正为已分配；显式选择分配后的推进状态（已联系/已合格/不合格/流失）则尊重该选择。
    if (assigningOwner && (!status || status === 'new' || status === 'unassigned')) {
      status = 'assigned';
    }
    // 合格线索必须已有负责人，才能后续转为商机
    if (status === 'qualified' && !lead.owner_user_id
      && !(payload.owner_user_id !== undefined && payload.owner_user_id !== null && payload.owner_user_id !== '')) {
      fail('lead_owner_required', 409);
    }
    sets.push('status = ?');
    params.push(status);
  }
  // 线索所属门店仅系统管理员可修改；门店变更后回到新门店的店员认领池
  let storeChanged = false;
  let ownerAssigned = false;
  let assignedClerkId = null;
  let previousOwnerId = null;
  if (payload.store_id !== undefined && Number(payload.store_id) !== Number(lead.store_id)) {
    if (!isAdmin(user)) fail('lead_store_change_forbidden', 403);
    const newStoreId = Number(payload.store_id || 0);
    if (!newStoreId) badRequest('store_required');
    const [stores] = await db.query('SELECT id FROM stores WHERE id = ? LIMIT 1', [newStoreId]);
    if (!stores.length) badRequest('store_not_found');
    sets.push('store_id = ?', "lead_mode = 'public'", "claim_stage = 'clerk'",
      "status = 'unassigned'",
      'owner_user_id = NULL', 'owner_user_name = NULL',
      'claimed_by = NULL', 'claimed_by_name = NULL', 'claimed_at = NULL');
    params.push(newStoreId);
    storeChanged = true;
  }
  if (payload.owner_user_id !== undefined && !storeChanged) {
    const requestedOwnerId = payload.owner_user_id === null || payload.owner_user_id === ''
      ? null : Number(payload.owner_user_id);
    const currentOwnerId = lead.owner_user_id ? Number(lead.owner_user_id) : null;
    if (requestedOwnerId !== currentOwnerId) {
      previousOwnerId = currentOwnerId;
      // 线索不存在移交：已有负责人的线索不可改派或退回；仅未分配线索可由店长/管理员分配
      if (currentOwnerId) fail('lead_transfer_forbidden', 409);
      if (user.role === 'store_clerk' || (!isAdmin(user) && user.role !== 'store_manager')) {
        fail('lead_owner_change_forbidden', 403);
      }
      if (requestedOwnerId === null) fail('lead_owner_required', 409);
      const owner = await resolveLeadOwner(db, payload, user);
      sets.push('owner_user_id = ?', 'owner_user_name = ?', "claim_stage = 'claimed'");
      // 未显式指定状态时，归属到人即视为已分配
      if (payload.status === undefined) sets.push("status = 'assigned'");
      params.push(owner.id, owner.name);
      ownerAssigned = true;
      if (owner.role === 'store_clerk') assignedClerkId = Number(owner.id);
      // 管理员跨门店指派时同步线索归属门店，保证数据权限一致
      if (isAdmin(user) && owner.store_id) {
        sets.push('store_id = ?');
        params.push(owner.store_id);
      }
    }
  }
  if (payload.remark !== undefined) {
    sets.push('remark = ?');
    params.push(str(payload.remark, { max: 500 }));
  }
  if (payload.customer_id !== undefined) {
    const customer = await resolveLeadCustomer(db, payload.customer_id, user);
    sets.push('customer_id = ?');
    params.push(customer ? customer.id : null);
  }
  if (!sets.length) badRequest('nothing_to_update');
  params.push(lead.id);

  const updated = await withTransaction(db, async (conn) => {
    await conn.query(`UPDATE leads SET ${sets.join(', ')} WHERE id = ?`, params);
    // 店长直接分配或线索变更门店后，关闭该线索待审批的认领申请
    if (ownerAssigned || storeChanged) {
      await conn.query(
        `UPDATE lead_claim_requests
         SET status = 'rejected', reviewed_by = ?, reviewed_by_name = ?, reviewed_at = NOW(),
             review_remark = ?
         WHERE lead_id = ? AND status = 'pending'`,
        [user.id, user.name, ownerAssigned ? '店长已直接分配' : '线索已变更门店', lead.id]
      );
    }
    const [afterRows] = await conn.query('SELECT * FROM leads WHERE id = ?', [lead.id]);
    await writeLeadTransfer(
      conn, lead, afterRows[0], str(payload.transfer_reason, { max: 500 }) || '线索归属变更', user
    );
    await record(conn, {
      module: 'project', entity: 'lead', entityId: lead.id,
      action: 'update', actor: { id: user.id, name: user.name }, before: lead, after: afterRows[0],
    });
    return afterRows[0];
  });
  if (assignedClerkId) updated.owner_assigned_clerk_id = assignedClerkId;
  updated.owner_changed = ownerAssigned;
  updated.previous_owner_user_id = previousOwnerId;
  return updated;
}

/** 删除线索：管理员全部；店长本门店全部；店员本人负责的线索。 */
async function deleteLead(db, id, user) {
  const lead = await getLeadRaw(db, id);
  assertLeadWritable(user, lead);
  await withTransaction(db, async (conn) => {
    await conn.query('DELETE FROM lead_claim_requests WHERE lead_id = ?', [lead.id]);
    await conn.query('DELETE FROM lead_followups WHERE lead_id = ?', [lead.id]);
    await conn.query('DELETE FROM leads WHERE id = ?', [lead.id]);
    await record(conn, {
      module: 'project', entity: 'lead', entityId: lead.id, action: 'delete',
      actor: { id: user.id, name: user.name }, before: lead,
    });
  });
  return { ok: true };
}

async function addLeadFollowup(db, id, payload, user) {
  const lead = await getLeadRaw(db, id);
  assertLeadWritable(user, lead);

  const content = str(payload.content, { required: true, max: 1000, field: 'content' });
  const nextFollowAt = str(payload.next_follow_at, { max: 20 });
  let status = null;
  if (payload.status !== undefined) {
    status = leadStatusOf(payload.status, lead.status);
  }

  return withTransaction(db, async (conn) => {
    const [inserted] = await conn.query(
      `INSERT INTO lead_followups (lead_id, content, status, next_follow_at, created_by, created_by_name)
       VALUES (?,?,?,?,?,?)`,
      [lead.id, content, status, nextFollowAt, user.id, user.name]
    );
    if (status && status !== lead.status) {
      await conn.query('UPDATE leads SET status = ? WHERE id = ?', [status, lead.id]);
    }
    await record(conn, {
      module: 'project', entity: 'lead', entityId: lead.id, action: 'followup',
      actor: { id: user.id, name: user.name },
      after: { followup_id: inserted.insertId, status: status || lead.status, next_follow_at: nextFollowAt },
    });
    return { id: inserted.insertId, status: status || lead.status };
  });
}

/** 线索直接转客户（兼容入口）：内部完成合格 → 成交 → 建档，保证不会重复转化。 */
async function convertLeadToCustomer(db, id, payload, user) {
  const lead = await getLeadRaw(db, id);
  assertLeadWritable(user, lead);
  if (lead.customer_id) fail('lead_already_converted', 409);

  return withTransaction(db, async (conn) => {
    const [locked] = await conn.query('SELECT * FROM leads WHERE id = ? FOR UPDATE', [lead.id]);
    if (!locked.length) notFound('lead_not_found');
    const current = locked[0];
    if (current.customer_id) fail('lead_already_converted', 409);

    const storeId = current.store_id || user.store_id;
    if (!storeId) badRequest('store_required');
    const ownerId = current.owner_user_id || user.id;
    const ownerName = current.owner_user_name || user.name;

    let customerId = current.customer_id;
    let customerCode = null;
    let customerName = null;
    if (customerId) {
      const [customers] = await conn.query(
        'SELECT id, code, name FROM customers WHERE id = ? LIMIT 1', [customerId]
      );
      if (customers.length) {
        customerCode = customers[0].code;
        customerName = customers[0].name;
      } else {
        customerId = null;
      }
    }

    // 未关联客户时按线索信息建档，客户初始为待安装；价值分层随成交额自动计算
    if (!customerId) {
      const name = str(payload.name, { max: 120 }) || current.contact_name;
      const customerType = tagValue(payload, 'customer_type', CUSTOMER_TYPES, {}, 'invalid_customer_type');
      const gridType = tagValue(payload, 'grid_type', GRID_TYPES, {}, 'invalid_grid_type');
      const riskLevel = tagValue(payload, 'risk_level', RISK_LEVELS, {}, 'invalid_risk_level');
      const code = await nextCode(conn, 'customer', 'CUS', { width: 4 });
      const [inserted] = await conn.query(
        `INSERT INTO customers
         (code, name, phone, email, telegram, whatsapp, wechat,
          address, source, tier, tier_name, tier_updated_at,
          customer_type, grid_type, risk_level, created_by, created_by_name, remark)
         VALUES (?,?,?,?,?,?,?,?,'lead','dormant','沉睡客户',NOW(),?,?,?,?,?,?)`,
        [code, name, current.phone || null, str(payload.email, { max: 120 }),
          payload.telegram !== undefined
            ? str(payload.telegram, { max: 120 })
            : (current.telegram || null),
          payload.whatsapp !== undefined
            ? str(payload.whatsapp, { max: 120 })
            : (current.whatsapp || null),
          payload.wechat !== undefined
            ? str(payload.wechat, { max: 120 })
            : (current.wechat || null),
          str(payload.address, { max: 255 }),
          customerType, gridType, riskLevel, user.id, user.name,
          str(payload.remark, { max: 500 })]
      );
      customerId = inserted.insertId;
      customerCode = code;
      customerName = name;
      await record(conn, {
        module: 'project', entity: 'customer', entityId: customerId, action: 'create',
        actor: { id: user.id, name: user.name },
        after: { code, name, source: 'lead', lead_id: Number(current.id) },
      });
    }

    // 确保线索存在对应的已成交商机
    const [existing] = await conn.query(
      'SELECT id FROM prospects WHERE lead_id = ? LIMIT 1 FOR UPDATE', [current.id]
    );
    let prospectId;
    if (existing.length) {
      prospectId = existing[0].id;
      await conn.query(
        `UPDATE prospects SET status = 'won', customer_id = ?,
           won_amount = CASE WHEN won_amount > 0 THEN won_amount ELSE ? END,
           won_at = COALESCE(won_at, NOW()), updated_at = NOW()
         WHERE id = ?`,
        [customerId, money(payload.won_amount, 0), prospectId]
      );
    } else {
      const prospectNo = await nextCode(conn, 'prospect', 'PS', { width: 4 });
      const [insertedProspect] = await conn.query(
        `INSERT INTO prospects
         (prospect_no, lead_id, customer_id, store_id, name, phone, email, source, status,
          owner_user_id, owner_user_name, converter_user_id, converter_user_name, converted_at,
          won_amount, qualified_at, won_at, created_by, created_by_name)
         VALUES (?,?,?,?,?,?,?,?,'won',?,?,?,?,NOW(),?,NOW(),NOW(),?,?)`,
        [prospectNo, current.id, customerId, storeId, customerName || current.contact_name,
          current.phone || null, str(payload.email, { max: 120 }), current.source,
          ownerId, ownerName, user.id, user.name,
          money(payload.won_amount, 0), user.id, user.name]
      );
      prospectId = insertedProspect.insertId;
    }

    await conn.query(
      "UPDATE leads SET status = 'qualified', customer_id = ?, converted_at = NOW() WHERE id = ?",
      [customerId, current.id]
    );
    await conn.query(
      `INSERT INTO lead_followups (lead_id, content, status, created_by, created_by_name)
       VALUES (?,?,?,?,?)`,
      [current.id, `线索已转为客户 ${customerCode || '-'}`, 'qualified', user.id, user.name]
    );
    await record(conn, {
      module: 'project', entity: 'lead', entityId: current.id, action: 'convert',
      actor: { id: user.id, name: user.name },
      before: { status: current.status },
      after: { status: 'qualified', prospect_id: prospectId, customer_id: customerId, customer_code: customerCode },
    });
    return {
      lead_id: Number(current.id), status: 'qualified', prospect_id: prospectId,
      customer_id: customerId, customer_code: customerCode, customer_name: customerName,
    };
  });
}

// ---------------------------------------------------------------------------
// 项目工单
// ---------------------------------------------------------------------------
async function listProjects(db, query, user) {
  const { page, pageSize, offset } = pageParams(query);
  const filter = projectFilter(user, 'p');
  const where = [];
  const params = [];
  if (filter.sql) { where.push(filter.sql); params.push(...filter.params); }
  // 默认只查未作废的工单；需要查看已作废时显式传 status=cancelled 或 include_cancelled=1
  if (query.status) { where.push('p.status = ?'); params.push(query.status); }
  else if (!includesCancelled(query)) { where.push('p.status <> ?'); params.push(STATUS.CANCELLED); }
  if (query.store_id && isAdmin(user)) { where.push('p.store_id = ?'); params.push(Number(query.store_id)); }
  if (query.keyword) {
    const like = `%${query.keyword}%`;
    const phoneCond = phoneKeywordCondition('p.customer_phone', query.keyword);
    if (phoneCond) {
      where.push(`(p.project_no LIKE ? OR p.customer_name LIKE ? OR p.customer_phone LIKE ? OR ${phoneCond.sql})`);
      params.push(like, like, like, ...phoneCond.params);
    } else {
      where.push('(p.project_no LIKE ? OR p.customer_name LIKE ? OR p.customer_phone LIKE ?)');
      params.push(like, like, like);
    }
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const order = sortClause(query, {
    id: 'p.id',
    project_no: 'p.project_no',
    customer_name: 'p.customer_name',
    customer_phone: 'p.customer_phone',
    customer_address: 'p.customer_address',
    status: 'p.status',
    contract_amount: 'p.contract_amount',
    store_name: 's.name',
    surveyor_name: 'p.surveyor_name',
    captain_name: 'p.captain_name',
    created_at: 'p.created_at',
  }, 'p.id DESC');
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM projects p ${clause}`, params);
  const [items] = await db.query(
    `SELECT p.*, s.code AS store_code, s.name AS store_name, pr.prospect_no
     FROM projects p LEFT JOIN stores s ON s.id = p.store_id
     LEFT JOIN prospects pr ON pr.id = p.prospect_id
     ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  // 异常结清标记：已 settled 但缺少 passed 竣工验收记录（如收款自动结清产生的历史脏数据）
  const settledIds = items.filter((item) => item.status === STATUS.SETTLED).map((item) => Number(item.id));
  const acceptedSet = new Set();
  if (settledIds.length) {
    const [acceptedRows] = await db.query(
      `SELECT DISTINCT project_id FROM acceptances
       WHERE result = 'passed' AND project_id IN (${settledIds.map(() => '?').join(',')})`,
      settledIds
    );
    acceptedRows.forEach((row) => acceptedSet.add(Number(row.project_id)));
  }
  const decorated = items.map((item) => ({
    ...item,
    settlement_anomaly: settlementRules.isSettlementAnomaly({
      projectStatus: item.status,
      acceptancePassed: acceptedSet.has(Number(item.id)),
    }),
  }));
  return paged(decorated, total, page, pageSize);
}

/** 附加项目指派的工程师（电气/结构可同时存在），供数据权限与前端展示使用。 */
async function attachProjectEngineers(db, project) {
  if (!project) return project;
  const [rows] = await db.query(
    `SELECT user_id, role_type, engineer_name FROM project_engineers
     WHERE project_id = ? ORDER BY FIELD(role_type, 'structural', 'electrical'), user_id`,
    [project.id]
  );
  return {
    ...project,
    engineers: rows.map((row) => ({
      user_id: Number(row.user_id), role_type: row.role_type, engineer_name: row.engineer_name,
    })),
    engineer_user_ids: rows.map((row) => Number(row.user_id)),
  };
}

async function getProjectRaw(db, id) {
  const [rows] = await db.query(
    `SELECT p.*, s.code AS store_code, s.name AS store_name, pr.prospect_no
     FROM projects p LEFT JOIN stores s ON s.id = p.store_id
     LEFT JOIN prospects pr ON pr.id = p.prospect_id
     WHERE p.id = ? LIMIT 1`,
    [id]
  );
  if (!rows.length) notFound('project_not_found');
  return attachProjectEngineers(db, rows[0]);
}

async function getProject(db, id, user) {
  const project = await getProjectRaw(db, id);
  assertProject(user, project);
  return project;
}

/** 按项目编号查项目（供 Agent 等内部调用，不绕过数据权限）。 */
async function getProjectByNo(db, projectNo) {
  const [rows] = await db.query('SELECT * FROM projects WHERE project_no = ? LIMIT 1', [projectNo]);
  return rows.length ? attachProjectEngineers(db, rows[0]) : null;
}

const PACKAGE_COST_KEYS = new Set([
  'cost_price', 'component_cost_price', 'cost_amount', 'total_cost_price',
  'bom_cost', 'margin', 'gross_margin', 'cost',
]);

function parsePackageItems(raw) {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === 'object') return raw;
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function sanitizePackageCost(value) {
  if (Array.isArray(value)) return value.map(sanitizePackageCost);
  if (!value || typeof value !== 'object') return value;
  const clone = {};
  for (const [key, item] of Object.entries(value)) {
    if (PACKAGE_COST_KEYS.has(key)) continue;
    clone[key] = sanitizePackageCost(item);
  }
  return clone;
}

function projectPackageView(row, user) {
  const parsed = { ...row, items: parsePackageItems(row.items) };
  return isAdmin(user) ? parsed : sanitizePackageCost(parsed);
}

async function listProjectPackages(db, projectId, user) {
  await getProject(db, projectId, user);
  const [rows] = await db.query(
    'SELECT * FROM project_packages WHERE project_id = ? ORDER BY id DESC', [projectId]
  );
  return rows.map((row) => projectPackageView(row, user));
}

/** 项目订单中的自定义套餐：仅落库 project_packages，不写入产品主数据。 */
async function saveProjectPackage(db, projectId, payload = {}, user, packageId = null) {
  const project = await getProject(db, projectId, user);
  if (project.status === STATUS.CANCELLED) fail('project_cancelled', 409);
  const name = str(payload.name, { required: true, max: 160, field: 'name' });
  const nameEn = str(payload.name_en, { max: 160 });
  const nameKm = str(payload.name_km, { max: 160 });
  const spec = str(payload.spec, { max: 255 });
  const rawLines = Array.isArray(payload.lines) ? payload.lines : (Array.isArray(payload.items) ? payload.items : []);
  if (!rawLines.length) badRequest('bom_items_required');
  const resolved = await pdmService.resolveProposalLines(db, rawLines);
  const actor = { id: user && user.id, name: user && user.name };

  let id = packageId ? Number(packageId) : null;
  if (id) {
    const [rows] = await db.query(
      'SELECT id FROM project_packages WHERE id = ? AND project_id = ? LIMIT 1', [id, projectId]
    );
    if (!rows.length) notFound('project_package_not_found');
  }
  await withTransaction(db, async (conn) => {
    if (id) {
      await conn.query(
        `UPDATE project_packages
         SET name = ?, name_en = ?, name_km = ?, spec = ?, items = ?, total_amount = ?, cost_amount = ?
         WHERE id = ? AND project_id = ?`,
        [name, nameEn, nameKm, spec, JSON.stringify(resolved.lines),
          resolved.total_sale_price, resolved.total_cost_price, id, projectId]
      );
      await record(conn, {
        module: 'project', entity: 'project_package', entityId: id, action: 'update', actor,
        after: { project_id: Number(projectId), name, total_amount: resolved.total_sale_price },
      });
    } else {
      const packageNo = await nextCode(conn, 'project_package', 'PKG', { width: 4 });
      const [inserted] = await conn.query(
        `INSERT INTO project_packages
         (project_id, package_no, name, name_en, name_km, spec, items, total_amount, cost_amount,
          created_by, created_by_name)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        [projectId, packageNo, name, nameEn, nameKm, spec, JSON.stringify(resolved.lines),
          resolved.total_sale_price, resolved.total_cost_price, user.id, user.name || null]
      );
      id = inserted.insertId;
      await record(conn, {
        module: 'project', entity: 'project_package', entityId: id, action: 'create', actor,
        after: { project_id: Number(projectId), package_no: packageNo, name, total_amount: resolved.total_sale_price },
      });
    }
  });
  const [rows] = await db.query('SELECT * FROM project_packages WHERE id = ? LIMIT 1', [id]);
  return projectPackageView(rows[0], user);
}

async function deleteProjectPackage(db, projectId, packageId, user) {
  await getProject(db, projectId, user);
  const [rows] = await db.query(
    'SELECT * FROM project_packages WHERE id = ? AND project_id = ? LIMIT 1', [packageId, projectId]
  );
  if (!rows.length) notFound('project_package_not_found');
  const actor = { id: user && user.id, name: user && user.name };
  await withTransaction(db, async (conn) => {
    await conn.query('DELETE FROM project_packages WHERE id = ? AND project_id = ?', [packageId, projectId]);
    await record(conn, {
      module: 'project', entity: 'project_package', entityId: packageId, action: 'delete', actor,
      before: { project_id: Number(projectId), name: rows[0].name },
    });
  });
  return { id: Number(packageId), deleted: true };
}

async function getProjectBundle(db, id, user) {
  const project = await getProject(db, id, user);
  const [customers] = project.customer_id
    ? await db.query('SELECT * FROM customers WHERE id = ? LIMIT 1', [project.customer_id])
    : [[]];
  const [surveys] = await db.query('SELECT * FROM surveys WHERE project_id = ? LIMIT 1', [id]);
  const [quotes] = await db.query('SELECT * FROM quotes WHERE project_id = ? ORDER BY version DESC, id DESC', [id]);
  const [projectPackages] = await db.query(
    'SELECT * FROM project_packages WHERE project_id = ? ORDER BY id DESC', [id]
  );
  const canViewStructural = ['admin', 'store_manager', 'electrical_engineer', 'structural_engineer'].includes(user.role);
  const [structuralRows] = canViewStructural
    ? await db.query('SELECT * FROM structural_quotes WHERE project_id = ? LIMIT 1', [id])
    : [[]];
  let structuralQuote = null;
  if (structuralRows.length) {
    const [structuralItems] = await db.query(
      'SELECT * FROM structural_quote_items WHERE structural_quote_id = ? ORDER BY sort, id',
      [structuralRows[0].id]
    );
    structuralQuote = { ...structuralRows[0], items: structuralItems };
  }
  const [contracts] = await db.query('SELECT * FROM contracts WHERE project_id = ? LIMIT 1', [id]);
  const [plans] = await db.query('SELECT * FROM payment_plans WHERE project_id = ? ORDER BY seq', [id]);
  const [constructions] = await db.query('SELECT * FROM constructions WHERE project_id = ? LIMIT 1', [id]);
  const [logs] = await db.query('SELECT * FROM construction_logs WHERE project_id = ? ORDER BY id DESC', [id]);
  const [acceptances] = await db.query('SELECT * FROM acceptances WHERE project_id = ? LIMIT 1', [id]);
  const [warranties] = await db.query('SELECT * FROM warranties WHERE project_id = ? LIMIT 1', [id]);
  const [appointments] = await db.query(
    'SELECT * FROM project_survey_appointments WHERE project_id = ? LIMIT 1', [id]
  );
  const [solutions] = await db.query(
    'SELECT * FROM project_solution_confirmations WHERE project_id = ? ORDER BY id DESC LIMIT 1', [id]
  );
  const [electricalRows] = await db.query('SELECT * FROM electrical_quotes WHERE project_id = ? LIMIT 1', [id]);
  let electricalQuote = null;
  if (electricalRows.length) {
    const [electricalItems] = await db.query(
      'SELECT * FROM electrical_quote_items WHERE electrical_quote_id = ? ORDER BY sort, id',
      [electricalRows[0].id]
    );
    electricalQuote = { ...electricalRows[0], items: electricalItems };
  }
  const [preparations] = await db.query(
    'SELECT * FROM project_construction_preparations WHERE project_id = ? LIMIT 1', [id]
  );
  const [assemblies] = await db.query(
    'SELECT * FROM project_assembly_tasks WHERE project_id = ? ORDER BY id', [id]
  );
  const [commissioning] = await db.query(
    `SELECT * FROM project_commissioning_checks WHERE project_id = ?
     ORDER BY FIELD(check_type, 'wiring', 'inverter', 'battery')`, [id]
  );
  const [toolLoans] = await db.query(
    `SELECT l.*, t.code AS tool_code, t.name AS tool_name, t.spec AS tool_spec, t.serial_no
     FROM tool_loans l JOIN tools t ON t.id = l.tool_id
     WHERE l.project_id = ? ORDER BY l.id DESC`, [id]
  );
  const [tools] = await db.query(
    "SELECT * FROM tools WHERE store_id = ? AND status <> 'maintenance' ORDER BY name, id", [project.store_id]
  );
  const [trainings] = await db.query('SELECT * FROM project_customer_trainings WHERE project_id = ? LIMIT 1', [id]);
  const [requirementSheets] = await db.query(
    'SELECT * FROM project_requirement_sheets WHERE project_id = ? LIMIT 1', [id]
  );
  const [compliances] = await db.query(
    'SELECT * FROM project_compliance_checks WHERE project_id = ? LIMIT 1', [id]
  );
  const [safetyBriefings] = await db.query(
    'SELECT * FROM project_safety_briefings WHERE project_id = ? LIMIT 1', [id]
  );
  const [changeOrders] = await db.query(
    'SELECT * FROM project_change_orders WHERE project_id = ? ORDER BY id DESC', [id]
  );
  const [followups] = await db.query(
    'SELECT * FROM project_followups WHERE project_id = ? ORDER BY due_date, id', [id]
  );
  const [stageRows] = await db.query(
    'SELECT * FROM project_stage_controls WHERE project_id = ? ORDER BY id', [id]
  );
  // 三类报价实时汇总：销售主材+售后（销售自建主报价，排除工程师审批合并生成的报价行，避免重复计算）
  const [salesQuoteRows] = await db.query(
    `SELECT q.id, q.quote_no, q.version, q.status, q.total_amount, q.final_amount, q.created_at
     FROM quotes q
     WHERE q.project_id = ?
       AND q.id NOT IN (
         SELECT merged_quote_id FROM structural_quotes
         WHERE project_id = ? AND merged_quote_id IS NOT NULL
         UNION
         SELECT merged_quote_id FROM electrical_quotes
         WHERE project_id = ? AND merged_quote_id IS NOT NULL
       )
     ORDER BY q.version DESC, q.id DESC LIMIT 1`,
    [id, id, id]
  );
  const salesQuoteSummary = salesQuoteRows[0] || null;
  const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
  const quoteSummary = {
    sales_main: salesQuoteSummary
      ? { ...salesQuoteSummary, amount: round2(salesQuoteSummary.final_amount || salesQuoteSummary.total_amount) }
      : null,
    structural: structuralQuote
      ? { id: structuralQuote.id, status: structuralQuote.status, version: structuralQuote.version, amount: round2(structuralQuote.total_amount) }
      : null,
    electrical: electricalQuote
      ? { id: electricalQuote.id, status: electricalQuote.status, version: electricalQuote.version, amount: round2(electricalQuote.total_amount) }
      : null,
    // 三类来源报价金额直接相加（各自由不同角色独立录入，不存在交叉合并行）
    combined_amount: round2(
      (salesQuoteSummary ? Number(salesQuoteSummary.final_amount || salesQuoteSummary.total_amount) : 0)
      + (structuralQuote ? Number(structuralQuote.total_amount) : 0)
      + (electricalQuote ? Number(electricalQuote.total_amount) : 0)
    ),
    currency: 'USD',
  };
  const bundle = {
    project,
    customer: customers[0] || null,
    survey: surveys[0] || null,
    survey_appointment: appointments[0] || null,
    requirement_sheet: requirementSheets[0] || null,
    compliance_check: compliances[0] || null,
    engineers: project.engineers || [],
    solution_confirmation: solutions[0] || null,
    structural_quote: structuralQuote,
    electrical_quote: electricalQuote,
    quote_summary: quoteSummary,
    quotes,
    project_packages: projectPackages.map((row) => projectPackageView(row, user)),
    contract: contracts[0] || null,
    payment_plans: plans,
    construction: constructions[0] || null,
    construction_preparation: preparations[0] || null,
    assembly_task: assemblies[0] || null,
    assembly_tasks: assemblies,
    safety_briefing: safetyBriefings[0] || null,
    change_orders: changeOrders,
    commissioning_checks: commissioning,
    construction_logs: logs,
    tools,
    tool_loans: toolLoans,
    customer_training: trainings[0] || null,
    acceptance: acceptances[0] || null,
    warranty: warranties[0] || null,
    followups,
  };
  const flow = stages.computeStages(bundle, stageRows);
  return { ...bundle, stage_flow: flow.stages, current_stage: flow.current_stage };
}

function nextProjectNo(conn) {
  return nextCode(conn, 'project', 'PJ', { period: monthPeriod(), separator: '-', width: 4 });
}

/**
 * 销售单转项目工单：由 sales 域在同一个事务内调用。
 */
async function createFromOrder(conn, data) {
  const projectNo = await nextProjectNo(conn);
  const capacity = money(data.capacity_kw, 0);
  const [inserted] = await conn.query(
    `INSERT INTO projects
     (project_no, sales_order_id, store_id, customer_id, customer_name, customer_phone, customer_address,
      capacity_kw, system_type, status, sales_user_id, sales_user_name, created_by, remark)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [projectNo, data.sales_order_id || null, data.store_id, data.customer_id || null,
      data.customer_name, data.customer_phone || null, data.customer_address || null,
      capacity, data.system_type || 'roof', STATUS.CREATED, data.sales_user_id || null,
      data.sales_user_name || null, data.created_by || null, data.remark || null]
  );
  await record(conn, {
    module: 'project', entity: 'project', entityId: inserted.insertId, action: 'create',
    actor: data.actor || {},
    after: { project_no: projectNo, status: STATUS.CREATED, customer_name: data.customer_name },
    remark: `由销售单 ${data.order_no || ''} 生成`,
  });
  return { id: inserted.insertId, project_no: projectNo, status: STATUS.CREATED };
}

/**
 * 售前项目：从商机发起，不关联销售单；客户信息取自商机关联的客户档案。
 */
async function createOpportunity(db, payload, user) {
  const prospectId = parseId(payload.prospect_id);
  if (!prospectId) badRequest('prospect_required');
  const capacity = money(payload.capacity_kw, 0);
  if (capacity <= 0) badRequest('invalid_capacity_kw');
  const hasGridConnection = parseGridConnectionFlag(payload.has_grid_connection, { required: true });
  return withTransaction(db, async (conn) => {
    const [prospects] = await conn.query('SELECT * FROM prospects WHERE id = ? LIMIT 1', [prospectId]);
    if (!prospects.length) notFound('prospect_not_found');
    const prospect = prospects[0];
    // 绑定权限：仅商机当前归属人(owner)、所属门店店长可在创建项目工单时绑定该商机，admin 兜底
    const bindPermission = salesRules.canBindProspectOnProjectCreate(user, prospect);
    if (!bindPermission.allowed) fail(bindPermission.code, 403);
    // 强约束前置：该商机已存在绑定有效项目订单的工单时，禁止再为其创建项目工单
    const [orderedProjects] = await conn.query(
      `SELECT id FROM projects
       WHERE prospect_id = ? AND sales_order_id IS NOT NULL AND status <> 'cancelled'
       LIMIT 1`,
      [prospectId]
    );
    if (orderedProjects.length) fail('prospect_already_ordered', 409);

    // 优先关联商机已有客户档案；缺失时按线索最新资料同步/建档
    let customer = null;
    if (prospect.customer_id) {
      const [customers] = await conn.query('SELECT * FROM customers WHERE id = ? LIMIT 1', [prospect.customer_id]);
      customer = customers[0] || null;
    }
    if (!customer && prospect.lead_id) {
      const [leads] = await conn.query('SELECT * FROM leads WHERE id = ? LIMIT 1', [prospect.lead_id]);
      if (leads.length) {
        customer = await syncLeadCustomerProfile(conn, leads[0], user, {
          name: prospect.name, phone: prospect.phone, email: prospect.email,
        });
      }
    }
    if (!customer) {
      customer = await createCustomerProfile(conn, {
        store_id: prospect.store_id, name: prospect.name, phone: prospect.phone, email: prospect.email,
        source: 'prospect', owner_user_id: prospect.owner_user_id, owner_user_name: prospect.owner_user_name,
      }, user);
    }
    if (Number(prospect.customer_id || 0) !== Number(customer.id)) {
      await conn.query('UPDATE prospects SET customer_id = ? WHERE id = ?', [customer.id, prospect.id]);
      if (prospect.lead_id) {
        await conn.query('UPDATE leads SET customer_id = ? WHERE id = ?', [customer.id, prospect.lead_id]);
      }
    }

    // 项目归属门店取商机所属门店；缺失时回退创建者门店（客户档案已全局化，不再提供门店）
    const storeId = prospect.store_id || user.store_id;
    if (!storeId) badRequest('store_required');

    const projectNo = await nextProjectNo(conn);
    const requirements = str(payload.requirements, { max: 1000, field: 'requirements' });
    const [inserted] = await conn.query(
      `INSERT INTO projects
       (project_no, prospect_id, sales_order_id, store_id, customer_id, customer_name, customer_phone, customer_address,
        capacity_kw, status, sales_user_id, sales_user_name, requirements, remark, created_by, has_grid_connection)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [projectNo, prospect.id, null, storeId, customer.id, customer.name,
        customer.phone || prospect.phone || null,
        str(payload.customer_address, { max: 255 }) || customer.address || null,
        capacity, STATUS.CREATED,
        prospect.owner_user_id || user.id, prospect.owner_user_name || user.name,
        requirements, str(payload.remark, { max: 500 }), user.id, hasGridConnection]
    );
    await record(conn, {
      module: 'project', entity: 'opportunity', entityId: inserted.insertId, action: 'create',
      actor: { id: user.id, name: user.name },
      after: {
        project_no: projectNo, prospect_id: Number(prospect.id), prospect_no: prospect.prospect_no,
        customer_id: customer.id, capacity_kw: capacity,
      },
    });
    return {
      id: inserted.insertId, project_no: projectNo, status: STATUS.CREATED,
      prospect_id: Number(prospect.id), customer_id: Number(customer.id),
    };
  });
}

/** 售前基础信息维护：仅未进入签约前的项目允许修改。 */
async function updateProjectBasics(db, id, payload, user) {
  const project = await getProject(db, id, user);
  assertStatus(project, [STATUS.CREATED, STATUS.SURVEYING, STATUS.SURVEYED, STATUS.QUOTED]);

  const sets = [];
  const params = [];
  if (payload.capacity_kw !== undefined) {
    sets.push('capacity_kw = ?');
    params.push(money(payload.capacity_kw, 0));
  }
  if (payload.has_grid_connection !== undefined) {
    sets.push('has_grid_connection = ?');
    params.push(parseGridConnectionFlag(payload.has_grid_connection));
  }
  if (payload.customer_address !== undefined) {
    sets.push('customer_address = ?');
    params.push(str(payload.customer_address, { max: 255 }));
  }
  if (payload.requirements !== undefined) {
    sets.push('requirements = ?');
    params.push(str(payload.requirements, { max: 1000, field: 'requirements' }));
  }
  if (payload.remark !== undefined) {
    sets.push('remark = ?');
    params.push(str(payload.remark, { max: 500 }));
  }
  if (!sets.length) badRequest('nothing_to_update');
  params.push(id);

  return withTransaction(db, async (conn) => {
    await conn.query(`UPDATE projects SET ${sets.join(', ')} WHERE id = ?`, params);
    const [afterRows] = await conn.query('SELECT * FROM projects WHERE id = ?', [id]);
    await record(conn, {
      module: 'project', entity: 'project', entityId: id, action: 'update',
      actor: { id: user.id, name: user.name }, before: project, after: afterRows[0],
    });
    return { ok: true };
  });
}

// ---------------------------------------------------------------------------
// 勘测
// ---------------------------------------------------------------------------
function engineerRoleType(engineer) {
  return engineer.type === 'structural' ? 'structural' : 'electrical';
}

/** 校验工程师账号（入参为 user_id）及门店服务范围。 */
async function resolveEngineer(db, userId, storeId) {
  const [rows] = await db.query(
    `SELECT id, name, role FROM users
      WHERE id = ? AND status = 'active'
        AND role IN ('structural_engineer', 'electrical_engineer')
      LIMIT 1`, [userId]
  );
  if (!rows.length) badRequest('engineer_not_found');
  const user = rows[0];
  const roleType = user.role === 'structural_engineer' ? 'structural' : 'electrical';
  const [scoped] = await db.query(
    'SELECT 1 FROM user_stores WHERE user_id = ? AND store_id = ? LIMIT 1',
    [user.id, storeId]
  );
  if (!scoped.length) badRequest('engineer_store_forbidden');
  return { id: user.id, user_id: user.id, name: user.name, type: roleType };
}

async function isAssignedEngineer(db, projectId, userId) {
  const [rows] = await db.query(
    'SELECT 1 FROM project_engineers WHERE project_id = ? AND user_id = ? LIMIT 1', [projectId, userId]
  );
  return rows.length > 0;
}
async function isAssignedRoleEngineer(db, projectId, userId, roleType) {
  const [rows] = await db.query(
    'SELECT 1 FROM project_engineers WHERE project_id = ? AND user_id = ? AND role_type = ? LIMIT 1',
    [projectId, userId, roleType]
  );
  return rows.length > 0;
}

// ---------------------------------------------------------------------------
// 需求确认单与电话初筛（阶段一控制点：无确认单不排勘测）
// ---------------------------------------------------------------------------
function requirementSignature(row) {
  return JSON.stringify([
    row.appliances || [], Number(row.daily_usage_kwh || 0), Number(row.night_usage_kwh || 0),
    row.site_type, Number(row.has_main_power ? 1 : 0), Number(row.meter_verified ? 1 : 0),
    row.meter_reference || '', Number(row.capacity_kw || 0), row.summary || '',
  ]);
}

async function saveRequirementSheet(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.CREATED, STATUS.SURVEYING]);
  const siteType = ['roof', 'ground', 'other'].includes(payload.site_type) ? payload.site_type : 'roof';
  const appliances = jsonArray(payload.appliances, 'appliances').slice(0, 100).map((item) => ({
    name: str(item.name, { required: true, max: 160, field: 'appliance_name' }),
    qty: money(item.qty, 1),
    power_w: money(item.power_w, 0),
    hours: money(item.hours, 0),
  }));
  const candidate = {
    appliances: JSON.stringify(appliances),
    daily_usage_kwh: money(payload.daily_usage_kwh, 0),
    night_usage_kwh: money(payload.night_usage_kwh, 0),
    site_type: siteType,
    has_main_power: payload.has_main_power ? 1 : 0,
    meter_verified: payload.meter_verified ? 1 : 0,
    meter_reference: str(payload.meter_reference, { max: 160 }),
    capacity_kw: money(payload.capacity_kw, Number(project.capacity_kw || 0)),
    summary: str(payload.summary, { max: 2000 }),
  };
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      'SELECT * FROM project_requirement_sheets WHERE project_id = ? FOR UPDATE', [projectId]
    );
    const current = rows[0] || null;
    if (current && current.status === 'confirmed' && requirementSignature(current) !== requirementSignature(candidate)) {
      // 需求内容变化必须重新由客户确认，版本号递增后锁定新版本
      await conn.query(
        `UPDATE project_requirement_sheets SET revision = revision + 1, appliances = ?, daily_usage_kwh = ?,
           night_usage_kwh = ?, site_type = ?, has_main_power = ?, meter_verified = ?, meter_reference = ?,
           capacity_kw = ?, summary = ?, status = 'draft', confirm_channel = NULL, signature_file_id = NULL,
           customer_name = NULL, confirmed_by = NULL, confirmed_by_name = NULL, confirmed_at = NULL
         WHERE id = ?`,
        [candidate.appliances, candidate.daily_usage_kwh, candidate.night_usage_kwh, candidate.site_type,
          candidate.has_main_power, candidate.meter_verified, candidate.meter_reference, candidate.capacity_kw,
          candidate.summary, current.id]
      );
    } else if (current) {
      await conn.query(
        `UPDATE project_requirement_sheets SET appliances = ?, daily_usage_kwh = ?, night_usage_kwh = ?,
           site_type = ?, has_main_power = ?, meter_verified = ?, meter_reference = ?, capacity_kw = ?, summary = ?
         WHERE id = ?`,
        [candidate.appliances, candidate.daily_usage_kwh, candidate.night_usage_kwh, candidate.site_type,
          candidate.has_main_power, candidate.meter_verified, candidate.meter_reference, candidate.capacity_kw,
          candidate.summary, current.id]
      );
    } else {
      await conn.query(
        `INSERT INTO project_requirement_sheets
           (project_id, appliances, daily_usage_kwh, night_usage_kwh, site_type, has_main_power, meter_verified,
            meter_reference, capacity_kw, summary, created_by, created_by_name)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        [projectId, candidate.appliances, candidate.daily_usage_kwh, candidate.night_usage_kwh, candidate.site_type,
          candidate.has_main_power, candidate.meter_verified, candidate.meter_reference, candidate.capacity_kw,
          candidate.summary, user.id, user.name]
      );
    }
    await record(conn, {
      module: 'project', entity: 'requirement_sheet', entityId: projectId, action: 'save',
      actor: { id: user.id, name: user.name }, before: current, after: candidate,
    });
    return {
      project_id: Number(projectId), status: 'draft',
      revision: current ? Number(current.revision) + (current.status === 'confirmed' ? 1 : 0) : 1,
    };
  });
}

/** 电话初筛：场地明显不具备安装条件的线索不进入上门勘测排期。 */
async function prescreenRequirement(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.CREATED, STATUS.SURVEYING]);
  const passed = payload.passed === true || payload.passed === 1 || payload.passed === '1';
  const note = str(payload.note, { max: 500 });
  if (!passed && !note) badRequest('prescreen_note_required');
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      'SELECT * FROM project_requirement_sheets WHERE project_id = ? FOR UPDATE', [projectId]
    );
    if (!rows.length) badRequest('requirement_sheet_required');
    await conn.query(
      `UPDATE project_requirement_sheets SET prescreen_status = ?, prescreen_note = ?,
         prescreened_by = ?, prescreened_by_name = ?, prescreened_at = NOW() WHERE id = ?`,
      [passed ? 'passed' : 'rejected', note, user.id, user.name, rows[0].id]
    );
    await record(conn, {
      module: 'project', entity: 'requirement_sheet', entityId: rows[0].id, action: 'prescreen',
      actor: { id: user.id, name: user.name },
      after: { prescreen_status: passed ? 'passed' : 'rejected', note },
    });
    return { id: Number(rows[0].id), prescreen_status: passed ? 'passed' : 'rejected' };
  });
}

/** 客户确认需求并锁定版本：签字附件或微信/短信文字确认均可留痕。 */
async function confirmRequirementSheet(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.CREATED, STATUS.SURVEYING]);
  const channel = ['signature', 'wechat', 'sms', 'paper'].includes(payload.confirm_channel)
    ? payload.confirm_channel : null;
  if (!channel) badRequest('requirement_confirm_channel_required');
  const signatureFileId = Number(payload.signature_file_id) || null;
  if (channel === 'signature' && !signatureFileId) badRequest('requirement_signature_required');
  const customerName = str(payload.customer_name, { max: 120 }) || project.customer_name;
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      'SELECT * FROM project_requirement_sheets WHERE project_id = ? FOR UPDATE', [projectId]
    );
    if (!rows.length) badRequest('requirement_sheet_required');
    if (rows[0].prescreen_status !== 'passed') fail('requirement_prescreen_required', 409);
    await conn.query(
      `UPDATE project_requirement_sheets SET status = 'confirmed', confirm_channel = ?, signature_file_id = ?,
         customer_name = ?, confirmed_by = ?, confirmed_by_name = ?, confirmed_at = NOW() WHERE id = ?`,
      [channel, signatureFileId, customerName, user.id, user.name, rows[0].id]
    );
    await record(conn, {
      module: 'project', entity: 'requirement_sheet', entityId: rows[0].id, action: 'customer_confirm',
      actor: { id: user.id, name: user.name },
      after: { status: 'confirmed', confirm_channel: channel, customer_name: customerName, signature_file_id: signatureFileId },
    });
    return { id: Number(rows[0].id), status: 'confirmed', revision: Number(rows[0].revision) };
  });
}

async function assertRequirementConfirmed(db, projectId) {
  const [rows] = await db.query(
    'SELECT status, prescreen_status FROM project_requirement_sheets WHERE project_id = ? LIMIT 1', [projectId]
  );
  if (!rows.length || rows[0].status !== 'confirmed') {
    fail('requirement_confirmation_required', 409);
  }
  if (rows[0].prescreen_status !== 'passed') fail('requirement_prescreen_required', 409);
}

// ---------------------------------------------------------------------------
// 合规核查：产权归属与物业/业主书面许可留档
// ---------------------------------------------------------------------------
async function saveComplianceCheck(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.CREATED, STATUS.SURVEYING, STATUS.SURVEYED]);
  if (isEngineer(user)) assertAssignedRole(project, user, 'structural');
  const ownershipType = ['owner', 'property', 'third_party', 'unknown'].includes(payload.ownership_type)
    ? payload.ownership_type : 'unknown';
  const needsPermission = payload.needs_permission ? 1 : 0;
  const permissionStatus = ['none', 'pending', 'approved'].includes(payload.permission_status)
    ? payload.permission_status : (needsPermission ? 'pending' : 'none');
  const permissionFileId = Number(payload.permission_file_id) || null;
  if (permissionStatus === 'approved' && !permissionFileId) badRequest('compliance_permission_file_required');
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      'SELECT * FROM project_compliance_checks WHERE project_id = ? FOR UPDATE', [projectId]
    );
    const after = {
      ownership_type: ownershipType, needs_permission: needsPermission,
      permission_status: permissionStatus, permission_file_id: permissionFileId,
      note: str(payload.note, { max: 500 }),
    };
    if (rows.length) {
      await conn.query(
        `UPDATE project_compliance_checks SET ownership_type = ?, needs_permission = ?, permission_status = ?,
           permission_file_id = ?, note = ?, checked_by = ?, checked_by_name = ?, checked_at = NOW() WHERE id = ?`,
        [after.ownership_type, after.needs_permission, after.permission_status, after.permission_file_id,
          after.note, user.id, user.name, rows[0].id]
      );
    } else {
      await conn.query(
        `INSERT INTO project_compliance_checks
           (project_id, ownership_type, needs_permission, permission_status, permission_file_id, note,
            checked_by, checked_by_name, checked_at)
         VALUES (?,?,?,?,?,?,?,?,NOW())`,
        [projectId, after.ownership_type, after.needs_permission, after.permission_status,
          after.permission_file_id, after.note, user.id, user.name]
      );
    }
    await record(conn, {
      module: 'project', entity: 'compliance_check', entityId: projectId, action: 'save',
      actor: { id: user.id, name: user.name }, before: rows[0] || null, after,
    });
    return { project_id: Number(projectId), ...after };
  });
}

async function assertComplianceChecked(db, projectId) {
  const [rows] = await db.query(
    'SELECT * FROM project_compliance_checks WHERE project_id = ? LIMIT 1', [projectId]
  );
  if (!rows.length) fail('compliance_check_required', 409);
  const row = rows[0];
  if (row.needs_permission && row.permission_status !== 'approved') {
    fail('compliance_permission_required', 409, { permission_status: row.permission_status });
  }
}

/** 勘测预约：门店代客户确认时间，工程师分别记录到场，改期后重新确认。 */
async function saveSurveyAppointment(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.CREATED, STATUS.SURVEYING]);
  await assertRequirementConfirmed(db, projectId);
  await stages.assertStageOpen(db, projectId, 'survey');
  const scheduledAt = str(payload.scheduled_at, { required: true, max: 30, field: 'scheduled_at' });
  if (Number.isNaN(Date.parse(scheduledAt))) badRequest('invalid_survey_appointment_time');
  const remark = str(payload.remark, { max: 500 });
  return withTransaction(db, async (conn) => {
    const [existing] = await conn.query(
      'SELECT * FROM project_survey_appointments WHERE project_id = ? LIMIT 1', [projectId]
    );
    if (existing.length) {
      await conn.query(
        `UPDATE project_survey_appointments SET scheduled_at = ?, status = 'scheduled', remark = ?,
           customer_name = NULL, customer_confirmed_by = NULL, customer_confirmed_by_name = NULL,
           customer_confirmed_at = NULL, structural_arrived_at = NULL, electrical_arrived_at = NULL,
           reminder_sent_at = NULL WHERE id = ?`,
        [scheduledAt, remark, existing[0].id]
      );
    } else {
      await conn.query(
        `INSERT INTO project_survey_appointments (project_id, scheduled_at, remark, created_by)
         VALUES (?,?,?,?)`, [projectId, scheduledAt, remark, user.id]
      );
    }
    await record(conn, {
      module: 'project', entity: 'survey_appointment', entityId: projectId, action: 'schedule',
      actor: { id: user.id, name: user.name }, before: existing[0] || null,
      after: { scheduled_at: scheduledAt, remark },
    });
    return { project_id: Number(projectId), scheduled_at: scheduledAt, status: 'scheduled' };
  });
}

async function confirmSurveyAppointment(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  const customerName = str(payload.customer_name, { max: 120 }) || project.customer_name;
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      'SELECT * FROM project_survey_appointments WHERE project_id = ? FOR UPDATE', [projectId]
    );
    if (!rows.length) badRequest('survey_appointment_required');
    await conn.query(
      `UPDATE project_survey_appointments SET status = 'confirmed', customer_name = ?,
         customer_confirmed_by = ?, customer_confirmed_by_name = ?, customer_confirmed_at = NOW() WHERE id = ?`,
      [customerName, user.id, user.name, rows[0].id]
    );
    await record(conn, {
      module: 'project', entity: 'survey_appointment', entityId: rows[0].id, action: 'customer_confirm',
      actor: { id: user.id, name: user.name }, after: { customer_name: customerName, status: 'confirmed' },
    });
    return { id: Number(rows[0].id), status: 'confirmed', customer_name: customerName };
  });
}

async function arriveSurveyAppointment(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  let roleType = str(payload.role_type, { max: 20 });
  if (isEngineer(user)) {
    const assigned = (project.engineers || []).find((item) => Number(item.user_id) === Number(user.id));
    const legacyRole = user.role === 'structural_engineer' ? 'structural' : 'electrical';
    roleType = assigned ? assigned.role_type : legacyRole;
    if (!assigned && Number(project.surveyor_id) !== Number(user.id)) fail('surveyor_forbidden', 403);
  }
  if (!['structural', 'electrical'].includes(roleType)) badRequest('invalid_engineer_role');
  const column = roleType === 'structural' ? 'structural_arrived_at' : 'electrical_arrived_at';
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      'SELECT * FROM project_survey_appointments WHERE project_id = ? FOR UPDATE', [projectId]
    );
    if (!rows.length) badRequest('survey_appointment_required');
    await conn.query(
      `UPDATE project_survey_appointments SET ${column} = NOW(), status = 'confirmed' WHERE id = ?`,
      [rows[0].id]
    );
    const required = (project.engineers || []).map((item) => item.role_type);
    const [updatedRows] = await conn.query(
      'SELECT * FROM project_survey_appointments WHERE id = ? LIMIT 1', [rows[0].id]
    );
    const appointment = updatedRows[0];
    const arrived = required.every((role) => appointment[`${role}_arrived_at`]);
    if (required.length && arrived) {
      await conn.query("UPDATE project_survey_appointments SET status = 'arrived' WHERE id = ?", [rows[0].id]);
    }
    await record(conn, {
      module: 'project', entity: 'survey_appointment', entityId: rows[0].id, action: 'engineer_arrive',
      actor: { id: user.id, name: user.name }, after: { role_type: roleType, status: arrived ? 'arrived' : 'confirmed' },
    });
    return { id: Number(rows[0].id), role_type: roleType, status: arrived ? 'arrived' : 'confirmed' };
  });
}

/** 按装机容量从现有套餐中选择容量最接近、价格更低的套餐，生成客户确认记录。 */
async function createSolutionRecommendation(conn, project, user) {
  const [packages] = await conn.query(
    "SELECT id, code, name, spec, sale_price FROM products WHERE product_type = 'package' AND status = 'active'"
  );
  if (!packages.length) return null;
  const capacity = Number(project.capacity_kw || 0);
  const ranked = packages.map((product) => {
    const match = String(product.name || '').match(/(\d+(?:\.\d+)?)\s*kW/i)
      || String(product.spec || '').match(/(\d+(?:\.\d+)?)\s*kW/i);
    const packageCapacity = match ? Number(match[1]) : 0;
    return {
      ...product,
      distance: packageCapacity > 0 ? Math.abs(packageCapacity - capacity) : Number.MAX_SAFE_INTEGER,
    };
  }).sort((a, b) => a.distance - b.distance || Number(a.sale_price) - Number(b.sale_price) || a.id - b.id);
  const selected = ranked[0];
  const reason = '按装机容量匹配最接近的套餐';
  const [inserted] = await conn.query(
    `INSERT INTO project_solution_confirmations
       (project_id, product_id, product_code, product_name, capacity_kw, reason, created_by, created_by_name)
     VALUES (?,?,?,?,?,?,?,?)`,
    [project.id, selected.id, selected.code, selected.name, capacity, reason, user.id, user.name]
  );
  return {
    id: Number(inserted.insertId), product_id: Number(selected.id), product_code: selected.code,
    product_name: selected.name, status: 'pending', reason,
  };
}

async function confirmSolution(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.SURVEYED, STATUS.QUOTED]);
  const decision = payload.decision === 'rejected' ? 'rejected' : 'confirmed';
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      'SELECT * FROM project_solution_confirmations WHERE project_id = ? ORDER BY id DESC LIMIT 1 FOR UPDATE',
      [projectId]
    );
    if (!rows.length) badRequest('solution_recommendation_required');
    const current = rows[0];
    if (current.status === 'confirmed') fail('solution_already_confirmed', 409);
    const productId = Number(payload.product_id || current.product_id);
    if (!productId) badRequest('recommended_package_required');
    const [products] = await conn.query(
      "SELECT * FROM products WHERE id = ? AND product_type = 'package' AND status = 'active' LIMIT 1",
      [productId]
    );
    if (!products.length) badRequest('recommended_package_not_found');
    const product = products[0];
    const customerName = str(payload.customer_name, { max: 120 }) || project.customer_name;
    const remark = str(payload.remark, { max: 500 });
    await conn.query(
      `UPDATE project_solution_confirmations SET product_id = ?, product_code = ?, product_name = ?,
         status = ?, customer_name = ?, confirmed_by = ?, confirmed_by_name = ?,
         confirmed_at = IF(? = 'confirmed', NOW(), NULL), remark = ? WHERE id = ?`,
      [product.id, product.code, product.name, decision, customerName, user.id, user.name,
        decision, remark, current.id]
    );
    await record(conn, {
      module: 'project', entity: 'solution_confirmation', entityId: current.id, action: decision,
      actor: { id: user.id, name: user.name }, before: current,
      after: { product_id: product.id, status: decision, customer_name: customerName, remark },
    });
    return {
      id: Number(current.id), status: decision, product_id: Number(product.id),
      product_code: product.code, product_name: product.name,
    };
  });
}

/** 每小时由应用调度；先用提醒时间原子占位，避免多 worker 重复通知。 */
async function sendSurveyAppointmentReminders(app) {
  const [rows] = await app.db.query(
    `SELECT a.*, p.project_no, p.customer_name AS project_customer_name, p.store_id
     FROM project_survey_appointments a JOIN projects p ON p.id = a.project_id
     WHERE DATE(a.scheduled_at) = DATE_ADD(CURDATE(), INTERVAL 1 DAY)
       AND a.reminder_sent_at IS NULL AND a.status IN ('scheduled', 'confirmed')`
  );
  if (!rows.length) return { sent: 0 };
  const notificationService = require('../notification/service');
  let sent = 0;
  for (const appointment of rows) {
    const [claimed] = await app.db.query(
      'UPDATE project_survey_appointments SET reminder_sent_at = NOW() WHERE id = ? AND reminder_sent_at IS NULL',
      [appointment.id]
    );
    if (!claimed.affectedRows) continue;
    const [engineers] = await app.db.query(
      'SELECT user_id FROM project_engineers WHERE project_id = ?', [appointment.project_id]
    );
    await notificationService.dispatch(app, {
      userIds: engineers.map((item) => item.user_id), roles: ['store_manager'], storeId: appointment.store_id,
      title: `明日勘测提醒：${appointment.project_no}`,
      content: `客户 ${appointment.project_customer_name} 的勘测预约时间为 ${appointment.scheduled_at}，请确认客户及电气/结构工程师到场安排。`,
      type: 'project', bizType: 'survey_appointment', bizId: appointment.id,
    });
    sent += 1;
  }
  return { sent };
}

async function saveSurvey(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.CREATED, STATUS.SURVEYING]);

  // 权限矩阵：结构勘测 = admin/store_manager/store_clerk/已指派结构工程师；
  //           电气勘测 = admin/store_manager/store_clerk/已指派电气工程师；
  //           其他干系人（含未指派工程师）只读
  const canAssign = ['admin', 'store_manager'].includes(user.role);
  const storeRoles = ['admin', 'store_manager', 'store_clerk'];
  const assignedStruct = user.role === 'structural_engineer'
    && await isAssignedRoleEngineer(db, projectId, user.id, 'structural');
  const assignedElec = user.role === 'electrical_engineer'
    && await isAssignedRoleEngineer(db, projectId, user.id, 'electrical');
  const legacySurveyor = Number(project.surveyor_id) === Number(user.id);
  const canEditStructural = storeRoles.includes(user.role) || assignedStruct
    || (legacySurveyor && user.role === 'structural_engineer');
  const canEditElectrical = storeRoles.includes(user.role) || assignedElec
    || (legacySurveyor && user.role === 'electrical_engineer');
  if (!canEditStructural && !canEditElectrical) fail('surveyor_forbidden', 403);

  // 店长/店员可同时指定电气与结构工程师，兼容旧的单 engineer_id 入参
  const assignments = {};
  if (canAssign) {
    if (payload.engineer_id) {
      const legacy = await resolveEngineer(db, payload.engineer_id, project.store_id);
      assignments[engineerRoleType(legacy)] = legacy;
    }
    if (payload.structural_engineer_id !== undefined) {
      assignments.structural = payload.structural_engineer_id
        ? await resolveEngineer(db, payload.structural_engineer_id, project.store_id) : null;
    }
    if (payload.electrical_engineer_id !== undefined) {
      assignments.electrical = payload.electrical_engineer_id
        ? await resolveEngineer(db, payload.electrical_engineer_id, project.store_id) : null;
    }
  }

  const electricalFields = {
    ac_cable_product_id: payload.ac_cable_product_id === undefined
      ? undefined : (Number(payload.ac_cable_product_id) || null),
    ac_cable_length: payload.ac_cable_length === undefined ? undefined : money(payload.ac_cable_length, 0),
    dc_cable_product_id: payload.dc_cable_product_id === undefined
      ? undefined : (Number(payload.dc_cable_product_id) || null),
    dc_cable_length: payload.dc_cable_length === undefined ? undefined : money(payload.dc_cable_length, 0),
    electrical_remarks: payload.electrical_remarks === undefined
      ? undefined : str(payload.electrical_remarks, { max: 1000 }),
  };
  const cableIds = [electricalFields.ac_cable_product_id, electricalFields.dc_cable_product_id]
    .filter((productId) => productId !== undefined && productId !== null);
  if (cableIds.length) {
    const uniqueIds = [...new Set(cableIds)];
    const [cables] = await db.query(
      `SELECT id FROM products WHERE id IN (${uniqueIds.map(() => '?').join(',')})
       AND category = 'cable' AND status = 'active'`, uniqueIds
    );
    if (cables.length !== uniqueIds.length) badRequest('invalid_cable_product');
  }

  return withTransaction(db, async (conn) => {
    const notifiedUserIds = [];
    if (canAssign) {
      for (const [roleType, engineer] of Object.entries(assignments)) {
        await conn.query('DELETE FROM project_engineers WHERE project_id = ? AND role_type = ?', [projectId, roleType]);
        if (engineer) {
          await conn.query(
            'INSERT INTO project_engineers (project_id, user_id, role_type, engineer_name) VALUES (?,?,?,?)',
            [projectId, engineer.user_id, roleType, engineer.name]
          );
          notifiedUserIds.push({ userId: Number(engineer.user_id), roleType, name: engineer.name });
        }
      }
    }

    // 主勘测员优先取结构工程师，兼容历史 surveyor_id 字段
    const [assignedRows] = await conn.query(
      `SELECT user_id, role_type, engineer_name FROM project_engineers
       WHERE project_id = ? ORDER BY FIELD(role_type, 'structural', 'electrical') LIMIT 1`, [projectId]
    );
    let primary = assignedRows[0] || null;
    if (!primary && project.surveyor_id) {
      primary = { user_id: Number(project.surveyor_id), engineer_name: project.surveyor_name };
    }
    if (!primary) badRequest('engineer_required');
    const [surveyEngineerRows] = await conn.query(
      "SELECT id FROM engineers WHERE user_id = ? AND status = 'active' ORDER BY id LIMIT 1",
      [primary.user_id]
    );
    const surveyEngineerId = surveyEngineerRows.length ? surveyEngineerRows[0].id : null;

    const [existing] = await conn.query('SELECT * FROM surveys WHERE project_id = ? LIMIT 1', [projectId]);
    const photoIds = JSON.stringify(Array.isArray(payload.photo_ids) ? payload.photo_ids : []);
    // 场地类型：多选（roof/ground/water/other 可任意组合，逗号分隔）；空则沿用历史值
    const allowedSiteTypes = ['roof', 'ground', 'water', 'other'];
    const siteType = String(payload.site_type || '')
      .split(',').map((s) => s.trim()).filter((s) => allowedSiteTypes.includes(s))
      .join(',') || (existing[0]?.site_type || 'roof');
    const gridDistance = payload.grid_distance === null || payload.grid_distance === undefined
      || payload.grid_distance === '' ? null : money(payload.grid_distance, 0);
    // 屋顶类型多选（钢筋混凝土平顶/彩钢瓦/瓦片/琉璃瓦/沥青瓦/金属板/其他），逗号分隔
    const allowedRoofTypes = ['concrete_flat', 'color_steel', 'tile', 'glazed_tile',
      'asphalt_shingle', 'metal_panel', 'other'];
    const roofType = String(payload.roof_type || '')
      .split(',').map((s) => s.trim()).filter((s) => allowedRoofTypes.includes(s))
      .join(',');
    // 施工条件评估：ready=符合施工条件 / need_reinforce=需加固 / need_engineering=需其他工程处理 / unknown=待评估
    const allowedConditions = ['ready', 'need_reinforce', 'need_engineering', 'unknown'];
    const constructionCondition = allowedConditions.includes(payload.construction_condition)
      ? payload.construction_condition : (existing[0]?.construction_condition || null);
    // 结构工程师备注（必填，≤1000字）；仅在结构权限下更新
    const structuralRemarks = payload.structural_remarks === undefined
      ? undefined : str(payload.structural_remarks, { max: 1000 });
    // 结构字段：仅 canEditStructural 的角色可写；电气字段（grid_phase/meter_no）归电气权限
    const structuralFields = [
      ['site_type', siteType],
      ['survey_date', str(payload.survey_date, { max: 20 })],
      ['roof_type', roofType],
      ['roof_area', money(payload.roof_area, 0)],
      ['roof_condition', str(payload.roof_condition, { max: 255 })],
      ['land_type', str(payload.land_type, { max: 80 })],
      ['foundation_type', str(payload.foundation_type, { max: 80 })],
      ['grid_distance', gridDistance],
      ['construction_condition', constructionCondition],
      ['structural_remarks', structuralRemarks],
      ['remarks', str(payload.remarks, { max: 1000 })],
      ['photo_ids', photoIds],
      ['structural_materials', JSON.stringify(Array.isArray(payload.structural_materials) ? payload.structural_materials : [])],
    ];
    const electricalSurveyFields = [
      ['grid_phase', str(payload.grid_phase, { max: 20 })],
      ['meter_no', str(payload.meter_no, { max: 80 })],
      ['electrical_materials', JSON.stringify(Array.isArray(payload.electrical_materials) ? payload.electrical_materials : [])],
      ['main_switch_photo_ids', JSON.stringify(Array.isArray(payload.main_switch_photo_ids) ? payload.main_switch_photo_ids : [])],
      ['inverter_battery_photo_ids', JSON.stringify(Array.isArray(payload.inverter_battery_photo_ids) ? payload.inverter_battery_photo_ids : [])],
      ['underground_cabling', ['yes', 'no', 'unknown'].includes(payload.underground_cabling) ? payload.underground_cabling : 'unknown'],
    ];
    // UPDATE 模式：仅更新有权限的字段组；INSERT 模式：全部字段落默认值/空
    const common = canEditStructural ? structuralFields : [];
    const extra = canEditElectrical ? electricalSurveyFields : [];
    let survey;
    if (existing.length) {
      const sets = [];
      const params = [];
      for (const [column, value] of common) {
        if (value === undefined) continue;
        sets.push(`${column} = ?`);
        params.push(value);
      }
      for (const [column, value] of extra) {
        if (value === undefined) continue;
        sets.push(`${column} = ?`);
        params.push(value);
      }
      sets.push('engineer_id = ?', 'engineer_name = ?');
      params.push(surveyEngineerId, primary.engineer_name);
      if (canEditElectrical) {
        for (const [column, value] of Object.entries(electricalFields)) {
          if (value === undefined) continue;
          sets.push(`${column} = ?`);
          params.push(value);
        }
      }
      params.push(existing[0].id);
      await conn.query(`UPDATE surveys SET ${sets.join(', ')} WHERE id = ?`, params);
      survey = { id: existing[0].id };
      await record(conn, {
        module: 'project', entity: 'survey', entityId: existing[0].id, action: 'update',
        actor: { id: user.id, name: user.name }, before: existing[0],
        after: { ...existing[0], ...payload, photo_ids: photoIds },
      });
    } else {
      // INSERT 模式：结构权限 → 落结构字段；电气权限 → 落电气字段（grid_phase/meter_no + 线缆）
      const insertCols = ['project_id', 'survey_no', 'engineer_id', 'engineer_name'];
      const insertVals = [projectId, null, surveyEngineerId, primary.engineer_name];
      if (canEditStructural) {
        for (const [column, value] of structuralFields) {
          insertCols.push(column);
          insertVals.push(value);
        }
      }
      for (const [column, value] of extra) {
        insertCols.push(column);
        insertVals.push(value);
      }
      if (canEditElectrical) {
        for (const [column, value] of Object.entries(electricalFields)) {
          insertCols.push(column);
          insertVals.push(value === undefined ? null : value);
        }
      }
      const surveyNo = await nextCode(conn, 'survey', 'SV', { period: dayPeriod(), separator: '-', width: 4 });
      insertVals[1] = surveyNo;
      insertCols.push('status', 'created_by');
      insertVals.push('draft', user.id);
      const [inserted] = await conn.query(
        `INSERT INTO surveys (${insertCols.join(',')}) VALUES (${insertCols.map(() => '?').join(',')})`, insertVals
      );
      survey = { id: inserted.insertId, survey_no: surveyNo };
      await record(conn, {
        module: 'project', entity: 'survey', entityId: inserted.insertId, action: 'create',
        actor: { id: user.id, name: user.name }, after: { project_id: projectId, survey_no: surveyNo },
      });
    }
    await conn.query(
      'UPDATE projects SET surveyor_id = ?, surveyor_name = ?, status = ? WHERE id = ?',
      [primary.user_id, primary.engineer_name, STATUS.SURVEYING, projectId]
    );
    return { survey, notifiedUserIds };
  }).then(async (result) => {
    if (result.notifiedUserIds && result.notifiedUserIds.length) {
      const notificationService = require('../notification/service');
      const roleLabel = (roleType) => roleType === 'structural' ? '结构工程师' : roleType === 'electrical' ? '电气工程师' : '工程师';
      for (const item of result.notifiedUserIds) {
        await notificationService.dispatch({ db }, {
          userIds: [item.userId],
          title: `勘测指派通知：${project.project_no}`,
          content: [
            `您被指派为项目 ${project.project_no} 的${roleLabel(item.roleType)}。`,
            `客户：${project.customer_name || '-'}；地址：${project.address || '-'}。`,
            `请点击链接前往勘测结果页填写数据：${process.env.PUBLIC_URL || ''}/pv/erp/#/project/${projectId}?tab=survey`,
          ].join('\n'),
          type: 'project', bizType: 'survey_assign', bizId: projectId,
        });
      }
    }
    return result.survey;
  });
}

async function submitSurvey(db, projectId, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.SURVEYING]);
  await stages.assertStageOpen(db, projectId, 'survey');
  // 店长/销售可代提交；工程师必须是已指派的结构或电气工程师
  if (!['admin', 'store_manager', 'store_clerk'].includes(user.role)) {
    const assigned = await isAssignedEngineer(db, projectId, user.id)
      || Number(project.surveyor_id) === Number(user.id);
    if (!assigned) fail('surveyor_forbidden', 403);
  }
  // 合规性（产权/土地硬卡/物业许可）已改为销售线下确认 + 节点提醒，勘测提交不再强制合规留档/许可审批
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM surveys WHERE project_id = ? LIMIT 1', [projectId]);
    if (!rows.length) badRequest('survey_required');
    await conn.query("UPDATE surveys SET status = 'submitted', submitted_at = NOW() WHERE id = ?", [rows[0].id]);
    await conn.query('UPDATE projects SET status = ? WHERE id = ?', [STATUS.SURVEYED, projectId]);
    const solution = await createSolutionRecommendation(conn, project, user);
    await record(conn, {
      module: 'project', entity: 'survey', entityId: rows[0].id, action: 'submit',
      actor: { id: user.id, name: user.name },
      after: { status: 'submitted', solution_confirmation_id: solution ? solution.id : null },
    });
    return { project_status: STATUS.SURVEYED, solution_confirmation: solution };
  });
}

// ---------------------------------------------------------------------------
// 报价
// ---------------------------------------------------------------------------
function normalizePaymentTerms(value, finalAmount) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) badRequest('invalid_payment_terms');
  const downRatio = money(value.down_ratio, 0);
  if (downRatio < 0 || downRatio > 100) badRequest('invalid_down_ratio');
  const terms = Number(value.terms);
  if (!Number.isInteger(terms) || terms < 1 || terms > 60) badRequest('invalid_terms');
  const downAmount = Math.round(finalAmount * downRatio) / 100;
  const perPeriodAmount = Math.round(((finalAmount - downAmount) / terms) * 100) / 100;
  return { down_ratio: downRatio, terms, down_amount: downAmount, per_period_amount: perPeriodAmount };
}

async function createQuote(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.SURVEYED, STATUS.QUOTED]);
  await stages.assertStageOpen(db, projectId, 'quote_contract');
  const packageRequests = Array.isArray(payload.packages) ? payload.packages : [];
  const legacyItems = Array.isArray(payload.items) ? payload.items : [];
  if (!packageRequests.length && !legacyItems.length) badRequest('quote_items_required');
  const normalized = [];

  // 项目订单：增加项目套餐（仅使用项目下的套餐，按当前组件价格实时计算）
  if (packageRequests.length) {
    const packageIds = [...new Set(packageRequests
      .map((item) => Number(item.project_package_id || item.id))
      .filter(Boolean))];
    if (!packageIds.length) badRequest('project_package_required');
    const [packageRows] = await db.query(
      `SELECT * FROM project_packages
       WHERE project_id = ? AND id IN (${packageIds.map(() => '?').join(',')})`,
      [projectId, ...packageIds]
    );
    const packageMap = new Map(packageRows.map((row) => [Number(row.id), row]));
    for (const request of packageRequests) {
      const packageId = Number(request.project_package_id || request.id);
      const pkg = packageMap.get(packageId);
      if (!pkg) notFound('project_package_not_found');
      const qtyValue = qty(request.qty === undefined || request.qty === null || request.qty === '' ? 1 : request.qty);
      const storedItems = parsePackageItems(pkg.items);
      const resolved = await pdmService.resolveProposalLines(db, storedItems.map((item) => ({
        component_product_id: item.component_product_id,
        qty: item.qty,
      })));
      const unitPrice = resolved.total_sale_price;
      const components = resolved.components.map((line) => ({
        ...line,
        qty: Math.round(Number(line.qty) * qtyValue * 1000) / 1000,
      }));
      normalized.push({
        product_id: 0,
        item_type: 'project_package',
        project_package_id: packageId,
        product_code: pkg.package_no || null,
        product_name: pkg.name,
        spec: pkg.spec || pkg.name,
        unit: pkg.unit || 'set',
        qty: qtyValue,
        unit_price: unitPrice,
        amount: Math.round(qtyValue * unitPrice * 100) / 100,
        package_components: components.length ? components : null,
      });
    }
  }

  // 兼容历史报价明细入参（直接选产品/组合等）
  if (legacyItems.length) {
    for (const item of legacyItems) {
      if (!Number(item.product_id)) badRequest('product_id_required');
    }
    const productIds = [...new Set(legacyItems.map((item) => Number(item.product_id)))];
    const [products] = await db.query(
      `SELECT * FROM products WHERE id IN (${productIds.map(() => '?').join(',')})`, productIds
    );
    const productMap = new Map(products.map((product) => [Number(product.id), product]));
    // 全局产品状态校验：停用产品(任何人含管理员一律拒绝)；已下架产品普通销售拒绝、管理员可绕过并留痕
    const sellableCheck = productAvailability.inspectBatch(products, user);
    for (const hard of sellableCheck.hardBlocked) {
      if (hard.reason === 'inactive') badRequest('product_inactive');
      badRequest('product_not_found');
    }
    for (const blocked of sellableCheck.bypassableBlocked) {
      if (!blocked.allowBypass) {
        badRequest('product_off_sale');
      }
    }
    const snapshotIds = products
      .filter((product) => product.product_type === 'package' || product.product_type === 'combination')
      .map((product) => Number(product.id));
    const snapshotMap = snapshotIds.length ? await pdmService.packageSnapshot(db, snapshotIds, user) : new Map();
    for (const item of legacyItems) {
      const product = productMap.get(Number(item.product_id));
      if (!product) badRequest('product_not_found');
      // 模拟套餐仅创建者可用，作废套餐不可报价
      if (product.product_type === 'package'
        && (product.package_status === 'void'
          || (!isAdmin(user) && product.package_status !== 'on_sale'
            && Number(product.created_by) !== Number(user.id)))) {
        badRequest('package_not_found');
      }
      const qtyValue = qty(item.qty);
      const unitPrice = Number(product.sale_price);
      const isExpandable = product.product_type === 'package' || product.product_type === 'combination';
      const components = isExpandable ? (snapshotMap.get(Number(product.id)) || []) : [];
      normalized.push({
        product_id: Number(product.id),
        item_type: product.product_type,
        product_code: product.code,
        product_name: product.name,
        spec: `${product.code} ${product.name}`,
        unit: product.unit,
        qty: qtyValue,
        unit_price: unitPrice,
        amount: Math.round(qtyValue * unitPrice * 100) / 100,
        package_components: components.length
          ? components.map((line) => ({
            product_id: line.product_id,
            product_code: line.product_code,
            product_name: line.product_name,
            unit: line.unit,
            product_type: line.product_type,
            qty: Math.round(Number(line.qty) * qtyValue * 1000) / 1000,
          }))
          : null,
      });
    }
  }
  // 已审批通过的结构工程报价、电气工程师录入的线缆自动并入新版方案报价
  const structuralItems = await approvedStructuralQuoteItems(db, projectId);
  const electricalItems = (await electricalQuoteItems(db, projectId))
    .filter((item) => !normalized.some((line) => Number(line.product_id) === Number(item.product_id)));
  const quoteItems = normalized.concat(structuralItems, electricalItems);
  const total = quoteItems.reduce((sum, item) => sum + item.amount, 0);
  const discount = money(payload.discount_amount, 0);
  const finalAmount = Math.max(0, Math.round((total - discount) * 100) / 100);
  const paymentTerms = normalizePaymentTerms(payload.payment_terms, finalAmount);

  return withTransaction(db, async (conn) => {
    const [[{ version }]] = await conn.query('SELECT COALESCE(MAX(version), 0) AS version FROM quotes WHERE project_id = ?', [projectId]);
    const quoteNo = await nextCode(conn, 'quote', 'QT', { period: monthPeriod(), separator: '-', width: 4 });
    const [inserted] = await conn.query(
      `INSERT INTO quotes (project_id, quote_no, version, items, total_amount, discount_amount, final_amount, status, remark, payment_terms, created_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [projectId, quoteNo, Number(version) + 1, JSON.stringify(quoteItems), total, discount, finalAmount,
        'pending', str(payload.remark, { max: 500 }),
        paymentTerms ? JSON.stringify(paymentTerms) : null, user.id]
    );
    await conn.query('UPDATE projects SET status = ? WHERE id = ?', [STATUS.QUOTED, projectId]);
    await record(conn, {
      module: 'project', entity: 'quote', entityId: inserted.insertId, action: 'create',
      actor: { id: user.id, name: user.name },
      after: { quote_no: quoteNo, final_amount: finalAmount, payment_terms: paymentTerms },
    });
    // 管理员绕过已下架产品的留痕记录（停用产品无绕过）
    for (const blocked of sellableCheck.bypassableBlocked) {
      if (blocked.allowBypass) {
        await productAvailability.recordBypass(conn, blocked.product, {
          user, context: 'project_quote', entityId: inserted.insertId, entityType: 'quote',
        });
      }
    }
    return {
      id: inserted.insertId, quote_no: quoteNo, version: Number(version) + 1,
      final_amount: finalAmount, payment_terms: paymentTerms, project_status: STATUS.QUOTED,
    };
  });
}

async function approveQuote(db, projectId, quoteId, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.QUOTED]);
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM quotes WHERE id = ? AND project_id = ? LIMIT 1', [quoteId, projectId]);
    if (!rows.length) notFound('quote_not_found');
    if (rows[0].status !== 'pending') fail('quote_not_pending', 409);
    await conn.query("UPDATE quotes SET status = 'rejected' WHERE project_id = ? AND status = 'pending'", [projectId]);
    await conn.query("UPDATE quotes SET status = 'approved', approved_by = ?, approved_at = NOW() WHERE id = ?", [user.id, quoteId]);
    await record(conn, {
      module: 'project', entity: 'quote', entityId: quoteId, action: 'approve',
      actor: { id: user.id, name: user.name }, before: { status: 'pending' }, after: { status: 'approved' },
    });
    return { id: Number(quoteId), status: 'approved' };
  });
}

async function rejectQuote(db, projectId, quoteId, payload, user) {
  const remark = str(payload.remark, { max: 500 });
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      'SELECT * FROM quotes WHERE id = ? AND project_id = ? LIMIT 1', [quoteId, projectId]
    );
    if (!rows.length) notFound('quote_not_found');
    if (rows[0].status !== 'pending') fail('quote_not_pending', 409);
    await conn.query(
      "UPDATE quotes SET status = 'rejected', remark = COALESCE(NULLIF(?, ''), remark) WHERE id = ?",
      [remark || '', quoteId]
    );
    await record(conn, {
      module: 'project', entity: 'quote', entityId: quoteId, action: 'reject',
      actor: { id: user.id, name: user.name }, before: rows[0],
      after: { status: 'rejected', remark: remark || null },
    });
    return { id: Number(quoteId), status: 'rejected' };
  });
}

// ---------------------------------------------------------------------------
// 结构工程报价（勘测阶段）
// ---------------------------------------------------------------------------
function normalizeStructuralItem(item, index) {
  const itemType = String(item.item_type || '');
  if (!STRUCTURAL_ITEM_TYPES.includes(itemType)) badRequest('invalid_structural_item_type');
  const name = str(item.name, { max: 160 });
  if (!name) badRequest('structural_item_name_required');
  const qtyValue = qty(item.qty);
  const unitPrice = money(item.unit_price, 0);
  return {
    item_type: itemType,
    name,
    spec: str(item.spec, { max: 255 }),
    unit: str(item.unit, { max: 40 }),
    qty: qtyValue,
    unit_price: unitPrice,
    amount: Math.round(qtyValue * unitPrice * 100) / 100,
    product_id: Number(item.product_id) || null,
    remark: str(item.remark, { max: 255 }),
    sort: index,
  };
}

function assertStructuralEditor(project, user) {
  if (user.role === 'admin') return;
  // 销售代录：同店店长/店员可代为录入与提交结构/施工报价（审批仍仅店长），门店数据范围由 getProject 校验
  if (['store_manager', 'store_clerk'].includes(user.role)) return;
  const assigned = (project.engineers || []).some(
    (item) => Number(item.user_id) === Number(user.id) && item.role_type === 'structural'
  );
  const legacy = user.role === 'structural_engineer'
    && Number(project.surveyor_id) === Number(user.id)
    && !(project.engineers || []).length;
  if (user.role !== 'structural_engineer' || (!assigned && !legacy)) {
    fail('structural_quote_edit_forbidden', 403);
  }
}

/** 已审批通过的结构报价明细，转换为方案报价明细格式。 */
async function approvedStructuralQuoteItems(db, projectId) {
  const [rows] = await db.query(
    `SELECT qi.* FROM structural_quote_items qi
     JOIN structural_quotes sq ON sq.id = qi.structural_quote_id
     WHERE sq.project_id = ? AND sq.status = 'approved'
     ORDER BY qi.sort, qi.id`, [projectId]
  );
  return rows.map((item) => ({
    product_id: null,
    item_type: `structural_${item.item_type}`,
    product_code: '',
    product_name: item.name,
    spec: item.spec || item.name,
    unit: item.unit || '',
    qty: Number(item.qty),
    unit_price: Number(item.unit_price),
    amount: Number(item.amount),
    structural: true,
    structural_quote_id: Number(item.structural_quote_id),
  }));
}

/** 已审批电气 BOM/人天与勘测线缆统一并入方案报价；同产品以完整 BOM 为准。 */
async function electricalQuoteItems(db, projectId) {
  const [bomItems] = await db.query(
    `SELECT qi.* FROM electrical_quote_items qi
     JOIN electrical_quotes eq ON eq.id = qi.electrical_quote_id
     WHERE eq.project_id = ? AND eq.status = 'approved' ORDER BY qi.sort, qi.id`, [projectId]
  );
  const bomProductIds = new Set(bomItems.map((item) => Number(item.product_id)).filter(Boolean));
  const approvedItems = bomItems.map((item) => ({
    product_id: item.product_id ? Number(item.product_id) : null,
    item_type: `electrical_${item.item_type}`,
    product_code: '',
    product_name: item.name,
    spec: item.spec || item.name,
    unit: item.unit || '',
    qty: Number(item.qty),
    unit_price: Number(item.unit_price),
    amount: Number(item.amount),
    electrical: true,
    electrical_quote_id: Number(item.electrical_quote_id),
  }));

  const [surveys] = await db.query('SELECT * FROM surveys WHERE project_id = ? LIMIT 1', [projectId]);
  if (!surveys.length) return approvedItems;
  const survey = surveys[0];
  const lines = [
    { key: 'dc', productId: survey.dc_cable_product_id, length: survey.dc_cable_length },
    { key: 'ac', productId: survey.ac_cable_product_id, length: survey.ac_cable_length },
  ].filter((line) => line.productId && Number(line.length) > 0 && !bomProductIds.has(Number(line.productId)));
  if (!lines.length) return approvedItems;
  const ids = [...new Set(lines.map((line) => Number(line.productId)))];
  const [products] = await db.query(
    `SELECT * FROM products WHERE id IN (${ids.map(() => '?').join(',')}) AND status = 'active'`, ids
  );
  const productMap = new Map(products.map((product) => [Number(product.id), product]));
  const cableItems = lines.filter((line) => productMap.has(Number(line.productId))).map((line) => {
    const product = productMap.get(Number(line.productId));
    const qtyValue = Number(line.length);
    const unitPrice = Number(product.sale_price);
    return {
      product_id: Number(line.productId),
      item_type: `electrical_${line.key}_cable`,
      product_code: product.code,
      product_name: product.name,
      spec: `${product.code} ${product.name}`,
      unit: product.unit,
      qty: qtyValue,
      unit_price: unitPrice,
      amount: Math.round(qtyValue * unitPrice * 100) / 100,
      electrical: true,
    };
  });
  return approvedItems.concat(cableItems);
}

async function getStructuralQuote(db, projectId, user) {
  const project = await getProject(db, projectId, user);
  const [rows] = await db.query('SELECT * FROM structural_quotes WHERE project_id = ? LIMIT 1', [projectId]);
  if (!rows.length) return { project_id: Number(projectId), status: 'draft', version: 0, total_amount: 0, items: [] };
  const [items] = await db.query(
    'SELECT * FROM structural_quote_items WHERE structural_quote_id = ? ORDER BY sort, id', [rows[0].id]
  );
  return { ...rows[0], items };
}

/** 保存结构报价（整体覆盖明细）；已审批后修改会回到草稿，需重新提交审批。 */
async function saveStructuralQuote(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStructuralEditor(project, user);
  assertStatus(project, STRUCTURAL_EDIT_STATUS);
  const items = Array.isArray(payload.items) ? payload.items : [];
  const normalized = items.map(normalizeStructuralItem);
  const total = Math.round(normalized.reduce((sum, item) => sum + item.amount, 0) * 100) / 100;
  const remark = str(payload.remark, { max: 500 });

  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM structural_quotes WHERE project_id = ? FOR UPDATE', [projectId]);
    let quoteId;
    if (rows.length) {
      quoteId = rows[0].id;
      await conn.query(
        `UPDATE structural_quotes SET status = 'draft', version = version + 1, total_amount = ?, remark = ?,
           merged_quote_id = NULL, submitted_by = NULL, submitted_by_name = NULL, submitted_at = NULL,
           reviewed_by = NULL, reviewed_by_name = NULL, reviewed_at = NULL, review_remark = NULL, updated_by = ?
         WHERE id = ?`,
        [total, remark, user.id, quoteId]
      );
      await conn.query('DELETE FROM structural_quote_items WHERE structural_quote_id = ?', [quoteId]);
    } else {
      const [inserted] = await conn.query(
        `INSERT INTO structural_quotes (project_id, status, version, total_amount, remark, created_by, updated_by)
         VALUES (?, 'draft', 1, ?, ?, ?, ?)`,
        [projectId, total, remark, user.id, user.id]
      );
      quoteId = inserted.insertId;
    }
    for (const item of normalized) {
      await conn.query(
        `INSERT INTO structural_quote_items
           (structural_quote_id, item_type, name, spec, unit, qty, unit_price, amount, product_id, remark, sort)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        [quoteId, item.item_type, item.name, item.spec, item.unit, item.qty, item.unit_price,
          item.amount, item.product_id, item.remark, item.sort]
      );
    }
    await record(conn, {
      module: 'project', entity: 'structural_quote', entityId: quoteId, action: 'save',
      actor: { id: user.id, name: user.name },
      after: { project_id: Number(projectId), total_amount: total, item_count: normalized.length, status: 'draft' },
    });
    const [savedRows] = await conn.query('SELECT * FROM structural_quotes WHERE id = ? LIMIT 1', [quoteId]);
    const [savedItems] = await conn.query(
      'SELECT * FROM structural_quote_items WHERE structural_quote_id = ? ORDER BY sort, id', [quoteId]
    );
    return { ...savedRows[0], items: savedItems };
  });
}

/** 提交结构报价给店长审批。 */
async function submitStructuralQuote(db, projectId, user) {
  const project = await getProject(db, projectId, user);
  assertStructuralEditor(project, user);
  assertStatus(project, STRUCTURAL_EDIT_STATUS);
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM structural_quotes WHERE project_id = ? FOR UPDATE', [projectId]);
    if (!rows.length) badRequest('structural_quote_required');
    if (!['draft', 'rejected'].includes(rows[0].status)) fail('structural_quote_not_submittable', 409);
    const [[{ total }]] = await conn.query(
      'SELECT COUNT(*) AS total FROM structural_quote_items WHERE structural_quote_id = ?', [rows[0].id]
    );
    if (!Number(total)) badRequest('structural_quote_items_required');
    await conn.query(
      `UPDATE structural_quotes SET status = 'pending', submitted_by = ?, submitted_by_name = ?,
         submitted_at = NOW(), reviewed_by = NULL, reviewed_by_name = NULL, reviewed_at = NULL, review_remark = NULL
       WHERE id = ?`,
      [user.id, user.name, rows[0].id]
    );
    await record(conn, {
      module: 'project', entity: 'structural_quote', entityId: rows[0].id, action: 'submit',
      actor: { id: user.id, name: user.name }, after: { status: 'pending' },
    });
    return { id: Number(rows[0].id), status: 'pending' };
  });
}

/** 店长审批结构报价；通过后自动生成含结构明细的新版方案报价（待店长终审）。 */
async function reviewStructuralQuote(db, projectId, approve, payload, user) {
  if (!['admin', 'store_manager'].includes(user.role)) fail('approval_forbidden', 403);
  const project = await getProject(db, projectId, user);
  const remark = str(payload.remark, { max: 500 });
  if (approve) assertStatus(project, [STATUS.SURVEYED, STATUS.QUOTED]);

  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM structural_quotes WHERE project_id = ? FOR UPDATE', [projectId]);
    if (!rows.length) notFound('structural_quote_not_found');
    const quote = rows[0];
    if (quote.status !== 'pending') fail('structural_quote_not_pending', 409);

    if (!approve) {
      await conn.query(
        `UPDATE structural_quotes SET status = 'rejected', reviewed_by = ?, reviewed_by_name = ?,
           reviewed_at = NOW(), review_remark = ? WHERE id = ?`,
        [user.id, user.name, remark || null, quote.id]
      );
      await record(conn, {
        module: 'project', entity: 'structural_quote', entityId: quote.id, action: 'reject',
        actor: { id: user.id, name: user.name }, before: { status: 'pending' },
        after: { status: 'rejected', remark: remark || null },
      });
      return { id: Number(quote.id), status: 'rejected' };
    }

    const [items] = await conn.query(
      'SELECT * FROM structural_quote_items WHERE structural_quote_id = ? ORDER BY sort, id', [quote.id]
    );
    if (!items.length) badRequest('structural_quote_items_required');
    const [latestRows] = await conn.query(
      'SELECT * FROM quotes WHERE project_id = ? ORDER BY version DESC, id DESC LIMIT 1', [projectId]
    );
    const latest = latestRows[0] || null;
    let baseItems = [];
    if (latest) {
      if (Array.isArray(latest.items)) {
        baseItems = latest.items;
      } else {
        try { baseItems = JSON.parse(latest.items || '[]'); } catch { baseItems = []; }
      }
    }
    const structuralItems = items.map((item) => ({
      product_id: null,
      item_type: `structural_${item.item_type}`,
      product_code: '',
      product_name: item.name,
      spec: item.spec || item.name,
      unit: item.unit || '',
      qty: Number(item.qty),
      unit_price: Number(item.unit_price),
      amount: Number(item.amount),
      structural: true,
      structural_quote_id: Number(quote.id),
    }));
    const electricalItems = await electricalQuoteItems(conn, projectId);
    const merged = baseItems
      .filter((item) => !item.structural && !item.electrical)
      .concat(structuralItems, electricalItems);
    const total = Math.round(merged.reduce((sum, item) => sum + Number(item.amount || 0), 0) * 100) / 100;
    const discount = latest ? Number(latest.discount_amount || 0) : 0;
    const finalAmount = Math.max(0, Math.round((total - discount) * 100) / 100);
    const [[{ version }]] = await conn.query(
      'SELECT COALESCE(MAX(version), 0) AS version FROM quotes WHERE project_id = ?', [projectId]
    );
    const quoteNo = await nextCode(conn, 'quote', 'QT', { period: monthPeriod(), separator: '-', width: 4 });
    await conn.query("UPDATE quotes SET status = 'rejected' WHERE project_id = ? AND status = 'pending'", [projectId]);
    const [inserted] = await conn.query(
      `INSERT INTO quotes (project_id, quote_no, version, items, total_amount, discount_amount, final_amount,
         status, remark, payment_terms, created_by)
       VALUES (?,?,?,?,?,?,?,'pending',?,?,?)`,
      [projectId, quoteNo, Number(version) + 1, JSON.stringify(merged), total, discount, finalAmount,
        remark || '含结构工程报价', latest ? latest.payment_terms : null, user.id]
    );
    await conn.query('UPDATE projects SET status = ? WHERE id = ?', [STATUS.QUOTED, projectId]);
    await conn.query(
      `UPDATE structural_quotes SET status = 'approved', reviewed_by = ?, reviewed_by_name = ?,
         reviewed_at = NOW(), review_remark = ?, merged_quote_id = ? WHERE id = ?`,
      [user.id, user.name, remark || null, inserted.insertId, quote.id]
    );
    await record(conn, {
      module: 'project', entity: 'structural_quote', entityId: quote.id, action: 'approve',
      actor: { id: user.id, name: user.name }, before: { status: 'pending' },
      after: { status: 'approved', merged_quote_id: inserted.insertId, quote_no: quoteNo, final_amount: finalAmount },
    });
    return {
      id: Number(quote.id), status: 'approved',
      merged_quote_id: Number(inserted.insertId), quote_no: quoteNo,
      version: Number(version) + 1, final_amount: finalAmount,
    };
  });
}

// ---------------------------------------------------------------------------
// 电气工程报价（完整 BOM + 人天）
// ---------------------------------------------------------------------------
function assertElectricalEditor(project, user) {
  if (user.role === 'admin') return;
  // 销售代录：同店店长/店员可代为录入与提交电气辅材报价（审批仍仅店长）
  if (['store_manager', 'store_clerk'].includes(user.role)) return;
  const assigned = (project.engineers || []).some(
    (item) => Number(item.user_id) === Number(user.id) && item.role_type === 'electrical'
  );
  if (user.role !== 'electrical_engineer' || !assigned) fail('electrical_quote_edit_forbidden', 403);
}

async function getElectricalQuote(db, projectId, user) {
  await getProject(db, projectId, user);
  const [rows] = await db.query('SELECT * FROM electrical_quotes WHERE project_id = ? LIMIT 1', [projectId]);
  if (!rows.length) return { project_id: Number(projectId), status: 'draft', version: 0, total_amount: 0, items: [] };
  const [items] = await db.query(
    'SELECT * FROM electrical_quote_items WHERE electrical_quote_id = ? ORDER BY sort, id', [rows[0].id]
  );
  return { ...rows[0], items };
}

async function saveElectricalQuote(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertElectricalEditor(project, user);
  assertStatus(project, STRUCTURAL_EDIT_STATUS);
  await stages.assertStageOpen(db, projectId, 'quote_contract');
  const items = Array.isArray(payload.items) ? payload.items : [];
  const normalized = items.map(normalizeStructuralItem);
  const total = Math.round(normalized.reduce((sum, item) => sum + item.amount, 0) * 100) / 100;
  const remark = str(payload.remark, { max: 500 });
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM electrical_quotes WHERE project_id = ? FOR UPDATE', [projectId]);
    let quoteId;
    if (rows.length) {
      quoteId = rows[0].id;
      await conn.query(
        `UPDATE electrical_quotes SET status = 'draft', version = version + 1, total_amount = ?, remark = ?,
           merged_quote_id = NULL, submitted_by = NULL, submitted_by_name = NULL, submitted_at = NULL,
           reviewed_by = NULL, reviewed_by_name = NULL, reviewed_at = NULL, review_remark = NULL, updated_by = ?
         WHERE id = ?`, [total, remark, user.id, quoteId]
      );
      await conn.query('DELETE FROM electrical_quote_items WHERE electrical_quote_id = ?', [quoteId]);
    } else {
      const [inserted] = await conn.query(
        `INSERT INTO electrical_quotes (project_id, status, version, total_amount, remark, created_by, updated_by)
         VALUES (?, 'draft', 1, ?, ?, ?, ?)`, [projectId, total, remark, user.id, user.id]
      );
      quoteId = inserted.insertId;
    }
    for (const item of normalized) {
      await conn.query(
        `INSERT INTO electrical_quote_items
           (electrical_quote_id, item_type, name, spec, unit, qty, unit_price, amount, product_id, remark, sort)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        [quoteId, item.item_type, item.name, item.spec, item.unit, item.qty, item.unit_price,
          item.amount, item.product_id, item.remark, item.sort]
      );
    }
    await record(conn, {
      module: 'project', entity: 'electrical_quote', entityId: quoteId, action: 'save',
      actor: { id: user.id, name: user.name },
      after: { project_id: Number(projectId), total_amount: total, item_count: normalized.length, status: 'draft' },
    });
    return getElectricalQuote(conn, projectId, user);
  });
}

async function submitElectricalQuote(db, projectId, user) {
  const project = await getProject(db, projectId, user);
  assertElectricalEditor(project, user);
  assertStatus(project, STRUCTURAL_EDIT_STATUS);
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM electrical_quotes WHERE project_id = ? FOR UPDATE', [projectId]);
    if (!rows.length) badRequest('electrical_quote_required');
    if (!['draft', 'rejected'].includes(rows[0].status)) fail('electrical_quote_not_submittable', 409);
    const [[{ total }]] = await conn.query(
      'SELECT COUNT(*) AS total FROM electrical_quote_items WHERE electrical_quote_id = ?', [rows[0].id]
    );
    if (!Number(total)) badRequest('electrical_quote_items_required');
    await conn.query(
      `UPDATE electrical_quotes SET status = 'pending', submitted_by = ?, submitted_by_name = ?,
         submitted_at = NOW(), reviewed_by = NULL, reviewed_by_name = NULL, reviewed_at = NULL, review_remark = NULL
       WHERE id = ?`, [user.id, user.name, rows[0].id]
    );
    await record(conn, {
      module: 'project', entity: 'electrical_quote', entityId: rows[0].id, action: 'submit',
      actor: { id: user.id, name: user.name }, after: { status: 'pending' },
    });
    return { id: Number(rows[0].id), status: 'pending' };
  });
}

async function reviewElectricalQuote(db, projectId, approve, payload, user) {
  const project = await getProject(db, projectId, user);
  const remark = str(payload.remark, { max: 500 });
  if (approve) assertStatus(project, [STATUS.SURVEYED, STATUS.QUOTED]);
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM electrical_quotes WHERE project_id = ? FOR UPDATE', [projectId]);
    if (!rows.length) notFound('electrical_quote_not_found');
    const quote = rows[0];
    if (quote.status !== 'pending') fail('electrical_quote_not_pending', 409);
    if (!approve) {
      await conn.query(
        `UPDATE electrical_quotes SET status = 'rejected', reviewed_by = ?, reviewed_by_name = ?,
           reviewed_at = NOW(), review_remark = ? WHERE id = ?`,
        [user.id, user.name, remark || null, quote.id]
      );
      await record(conn, {
        module: 'project', entity: 'electrical_quote', entityId: quote.id, action: 'reject',
        actor: { id: user.id, name: user.name }, before: { status: 'pending' },
        after: { status: 'rejected', remark: remark || null },
      });
      return { id: Number(quote.id), status: 'rejected' };
    }

    const [latestRows] = await conn.query(
      'SELECT * FROM quotes WHERE project_id = ? ORDER BY version DESC, id DESC LIMIT 1', [projectId]
    );
    const latest = latestRows[0] || null;
    let baseItems = [];
    if (latest) {
      if (Array.isArray(latest.items)) baseItems = latest.items;
      else {
        try { baseItems = JSON.parse(latest.items || '[]'); } catch { baseItems = []; }
      }
    }
    await conn.query(
      `UPDATE electrical_quotes SET status = 'approved', reviewed_by = ?, reviewed_by_name = ?,
         reviewed_at = NOW(), review_remark = ? WHERE id = ?`,
      [user.id, user.name, remark || null, quote.id]
    );
    const structuralItems = await approvedStructuralQuoteItems(conn, projectId);
    const electricalItems = await electricalQuoteItems(conn, projectId);
    const merged = baseItems.filter((item) => !item.structural && !item.electrical)
      .concat(structuralItems, electricalItems);
    const total = Math.round(merged.reduce((sum, item) => sum + Number(item.amount || 0), 0) * 100) / 100;
    const discount = latest ? Number(latest.discount_amount || 0) : 0;
    const finalAmount = Math.max(0, Math.round((total - discount) * 100) / 100);
    const [[{ version }]] = await conn.query(
      'SELECT COALESCE(MAX(version), 0) AS version FROM quotes WHERE project_id = ?', [projectId]
    );
    const quoteNo = await nextCode(conn, 'quote', 'QT', { period: monthPeriod(), separator: '-', width: 4 });
    await conn.query("UPDATE quotes SET status = 'rejected' WHERE project_id = ? AND status = 'pending'", [projectId]);
    const [inserted] = await conn.query(
      `INSERT INTO quotes (project_id, quote_no, version, items, total_amount, discount_amount, final_amount,
         status, remark, payment_terms, created_by)
       VALUES (?,?,?,?,?,?,?,'pending',?,?,?)`,
      [projectId, quoteNo, Number(version) + 1, JSON.stringify(merged), total, discount, finalAmount,
        remark || '含电气工程报价', latest ? latest.payment_terms : null, user.id]
    );
    await conn.query('UPDATE projects SET status = ? WHERE id = ?', [STATUS.QUOTED, projectId]);
    await conn.query('UPDATE electrical_quotes SET merged_quote_id = ? WHERE id = ?', [inserted.insertId, quote.id]);
    await record(conn, {
      module: 'project', entity: 'electrical_quote', entityId: quote.id, action: 'approve',
      actor: { id: user.id, name: user.name }, before: { status: 'pending' },
      after: { status: 'approved', merged_quote_id: inserted.insertId, quote_no: quoteNo, final_amount: finalAmount },
    });
    return {
      id: Number(quote.id), status: 'approved', merged_quote_id: Number(inserted.insertId),
      quote_no: quoteNo, version: Number(version) + 1, final_amount: finalAmount,
    };
  });
}

// ---------------------------------------------------------------------------
// 合同 + 收款计划
// ---------------------------------------------------------------------------
async function createContractPaymentPlans(conn, projectId, contractId, amount, depositRatio) {
  const ratios = [
    { name: '定金', ratio: depositRatio },
    { name: '进度款', ratio: Math.round((100 - depositRatio) * 0.7 * 100) / 100 },
    { name: '尾款', ratio: Math.round((100 - depositRatio) * 0.3 * 100) / 100 },
  ];
  const planRows = [];
  for (let index = 0; index < ratios.length; index += 1) {
    const planAmount = Math.round(amount * ratios[index].ratio) / 100;
    const [plan] = await conn.query(
      `INSERT INTO payment_plans (project_id, contract_id, seq, name, ratio, amount, due_date, status)
       VALUES (?,?,?,?,?,?,DATE_ADD(CURDATE(), INTERVAL ? DAY),'pending')`,
      [projectId, contractId, index + 1, ratios[index].name, ratios[index].ratio, planAmount, (index + 1) * 15]
    );
    planRows.push({ id: plan.insertId, name: ratios[index].name, ratio: ratios[index].ratio, amount: planAmount });
  }
  return planRows;
}

/** 创建合同草稿；客户签字与公司盖章完成后才生效并生成收款计划。 */
async function signContract(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.QUOTED]);
  await stages.assertStageOpen(db, projectId, 'quote_contract');
  const [approved] = await db.query(
    "SELECT * FROM quotes WHERE project_id = ? AND status = 'approved' ORDER BY id DESC LIMIT 1", [projectId]
  );
  const amount = money(payload.amount, approved.length ? Number(approved[0].final_amount) : 0);
  if (amount <= 0) badRequest('contract_amount_required');
  const depositRatio = money(payload.deposit_ratio, 30);
  if (depositRatio <= 0 || depositRatio >= 100) badRequest('invalid_deposit_ratio');
  const changeClause = str(payload.change_clause, { required: true, max: 2000, field: 'change_clause' });
  const [solutions] = await db.query(
    'SELECT status FROM project_solution_confirmations WHERE project_id = ? ORDER BY id DESC LIMIT 1', [projectId]
  );
  if (solutions.length && solutions[0].status !== 'confirmed') fail('solution_confirmation_required', 409);
  // 对外承诺工期前，必须由施工组长确认班组排期可用
  const [preparations] = await db.query(
    'SELECT schedule_confirmed_at FROM project_construction_preparations WHERE project_id = ? LIMIT 1', [projectId]
  );
  if (!preparations.length || !preparations[0].schedule_confirmed_at) {
    fail('construction_schedule_confirmation_required', 409);
  }

  return withTransaction(db, async (conn) => {
    const [existing] = await conn.query('SELECT id FROM contracts WHERE project_id = ? LIMIT 1', [projectId]);
    if (existing.length) fail('contract_exists', 409);
    const contractNo = await nextCode(conn, 'contract', 'CT', { period: monthPeriod(), separator: '-', width: 4 });
    const [inserted] = await conn.query(
      `INSERT INTO contracts (project_id, contract_no, amount, deposit_ratio, file_id, status, change_clause, created_by)
       VALUES (?,?,?,?,?,'pending_customer',?,?)`,
      [projectId, contractNo, amount, depositRatio, payload.file_id || null, changeClause, user.id]
    );
    await record(conn, {
      module: 'project', entity: 'contract', entityId: inserted.insertId, action: 'create_draft',
      actor: { id: user.id, name: user.name },
      after: {
        contract_no: contractNo, amount, deposit_ratio: depositRatio,
        status: 'pending_customer', change_clause: changeClause,
      },
    });
    return {
      id: inserted.insertId, contract_no: contractNo, amount,
      status: 'pending_customer', project_status: STATUS.QUOTED,
    };
  });
}

async function confirmContract(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.QUOTED]);
  const signatureFileId = Number(payload.customer_signature_file_id);
  if (!signatureFileId) badRequest('customer_signature_required');
  const customerName = str(payload.customer_name, { max: 120 }) || project.customer_name;
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM contracts WHERE project_id = ? FOR UPDATE', [projectId]);
    if (!rows.length) badRequest('contract_required');
    if (rows[0].status !== 'pending_customer') fail('contract_not_pending_customer', 409);
    await conn.query(
      `UPDATE contracts SET status = 'pending_stamp', customer_confirmed_by = ?, customer_confirmed_by_name = ?,
         customer_confirmed_at = NOW(), customer_signature_file_id = ? WHERE id = ?`,
      [user.id, user.name, signatureFileId, rows[0].id]
    );
    await record(conn, {
      module: 'project', entity: 'contract', entityId: rows[0].id, action: 'customer_sign',
      actor: { id: user.id, name: user.name }, before: rows[0],
      after: { status: 'pending_stamp', customer_name: customerName, customer_signature_file_id: signatureFileId },
    });
    return { id: Number(rows[0].id), status: 'pending_stamp', customer_name: customerName };
  });
}

async function stampContract(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.QUOTED]);
  const stampFileId = Number(payload.company_stamp_file_id);
  if (!stampFileId) badRequest('company_stamp_required');
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM contracts WHERE project_id = ? FOR UPDATE', [projectId]);
    if (!rows.length) badRequest('contract_required');
    const contract = rows[0];
    if (contract.status !== 'pending_stamp') fail('contract_not_pending_stamp', 409);
    if (!contract.customer_signature_file_id) badRequest('customer_signature_required');
    const signedAt = str(payload.signed_at, { max: 20 }) || today();
    await conn.query(
      `UPDATE contracts SET status = 'signed', signed_at = ?, company_stamped_by = ?, company_stamped_by_name = ?,
         company_stamped_at = NOW(), company_stamp_file_id = ? WHERE id = ?`,
      [signedAt, user.id, user.name, stampFileId, contract.id]
    );
    const plans = await createContractPaymentPlans(
      conn, projectId, contract.id, Number(contract.amount), Number(contract.deposit_ratio)
    );
    await conn.query(
      'UPDATE projects SET contract_amount = ?, status = ? WHERE id = ?',
      [contract.amount, STATUS.CONTRACTED, projectId]
    );
    await record(conn, {
      module: 'project', entity: 'contract', entityId: contract.id, action: 'company_stamp',
      actor: { id: user.id, name: user.name }, before: contract,
      after: { status: 'signed', signed_at: signedAt, company_stamp_file_id: stampFileId },
    });
    return {
      id: Number(contract.id), contract_no: contract.contract_no, amount: Number(contract.amount),
      status: 'signed', plans, project_status: STATUS.CONTRACTED,
    };
  });
}

// ---------------------------------------------------------------------------
// 施工
// ---------------------------------------------------------------------------
async function resolveConstructionCaptain(db, payload, project) {
  let captainId = Number(payload.captain_user_id || project.captain_user_id) || null;
  let captainName = null;
  const crewId = Number(payload.crew_id || project.crew_id) || null;
  if (crewId && Number(payload.crew_id || 0) !== Number(project.crew_id || 0)) {
    const [crews] = await db.query('SELECT * FROM crews WHERE id = ? LIMIT 1', [crewId]);
    if (!crews.length) badRequest('crew_not_found');
    if (!payload.captain_user_id) captainId = crews[0].captain_user_id;
    captainName = crews[0].leader_name;
  }
  if (!captainId) badRequest('captain_required');
  const [users] = await db.query(
    "SELECT * FROM users WHERE id = ? AND role = 'construction_captain' AND status = 'active' LIMIT 1",
    [captainId]
  );
  if (!users.length) badRequest('captain_not_found');
  captainName = users[0].name;
  return { captainId, captainName, crewId };
}

// ---------------------------------------------------------------------------
// 收款节点确认（预付款、二期款、全款）
// ---------------------------------------------------------------------------
/** 读取项目三期收款计划及到账状态，供领料/出库/开工门禁复用。 */
async function getPaymentGate(db, projectId) {
  const [plans] = await db.query('SELECT * FROM payment_plans WHERE project_id = ? ORDER BY seq', [projectId]);
  const pick = (seq, name) => plans.find((plan) => Number(plan.seq) === seq || plan.name === name) || null;
  const paid = (plan) => Boolean(plan)
    && (plan.status === 'paid' || Number(plan.received_amount || 0) + 0.001 >= Number(plan.amount || 0));
  const deposit = pick(1, '定金');
  const progress = pick(2, '进度款');
  const final = pick(3, '尾款');
  return {
    plans, deposit, progress, final,
    deposit_paid: paid(deposit), progress_paid: paid(progress), final_paid: paid(final),
    all_paid: plans.length > 0 && plans.every((plan) => paid(plan)),
  };
}

/** 管理人员确认某期款已到账：以财务应收实收金额为准，也可在确认时录入实收金额。 */
async function confirmPaymentPlan(db, projectId, planId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [
    STATUS.CONTRACTED, STATUS.MATERIAL_ISSUED, STATUS.CONSTRUCTING,
    STATUS.CONSTRUCTED, STATUS.ACCEPTED, STATUS.GRID_CONNECTED,
  ]);
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      'SELECT * FROM payment_plans WHERE id = ? AND project_id = ? FOR UPDATE', [planId, projectId]
    );
    if (!rows.length) notFound('payment_plan_not_found');
    const plan = rows[0];
    const [receivables] = await conn.query(
      "SELECT * FROM receivables WHERE source_type = 'payment_plan' AND source_id = ? LIMIT 1", [plan.id]
    );
    const receivableReceived = receivables.length ? Number(receivables[0].received_amount || 0) : 0;
    const received = Math.max(
      Number(plan.received_amount || 0), receivableReceived, money(payload.received_amount, 0)
    );
    if (received + 0.001 < Number(plan.amount)) {
      fail('payment_not_received', 409, {
        payment_plan_id: Number(plan.id), amount: Number(plan.amount), received_amount: received,
      });
    }
    await conn.query(
      `UPDATE payment_plans SET received_amount = ?, status = 'paid', paid_at = COALESCE(paid_at, NOW()),
         confirmed_by = ?, confirmed_by_name = ?, confirmed_at = NOW() WHERE id = ?`,
      [received, user.id, user.name, plan.id]
    );
    if (receivables.length && receivables[0].status !== 'paid') {
      await conn.query(
        "UPDATE receivables SET received_amount = ?, status = 'paid' WHERE id = ?",
        [received, receivables[0].id]
      );
    }
    await record(conn, {
      module: 'project', entity: 'payment_plan', entityId: plan.id, action: 'confirm_paid',
      actor: { id: user.id, name: user.name }, before: plan,
      after: { name: plan.name, amount: Number(plan.amount), received_amount: received, status: 'paid' },
    });
    return { id: Number(plan.id), name: plan.name, status: 'paid', received_amount: received };
  });
}

/** 指派队长：供工程师交底和队长确认；此操作不改变项目主状态。 */
async function assignConstruction(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.SURVEYED, STATUS.QUOTED, STATUS.CONTRACTED, STATUS.MATERIAL_ISSUED]);
  const { captainId, captainName, crewId } = await resolveConstructionCaptain(db, payload, project);
  return withTransaction(db, async (conn) => {
    const [existing] = await conn.query('SELECT * FROM constructions WHERE project_id = ? FOR UPDATE', [projectId]);
    if (existing.length && existing[0].status !== 'pending') fail('construction_already_started', 409);
    if (existing.length) {
      await conn.query(
        'UPDATE constructions SET captain_user_id = ?, captain_name = ?, crew_id = ? WHERE project_id = ?',
        [captainId, captainName, crewId, projectId]
      );
    } else {
      await conn.query(
        `INSERT INTO constructions (project_id, captain_user_id, captain_name, crew_id, progress, status)
         VALUES (?,?,?,?,0,'pending')`, [projectId, captainId, captainName, crewId]
      );
    }
    await conn.query(
      'UPDATE projects SET captain_user_id = ?, captain_name = ?, crew_id = ? WHERE id = ?',
      [captainId, captainName, crewId, projectId]
    );
    const [preparations] = await conn.query(
      'SELECT * FROM project_construction_preparations WHERE project_id = ? LIMIT 1', [projectId]
    );
    if (preparations.length) {
      const preparationStatus = preparationComplete(project, preparations[0]) ? 'ready' : 'draft';
      const captainChanged = Number(project.captain_user_id) !== Number(captainId);
      await conn.query(
        `UPDATE project_construction_preparations SET captain_confirmed_by = NULL,
           captain_confirmed_by_name = NULL, captain_confirmed_at = NULL, status = ? WHERE project_id = ?`,
        [preparationStatus, projectId]
      );
      if (captainChanged) {
        // 换队长后原排期承诺失效，需新队长重新确认工期
        await conn.query(
          `UPDATE project_construction_preparations SET schedule_confirmed_by = NULL,
             schedule_confirmed_by_name = NULL, schedule_confirmed_at = NULL WHERE project_id = ?`,
          [projectId]
        );
      }
    }
    await record(conn, {
      module: 'project', entity: 'construction', entityId: projectId, action: 'assign',
      actor: { id: user.id, name: user.name },
      after: { captain_user_id: captainId, captain_name: captainName, crew_id: crewId, status: 'pending' },
    });
    return { captain_user_id: captainId, captain_name: captainName, status: 'pending' };
  });
}

/** 施工组长确认班组排期：结构工程师建议工期经队长确认后才可对外承诺。 */
async function confirmConstructionSchedule(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.SURVEYED, STATUS.QUOTED, STATUS.CONTRACTED, STATUS.MATERIAL_ISSUED]);
  if (user.role !== 'construction_captain'
    || Number(project.captain_user_id) !== Number(user.id)) fail('captain_forbidden', 403);
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      'SELECT * FROM project_construction_preparations WHERE project_id = ? FOR UPDATE', [projectId]
    );
    const current = rows[0] || null;
    const committedDays = Number(payload.committed_days || current?.estimated_days || 0);
    if (!Number.isInteger(committedDays) || committedDays <= 0) badRequest('invalid_committed_days');
    if (!current || !Number(current.estimated_days)) {
      fail('construction_estimated_days_required', 409);
    }
    if (current) {
      await conn.query(
        `UPDATE project_construction_preparations SET committed_days = ?, schedule_confirmed_by = ?,
           schedule_confirmed_by_name = ?, schedule_confirmed_at = NOW() WHERE id = ?`,
        [committedDays, user.id, user.name, current.id]
      );
    }
    await record(conn, {
      module: 'project', entity: 'construction_preparation', entityId: projectId, action: 'captain_schedule_confirm',
      actor: { id: user.id, name: user.name },
      after: { committed_days: committedDays, estimated_days: Number(current.estimated_days) },
    });
    return { project_id: Number(projectId), committed_days: committedDays, schedule_confirmed: true };
  });
}

async function startConstruction(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.CONTRACTED, STATUS.MATERIAL_ISSUED]);
  await stages.assertStageOpen(db, projectId, 'construction');
  const [plans] = await db.query(
    "SELECT * FROM payment_plans WHERE project_id = ? AND (seq = 2 OR name = '进度款') ORDER BY seq LIMIT 1",
    [projectId]
  );
  if (!plans.length) fail('progress_payment_plan_required', 409);
  const progressPlan = plans[0];
  const progressPaid = progressPlan.status === 'paid'
    || Number(progressPlan.received_amount || 0) + 0.001 >= Number(progressPlan.amount || 0);
  if (!progressPaid) {
    fail('progress_payment_required', 409, {
      payment_plan_id: Number(progressPlan.id), amount: Number(progressPlan.amount),
      received_amount: Number(progressPlan.received_amount || 0),
    });
  }
  const [preparations] = await db.query(
    'SELECT * FROM project_construction_preparations WHERE project_id = ? LIMIT 1', [projectId]
  );
  if (!preparations.length || preparations[0].status !== 'confirmed'
    || Number(preparations[0].captain_confirmed_by) !== Number(project.captain_user_id)) {
    fail('construction_preparation_confirmation_required', 409);
  }
  // 安全交底已简化为节点提醒（线下完成即可），不再作为正式开工的系统硬门禁；交底记录功能保留
  const { captainId, captainName, crewId } = await resolveConstructionCaptain(db, {
    captain_user_id: project.captain_user_id, crew_id: project.crew_id,
  }, project);

  return withTransaction(db, async (conn) => {
    const [existing] = await conn.query('SELECT * FROM constructions WHERE project_id = ? FOR UPDATE', [projectId]);
    if (!existing.length) badRequest('construction_assignment_required');
    const startDate = str(payload.start_date, { max: 20 }) || today();
    await conn.query(
      `UPDATE constructions SET captain_user_id = ?, captain_name = ?, crew_id = ?, start_date = ?, status = 'in_progress'
       WHERE project_id = ?`,
      [captainId, captainName, crewId, startDate, projectId]
    );
    await conn.query(
      'UPDATE projects SET captain_user_id = ?, captain_name = ?, crew_id = ?, status = ? WHERE id = ?',
      [captainId, captainName, crewId, STATUS.CONSTRUCTING, projectId]
    );
    await record(conn, {
      module: 'project', entity: 'construction', entityId: projectId, action: 'start',
      actor: { id: user.id, name: user.name },
      after: {
        captain_user_id: captainId, captain_name: captainName, start_date: startDate,
        progress_payment_plan_id: Number(progressPlan.id), preparation_id: Number(preparations[0].id),
      },
    });
    return { captain_user_id: captainId, captain_name: captainName, project_status: STATUS.CONSTRUCTING };
  });
}

async function addConstructionLog(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.CONSTRUCTING]);
  if (isCaptain(user) && Number(project.captain_user_id) !== Number(user.id)) fail('captain_forbidden', 403);
  const content = str(payload.content, { required: true, max: 1000, field: 'content' });
  const progress = Math.min(100, Math.max(0, Number(payload.progress) || 0));

  return withTransaction(db, async (conn) => {
    const [inserted] = await conn.query(
      `INSERT INTO construction_logs (project_id, log_date, content, progress, photo_ids, created_by, created_by_name)
       VALUES (?,?,?,?,?,?,?)`,
      [projectId, str(payload.log_date, { max: 20 }) || today(), content, progress,
        JSON.stringify(Array.isArray(payload.photo_ids) ? payload.photo_ids : []), user.id, user.name]
    );
    await conn.query(
      "UPDATE constructions SET progress = GREATEST(progress, ?), status = 'in_progress' WHERE project_id = ?",
      [progress, projectId]
    );
    return { id: inserted.insertId, progress };
  });
}

async function completeConstruction(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.CONSTRUCTING]);
  if (isCaptain(user) && Number(project.captain_user_id) !== Number(user.id)) fail('captain_forbidden', 403);
  // 现场变更单的客户确认已简化为节点提醒：存在待确认变更时仍可报完工，由销售/队长线下跟进；变更单确认流程保留
  return withTransaction(db, async (conn) => {
    await conn.query(
      "UPDATE constructions SET status = 'completed', progress = 100, end_date = ? WHERE project_id = ?",
      [str(payload.end_date, { max: 20 }) || today(), projectId]
    );
    await conn.query('UPDATE projects SET status = ? WHERE id = ?', [STATUS.CONSTRUCTED, projectId]);
    await record(conn, {
      module: 'project', entity: 'construction', entityId: projectId, action: 'complete',
      actor: { id: user.id, name: user.name }, after: { status: 'completed' },
    });
    return { project_status: STATUS.CONSTRUCTED };
  });
}

/** 领料出库后由 inventory 域在同一个事务内调用。 */
async function markMaterialIssued(conn, projectId, actor = {}) {
  const [rows] = await conn.query('SELECT status FROM projects WHERE id = ? LIMIT 1', [projectId]);
  if (!rows.length) return null;
  if (rows[0].status !== STATUS.CONTRACTED) return null;
  await conn.query('UPDATE projects SET status = ? WHERE id = ?', [STATUS.MATERIAL_ISSUED, projectId]);
  await record(conn, {
    module: 'project', entity: 'project', entityId: projectId, action: 'material_issued',
    actor, before: { status: STATUS.CONTRACTED }, after: { status: STATUS.MATERIAL_ISSUED },
  });
  return { status: STATUS.MATERIAL_ISSUED };
}

// ---------------------------------------------------------------------------
// 施工准备、实验室装配与现场调试
// ---------------------------------------------------------------------------
function assertAssignedRole(project, user, roleType) {
  if (user.role === 'admin') return true;
  const expectedRole = roleType === 'structural' ? 'structural_engineer' : 'electrical_engineer';
  const assigned = (project.engineers || []).some(
    (item) => Number(item.user_id) === Number(user.id) && item.role_type === roleType
  );
  if (user.role !== expectedRole || !assigned) fail(`${roleType}_engineer_forbidden`, 403);
  return false;
}

function jsonArray(value, field) {
  if (value === undefined || value === null) return [];
  let parsed = value;
  if (typeof parsed === 'string') {
    try { parsed = JSON.parse(parsed); } catch { badRequest(`invalid_${field}`); }
  }
  if (!Array.isArray(parsed)) badRequest(`invalid_${field}`);
  return parsed;
}

function preparationComplete(project, preparation) {
  const roles = new Set((project.engineers || []).map((item) => item.role_type));
  return Number(preparation.estimated_days) > 0
    && jsonArray(preparation.milestones, 'milestones').length > 0
    && Boolean(preparation.method_statement)
    && (!roles.has('structural') || Boolean(preparation.structural_briefing))
    && (!roles.has('electrical') || Boolean(preparation.electrical_briefing));
}

async function saveConstructionPreparation(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.SURVEYED, STATUS.QUOTED, STATUS.CONTRACTED, STATUS.MATERIAL_ISSUED]);
  const canStructural = user.role === 'admin' || user.role === 'structural_engineer';
  const canElectrical = user.role === 'admin' || user.role === 'electrical_engineer';
  if (canStructural) assertAssignedRole(project, user, 'structural');
  if (canElectrical) assertAssignedRole(project, user, 'electrical');
  if (!canStructural && !canElectrical) fail('construction_preparation_forbidden', 403);

  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      'SELECT * FROM project_construction_preparations WHERE project_id = ? FOR UPDATE', [projectId]
    );
    const current = rows[0] || {};
    let estimatedDays = current.estimated_days;
    let milestones = jsonArray(current.milestones, 'milestones');
    let methodStatement = current.method_statement || null;
    let structuralBriefing = current.structural_briefing || null;
    let electricalBriefing = current.electrical_briefing || null;
    let structuralBriefedBy = current.structural_briefed_by || null;
    let structuralBriefedAt = current.structural_briefed_at || null;
    let electricalBriefedBy = current.electrical_briefed_by || null;
    let electricalBriefedAt = current.electrical_briefed_at || null;

    if (canStructural) {
      if (payload.estimated_days !== undefined) {
        estimatedDays = Number(payload.estimated_days);
        if (!Number.isInteger(estimatedDays) || estimatedDays <= 0 || estimatedDays > 3650) {
          badRequest('invalid_estimated_days');
        }
      }
      if (payload.milestones !== undefined) {
        milestones = jsonArray(payload.milestones, 'milestones').slice(0, 50).map((item) => ({
          name: str(item.name, { required: true, max: 160, field: 'milestone_name' }),
          planned_date: str(item.planned_date, { max: 20 }),
          remark: str(item.remark, { max: 500 }),
        }));
      }
      if (payload.method_statement !== undefined) {
        methodStatement = str(payload.method_statement, { max: 2000 });
      }
      if (payload.structural_briefing !== undefined) {
        structuralBriefing = str(payload.structural_briefing, { max: 2000 });
        structuralBriefedBy = structuralBriefing ? user.id : null;
        structuralBriefedAt = structuralBriefing ? new Date() : null;
      }
    }
    if (canElectrical && payload.electrical_briefing !== undefined) {
      electricalBriefing = str(payload.electrical_briefing, { max: 2000 });
      electricalBriefedBy = electricalBriefing ? user.id : null;
      electricalBriefedAt = electricalBriefing ? new Date() : null;
    }
    const candidate = {
      estimated_days: estimatedDays, milestones, method_statement: methodStatement,
      structural_briefing: structuralBriefing, electrical_briefing: electricalBriefing,
    };
    const status = preparationComplete(project, candidate) ? 'ready' : 'draft';
    // 建议工期变化时原排期承诺失效，需队长重新确认
    const estimateChanged = Number(estimatedDays || 0) !== Number(current.estimated_days || 0);
    if (rows.length) {
      await conn.query(
        `UPDATE project_construction_preparations SET estimated_days = ?, milestones = ?, method_statement = ?,
           structural_briefing = ?, structural_briefed_by = ?, structural_briefed_at = ?,
           electrical_briefing = ?, electrical_briefed_by = ?, electrical_briefed_at = ?,
           captain_confirmed_by = NULL, captain_confirmed_by_name = NULL, captain_confirmed_at = NULL, status = ?
           ${estimateChanged ? ', schedule_confirmed_by = NULL, schedule_confirmed_by_name = NULL, schedule_confirmed_at = NULL, committed_days = NULL' : ''}
         WHERE id = ?`,
        [estimatedDays, JSON.stringify(milestones), methodStatement,
          structuralBriefing, structuralBriefedBy, structuralBriefedAt,
          electricalBriefing, electricalBriefedBy, electricalBriefedAt, status, current.id]
      );
    } else {
      await conn.query(
        `INSERT INTO project_construction_preparations
           (project_id, estimated_days, milestones, method_statement,
            structural_briefing, structural_briefed_by, structural_briefed_at,
            electrical_briefing, electrical_briefed_by, electrical_briefed_at, status)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        [projectId, estimatedDays, JSON.stringify(milestones), methodStatement,
          structuralBriefing, structuralBriefedBy, structuralBriefedAt,
          electricalBriefing, electricalBriefedBy, electricalBriefedAt, status]
      );
    }
    await record(conn, {
      module: 'project', entity: 'construction_preparation', entityId: projectId, action: 'save',
      actor: { id: user.id, name: user.name }, after: { status },
    });
    return { project_id: Number(projectId), status };
  });
}

async function confirmConstructionPreparation(db, projectId, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.CONTRACTED, STATUS.MATERIAL_ISSUED]);
  if (user.role !== 'construction_captain'
    || Number(project.captain_user_id) !== Number(user.id)) fail('captain_forbidden', 403);
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      'SELECT * FROM project_construction_preparations WHERE project_id = ? FOR UPDATE', [projectId]
    );
    if (!rows.length || !preparationComplete(project, rows[0])) {
      fail('construction_preparation_incomplete', 409);
    }
    await conn.query(
      `UPDATE project_construction_preparations SET status = 'confirmed', captain_confirmed_by = ?,
         captain_confirmed_by_name = ?, captain_confirmed_at = NOW() WHERE id = ?`,
      [user.id, user.name, rows[0].id]
    );
    await record(conn, {
      module: 'project', entity: 'construction_preparation', entityId: rows[0].id, action: 'captain_confirm',
      actor: { id: user.id, name: user.name }, after: { status: 'confirmed' },
    });
    return { id: Number(rows[0].id), status: 'confirmed' };
  });
}

// ---------------------------------------------------------------------------
// 安全交底与现场变更单
// ---------------------------------------------------------------------------
function normalizeTextList(value, field, max) {
  return jsonArray(value, field).slice(0, 50)
    .map((item) => str(typeof item === 'string' ? item : item && item.name, { required: true, max, field }))
    .filter(Boolean);
}

async function saveSafetyBriefing(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.CONTRACTED, STATUS.MATERIAL_ISSUED]);
  if (user.role === 'construction_captain') {
    if (Number(project.captain_user_id) !== Number(user.id)) fail('captain_forbidden', 403);
  } else if (!['admin', 'store_manager'].includes(user.role)) {
    fail('safety_briefing_forbidden', 403);
  }
  const topics = normalizeTextList(payload.topics, 'safety_topic', 160);
  const attendees = normalizeTextList(payload.attendees, 'safety_attendee', 80);
  if (!topics.length) badRequest('safety_topics_required');
  if (!attendees.length) badRequest('safety_attendees_required');
  const briefingAt = str(payload.briefing_at, { required: true, max: 30, field: 'briefing_at' });
  if (Number.isNaN(Date.parse(briefingAt))) badRequest('invalid_briefing_time');
  const fileIds = jsonArray(payload.file_ids, 'safety_files').slice(0, 20);
  const remark = str(payload.remark, { max: 1000 });
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      'SELECT * FROM project_safety_briefings WHERE project_id = ? FOR UPDATE', [projectId]
    );
    if (rows.length) {
      // 内容变更需重新由队长确认
      await conn.query(
        `UPDATE project_safety_briefings SET topics = ?, attendees = ?, file_ids = ?, briefing_at = ?,
           briefed_by = ?, briefed_by_name = ?, remark = ?, status = 'draft',
           captain_confirmed_by = NULL, captain_confirmed_by_name = NULL, captain_confirmed_at = NULL
         WHERE id = ?`,
        [JSON.stringify(topics), JSON.stringify(attendees), JSON.stringify(fileIds), briefingAt,
          user.id, user.name, remark, rows[0].id]
      );
    } else {
      await conn.query(
        `INSERT INTO project_safety_briefings
           (project_id, topics, attendees, file_ids, briefing_at, briefed_by, briefed_by_name, remark)
         VALUES (?,?,?,?,?,?,?,?)`,
        [projectId, JSON.stringify(topics), JSON.stringify(attendees), JSON.stringify(fileIds),
          briefingAt, user.id, user.name, remark]
      );
    }
    await record(conn, {
      module: 'project', entity: 'safety_briefing', entityId: projectId, action: 'save',
      actor: { id: user.id, name: user.name }, after: { briefing_at: briefingAt, topics, attendees },
    });
    return { project_id: Number(projectId), status: 'draft', topics, attendees };
  });
}

async function confirmSafetyBriefing(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.CONTRACTED, STATUS.MATERIAL_ISSUED]);
  if (user.role !== 'construction_captain'
    || Number(project.captain_user_id) !== Number(user.id)) fail('captain_forbidden', 403);
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      'SELECT * FROM project_safety_briefings WHERE project_id = ? FOR UPDATE', [projectId]
    );
    if (!rows.length) badRequest('safety_briefing_required');
    await conn.query(
      `UPDATE project_safety_briefings SET status = 'confirmed', captain_confirmed_by = ?,
         captain_confirmed_by_name = ?, captain_confirmed_at = NOW(),
         remark = COALESCE(NULLIF(?, ''), remark) WHERE id = ?`,
      [user.id, user.name, str(payload.remark, { max: 1000 }) || '', rows[0].id]
    );
    await record(conn, {
      module: 'project', entity: 'safety_briefing', entityId: rows[0].id, action: 'captain_confirm',
      actor: { id: user.id, name: user.name }, after: { status: 'confirmed' },
    });
    return { id: Number(rows[0].id), status: 'confirmed' };
  });
}

async function createChangeOrder(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.CONSTRUCTING]);
  if (isEngineer(user)) {
    assertAssignedRole(project, user, user.role === 'structural_engineer' ? 'structural' : 'electrical');
  } else if (!['admin', 'store_manager'].includes(user.role)) {
    fail('change_order_forbidden', 403);
  }
  const scope = str(payload.scope, { required: true, max: 1000, field: 'change_scope' });
  const reason = str(payload.reason, { max: 500 });
  const priceDelta = money(payload.price_delta, 0);
  const daysDelta = Number(payload.days_delta || 0);
  if (!Number.isInteger(daysDelta) || daysDelta < -365 || daysDelta > 365) badRequest('invalid_days_delta');
  return withTransaction(db, async (conn) => {
    const changeNo = await nextCode(conn, 'change_order', 'CO', { period: dayPeriod(), separator: '-', width: 4 });
    const [inserted] = await conn.query(
      `INSERT INTO project_change_orders
         (change_no, project_id, scope, reason, price_delta, days_delta, status, created_by, created_by_name)
       VALUES (?,?,?,?,?,?,'pending_customer',?,?)`,
      [changeNo, projectId, scope, reason, priceDelta, daysDelta, user.id, user.name]
    );
    await record(conn, {
      module: 'project', entity: 'change_order', entityId: inserted.insertId, action: 'create',
      actor: { id: user.id, name: user.name },
      after: { change_no: changeNo, scope, price_delta: priceDelta, days_delta: daysDelta, status: 'pending_customer' },
    });
    return {
      id: Number(inserted.insertId), change_no: changeNo, status: 'pending_customer',
      price_delta: priceDelta, days_delta: daysDelta,
    };
  });
}

async function confirmChangeOrder(db, projectId, changeId, payload, user) {
  await getProject(db, projectId, user);
  const fileId = Number(payload.customer_confirm_file_id) || null;
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      'SELECT * FROM project_change_orders WHERE id = ? AND project_id = ? FOR UPDATE', [changeId, projectId]
    );
    if (!rows.length) notFound('change_order_not_found');
    const change = rows[0];
    if (change.status !== 'pending_customer') fail('change_order_not_pending', 409);
    const priceDelta = Number(change.price_delta || 0);
    await conn.query(
      `UPDATE project_change_orders SET status = 'confirmed', customer_confirm_file_id = ?,
         customer_confirmed_by = ?, customer_confirmed_by_name = ?, customer_confirmed_at = NOW() WHERE id = ?`,
      [fileId, user.id, user.name, change.id]
    );
    if (priceDelta) {
      // 变更确认后同步合同金额与尾款金额，保持收款计划与合同一致
      await conn.query('UPDATE contracts SET amount = amount + ? WHERE project_id = ?', [priceDelta, projectId]);
      await conn.query('UPDATE projects SET contract_amount = contract_amount + ? WHERE id = ?', [priceDelta, projectId]);
      const [plans] = await conn.query(
        "SELECT * FROM payment_plans WHERE project_id = ? AND (seq = 3 OR name = '尾款') AND status <> 'paid' LIMIT 1",
        [projectId]
      );
      if (plans.length) {
        await conn.query('UPDATE payment_plans SET amount = amount + ? WHERE id = ?', [priceDelta, plans[0].id]);
        await conn.query(
          "UPDATE receivables SET amount = amount + ? WHERE source_type = 'payment_plan' AND source_id = ? AND status <> 'paid'",
          [priceDelta, plans[0].id]
        );
      }
    }
    await record(conn, {
      module: 'project', entity: 'change_order', entityId: change.id, action: 'customer_confirm',
      actor: { id: user.id, name: user.name }, before: change,
      after: { status: 'confirmed', customer_confirm_file_id: fileId, price_delta: priceDelta },
    });
    return { id: Number(change.id), status: 'confirmed', price_delta: priceDelta };
  });
}

async function rejectChangeOrder(db, projectId, changeId, payload, user) {
  await getProject(db, projectId, user);
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      'SELECT * FROM project_change_orders WHERE id = ? AND project_id = ? FOR UPDATE', [changeId, projectId]
    );
    if (!rows.length) notFound('change_order_not_found');
    if (rows[0].status !== 'pending_customer') fail('change_order_not_pending', 409);
    await conn.query(
      "UPDATE project_change_orders SET status = 'rejected', reason = COALESCE(NULLIF(?, ''), reason) WHERE id = ?",
      [str(payload.reason, { max: 500 }) || '', changeId]
    );
    await record(conn, {
      module: 'project', entity: 'change_order', entityId: changeId, action: 'reject',
      actor: { id: user.id, name: user.name }, after: { status: 'rejected' },
    });
    return { id: Number(changeId), status: 'rejected' };
  });
}

async function saveAssemblyTask(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.CONTRACTED, STATUS.MATERIAL_ISSUED, STATUS.CONSTRUCTING, STATUS.CONSTRUCTED]);
  if (user.role === 'electrical_engineer') assertAssignedRole(project, user, 'electrical');
  let assignedTo = user.role === 'electrical_engineer' ? user.id : Number(payload.assigned_to) || null;
  let assignedName = user.role === 'electrical_engineer' ? user.name : null;
  if (assignedTo) {
    const [engineers] = await db.query(
      "SELECT * FROM users WHERE id = ? AND role = 'electrical_engineer' AND status = 'active' LIMIT 1",
      [assignedTo]
    );
    if (!engineers.length) badRequest('electrical_engineer_not_found');
    assignedName = engineers[0].name;
  }
  const boxProductId = Number(payload.box_product_id) || null;
  if (boxProductId) {
    const [products] = await db.query(
      "SELECT id FROM products WHERE id = ? AND category = 'distribution_box' AND status = 'active' LIMIT 1",
      [boxProductId]
    );
    if (!products.length) badRequest('invalid_distribution_box_product');
  }
  // 电气工程师自行填写装配对象：配电箱之外还可能有汇流箱、控制柜等
  const assemblyName = str(payload.assembly_name, { required: true, max: 120 });
  const assemblyType = str(payload.assembly_type, { max: 40 });
  const purpose = str(payload.purpose, { max: 200 });
  const materialSource = ['inventory', 'purchase'].includes(payload.material_source) ? payload.material_source : null;
  if (!materialSource) badRequest('assembly_material_source_required');
  const purchaseSupplier = materialSource === 'purchase'
    ? str(payload.purchase_supplier, { required: true, max: 120, field: 'purchase_supplier' }) : null;
  const purchaseAmount = materialSource === 'purchase' ? money(payload.purchase_amount) : null;
  const issueId = materialSource === 'inventory' ? (Number(payload.issue_id) || null) : null;
  if (issueId) {
    const [issueRows] = await db.query(
      'SELECT id FROM material_issues WHERE id = ? AND project_id = ? LIMIT 1', [issueId, projectId]
    );
    if (!issueRows.length) badRequest('invalid_project_material_issue');
  }
  const status = ['pending', 'in_progress', 'completed', 'tested'].includes(payload.status)
    ? payload.status : 'pending';
  const components = jsonArray(payload.components, 'assembly_components');
  const testResults = jsonArray(payload.test_results, 'assembly_test_results').slice(0, 50).map((item) => ({
    name: str(typeof item === 'string' ? item : item && item.name, {
      required: true, max: 160, field: 'test_item_name',
    }),
    passed: Boolean(item && item.passed === true),
  }));
  // 出厂前通电测试：逐项合格才允许出库
  if (status === 'tested' && (!testResults.length || testResults.some((item) => !item.passed))) {
    badRequest('factory_test_not_passed');
  }
  const factoryTestPassed = status === 'tested';
  const remark = str(payload.remark, { max: 1000 });
  return withTransaction(db, async (conn) => {
    const assemblyId = Number(payload.id) || null;
    let current = null;
    if (assemblyId) {
      const [rows] = await conn.query(
        'SELECT * FROM project_assembly_tasks WHERE id = ? AND project_id = ? FOR UPDATE', [assemblyId, projectId]
      );
      if (!rows.length) notFound('assembly_not_found');
      current = rows[0];
    }
    if (current && current.status === 'completed' && !['completed', 'tested'].includes(status)) {
      fail('assembly_already_completed', 409);
    }
    const startedAt = ['in_progress', 'completed', 'tested'].includes(status) ? (current?.started_at || new Date()) : null;
    const completedAt = ['completed', 'tested'].includes(status) ? (current?.completed_at || new Date()) : null;
    let savedId = assemblyId;
    if (current) {
      await conn.query(
        `UPDATE project_assembly_tasks SET assembly_name = ?, assembly_type = ?, purpose = ?, material_source = ?,
           purchase_supplier = ?, purchase_amount = ?, issue_id = ?, box_product_id = ?, assigned_to = ?,
           assigned_name = ?, status = ?, components = ?, test_results = ?, factory_test_passed = ?,
           factory_tested_at = ?, factory_tested_by_name = ?, remark = ?, started_at = ?, completed_at = ?
         WHERE id = ?`,
        [assemblyName, assemblyType, purpose, materialSource, purchaseSupplier, purchaseAmount, issueId,
          boxProductId, assignedTo, assignedName, status, JSON.stringify(components), JSON.stringify(testResults),
          factoryTestPassed ? 1 : 0, factoryTestPassed ? new Date() : null,
          factoryTestPassed ? user.name : null, remark, startedAt, completedAt, current.id]
      );
    } else {
      const [inserted] = await conn.query(
        `INSERT INTO project_assembly_tasks
           (project_id, assembly_name, assembly_type, purpose, material_source, purchase_supplier, purchase_amount,
            issue_id, box_product_id, assigned_to, assigned_name, status, components, test_results,
            factory_test_passed, factory_tested_at, factory_tested_by_name, remark,
            started_at, completed_at, created_by, created_by_name)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [projectId, assemblyName, assemblyType, purpose, materialSource, purchaseSupplier, purchaseAmount,
          issueId, boxProductId, assignedTo, assignedName, status, JSON.stringify(components),
          JSON.stringify(testResults), factoryTestPassed ? 1 : 0, factoryTestPassed ? new Date() : null,
          factoryTestPassed ? user.name : null, remark, startedAt, completedAt, user.id, user.name]
      );
      savedId = inserted.insertId;
    }
    await record(conn, {
      module: 'project', entity: 'assembly_task', entityId: projectId, action: status,
      actor: { id: user.id, name: user.name },
      after: {
        assembly_id: savedId, assembly_name: assemblyName, material_source: materialSource,
        status, box_product_id: boxProductId, factory_test_passed: factoryTestPassed,
      },
    });
    return {
      id: savedId, project_id: Number(projectId), assembly_name: assemblyName,
      status, factory_test_passed: factoryTestPassed,
    };
  });
}

/** 删除装配项：已通过出厂测试的记录保留，避免出库凭证丢失。 */
async function deleteAssemblyTask(db, projectId, assemblyId, user) {
  const project = await getProject(db, projectId, user);
  if (!['admin', 'store_manager'].includes(user.role)) assertAssignedRole(project, user, 'electrical');
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      'SELECT * FROM project_assembly_tasks WHERE id = ? AND project_id = ? FOR UPDATE', [assemblyId, projectId]
    );
    if (!rows.length) notFound('assembly_not_found');
    if (rows[0].factory_test_passed) fail('assembly_tested_cannot_delete', 409);
    await conn.query('DELETE FROM project_assembly_tasks WHERE id = ?', [assemblyId]);
    await record(conn, {
      module: 'project', entity: 'assembly_task', entityId: projectId, action: 'delete',
      actor: { id: user.id, name: user.name },
      before: { assembly_id: Number(assemblyId), assembly_name: rows[0].assembly_name },
    });
    return { id: Number(assemblyId), deleted: true };
  });
}

function normalizeCommissioningItems(value) {
  return jsonArray(value, 'commissioning_checklist').slice(0, 100).map((item) => ({
    name: str(item.name, { required: true, max: 160, field: 'check_item_name' }),
    passed: item.passed === true || item.passed === 1,
    remark: str(item.remark, { max: 500 }),
  }));
}

async function saveCommissioningCheck(db, projectId, checkType, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.CONSTRUCTING, STATUS.CONSTRUCTED]);
  if (!['wiring', 'inverter', 'battery', 'anti_backflow'].includes(checkType)) badRequest('invalid_commissioning_type');
  assertAssignedRole(project, user, 'electrical');
  const checklist = normalizeCommissioningItems(payload.checklist);
  const result = ['draft', 'passed', 'failed'].includes(payload.result) ? payload.result : 'draft';
  if (result === 'passed' && (!checklist.length || checklist.some((item) => !item.passed))) {
    badRequest('commissioning_checklist_not_passed');
  }
  // 默认不向电网售电；混网系统必须安装 CT 防止电流流向电网
  const isHybrid = /混网|并离网|hybrid/i.test(project.system_type || '');
  const ctInstalled = payload.ct_installed === true || payload.ct_installed === 1 || payload.ct_installed === '1';
  if (checkType === 'anti_backflow' && isHybrid && result === 'passed' && !ctInstalled) {
    fail('ct_required_for_hybrid', 409);
  }
  const remark = str(payload.remark, { max: 1000 });
  return withTransaction(db, async (conn) => {
    await conn.query(
      `INSERT INTO project_commissioning_checks
         (project_id, check_type, checklist, ct_installed, result, remark, checked_by, checked_by_name, checked_at)
       VALUES (?,?,?,?,?,?,?,?,IF(? = 'draft', NULL, NOW()))
       ON DUPLICATE KEY UPDATE checklist = VALUES(checklist), ct_installed = VALUES(ct_installed),
         result = VALUES(result), remark = VALUES(remark),
         checked_by = VALUES(checked_by), checked_by_name = VALUES(checked_by_name), checked_at = VALUES(checked_at)`,
      [projectId, checkType, JSON.stringify(checklist), ctInstalled ? 1 : 0, result, remark, user.id, user.name, result]
    );
    await record(conn, {
      module: 'project', entity: 'commissioning_check', entityId: projectId, action: result,
      actor: { id: user.id, name: user.name },
      after: { check_type: checkType, result, item_count: checklist.length, is_hybrid: isHybrid, ct_installed: ctInstalled },
    });
    return { project_id: Number(projectId), check_type: checkType, result, ct_installed: ctInstalled };
  });
}

// ---------------------------------------------------------------------------
// 工具资产流转与客户培训
// ---------------------------------------------------------------------------
async function createTool(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  const name = str(payload.name, { required: true, max: 160, field: 'tool_name' });
  return withTransaction(db, async (conn) => {
    const code = await nextCode(conn, 'tool', 'TL', { period: monthPeriod(), separator: '-', width: 4 });
    const [inserted] = await conn.query(
      `INSERT INTO tools (code, name, spec, serial_no, store_id, created_by, created_by_name)
       VALUES (?,?,?,?,?,?,?)`,
      [code, name, str(payload.spec, { max: 255 }), str(payload.serial_no, { max: 80 }),
        project.store_id, user.id, user.name]
    );
    return { id: Number(inserted.insertId), code, name, store_id: Number(project.store_id), status: 'available' };
  });
}

async function borrowTool(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.CONTRACTED, STATUS.MATERIAL_ISSUED, STATUS.CONSTRUCTING]);
  const toolId = Number(payload.tool_id);
  if (!toolId) badRequest('tool_required');
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM tools WHERE id = ? FOR UPDATE', [toolId]);
    if (!rows.length) notFound('tool_not_found');
    const tool = rows[0];
    if (Number(tool.store_id) !== Number(project.store_id)) fail('store_forbidden', 403);
    if (tool.status !== 'available') fail('tool_not_available', 409);
    const loanNo = await nextCode(conn, 'tool_loan', 'LN', { period: dayPeriod(), separator: '-', width: 4 });
    const [inserted] = await conn.query(
      `INSERT INTO tool_loans (loan_no, project_id, tool_id, status, borrowed_by, borrowed_by_name, borrowed_at, remark)
       VALUES (?,?,?,'borrowed',?,?,NOW(),?)`,
      [loanNo, projectId, toolId, user.id, user.name, str(payload.remark, { max: 500 })]
    );
    await conn.query("UPDATE tools SET status = 'borrowed' WHERE id = ?", [toolId]);
    await record(conn, {
      module: 'project', entity: 'tool_loan', entityId: inserted.insertId, action: 'borrow',
      actor: { id: user.id, name: user.name }, after: { loan_no: loanNo, tool_id: toolId, status: 'borrowed' },
    });
    return { id: Number(inserted.insertId), loan_no: loanNo, tool_id: toolId, status: 'borrowed' };
  });
}

async function deliverTool(db, projectId, loanId, user) {
  const project = await getProject(db, projectId, user);
  if (user.role === 'construction_captain'
    && Number(project.captain_user_id) !== Number(user.id)) fail('captain_forbidden', 403);
  // 二期款到账后方可安排工具运至客户现场，避免物料滞留
  const gate = await getPaymentGate(db, projectId);
  if (!gate.progress_paid) {
    fail('progress_payment_required', 409, {
      payment_plan_id: gate.progress ? Number(gate.progress.id) : null,
      amount: gate.progress ? Number(gate.progress.amount) : 0,
    });
  }
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      'SELECT * FROM tool_loans WHERE id = ? AND project_id = ? FOR UPDATE', [loanId, projectId]
    );
    if (!rows.length) notFound('tool_loan_not_found');
    if (rows[0].status !== 'borrowed') fail('tool_loan_not_borrowed', 409);
    await conn.query(
      `UPDATE tool_loans SET status = 'delivered', delivered_by = ?, delivered_by_name = ?, delivered_at = NOW()
       WHERE id = ?`, [user.id, user.name, loanId]
    );
    await conn.query("UPDATE tools SET status = 'delivered' WHERE id = ?", [rows[0].tool_id]);
    await record(conn, {
      module: 'project', entity: 'tool_loan', entityId: loanId, action: 'deliver',
      actor: { id: user.id, name: user.name }, after: { status: 'delivered' },
    });
    return { id: Number(loanId), status: 'delivered' };
  });
}

async function returnTool(db, projectId, loanId, payload, user) {
  await getProject(db, projectId, user);
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      'SELECT * FROM tool_loans WHERE id = ? AND project_id = ? FOR UPDATE', [loanId, projectId]
    );
    if (!rows.length) notFound('tool_loan_not_found');
    if (!['borrowed', 'delivered'].includes(rows[0].status)) fail('tool_loan_already_returned', 409);
    await conn.query(
      `UPDATE tool_loans SET status = 'returned', returned_by = ?, returned_by_name = ?, returned_at = NOW(),
         remark = COALESCE(NULLIF(?, ''), remark) WHERE id = ?`,
      [user.id, user.name, str(payload.remark, { max: 500 }) || '', loanId]
    );
    await conn.query("UPDATE tools SET status = 'available' WHERE id = ?", [rows[0].tool_id]);
    await record(conn, {
      module: 'project', entity: 'tool_loan', entityId: loanId, action: 'return',
      actor: { id: user.id, name: user.name }, after: { status: 'returned' },
    });
    return { id: Number(loanId), status: 'returned' };
  });
}

async function saveCustomerTraining(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.CONSTRUCTED, STATUS.ACCEPTED, STATUS.GRID_CONNECTED]);
  assertAssignedRole(project, user, 'electrical');
  const topics = jsonArray(payload.topics, 'training_topics').slice(0, 50).map((topic) => {
    const text = typeof topic === 'string' ? topic : topic.name;
    return str(text, { required: true, max: 255, field: 'training_topic' });
  });
  if (!topics.length) badRequest('training_topics_required');
  const trainedAt = str(payload.trained_at, { required: true, max: 30, field: 'trained_at' });
  if (Number.isNaN(Date.parse(trainedAt))) badRequest('invalid_training_time');
  const remark = str(payload.remark, { max: 1000 });
  return withTransaction(db, async (conn) => {
    await conn.query(
      `INSERT INTO project_customer_trainings
         (project_id, trained_at, topics, trainer_id, trainer_name, customer_name, remark)
       VALUES (?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE trained_at = VALUES(trained_at), topics = VALUES(topics),
         trainer_id = VALUES(trainer_id), trainer_name = VALUES(trainer_name), remark = VALUES(remark),
         customer_confirmed_by = NULL, customer_confirmed_by_name = NULL, customer_confirmed_at = NULL,
         signature_file_id = NULL`,
      [projectId, trainedAt, JSON.stringify(topics), user.id, user.name, project.customer_name, remark]
    );
    await record(conn, {
      module: 'project', entity: 'customer_training', entityId: projectId, action: 'save',
      actor: { id: user.id, name: user.name }, after: { trained_at: trainedAt, topics },
    });
    return { project_id: Number(projectId), trained_at: trainedAt, topics, customer_confirmed: false };
  });
}

async function confirmCustomerTraining(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  const signatureFileId = Number(payload.signature_file_id);
  if (!signatureFileId) badRequest('training_signature_required');
  const customerName = str(payload.customer_name, { max: 120 }) || project.customer_name;
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      'SELECT * FROM project_customer_trainings WHERE project_id = ? FOR UPDATE', [projectId]
    );
    if (!rows.length) badRequest('customer_training_required');
    await conn.query(
      `UPDATE project_customer_trainings SET customer_name = ?, customer_confirmed_by = ?,
         customer_confirmed_by_name = ?, customer_confirmed_at = NOW(), signature_file_id = ? WHERE id = ?`,
      [customerName, user.id, user.name, signatureFileId, rows[0].id]
    );
    await record(conn, {
      module: 'project', entity: 'customer_training', entityId: rows[0].id, action: 'customer_confirm',
      actor: { id: user.id, name: user.name }, after: { customer_name: customerName, signature_file_id: signatureFileId },
    });
    return { id: Number(rows[0].id), customer_name: customerName, customer_confirmed: true };
  });
}

// ---------------------------------------------------------------------------
// 验收 + 并网
// ---------------------------------------------------------------------------
async function createAcceptance(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.CONSTRUCTED, STATUS.ACCEPTED]);
  await stages.assertStageOpen(db, projectId, 'acceptance');
  const result = payload.result === 'failed' ? 'failed' : 'passed';
  const gridStatus = ['pending', 'submitted', 'connected'].includes(payload.grid_status)
    ? payload.grid_status : 'pending';
  const nextStatus = gridStatus === 'connected' ? STATUS.GRID_CONNECTED : STATUS.ACCEPTED;
  const checklist = normalizeCommissioningItems(payload.checklist);
  const signatureFileId = Number(payload.customer_signature_file_id) || null;
  const customerName = str(payload.customer_name, { max: 120 }) || project.customer_name;
  if (result === 'passed') {
    if (!checklist.length || checklist.some((item) => !item.passed)) badRequest('acceptance_checklist_not_passed');
    if (!signatureFileId) badRequest('acceptance_customer_signature_required');
    // 调试试运行（接线/逆变器/电池/防逆流）与装配项出厂测试已简化为节点提醒，
    // 由施工/电气人员线下确认；系统不再作为验收提交的跨模块硬门禁。记录与测试数据仍保留可追溯。
  }

  return withTransaction(db, async (conn) => {
    const [existing] = await conn.query('SELECT * FROM acceptances WHERE project_id = ? LIMIT 1', [projectId]);
    const docIds = JSON.stringify(Array.isArray(payload.doc_ids) ? payload.doc_ids : []);
    let id;
    if (existing.length) {
      await conn.query(
        `UPDATE acceptances SET result = ?, accepted_at = ?, grid_status = ?, grid_connection_no = ?, doc_ids = ?,
           checklist = ?, customer_name = ?, customer_signature_file_id = ?, customer_signed_at = IF(? IS NULL, NULL, NOW()),
           customer_signed_by_name = ?, remark = ? WHERE id = ?`,
        [result, str(payload.accepted_at, { max: 20 }) || today(), gridStatus,
          str(payload.grid_connection_no, { max: 80 }), docIds, JSON.stringify(checklist), customerName,
          signatureFileId, signatureFileId, signatureFileId ? user.name : null,
          str(payload.remark, { max: 500 }), existing[0].id]
      );
      id = existing[0].id;
    } else {
      const acceptanceNo = await nextCode(conn, 'acceptance', 'AC', { period: dayPeriod(), separator: '-', width: 4 });
      const [inserted] = await conn.query(
        `INSERT INTO acceptances
         (project_id, acceptance_no, result, accepted_at, grid_status, grid_connection_no, doc_ids, checklist,
          customer_name, customer_signature_file_id, customer_signed_at, customer_signed_by_name, remark, created_by)
         VALUES (?,?,?,?,?,?,?,?,?,?,IF(? IS NULL, NULL, NOW()),?,?,?)`,
        [projectId, acceptanceNo, result, str(payload.accepted_at, { max: 20 }) || today(), gridStatus,
          str(payload.grid_connection_no, { max: 80 }), docIds, JSON.stringify(checklist), customerName,
          signatureFileId, signatureFileId, signatureFileId ? user.name : null,
          str(payload.remark, { max: 500 }), user.id]
      );
      id = inserted.insertId;
    }
    await conn.query('UPDATE projects SET status = ? WHERE id = ?', [nextStatus, projectId]);
    await record(conn, {
      module: 'project', entity: 'acceptance', entityId: id, action: 'accept',
      actor: { id: user.id, name: user.name },
      after: {
        project_id: projectId, grid_status: gridStatus, project_status: nextStatus,
        checklist_count: checklist.length, customer_signature_file_id: signatureFileId,
      },
    });
    return { id, grid_status: gridStatus, project_status: nextStatus };
  });
}

// ---------------------------------------------------------------------------
// 质保（尾款结清后自动登记）
// ---------------------------------------------------------------------------
/** 全款到账确认：验收签字并完成客户培训后，由管理人员结清项目并启动质保。 */
async function settleProject(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.ACCEPTED, STATUS.GRID_CONNECTED]);
  await stages.assertStageOpen(db, projectId, 'acceptance');
  const [acceptances] = await db.query(
    'SELECT result FROM acceptances WHERE project_id = ? LIMIT 1', [projectId]
  );
  if (!acceptances.length || acceptances[0].result !== 'passed') fail('acceptance_required_for_settlement', 409);
  // 客户培训确认已简化为售后/验收节点提醒，不再作为结清的系统硬门禁；培训记录功能保留
  const gate = await getPaymentGate(db, projectId);
  if (!gate.plans.length) fail('payment_plan_required', 409);
  if (!gate.all_paid) {
    fail('full_payment_required', 409, {
      outstanding: gate.plans.filter((plan) => plan.status !== 'paid')
        .map((plan) => ({ name: plan.name, amount: Number(plan.amount), received_amount: Number(plan.received_amount || 0) })),
    });
  }
  return withTransaction(db, async (conn) => {
    const warranty = await markSettled(conn, projectId, { id: user.id, name: user.name });
    await record(conn, {
      module: 'project', entity: 'project', entityId: projectId, action: 'settle_confirm',
      actor: { id: user.id, name: user.name }, after: { status: STATUS.SETTLED },
    });
    return { project_status: STATUS.SETTLED, warranty };
  });
}

/** 定期回访（装机后 1 周、1 个月、半年）登记发电量与客户反馈。 */
async function completeFollowup(db, projectId, followupId, payload, user) {
  await getProject(db, projectId, user);
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      'SELECT * FROM project_followups WHERE id = ? AND project_id = ? FOR UPDATE', [followupId, projectId]
    );
    if (!rows.length) notFound('followup_not_found');
    if (rows[0].status === 'done') fail('followup_already_done', 409);
    await conn.query(
      `UPDATE project_followups SET status = 'done', done_at = NOW(), generation_kwh = ?, feedback = ?,
         operator_id = ?, operator_name = ? WHERE id = ?`,
      [money(payload.generation_kwh, 0), str(payload.feedback, { max: 1000 }), user.id, user.name, followupId]
    );
    await record(conn, {
      module: 'project', entity: 'followup', entityId: followupId, action: 'done',
      actor: { id: user.id, name: user.name },
      after: { follow_type: rows[0].follow_type, generation_kwh: money(payload.generation_kwh, 0) },
    });
    return { id: Number(followupId), status: 'done' };
  });
}

async function markSettled(conn, projectId, actor = {}) {
  const [rows] = await conn.query('SELECT * FROM projects WHERE id = ? LIMIT 1', [projectId]);
  if (!rows.length) return null;
  const project = rows[0];
  if ([STATUS.SETTLED, STATUS.CLOSED].includes(project.status)) return null;

  const [exists] = await conn.query('SELECT * FROM warranties WHERE project_id = ? LIMIT 1', [projectId]);
  let warranty = exists[0] || null;
  if (!warranty) {
    const warrantyNo = await nextCode(conn, 'warranty', 'WT', { period: monthPeriod(), separator: '-', width: 4 });
    const [inserted] = await conn.query(
      `INSERT INTO warranties (project_id, warranty_no, start_date, end_date, scope, status)
       VALUES (?,?,CURDATE(),DATE_ADD(CURDATE(), INTERVAL 5 YEAR),?,'active')`,
      [projectId, warrantyNo, '光伏系统整体质保：组件 25 年、逆变器 5 年、施工 2 年']
    );
    warranty = { id: inserted.insertId, warranty_no: warrantyNo };
    await record(conn, {
      module: 'project', entity: 'warranty', entityId: inserted.insertId, action: 'create',
      actor, after: { project_id: projectId, warranty_no: warrantyNo },
    });
  }
  await conn.query('UPDATE projects SET status = ? WHERE id = ?', [STATUS.SETTLED, projectId]);
  // 结清后自动生成装机 1 周、1 个月、半年三次回访计划
  for (const item of [{ type: 'week1', days: 7 }, { type: 'month1', days: 30 }, { type: 'month6', days: 180 }]) {
    await conn.query(
      `INSERT INTO project_followups (project_id, follow_type, due_date)
       VALUES (?,?,DATE_ADD(CURDATE(), INTERVAL ? DAY))
       ON DUPLICATE KEY UPDATE due_date = VALUES(due_date)`,
      [projectId, item.type, item.days]
    );
  }
  await record(conn, {
    module: 'project', entity: 'project', entityId: projectId, action: 'settle',
    actor, before: { status: project.status }, after: { status: STATUS.SETTLED },
  });
  return warranty;
}

async function statusSummary(db, user) {
  const filter = projectFilter(user, 'p');
  const conditions = [`p.status <> '${STATUS.CANCELLED}'`];
  const params = [];
  if (filter.sql) { conditions.push(filter.sql); params.push(...filter.params); }
  const [rows] = await db.query(
    `SELECT p.status, COUNT(*) AS total FROM projects p WHERE ${conditions.join(' AND ')} GROUP BY p.status`,
    params
  );
  return rows;
}

/** 工程师概览：仅统计指派给自己的项目，只返回数量与在建清单，不返回任何金额。 */
async function engineerOverview(db, user) {
  const filter = projectFilter(user, 'p');
  const baseConditions = [`p.status <> '${STATUS.CANCELLED}'`];
  const baseParams = [];
  if (filter.sql) { baseConditions.push(filter.sql); baseParams.push(...filter.params); }
  const [rows] = await db.query(
    `SELECT p.status, COUNT(*) AS total FROM projects p WHERE ${baseConditions.join(' AND ')} GROUP BY p.status`,
    baseParams
  );
  const counts = rows.reduce((acc, row) => {
    acc[row.status] = Number(row.total);
    return acc;
  }, {});
  const sum = (statuses) => statuses.reduce((total, status) => total + (counts[status] || 0), 0);
  const total = rows.reduce((acc, row) => acc + Number(row.total), 0);
  const doneStatuses = [STATUS.SETTLED, STATUS.CLOSED];
  const conditions = [`p.status <> '${STATUS.CANCELLED}'`];
  const params = [];
  if (filter.sql) { conditions.push(filter.sql); params.push(...filter.params); }
  conditions.push(`p.status NOT IN (${doneStatuses.map(() => '?').join(',')})`);
  params.push(...doneStatuses);
  const [activeProjects] = await db.query(
    `SELECT p.id, p.project_no, p.customer_name, p.customer_address, p.status, p.capacity_kw, p.updated_at
     FROM projects p WHERE ${conditions.join(' AND ')}
     ORDER BY p.updated_at DESC, p.id DESC LIMIT 5`,
    params
  );
  return {
    in_progress: total - sum(doneStatuses),
    completed: sum(doneStatuses),
    active_projects: activeProjects,
  };
}

/** 硬删除时随工单一起清理的关联表（均含 project_id，无外键约束，需显式级联） */
const PROJECT_CHILD_TABLES = [
  'acceptances', 'construction_logs', 'constructions', 'contracts', 'electrical_quotes',
  'material_issues', 'material_returns', 'payment_plans', 'project_assembly_tasks',
  'project_change_orders', 'project_commissioning_checks', 'project_compliance_checks',
  'project_construction_preparations', 'project_costs', 'project_customer_trainings',
  'project_engineers', 'project_followups', 'project_packages', 'project_requirement_sheets',
  'project_safety_briefings', 'project_solution_confirmations', 'project_stage_controls',
  'project_survey_appointments', 'quotes', 'receipts', 'receivables', 'service_feedback',
  'service_orders', 'service_requests', 'structural_quotes', 'surveys', 'tool_loans',
  'warranties', 'warranty_claims',
];

const OPERATION_EARLY_STATUS = [STATUS.CREATED, STATUS.SURVEYING, STATUS.SURVEYED, STATUS.QUOTED];
const operationItem = (code, message, params) => ({ code, message, ...(params ? { params } : {}) });

function assertProjectOperationRole(action, project, user) {
  if (action === 'delete') {
    if (!isAdmin(user)) fail('project_delete_forbidden', 403);
    return;
  }
  if (!['store_manager', 'store_clerk'].includes(user.role)) fail('project_cancel_forbidden', 403);
  if (user.role === 'store_clerk') {
    const salesUserId = project.sales_user_id || project.created_by;
    if (Number(salesUserId) !== Number(user.id)) fail('project_cancel_forbidden', 403);
  }
}

function operationRemark(payload) {
  const remark = str(payload.remark, { required: true, max: 500, field: 'remark' });
  if (remark.length < 5) badRequest('remark_too_short');
  return remark;
}

function assertOperationConfirmation(action, payload, project) {
  if (payload.risk_confirmed !== true) badRequest('risk_confirmation_required');
  if (action === 'delete' && String(payload.confirm_project_no || '').trim() !== project.project_no) {
    badRequest('project_no_confirmation_mismatch');
  }
}

async function projectChildCounts(db, projectId) {
  const [rows] = await db.query(
    `SELECT ${PROJECT_CHILD_TABLES.map((table) =>
      `(SELECT COUNT(*) FROM ${table} WHERE project_id = ?) AS \`${table}\``
    ).join(',\n')}`,
    PROJECT_CHILD_TABLES.map(() => projectId)
  );
  return Object.fromEntries(Object.entries(rows[0]).map(([key, value]) => [key, Number(value) || 0]));
}

/** 汇总资金、库存、交付与售后依赖，形成删除/作废共用的决策树。 */
async function evaluateProjectOperation(db, project, action, user) {
  if (!['cancel', 'delete'].includes(action)) badRequest('invalid_project_operation');
  assertProject(user, project);
  assertProjectOperationRole(action, project, user);
  const projectId = Number(project.id);
  const counts = await projectChildCounts(db, projectId);
  const [orders] = project.sales_order_id
    ? await db.query('SELECT * FROM sales_orders WHERE id = ? LIMIT 1', [project.sales_order_id])
    : [[]];
  const order = orders[0] || null;

  const receiptWhere = ['project_id = ?'];
  const receiptParams = [projectId];
  if (order) { receiptWhere.push('sales_order_id = ?'); receiptParams.push(order.id); }
  const [[receipts]] = await db.query(
    `SELECT COUNT(*) AS total, COALESCE(SUM(amount), 0) AS amount
     FROM receipts WHERE ${receiptWhere.join(' OR ')}`,
    receiptParams
  );
  const [[refunds]] = order ? await db.query(
    `SELECT COUNT(*) AS total,
            COALESCE(SUM(CASE WHEN status = 'completed' THEN amount ELSE 0 END), 0) AS completed_amount,
            COALESCE(SUM(CASE WHEN status IN ('pending_manager','pending_admin') THEN 1 ELSE 0 END), 0) AS pending
     FROM customer_refunds WHERE order_id = ?`,
    [order.id]
  ) : [[{ total: 0, completed_amount: 0, pending: 0 }]];
  const [[salesStock]] = order ? await db.query(
    "SELECT COUNT(*) AS total FROM stock_movements WHERE ref_type = 'sales_order' AND ref_id = ? AND type = 'out'",
    [order.id]
  ) : [[{ total: 0 }]];
  const [[commissions]] = order ? await db.query(
    `SELECT COUNT(*) AS total,
            COALESCE(SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END), 0) AS active
     FROM commission_records WHERE order_id = ?`,
    [order.id]
  ) : [[{ total: 0, active: 0 }]];
  const [[materialOutstanding]] = await db.query(
    `SELECT COALESCE(SUM(GREATEST(mii.qty - COALESCE(r.returned_qty, 0), 0)), 0) AS qty
     FROM material_issues mi
     JOIN material_issue_items mii ON mii.issue_id = mi.id
     LEFT JOIN (
       SELECT ref_id, product_id, SUM(qty) AS returned_qty FROM stock_movements
       WHERE type = 'return' AND ref_type = 'material_return' GROUP BY ref_id, product_id
     ) r ON r.ref_id = mi.id AND r.product_id = mii.product_id
     WHERE mi.project_id = ? AND mi.status = 'issued'`,
    [projectId]
  );
  const [[activeRows]] = await db.query(
    `SELECT
       (SELECT COUNT(*) FROM material_issues WHERE project_id = ? AND status IN ('draft','pending','approved')) AS open_issues,
       (SELECT COUNT(*) FROM constructions WHERE project_id = ? AND status = 'in_progress') AS active_constructions,
       (SELECT COUNT(*) FROM service_requests WHERE project_id = ? AND status NOT IN ('resolved','closed','cancelled')) AS active_requests,
       (SELECT COUNT(*) FROM service_orders WHERE project_id = ? AND status NOT IN ('completed','closed','cancelled')) AS active_service_orders,
       (SELECT COUNT(*) FROM warranty_claims WHERE project_id = ? AND status NOT IN ('rejected','settled')) AS active_claims`,
    [projectId, projectId, projectId, projectId, projectId]
  );
  const [[relations]] = project.customer_id ? await db.query(
    `SELECT (SELECT COUNT(*) FROM leads WHERE customer_id = ?) AS leads,
            (SELECT COUNT(*) FROM prospects WHERE customer_id = ?) AS prospects`,
    [project.customer_id, project.customer_id]
  ) : [[{ leads: 0, prospects: 0 }]];

  const receivedAmount = Math.max(Number(receipts.amount) || 0, Number(order?.paid_amount) || 0);
  const refundedAmount = Number(refunds.completed_amount) || 0;
  const outstandingQty = Number(materialOutstanding.qty) || 0;
  const activeAfterSales = Number(activeRows.active_requests) + Number(activeRows.active_service_orders)
    + Number(activeRows.active_claims);
  const businessRecords = Object.values(counts).reduce((total, value) => total + value, 0);
  const earlyBusinessRecords = [
    'surveys', 'quotes', 'structural_quotes', 'electrical_quotes', 'project_requirement_sheets',
    'project_solution_confirmations', 'project_survey_appointments', 'project_compliance_checks',
    'project_stage_controls', 'project_engineers',
  ].reduce((total, table) => total + counts[table], 0);
  const financeTrace = Number(receipts.total) + Number(refunds.total) + counts.receivables
    + counts.payment_plans + counts.project_costs;
  const constructionTrace = counts.constructions + counts.construction_logs
    + counts.project_construction_preparations + counts.project_safety_briefings
    + counts.project_assembly_tasks + counts.project_commissioning_checks
    + counts.project_change_orders + counts.tool_loans;
  const deliveryTrace = counts.acceptances + counts.warranties + counts.project_customer_trainings
    + counts.project_followups;
  const afterSalesTrace = counts.service_requests + counts.service_orders + counts.warranty_claims
    + counts.service_feedback;
  const materialTrace = counts.material_issues + counts.material_returns;
  const summary = {
    order_id: order ? Number(order.id) : null,
    order_no: order?.order_no || null,
    order_status: order?.status || null,
    order_total: Number(order?.total_amount) || 0,
    receipt_count: Number(receipts.total) || 0,
    received_amount: receivedAmount,
    refund_count: Number(refunds.total) || 0,
    pending_refund_count: Number(refunds.pending) || 0,
    refunded_amount: refundedAmount,
    contract_count: counts.contracts,
    payment_plan_count: counts.payment_plans,
    receivable_count: counts.receivables,
    material_issue_count: counts.material_issues,
    open_issue_count: Number(activeRows.open_issues) || 0,
    material_return_count: counts.material_returns,
    outstanding_material_qty: outstandingQty,
    sales_stock_out_count: Number(salesStock.total) || 0,
    construction_count: counts.constructions,
    construction_active_count: Number(activeRows.active_constructions) || 0,
    acceptance_count: counts.acceptances,
    warranty_count: counts.warranties,
    service_request_count: counts.service_requests,
    service_order_count: counts.service_orders,
    warranty_claim_count: counts.warranty_claims,
    service_active_count: activeAfterSales,
    lead_count: Number(relations.leads) || 0,
    prospect_count: Number(relations.prospects) || 0,
    commission_count: Number(commissions.total) || 0,
    commission_active_count: Number(commissions.active) || 0,
    business_records: businessRecords,
  };
  const blockers = [];
  const warnings = [];
  const compensationSteps = [];
  const effects = [];

  if (action === 'cancel') {
    if (project.status === STATUS.CANCELLED) {
      blockers.push(operationItem('project_already_cancelled', '项目工单已作废，请勿重复操作。'));
    }
    if (Number(refunds.pending)) {
      blockers.push(operationItem('refund_pending', '存在审批中的退款，须等待退款完成或驳回。'));
      compensationSteps.push(operationItem('finish_refund_review', '先完成退款审批，或驳回退款后重新校验。'));
    }
    if (receivedAmount > 0 && !order) {
      blockers.push(operationItem('receipt_order_required', '工单存在实收但未关联销售订单，需先由财务核对关联关系。'));
      compensationSteps.push(operationItem('reconcile_receipt_order', '先补齐收款与订单关联并完成财务核对。'));
    } else if (receivedAmount > refundedAmount + 0.009) {
      blockers.push(operationItem('full_refund_required', '实收必须已由完成的退款全额冲正，当前尚未退清。', {
        received: receivedAmount.toFixed(2), refunded: refundedAmount.toFixed(2),
      }));
      compensationSteps.push(operationItem('complete_full_refund', '先发起客户退款并完成店长、管理员审批，再重新校验。'));
    }
    if (order && order.status !== 'cancelled' && Number(salesStock.total)) {
      blockers.push(operationItem('sales_order_cancel_required', '关联订单已有销售出库，须先在门店销售中作废订单以回补库存。'));
      compensationSteps.push(operationItem('cancel_sales_order_first', '先前往门店销售作废关联订单，完成销售库存回补，避免重复回补。'));
    }
    if (Number(activeRows.open_issues)) {
      blockers.push(operationItem('open_material_issues', '存在未出库的领料单，须先取消或驳回。'));
      compensationSteps.push(operationItem('close_open_material_issues', '先取消或驳回草稿、待审批、已审批未出库的领料单。'));
    }
    if (outstandingQty > 0) {
      blockers.push(operationItem('material_return_required', '已出库物料尚未全部退回。', { qty: outstandingQty }));
      compensationSteps.push(operationItem('return_all_materials', '先按领料明细办理全部余料退料，再重新校验。'));
    }
    if (Number(activeRows.active_constructions)) {
      blockers.push(operationItem('construction_in_progress', '施工正在进行，须先完工或终止并留痕。'));
      compensationSteps.push(operationItem('finish_construction_first', '先完成或终止施工，保留施工日志与现场记录。'));
    }
    if (activeAfterSales) {
      blockers.push(operationItem('aftersales_in_progress', '存在进行中的售后请求、服务工单或质保索赔。'));
      compensationSteps.push(operationItem('finish_aftersales_first', '先完成、关闭或取消进行中的售后与质保索赔。'));
    }
    if (!OPERATION_EARLY_STATUS.includes(project.status) && project.status !== STATUS.CANCELLED) {
      warnings.push(operationItem('advanced_project_cancel', '当前工单已进入签约或交付阶段，作废只停止后续流转，不撤销已发生业务。'));
    }
    if (receivedAmount > 0 && receivedAmount <= refundedAmount + 0.009) {
      warnings.push(operationItem('refund_records_retained', '实收已完成全额退款，原收款与退款凭证继续保留。'));
    }
    effects.push(operationItem('project_excluded_from_statistics', '工单标记为已作废，默认列表和项目经营统计不再计入。'));
    if (order && order.status !== 'cancelled') {
      effects.push(operationItem('order_and_commission_reversed', '关联销售订单同步作废，有效提成与成交当量冲正，并重新计算客户等级。'));
    } else if (order) {
      effects.push(operationItem('cancelled_order_not_repeated', '关联订单已作废，不重复回补库存或冲正已冲正提成。'));
    }
    effects.push(operationItem('finance_plans_cancelled', '未结应收和未完成收款计划标记取消，资金凭证、合同及成本记录保留。'));
    effects.push(operationItem('relations_and_aftersales_retained', '客户、线索、商机归属不变且不回池；施工、领退料和售后记录保留可追溯。'));
  } else {
    if (financeTrace) {
      blockers.push(operationItem('delete_finance_trace_forbidden', '存在收款、退款、应收、收款计划或成本台账，禁止物理删除。'));
      compensationSteps.push(operationItem('delete_finance_soft_cancel', '资金与台账追溯不可清除；完成全额退款后由店长或对应销售作废并永久保留。'));
    }
    if (counts.contracts) {
      blockers.push(operationItem('delete_contract_forbidden', '存在合同记录，禁止物理删除。'));
      compensationSteps.push(operationItem('delete_contract_soft_cancel', '合同不可物理清除，应完成补偿后改走软作废并保留合同。'));
    }
    if (materialTrace) {
      blockers.push(operationItem('delete_material_trace_forbidden', '存在领料或退料追溯，禁止物理删除。'));
      compensationSteps.push(operationItem('delete_material_soft_cancel', '先取消未出库领料并退清物料；领退料记录只能随软作废保留。'));
    }
    if (constructionTrace) {
      blockers.push(operationItem('delete_construction_trace_forbidden', '存在施工、变更、调试或工具追溯，禁止物理删除。'));
      compensationSteps.push(operationItem('delete_construction_soft_cancel', '先完成或终止施工并留痕，再改走软作废保留交付追溯。'));
    }
    if (deliveryTrace) {
      blockers.push(operationItem('delete_delivery_trace_forbidden', '存在验收、质保、培训或回访记录，禁止物理删除。'));
      compensationSteps.push(operationItem('delete_delivery_soft_cancel', '验收与质保追溯不可删除，应改走软作废。'));
    }
    if (afterSalesTrace) {
      blockers.push(operationItem('delete_aftersales_trace_forbidden', '存在售后请求、服务工单、索赔或回访评价，禁止物理删除。'));
      compensationSteps.push(operationItem('delete_aftersales_soft_cancel', '先结束进行中售后；全部售后记录随软作废保留。'));
    }
    if (order && order.status !== 'cancelled' && Number(salesStock.total)) {
      blockers.push(operationItem('delete_sales_order_cancel_required', '关联订单已有销售出库且尚未作废，禁止物理删除。'));
      compensationSteps.push(operationItem('delete_cancel_sales_order_first', '先前往门店销售作废关联订单，完成销售库存回补。'));
    }
    if (earlyBusinessRecords) {
      warnings.push(operationItem('delete_business_records_warning', '勘测、报价及流程业务数据将随工单永久删除。', { count: earlyBusinessRecords }));
    }
    warnings.push(operationItem('delete_irreversible', '硬删除不可恢复，仅适用于无资金、合同、领料、施工、验收、质保和售后追溯的工单。'));
    effects.push(operationItem('delete_project_and_children', '项目工单及其允许清理的关联业务数据将永久删除。'));
    if (order && order.status !== 'cancelled') {
      effects.push(operationItem('delete_order_compensation', '关联订单保留并同步作废，有效提成与成交当量冲正，客户等级重新计算。'));
    }
    effects.push(operationItem('delete_relations_retained', '客户、线索和商机保留，状态及归属不变，不回池、不影响其他业务机会。'));
  }

  return {
    order,
    precheck: {
      action,
      allowed: blockers.length === 0,
      project: {
        id: projectId, project_no: project.project_no, customer_name: project.customer_name,
        status: project.status, store_id: project.store_id ? Number(project.store_id) : null,
      },
      policy: {
        group: action === 'delete' ? '系统管理员硬删除' : '店长/对应销售店员作废',
        rule: action === 'delete'
          ? '仅系统管理员；存在资金、合同、领料、施工、验收、质保或售后追溯时禁止物理删除。'
          : '店长可作废本店工单；店员仅限本人负责销售（无销售负责人时限创建人），且须先完成资金、库存、施工与售后补偿。',
      },
      summary,
      blockers,
      warnings,
      compensation_steps: compensationSteps,
      effects,
    },
  };
}

async function getProjectOperationPrecheck(db, id, action, user) {
  const project = await getProjectRaw(db, id);
  const { precheck } = await evaluateProjectOperation(db, project, action, user);
  return precheck;
}

async function cancelProject(db, id, payload = {}, user) {
  const remark = operationRemark(payload);
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM projects WHERE id = ? FOR UPDATE', [id]);
    if (!rows.length) notFound('project_not_found');
    const project = rows[0];
    const { order, precheck } = await evaluateProjectOperation(conn, project, 'cancel', user);
    if (!precheck.allowed) fail('project_operation_blocked', 409, { precheck });
    assertOperationConfirmation('cancel', payload, project);

    await conn.query('UPDATE projects SET status = ? WHERE id = ?', [STATUS.CANCELLED, id]);
    let orderCancelled = false;
    if (order) {
      if (order.status !== 'cancelled') {
        await conn.query("UPDATE sales_orders SET status = 'cancelled' WHERE id = ?", [order.id]);
        orderCancelled = true;
      }
      await commissionService.reverseForOrder(conn, order.id);
      const customerId = order.customer_id || project.customer_id;
      if (customerId) await recomputeCustomerTier(conn, customerId);
    }
    const [receivableResult] = await conn.query(
      "UPDATE receivables SET status = 'cancelled' WHERE project_id = ? AND status NOT IN ('paid','cancelled')", [id]
    );
    const [planResult] = await conn.query(
      "UPDATE payment_plans SET status = 'cancelled' WHERE project_id = ? AND status IN ('pending','partial','overdue')", [id]
    );
    const compensation = {
      order_cancelled: orderCancelled,
      commission_reversed: precheck.summary.commission_active_count > 0,
      receivables_cancelled: receivableResult.affectedRows || 0,
      payment_plans_cancelled: planResult.affectedRows || 0,
      customer_tier_recomputed: Boolean(order && (order.customer_id || project.customer_id)),
    };
    await record(conn, {
      module: 'project', entity: 'project', entityId: id, action: 'cancel',
      actor: { id: user.id, name: user.name },
      before: { project, summary: precheck.summary },
      after: { status: STATUS.CANCELLED, ...compensation, trace_retained: true },
      remark,
    });
    return {
      id: Number(id), project_no: project.project_no, status: STATUS.CANCELLED,
      ...compensation, relations_preserved: true, aftersales_preserved: true,
    };
  });
}

/** 硬删除仅限无资金与交付追溯的工单，执行时重新预检并同事务补偿订单业绩。 */
async function deleteProject(db, id, payload = {}, user) {
  if (!isAdmin(user)) fail('project_delete_forbidden', 403);
  const remark = operationRemark(payload);
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM projects WHERE id = ? FOR UPDATE', [id]);
    if (!rows.length) notFound('project_not_found');
    const project = rows[0];
    const { order, precheck } = await evaluateProjectOperation(conn, project, 'delete', user);
    if (!precheck.allowed) fail('project_operation_blocked', 409, { precheck });
    assertOperationConfirmation('delete', payload, project);

    let orderCancelled = false;
    if (order) {
      if (order.status !== 'cancelled') {
        await conn.query("UPDATE sales_orders SET status = 'cancelled' WHERE id = ?", [order.id]);
        orderCancelled = true;
      }
      await commissionService.reverseForOrder(conn, order.id);
      const customerId = order.customer_id || project.customer_id;
      if (customerId) await recomputeCustomerTier(conn, customerId);
    }

    // 领料明细按 issue_id 挂在领料单下，需先于领料单清理
    await conn.query(
      'DELETE mii FROM material_issue_items mii JOIN material_issues mi ON mi.id = mii.issue_id WHERE mi.project_id = ?',
      [id]
    );
    await conn.query(
      'DELETE si FROM structural_quote_items si JOIN structural_quotes sq ON sq.id = si.structural_quote_id WHERE sq.project_id = ?',
      [id]
    );
    await conn.query(
      'DELETE ei FROM electrical_quote_items ei JOIN electrical_quotes eq ON eq.id = ei.electrical_quote_id WHERE eq.project_id = ?',
      [id]
    );
    for (const table of PROJECT_CHILD_TABLES) {
      await conn.query(`DELETE FROM ${table} WHERE project_id = ?`, [id]);
    }
    await conn.query('DELETE FROM projects WHERE id = ?', [id]);
    await record(conn, {
      module: 'project', entity: 'project', entityId: id, action: 'delete',
      actor: { id: user.id, name: user.name },
      before: { project, sales_order: order, summary: precheck.summary },
      after: {
        deleted: true, order_cancelled: orderCancelled,
        commission_reversed: precheck.summary.commission_active_count > 0,
        relations_preserved: true,
      },
      remark,
    });
    return {
      ok: true, id: Number(id), project_no: project.project_no,
      order_cancelled: orderCancelled,
      commission_reversed: precheck.summary.commission_active_count > 0,
      relations_preserved: true,
    };
  });
}

/** 店长开启下一阶段；阶段完成情况由系统判定。 */
async function openProjectStage(db, projectId, stageKey, payload, user) {
  const bundle = await getProjectBundle(db, projectId, user);
  return stages.openStage(db, projectId, stageKey, bundle, { id: user.id, name: user.name });
}

module.exports = {
  STATUS,
  openProjectStage,  listCustomers, createCustomer, updateCustomer, deleteCustomer, getCustomerOrders,
  findCustomerDuplicate, checkCustomerDuplicates,
  syncLeadCustomerProfile, syncLeadToCustomerProfile, createCustomerProfile, updateCustomerProfile,
  requestCustomerDelete, listCustomerDeleteRequests, reviewCustomerDeleteRequest,
  listCustomerOwners,
  listCustomerLevelChangeRequests, reviewCustomerLevelChangeRequest,
  listCustomerOwnerChangeRequests, reviewCustomerOwnerChangeRequest,
  listProspectLevels, prospectLevelOptions, prospectLevelPackageOptions,
  createProspectLevel, updateProspectLevel, deleteProspectLevel,
  recomputeCustomerTier, leadCompleteness,
  isCustomerInfoComplete, isReferrerInfoComplete, hasCompleteLeadContact,
  listLeads, listLeadOwners, leadQuizStats, checkDuplicateLeads, matchCustomerByPhone,
  createLead, claimLead, getLeadDetail, updateLead, deleteLead, addLeadFollowup, convertLeadToCustomer,
  reviewLeadClaimRequest,
  listDuplicateArbitrations, reviewDuplicateArbitration,
  getUserHandoverSummary, transferUserOwnership,
  getStructuralQuote, saveStructuralQuote, submitStructuralQuote, reviewStructuralQuote,
  getElectricalQuote, saveElectricalQuote, submitElectricalQuote, reviewElectricalQuote,
  listProjects, getProjectRaw, getProject, getProjectByNo, getProjectBundle, createFromOrder,
  createOpportunity, updateProjectBasics,
  saveSurveyAppointment, confirmSurveyAppointment, arriveSurveyAppointment, sendSurveyAppointmentReminders,
  saveRequirementSheet, prescreenRequirement, confirmRequirementSheet,
  saveComplianceCheck,
  saveSurvey, submitSurvey, confirmSolution,
  listProjectPackages, saveProjectPackage, deleteProjectPackage,
  createQuote, approveQuote, rejectQuote,
  signContract, confirmContract, stampContract, confirmPaymentPlan, getPaymentGate,
  assignConstruction, confirmConstructionSchedule, startConstruction, addConstructionLog, completeConstruction,
  saveConstructionPreparation, confirmConstructionPreparation,
  saveSafetyBriefing, confirmSafetyBriefing,
  createChangeOrder, confirmChangeOrder, rejectChangeOrder,
  saveAssemblyTask, deleteAssemblyTask, saveCommissioningCheck,
  createTool, borrowTool, deliverTool, returnTool,
  saveCustomerTraining, confirmCustomerTraining,
  markMaterialIssued,
  createAcceptance, settleProject, completeFollowup,
  getProjectOperationPrecheck, cancelProject, deleteProject,
  markSettled, statusSummary, engineerOverview,
};
