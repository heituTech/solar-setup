'use strict';

const { withTransaction } = require('../common/db');
const { nextCode, dayPeriod, monthPeriod } = require('../common/codes');
const { record } = require('../common/audit');
const {
  badRequest, notFound, fail, conflict, money, qty, str, pageParams, paged, today, sortClause,
} = require('../common/http');
const {
  storeFilter, projectFilter, assertProject, isAdmin, isEngineer, isCaptain,
  leadFilter, assertLead,
} = require('../common/scope');
const pdmService = require('../pdm/service');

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
};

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
/** 客户列表：店员仅能查看所属销售为本人的客户；店长/管理员按门店/全部查看。 */
async function listCustomers(db, query, user) {
  const { page, pageSize, offset } = pageParams(query);
  const filter = storeFilter(user, 'c.store_id');
  const where = [];
  const params = [];
  if (filter.sql) { where.push(filter.sql); params.push(...filter.params); }
  // 店员仅能查看所属销售为本人的客户档案；店长/管理员可查看本店/全部
  if (user.role === 'store_clerk') { where.push('c.owner_user_id = ?'); params.push(user.id); }
  if (query.customer_level_id) { where.push('c.customer_level_id = ?'); params.push(Number(query.customer_level_id)); }
  if (query.customer_type) { where.push('c.customer_type = ?'); params.push(String(query.customer_type)); }
  if (query.grid_type) { where.push('c.grid_type = ?'); params.push(String(query.grid_type)); }
  if (query.risk_level) { where.push('c.risk_level = ?'); params.push(String(query.risk_level)); }
  if (query.owner_user_id) { where.push('c.owner_user_id = ?'); params.push(Number(query.owner_user_id)); }
  if (query.keyword) {
    where.push('(c.code LIKE ? OR c.name LIKE ? OR c.phone LIKE ?)');
    const like = `%${query.keyword}%`;
    params.push(like, like, like);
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
    customer_level_name: 'c.customer_level_name',
    total_score: 'c.total_score',
    owner_user_name: 'c.owner_user_name',
    created_by_name: 'c.created_by_name',
    created_at: 'c.created_at',
  }, 'c.id DESC');
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM customers c ${clause}`, params);
  const [items] = await db.query(
    `SELECT c.*, s.name AS store_name,
            (SELECT r.status FROM customer_delete_requests r
             WHERE r.customer_id = c.id AND r.status IN ('pending_manager','pending_admin')
             ORDER BY r.id DESC LIMIT 1) AS delete_request_status,
            (SELECT r.status FROM customer_level_change_requests r
             WHERE r.customer_id = c.id AND r.status = 'pending_manager'
             ORDER BY r.id DESC LIMIT 1) AS level_request_status,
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
/** 店员/店长申请硬删除客户；店员需店长+管理员两级审批，店长直接进入管理员审批。 */
async function requestCustomerDelete(db, id, payload, user) {
  if (!['store_clerk', 'store_manager'].includes(user.role)) fail('delete_request_forbidden', 403);
  const [rows] = await db.query('SELECT * FROM customers WHERE id = ? LIMIT 1', [id]);
  if (!rows.length) notFound('customer_not_found');
  const customer = rows[0];
  if (user.role === 'store_clerk') {
    if (Number(customer.owner_user_id) !== Number(user.id)) fail('customer_forbidden', 403);
  } else if (Number(customer.store_id) !== Number(user.store_id)) {
    fail('store_forbidden', 403);
  }
  const [pending] = await db.query(
    "SELECT id FROM customer_delete_requests WHERE customer_id = ? AND status IN ('pending_manager','pending_admin') LIMIT 1", [id]
  );
  if (pending.length) fail('delete_request_exists', 409);
  const reason = str(payload.reason, { max: 500 });
  const status = user.role === 'store_manager' ? 'pending_admin' : 'pending_manager';
  return withTransaction(db, async (conn) => {
    const [inserted] = await conn.query(
      `INSERT INTO customer_delete_requests
       (customer_id, customer_code, customer_name, store_id, reason, requested_by, requested_by_name, status)
       VALUES (?,?,?,?,?,?,?,?)`,
      [customer.id, customer.code, customer.name, customer.store_id, reason, user.id, user.name, status]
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
      store_id: customer.store_id ? Number(customer.store_id) : null,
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

/** 校验客户所属销售：必须是该门店在职店长/店员。 */
async function resolveCustomerOwner(conn, storeId, ownerId) {
  const id = parseId(ownerId);
  if (!id) badRequest('owner_required');
  const [rows] = await conn.query(
    'SELECT id, name, role, store_id, status FROM users WHERE id = ? LIMIT 1', [id]
  );
  if (!rows.length) badRequest('owner_invalid');
  const owner = rows[0];
  if (!['store_manager', 'store_clerk'].includes(owner.role) || owner.status !== 'active') {
    badRequest('owner_invalid');
  }
  if (Number(owner.store_id) !== Number(storeId)) badRequest('owner_store_mismatch');
  return owner;
}

async function createCustomer(conn, payload, actor) {
  const name = str(payload.name, { required: true, max: 120, field: 'name' });
  // 管理员必须手选门店和所属销售；店长默认本人为所属销售，也可指定本店销售
  const storeId = isAdmin(actor) ? Number(payload.store_id || 0) : Number(actor.store_id || 0);
  if (!storeId) badRequest('store_required');
  const canChooseOwner = isAdmin(actor) || actor.role === 'store_manager';
  let owner;
  if (canChooseOwner && parseId(payload.owner_user_id)) {
    owner = await resolveCustomerOwner(conn, storeId, payload.owner_user_id);
  } else if (isAdmin(actor)) {
    badRequest('owner_required');
  } else {
    owner = { id: actor.id, name: actor.name };
  }
  if (!owner.id) badRequest('owner_required');

  const score = hasScoreInput(payload) ? scorePayload(payload) : null;
  const level = score
    ? await resolveLevelByScore(conn, score.total_score)
    : await resolveCustomerLevel(conn, payload.customer_level_id);
  const customerType = tagValue(payload, 'customer_type', CUSTOMER_TYPES, {}, 'invalid_customer_type');
  const gridType = tagValue(payload, 'grid_type', GRID_TYPES, {}, 'invalid_grid_type');
  const riskLevel = tagValue(payload, 'risk_level', RISK_LEVELS, {}, 'invalid_risk_level');
  const code = await nextCode(conn, 'customer', 'CUS', { width: 4 });
  const [inserted] = await conn.query(
    `INSERT INTO customers
     (code, store_id, name, phone, email, telegram, whatsapp, wechat,
      address, source, customer_level_id, customer_level_name,
      score_scale, score_urgency, score_payment, score_difficulty, total_score,
      customer_type, grid_type, risk_level, owner_user_id, owner_user_name, created_by, created_by_name, remark)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [code, storeId, name, str(payload.phone, { max: 40 }), str(payload.email, { max: 120 }),
      str(payload.telegram, { max: 120 }),
      str(payload.whatsapp, { max: 120 }),
      str(payload.wechat, { max: 120 }),
      str(payload.address, { max: 255 }), str(payload.source, { max: 40 }) || 'store',
      level.id, level.name,
      score ? score.score_scale : null, score ? score.score_urgency : null,
      score ? score.score_payment : null, score ? score.score_difficulty : null,
      score ? score.total_score : null,
      customerType, gridType, riskLevel,
      owner.id, owner.name || null, actor.id || null, actor.name || null,
      str(payload.remark, { max: 500 })]
  );
  const [rows] = await conn.query('SELECT * FROM customers WHERE id = ?', [inserted.insertId]);
  await record(conn, {
    module: 'project', entity: 'customer', entityId: inserted.insertId,
    action: 'create', actor, after: rows[0],
  });
  return rows[0];
}

async function upsertLevelChangeRequest(conn, customer, level, user) {
  const [existing] = await conn.query(
    "SELECT id FROM customer_level_change_requests WHERE customer_id = ? AND status = 'pending_manager' LIMIT 1",
    [customer.id]
  );
  if (existing.length) {
    await conn.query(
      `UPDATE customer_level_change_requests
       SET new_level_id = ?, new_level_name = ?, requested_by = ?, requested_by_name = ?,
           created_at = NOW()
       WHERE id = ?`,
      [level.id, level.name, user.id, user.name, existing[0].id]
    );
    return existing[0].id;
  }
  const [inserted] = await conn.query(
    `INSERT INTO customer_level_change_requests
     (customer_id, customer_code, customer_name, store_id, old_level_id, old_level_name,
      new_level_id, new_level_name, requested_by, requested_by_name)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [customer.id, customer.code, customer.name, customer.store_id,
      customer.customer_level_id, customer.customer_level_name, level.id, level.name,
      user.id, user.name]
  );
  return inserted.insertId;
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
  if (storeFilter(user, 'store_id').sql) {
    const filter = storeFilter(user, 'store_id');
    if (Number(before.store_id) !== Number(filter.params[0])) fail('store_forbidden', 403);
  }
  // 店员只能编辑所属销售为本人的客户档案
  if (user.role === 'store_clerk' && Number(before.owner_user_id) !== Number(user.id)) {
    fail('customer_forbidden', 403);
  }
  const isClerk = user.role === 'store_clerk';
  const isManager = user.role === 'store_manager';
  const isAdminUser = user.role === 'admin';

  // 目标分级：评分优先，其次手选
  let desiredLevel = null;
  let score = null;
  if (hasScoreInput(payload)) {
    score = scorePayload(payload, before);
    desiredLevel = await resolveLevelByScore(db, score.total_score);
  } else if (payload.customer_level_id !== undefined) {
    desiredLevel = await resolveCustomerLevel(db, payload.customer_level_id);
  }
  const levelChanged = Boolean(desiredLevel)
    && Number(desiredLevel.id) !== Number(before.customer_level_id);
  // 店员改分级 → 店长审批；店长/管理员直接生效
  const levelNeedsApproval = isClerk && levelChanged;

  // 目标所属销售：店长和系统管理员均可直接修改
  let desiredOwner = null;
  let ownerChanged = false;
  if (payload.owner_user_id !== undefined && (isAdminUser || isManager)
    && Number(payload.owner_user_id) !== Number(before.owner_user_id)) {
    desiredOwner = await resolveCustomerOwner(db, before.store_id, payload.owner_user_id);
    ownerChanged = true;
  }

  const allow = ['name', 'phone', 'email', 'telegram', 'whatsapp', 'wechat', 'address', 'remark'];
  const sets = [];
  const params = [];
  for (const field of allow) {
    if (payload[field] !== undefined) {
      sets.push(`${field} = ?`);
      params.push(str(payload[field], { max: field === 'address' ? 255 : 120, field }));
    }
  }
  if (desiredLevel && !levelNeedsApproval) {
    if (score) {
      for (const field of SCORE_FIELDS) {
        sets.push(`${field} = ?`);
        params.push(score[field]);
      }
      sets.push('total_score = ?');
      params.push(score.total_score);
    }
    sets.push('customer_level_id = ?');
    params.push(desiredLevel.id);
    sets.push('customer_level_name = ?');
    params.push(desiredLevel.name);
  }
  if (ownerChanged) {
    sets.push('owner_user_id = ?', 'owner_user_name = ?');
    params.push(desiredOwner.id, desiredOwner.name || null);
  }
  if (payload.customer_type !== undefined) {
    sets.push('customer_type = ?');
    params.push(tagValue(payload, 'customer_type', CUSTOMER_TYPES, before, 'invalid_customer_type'));
  }
  if (payload.grid_type !== undefined) {
    sets.push('grid_type = ?');
    params.push(tagValue(payload, 'grid_type', GRID_TYPES, before, 'invalid_grid_type'));
  }
  if (payload.risk_level !== undefined) {
    sets.push('risk_level = ?');
    params.push(tagValue(payload, 'risk_level', RISK_LEVELS, before, 'invalid_risk_level'));
  }
  if (!sets.length && !levelNeedsApproval) badRequest('nothing_to_update');

  // 客户主信息变更后同步刷新所有关联线索
  const syncLeadInfo = ['name', 'phone', 'telegram', 'whatsapp', 'wechat']
    .some((field) => payload[field] !== undefined);

  const afterRowExtras = {};
  const afterRow = await withTransaction(db, async (conn) => {
    if (sets.length) {
      params.push(id);
      await conn.query(`UPDATE customers SET ${sets.join(', ')} WHERE id = ?`, params);
    }
    if (levelNeedsApproval) {
      const requestId = await upsertLevelChangeRequest(conn, before, desiredLevel, user);
      afterRowExtras.level_request_id = requestId;
      afterRowExtras.level_request_target_name = desiredLevel.name;
      await record(conn, {
        module: 'project', entity: 'customer', entityId: id, action: 'level_change_request',
        actor: { id: user.id, name: user.name }, before,
        after: { customer_level_id: desiredLevel.id, customer_level_name: desiredLevel.name },
      });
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
  Object.assign(afterRow, afterRowExtras);
  if (levelNeedsApproval) afterRow.level_change_requested = true;
  return afterRow;
}

/** 客户档案详情：店长/管理员可查看任意客户；店员仅可查看所属销售为本人的客户详情与订单。 */
async function getCustomerOrders(db, id, user) {
  const [rows] = await db.query('SELECT * FROM customers WHERE id = ? LIMIT 1', [id]);
  if (!rows.length) notFound('customer_not_found');
  const customer = rows[0];
  const filter = storeFilter(user, 'store_id');
  if (filter.sql && Number(customer.store_id) !== Number(filter.params[0])) fail('store_forbidden', 403);
  if (user.role === 'store_clerk' && Number(customer.owner_user_id) !== Number(user.id)) {
    fail('customer_forbidden', 403);
  }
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
// 客户分级
// ---------------------------------------------------------------------------
const LEVEL_STATUS = ['active', 'inactive'];

function parseId(value) {
  const num = Number(value);
  return Number.isInteger(num) && num > 0 ? num : null;
}

function levelStatus(value, fallback = 'active') {
  const status = str(value, { max: 20 });
  return LEVEL_STATUS.includes(status) ? status : fallback;
}

/** 校验并返回客户分级（仅启用状态可被客户引用）。 */
async function resolveCustomerLevel(db, value) {
  const levelId = parseId(value);
  if (!levelId) return { id: null, name: null };
  const [rows] = await db.query(
    "SELECT id, name FROM customer_levels WHERE id = ? AND status = 'active' LIMIT 1", [levelId]
  );
  if (!rows.length) badRequest('customer_level_not_found');
  return { id: rows[0].id, name: rows[0].name };
}

// 客户评分：四个维度各 25 分，总分 100；按总分自动匹配 A/B/C/D 分级
const SCORE_FIELDS = ['score_scale', 'score_urgency', 'score_payment', 'score_difficulty'];
const CUSTOMER_TYPES = ['residential', 'commercial'];
const GRID_TYPES = ['on_grid', 'off_grid', 'hybrid'];
const RISK_LEVELS = ['low', 'medium', 'high'];

function clampScore(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.min(25, Math.max(0, Math.round(num)));
}

function hasScoreInput(payload) {
  return SCORE_FIELDS.some((field) => payload[field] !== undefined
    && payload[field] !== null && payload[field] !== '');
}

/** 汇总四项评分；未传的维度按 0 分处理。 */
function scorePayload(payload, before = {}) {
  const values = {};
  let total = 0;
  for (const field of SCORE_FIELDS) {
    const raw = payload[field] !== undefined ? payload[field] : before[field];
    values[field] = clampScore(raw);
    total += values[field];
  }
  values.total_score = total;
  return values;
}

async function resolveLevelByScore(db, total) {
  const [rows] = await db.query(
    `SELECT id, name FROM customer_levels
     WHERE status = 'active' AND min_score IS NOT NULL AND max_score IS NOT NULL
       AND ? BETWEEN min_score AND max_score
     ORDER BY min_score DESC LIMIT 1`,
    [total]
  );
  return rows[0] ? { id: rows[0].id, name: rows[0].name } : { id: null, name: null };
}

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

async function listCustomerLevels(db, query = {}) {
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
    customer_count: 'customer_count', status: 'l.status', created_at: 'l.created_at',
  }, 'l.sort ASC, l.id ASC');
  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total FROM customer_levels l ${clause}`, params
  );
  const [items] = await db.query(
    `SELECT l.*, (SELECT COUNT(*) FROM customers c WHERE c.customer_level_id = l.id) AS customer_count
     FROM customer_levels l ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(items, total, page, pageSize);
}

async function customerLevelOptions(db) {
  const [items] = await db.query(
    `SELECT id, code, name, name_en, name_km, description, description_zh, description_en, description_km,
            min_score, max_score, recommended_package, response_hours, schedule_policy
     FROM customer_levels
     WHERE status = 'active' ORDER BY sort ASC, id ASC`
  );
  return { items };
}

async function createCustomerLevel(db, payload, user) {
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
  const recommendedPackage = str(payload.recommended_package, { max: 80, field: 'recommended_package' });
  const responseHours = optionalInt(payload.response_hours, 0, 720, 'invalid_response_hours');
  const schedulePolicy = str(payload.schedule_policy, { max: 255, field: 'schedule_policy' });

  return withTransaction(db, async (conn) => {
    const [dup] = await conn.query('SELECT id FROM customer_levels WHERE name = ? LIMIT 1', [name]);
    if (dup.length) conflict('customer_level_exists');
    const code = await nextCode(conn, 'customer_level', 'LV', { width: 4 });
    const [inserted] = await conn.query(
      `INSERT INTO customer_levels
       (code, name, name_en, name_km, description, description_zh, description_en, description_km,
        sort, min_score, max_score, recommended_package, response_hours, schedule_policy,
        status, created_by, created_by_name)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [code, name, nameEn, nameKm, description, descriptionZh, descriptionEn, descriptionKm,
        sort, minScore, maxScore, recommendedPackage, responseHours, schedulePolicy,
        status, user.id || null, user.name || null]
    );
    const [rows] = await conn.query('SELECT * FROM customer_levels WHERE id = ?', [inserted.insertId]);
    await record(conn, {
      module: 'project', entity: 'customer_level', entityId: inserted.insertId,
      action: 'create', actor: { id: user.id, name: user.name }, after: rows[0],
    });
    return rows[0];
  });
}

async function updateCustomerLevel(db, id, payload, user) {
  const levelId = parseId(id);
  if (!levelId) notFound('customer_level_not_found');
  const [rows] = await db.query('SELECT * FROM customer_levels WHERE id = ? LIMIT 1', [levelId]);
  if (!rows.length) notFound('customer_level_not_found');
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
    params.push(str(payload.recommended_package, { max: 80, field: 'recommended_package' }));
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
        'SELECT id FROM customer_levels WHERE name = ? AND id <> ? LIMIT 1', [nextName, levelId]
      );
      if (dup.length) conflict('customer_level_exists');
    }
    await conn.query(`UPDATE customer_levels SET ${sets.join(', ')} WHERE id = ?`, params);
    // 名称冗余在客户档案上，改名时同步，保证列表/详情展示一致
    if (nextName) {
      await conn.query(
        'UPDATE customers SET customer_level_name = ? WHERE customer_level_id = ?', [nextName, levelId]
      );
    }
    const [afterRows] = await conn.query('SELECT * FROM customer_levels WHERE id = ?', [levelId]);
    await record(conn, {
      module: 'project', entity: 'customer_level', entityId: levelId,
      action: 'update', actor: { id: user.id, name: user.name }, before, after: afterRows[0],
    });
    return afterRows[0];
  });
}

async function deleteCustomerLevel(db, id, user) {
  const levelId = parseId(id);
  if (!levelId) notFound('customer_level_not_found');
  const [rows] = await db.query('SELECT * FROM customer_levels WHERE id = ? LIMIT 1', [levelId]);
  if (!rows.length) notFound('customer_level_not_found');
  const [[{ total }]] = await db.query(
    'SELECT COUNT(*) AS total FROM customers WHERE customer_level_id = ?', [levelId]
  );
  if (Number(total) > 0) conflict('customer_level_in_use');
  await withTransaction(db, async (conn) => {
    await conn.query('DELETE FROM customer_levels WHERE id = ?', [levelId]);
    await record(conn, {
      module: 'project', entity: 'customer_level', entityId: levelId,
      action: 'delete', actor: { id: user.id, name: user.name }, before: rows[0],
    });
  });
  return { ok: true };
}

// ---------------------------------------------------------------------------
// 线索
// ---------------------------------------------------------------------------
const LEAD_STATUS = ['new', 'following', 'converted', 'lost'];

function leadStatusOf(value, fallback = 'new') {
  const status = str(value, { max: 20 });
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
  const contactName = str(payload.contact_name, { required: true, max: 120, field: 'contact_name' });
  const phone = str(payload.phone, { max: 40 });
  const telegram = str(payload.telegram, { max: 120 });
  const whatsapp = str(payload.whatsapp, { max: 120 });
  const wechat = str(payload.wechat, { max: 120 });
  const intent = str(payload.intent, { max: 1000, field: 'intent' });
  const status = leadStatusOf(payload.status);
  if (status === 'converted') badRequest('lead_convert_required');
  const remark = str(payload.remark, { max: 500 });
  const source = leadSourceOf(payload);
  const isClerk = user.role === 'store_clerk';

  return withTransaction(db, async (conn) => {
    const storeId = await resolveLeadStore(conn, payload.store_id, user);
    if (!storeId) badRequest('store_required');
    const claimStage = isClerk ? 'claimed' : (isAdmin(user) ? 'manager' : 'clerk');
    const mode = isClerk ? 'self' : 'public';
    const owner = isClerk ? { id: user.id, name: user.name } : null;

    // 关联已有客户时，线索表单信息直接取自客户主档；未匹配时可选择同时新建客户档案
    let customer = await resolveLeadCustomer(conn, payload.customer_id, user);
    const customerOwnerId = owner ? owner.id : (user.role === 'store_manager' ? user.id : null);
    if (!customer && payload.create_customer && customerOwnerId) {
      customer = await createCustomer(conn, {
        name: contactName,
        phone,
        telegram,
        whatsapp,
        wechat,
        store_id: storeId,
        owner_user_id: customerOwnerId,
        source: 'lead',
      }, user);
    }
    const finalName = customer ? customer.name : contactName;
    const finalPhone = customer ? (customer.phone || '') : (phone || '');
    const finalTelegram = customer ? customer.telegram : telegram;
    const finalWhatsapp = customer ? customer.whatsapp : whatsapp;
    const finalWechat = customer ? customer.wechat : wechat;

    // 同门店同电话未流失线索视为重复，避免重复抢客
    if (finalPhone) {
      const [dup] = await conn.query(
        "SELECT id, lead_no FROM leads WHERE store_id = ? AND phone = ? AND status <> 'lost' LIMIT 1",
        [storeId, finalPhone]
      );
      if (dup.length) conflict('lead_duplicate');
    }

    const leadNo = await nextCode(conn, 'lead', 'LD', { period: dayPeriod(), separator: '-', width: 4 });
    const [inserted] = await conn.query(
      `INSERT INTO leads
       (lead_no, store_id, contact_name, phone, telegram, whatsapp, wechat, intent, status, lead_mode, claim_stage, source,
        owner_user_id, owner_user_name, claimed_by, claimed_by_name, claimed_at,
        customer_id, remark, created_by, created_by_name)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [leadNo, storeId, finalName, finalPhone, finalTelegram, finalWhatsapp, finalWechat,
        intent, status, mode, claimStage, source,
        owner ? owner.id : null, owner ? owner.name : null,
        isClerk ? user.id : null, isClerk ? user.name : null, isClerk ? new Date() : null,
        customer ? customer.id : null, remark, user.id, user.name]
    );
    const [rows] = await conn.query('SELECT * FROM leads WHERE id = ?', [inserted.insertId]);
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
    if (lead.status === 'converted' || lead.status === 'lost') fail('lead_claim_unavailable', 409);

    if (user.role === 'store_manager') {
      if (lead.claim_stage !== 'manager') fail('lead_claim_stage_invalid', 409);
      await conn.query(
        `UPDATE leads SET claim_stage = 'clerk',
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
      if (lead.status === 'converted' || lead.status === 'lost') fail('lead_claim_unavailable', 409);
      await conn.query(
        `UPDATE leads SET owner_user_id = ?, owner_user_name = ?, claim_stage = 'claimed',
           claimed_by = ?, claimed_by_name = ?, claimed_at = NOW()
         WHERE id = ? AND owner_user_id IS NULL`,
        [request.requested_by, request.requested_by_name,
          request.requested_by, request.requested_by_name, lead.id]
      );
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
  if (query.owner_user_id) { where.push('l.owner_user_id = ?'); params.push(Number(query.owner_user_id)); }
  if (query.lead_mode) { where.push('l.lead_mode = ?'); params.push(String(query.lead_mode)); }
  if (query.claim_stage) { where.push('l.claim_stage = ?'); params.push(String(query.claim_stage)); }
  if (query.source) { where.push('l.source = ?'); params.push(String(query.source)); }
  if (String(query.unassigned || '') === '1') where.push('l.owner_user_id IS NULL');
  if (query.store_id && isAdmin(user)) { where.push('l.store_id = ?'); params.push(Number(query.store_id)); }
  if (query.keyword) {
    where.push('(l.lead_no LIKE ? OR l.contact_name LIKE ? OR l.phone LIKE ? OR l.intent LIKE ?)');
    const like = `%${query.keyword}%`;
    params.push(like, like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const order = sortClause(query, {
    id: 'l.id', lead_no: 'l.lead_no', contact_name: 'l.contact_name', phone: 'l.phone',
    telegram: 'l.telegram',
    whatsapp: 'l.whatsapp',
    wechat: 'l.wechat',
    status: 'l.status', owner_user_name: 'l.owner_user_name', created_at: 'l.created_at',
  }, 'l.id DESC');
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM leads l ${clause}`, params);
  const [items] = await db.query(
    `SELECT l.*, s.name AS store_name, c.code AS customer_code,
            (SELECT r.id FROM lead_claim_requests r
             WHERE r.lead_id = l.id AND r.status = 'pending'
             ORDER BY r.id DESC LIMIT 1) AS pending_claim_request_id,
            (SELECT r.requested_by_name FROM lead_claim_requests r
             WHERE r.lead_id = l.id AND r.status = 'pending'
             ORDER BY r.id DESC LIMIT 1) AS pending_claim_by_name
     FROM leads l
     LEFT JOIN stores s ON s.id = l.store_id
     LEFT JOIN customers c ON c.id = l.customer_id
     ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(items, total, page, pageSize);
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
  if (user.role === 'store_manager' && Number(customer.store_id) !== Number(user.store_id)) {
    fail('store_forbidden', 403);
  }
  if (user.role === 'store_clerk' && Number(customer.owner_user_id) !== Number(user.id)) {
    fail('customer_forbidden', 403);
  }
  return customer;
}

async function getLeadDetail(db, id, user) {
  const lead = await getLeadRaw(db, id);
  assertLead(user, lead);
  const [followups] = await db.query(
    `SELECT id, content, status, next_follow_at, created_by, created_by_name, created_at
     FROM lead_followups WHERE lead_id = ? ORDER BY id DESC`, [lead.id]
  );
  const [stores] = lead.store_id
    ? await db.query('SELECT name FROM stores WHERE id = ? LIMIT 1', [lead.store_id])
    : [[]];
  let customer = null;
  if (lead.customer_id) {
    const [rows] = await db.query(
      'SELECT id, code, name, phone, email, address FROM customers WHERE id = ? LIMIT 1', [lead.customer_id]
    );
    customer = rows[0] || null;
  }
  return {
    lead: { ...lead, store_name: stores[0] ? stores[0].name : null },
    followups,
    customer,
  };
}

async function updateLead(db, id, payload, user) {
  const lead = await getLeadRaw(db, id);
  assertLead(user, lead);
  if (lead.status === 'converted') fail('lead_already_converted', 409);
  if (user.role === 'store_clerk' && !lead.owner_user_id) fail('lead_claim_required', 409);

  const sets = [];
  const params = [];
  if (payload.contact_name !== undefined) {
    sets.push('contact_name = ?');
    params.push(str(payload.contact_name, { required: true, max: 120, field: 'contact_name' }));
  }
  if (payload.phone !== undefined) {
    sets.push('phone = ?');
    params.push(str(payload.phone, { max: 40 }));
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
  if (payload.intent !== undefined) {
    sets.push('intent = ?');
    params.push(str(payload.intent, { max: 1000, field: 'intent' }));
  }
  if (payload.status !== undefined) {
    const status = leadStatusOf(payload.status, lead.status);
    if (status === 'converted') badRequest('lead_convert_required');
    sets.push('status = ?');
    params.push(status);
  }
  // 线索所属门店仅系统管理员可修改；门店变更后回到新门店的店员认领池
  let storeChanged = false;
  let ownerAssigned = false;
  let assignedClerkId = null;
  if (payload.store_id !== undefined && Number(payload.store_id) !== Number(lead.store_id)) {
    if (!isAdmin(user)) fail('lead_store_change_forbidden', 403);
    const newStoreId = Number(payload.store_id || 0);
    if (!newStoreId) badRequest('store_required');
    const [stores] = await db.query('SELECT id FROM stores WHERE id = ? LIMIT 1', [newStoreId]);
    if (!stores.length) badRequest('store_not_found');
    sets.push('store_id = ?', "lead_mode = 'public'", "claim_stage = 'clerk'",
      'owner_user_id = NULL', 'owner_user_name = NULL',
      'claimed_by = NULL', 'claimed_by_name = NULL', 'claimed_at = NULL');
    params.push(newStoreId);
    storeChanged = true;
  }
  if (payload.owner_user_id !== undefined && !storeChanged) {
    if (user.role === 'store_clerk') {
      // 店员只能保持本人负责人，不能改派
      if (payload.owner_user_id !== null
        && Number(payload.owner_user_id) !== Number(lead.owner_user_id)) {
        fail('lead_owner_change_forbidden', 403);
      }
    } else if (isAdmin(user) || user.role === 'store_manager') {
      // 店长/管理员可把线索退回公共池，或重新分配
      if (payload.owner_user_id === null || payload.owner_user_id === '') {
        sets.push('owner_user_id = NULL', 'owner_user_name = NULL',
          "claim_stage = 'clerk'",
          'claimed_by = NULL', 'claimed_by_name = NULL', 'claimed_at = NULL');
      } else {
        const owner = await resolveLeadOwner(db, payload, user);
        sets.push('owner_user_id = ?', 'owner_user_name = ?', "claim_stage = 'claimed'");
        params.push(owner.id, owner.name);
        ownerAssigned = true;
        if (owner.role === 'store_clerk' && Number(owner.id) !== Number(lead.owner_user_id)) {
          assignedClerkId = Number(owner.id);
        }
        // 管理员跨门店指派时同步线索归属门店，保证数据权限一致
        if (isAdmin(user) && owner.store_id) {
          sets.push('store_id = ?');
          params.push(owner.store_id);
        }
      }
    } else {
      fail('lead_owner_change_forbidden', 403);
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
    await record(conn, {
      module: 'project', entity: 'lead', entityId: lead.id,
      action: 'update', actor: { id: user.id, name: user.name }, before: lead, after: afterRows[0],
    });
    return afterRows[0];
  });
  if (assignedClerkId) updated.owner_assigned_clerk_id = assignedClerkId;
  return updated;
}

/** 删除线索：管理员全部；店长本门店全部；店员本人负责的线索。 */
async function deleteLead(db, id, user) {
  const lead = await getLeadRaw(db, id);
  assertLead(user, lead);
  if (user.role === 'store_clerk' && !lead.owner_user_id) fail('lead_claim_required', 409);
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
  assertLead(user, lead);
  if (lead.status === 'converted') fail('lead_already_converted', 409);
  if (user.role === 'store_clerk' && !lead.owner_user_id) fail('lead_claim_required', 409);

  const content = str(payload.content, { required: true, max: 1000, field: 'content' });
  const nextFollowAt = str(payload.next_follow_at, { max: 20 });
  let status = null;
  if (payload.status !== undefined) {
    status = leadStatusOf(payload.status, lead.status);
    if (status === 'converted') badRequest('lead_convert_required');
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

/** 线索转客户：同一事务内建档并回写线索状态，保证不会重复转客户。 */
async function convertLeadToCustomer(db, id, payload, user) {
  const lead = await getLeadRaw(db, id);
  assertLead(user, lead);
  if (lead.status === 'converted') fail('lead_already_converted', 409);
  if (user.role === 'store_clerk' && !lead.owner_user_id) fail('lead_claim_required', 409);

  return withTransaction(db, async (conn) => {
    const [locked] = await conn.query('SELECT * FROM leads WHERE id = ? FOR UPDATE', [lead.id]);
    if (!locked.length) notFound('lead_not_found');
    const current = locked[0];
    if (current.status === 'converted') fail('lead_already_converted', 409);

    const storeId = current.store_id || user.store_id;
    if (!storeId) badRequest('store_required');

    // 创建线索时已匹配到客户主表，转化时直接复用该客户档案，避免重复建档
    if (current.customer_id) {
      const [customers] = await conn.query(
        'SELECT id, code, name FROM customers WHERE id = ? LIMIT 1', [current.customer_id]
      );
      if (customers.length) {
        const customer = customers[0];
        await conn.query(
          "UPDATE leads SET status = 'converted', converted_at = NOW() WHERE id = ?", [current.id]
        );
        await conn.query(
          `INSERT INTO lead_followups (lead_id, content, status, created_by, created_by_name)
           VALUES (?,?,?,?,?)`,
          [current.id, `线索已转为客户 ${customer.code}`, 'converted', user.id, user.name]
        );
        await record(conn, {
          module: 'project', entity: 'lead', entityId: current.id, action: 'convert',
          actor: { id: user.id, name: user.name },
          before: { status: current.status },
          after: { status: 'converted', customer_id: customer.id, customer_code: customer.code },
        });
        return {
          lead_id: Number(current.id), status: 'converted',
          customer_id: customer.id, customer_code: customer.code, customer_name: customer.name,
        };
      }
    }

    const name = str(payload.name, { max: 120 }) || current.contact_name;
    const score = hasScoreInput(payload) ? scorePayload(payload) : null;
    const level = score
      ? await resolveLevelByScore(conn, score.total_score)
      : await resolveCustomerLevel(conn, payload.customer_level_id);
    const customerType = tagValue(payload, 'customer_type', CUSTOMER_TYPES, {}, 'invalid_customer_type');
    const gridType = tagValue(payload, 'grid_type', GRID_TYPES, {}, 'invalid_grid_type');
    const riskLevel = tagValue(payload, 'risk_level', RISK_LEVELS, {}, 'invalid_risk_level');
    const code = await nextCode(conn, 'customer', 'CUS', { width: 4 });
    const [inserted] = await conn.query(
      `INSERT INTO customers
       (code, store_id, name, phone, email, telegram, whatsapp, wechat,
        address, source, customer_level_id, customer_level_name,
        score_scale, score_urgency, score_payment, score_difficulty, total_score,
        customer_type, grid_type, risk_level, owner_user_id, owner_user_name, created_by, created_by_name, remark)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [code, storeId, name, current.phone || null, str(payload.email, { max: 120 }),
        payload.telegram !== undefined
          ? str(payload.telegram, { max: 120 })
          : (current.telegram || null),
        payload.whatsapp !== undefined
          ? str(payload.whatsapp, { max: 120 })
          : (current.whatsapp || null),
        payload.wechat !== undefined
          ? str(payload.wechat, { max: 120 })
          : (current.wechat || null),
        str(payload.address, { max: 255 }), 'lead', level.id, level.name,
        score ? score.score_scale : null, score ? score.score_urgency : null,
        score ? score.score_payment : null, score ? score.score_difficulty : null,
        score ? score.total_score : null,
        customerType, gridType, riskLevel,
        current.owner_user_id || user.id, current.owner_user_name || user.name,
        current.owner_user_id || user.id, current.owner_user_name || user.name,
        str(payload.remark, { max: 500 })]
    );
    await conn.query(
      "UPDATE leads SET status = 'converted', customer_id = ?, converted_at = NOW() WHERE id = ?",
      [inserted.insertId, current.id]
    );
    await conn.query(
      `INSERT INTO lead_followups (lead_id, content, status, created_by, created_by_name)
       VALUES (?,?,?,?,?)`,
      [current.id, `线索已转为客户 ${code}`, 'converted', user.id, user.name]
    );
    await record(conn, {
      module: 'project', entity: 'lead', entityId: current.id, action: 'convert',
      actor: { id: user.id, name: user.name },
      before: { status: current.status },
      after: { status: 'converted', customer_id: inserted.insertId, customer_code: code },
    });
    await record(conn, {
      module: 'project', entity: 'customer', entityId: inserted.insertId, action: 'create',
      actor: { id: user.id, name: user.name },
      after: { code, name, source: 'lead', lead_id: Number(current.id) },
    });
    return {
      lead_id: Number(current.id), status: 'converted',
      customer_id: inserted.insertId, customer_code: code, customer_name: name,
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
  if (query.status) { where.push('p.status = ?'); params.push(query.status); }
  if (query.store_id && isAdmin(user)) { where.push('p.store_id = ?'); params.push(Number(query.store_id)); }
  if (query.keyword) {
    where.push('(p.project_no LIKE ? OR p.customer_name LIKE ? OR p.customer_phone LIKE ?)');
    const like = `%${query.keyword}%`;
    params.push(like, like, like);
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
    `SELECT p.*, s.code AS store_code, s.name AS store_name
     FROM projects p LEFT JOIN stores s ON s.id = p.store_id
     ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(items, total, page, pageSize);
}

async function getProjectRaw(db, id) {
  const [rows] = await db.query(
    `SELECT p.*, s.code AS store_code, s.name AS store_name
     FROM projects p LEFT JOIN stores s ON s.id = p.store_id WHERE p.id = ? LIMIT 1`,
    [id]
  );
  if (!rows.length) notFound('project_not_found');
  return rows[0];
}

async function getProject(db, id, user) {
  const project = await getProjectRaw(db, id);
  assertProject(user, project);
  return project;
}

/** 按项目编号查项目（供 Agent 等内部调用，不绕过数据权限）。 */
async function getProjectByNo(db, projectNo) {
  const [rows] = await db.query('SELECT * FROM projects WHERE project_no = ? LIMIT 1', [projectNo]);
  return rows[0] || null;
}

async function getProjectBundle(db, id, user) {
  const project = await getProject(db, id, user);
  const [customers] = project.customer_id
    ? await db.query('SELECT * FROM customers WHERE id = ? LIMIT 1', [project.customer_id])
    : [[]];
  const [surveys] = await db.query('SELECT * FROM surveys WHERE project_id = ? LIMIT 1', [id]);
  const [quotes] = await db.query('SELECT * FROM quotes WHERE project_id = ? ORDER BY version DESC, id DESC', [id]);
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
  return {
    project,
    customer: customers[0] || null,
    survey: surveys[0] || null,
    structural_quote: structuralQuote,
    quotes,
    contract: contracts[0] || null,
    payment_plans: plans,
    construction: constructions[0] || null,
    construction_logs: logs,
    acceptance: acceptances[0] || null,
    warranty: warranties[0] || null,
  };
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
 * 售前商机：从已有客户发起，不关联销售单。
 */
async function createOpportunity(db, payload, user) {
  const customerId = Number(payload.customer_id);
  if (!customerId) badRequest('customer_required');
  return withTransaction(db, async (conn) => {
    const [customers] = await conn.query('SELECT * FROM customers WHERE id = ? LIMIT 1', [customerId]);
    if (!customers.length) notFound('customer_not_found');
    const customer = customers[0];
    if (storeFilter(user, 'store_id').sql && Number(customer.store_id) !== Number(user.store_id)) {
      fail('store_forbidden', 403);
    }
    const capacity = money(payload.capacity_kw, 0);
    if (capacity <= 0) badRequest('invalid_capacity_kw');
    // 项目归属门店取创建者所属门店；管理员无门店时回退客户所属门店
    const storeId = user.store_id || customer.store_id;
    if (!storeId) badRequest('store_required');

    const projectNo = await nextProjectNo(conn);
    const requirements = str(payload.requirements, { max: 1000, field: 'requirements' });
    const [inserted] = await conn.query(
      `INSERT INTO projects
       (project_no, sales_order_id, store_id, customer_id, customer_name, customer_phone, customer_address,
        capacity_kw, system_type, status, sales_user_id, sales_user_name, requirements, remark, created_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [projectNo, null, storeId, customer.id, customer.name, customer.phone || null,
        str(payload.customer_address, { max: 255 }) || customer.address || null,
        capacity, str(payload.system_type, { max: 30 }) || 'roof', STATUS.CREATED,
        user.id, user.name, requirements, str(payload.remark, { max: 500 }), user.id]
    );
    await record(conn, {
      module: 'project', entity: 'opportunity', entityId: inserted.insertId, action: 'create',
      actor: { id: user.id, name: user.name },
      after: { project_no: projectNo, customer_id: customer.id, capacity_kw: capacity },
    });
    return { id: inserted.insertId, project_no: projectNo, status: STATUS.CREATED };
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
  if (payload.system_type !== undefined) {
    sets.push('system_type = ?');
    params.push(str(payload.system_type, { max: 30 }) || 'roof');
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
async function saveSurvey(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.CREATED, STATUS.SURVEYING]);

  let engineerId = null;
  let engineerUserId = project.surveyor_id;
  let engineerName = project.surveyor_name;
  if (payload.engineer_id) {
    const [rows] = await db.query('SELECT * FROM engineers WHERE id = ? AND status = ? LIMIT 1', [payload.engineer_id, 'active']);
    if (!rows.length) badRequest('engineer_not_found');
    if (!rows[0].user_id) badRequest('engineer_account_required');
    const [scoped] = await db.query(
      'SELECT 1 FROM user_stores WHERE user_id = ? AND store_id = ? LIMIT 1',
      [rows[0].user_id, project.store_id]
    );
    if (!scoped.length) badRequest('engineer_store_forbidden');
    engineerId = rows[0].id;
    engineerUserId = rows[0].user_id;
    engineerName = rows[0].name;
  } else if (isEngineer(user)) {
    engineerUserId = user.id;
    engineerName = user.name;
  }
  if (!engineerUserId) badRequest('engineer_required');

  return withTransaction(db, async (conn) => {
    const [existing] = await conn.query('SELECT * FROM surveys WHERE project_id = ? LIMIT 1', [projectId]);
    const photoIds = JSON.stringify(Array.isArray(payload.photo_ids) ? payload.photo_ids : []);
    let survey;
    if (existing.length) {
      await conn.query(
        `UPDATE surveys SET engineer_id = ?, engineer_name = ?, survey_date = ?, roof_type = ?, roof_area = ?,
         roof_condition = ?, grid_phase = ?, meter_no = ?, remarks = ?, photo_ids = ?
         WHERE id = ?`,
        [engineerId, engineerName, str(payload.survey_date, { max: 20 }), str(payload.roof_type, { max: 40 }),
          money(payload.roof_area, 0), str(payload.roof_condition, { max: 255 }), str(payload.grid_phase, { max: 20 }),
          str(payload.meter_no, { max: 80 }), str(payload.remarks, { max: 1000 }), photoIds, existing[0].id]
      );
      survey = { id: existing[0].id };
      await record(conn, {
        module: 'project', entity: 'survey', entityId: existing[0].id, action: 'update',
        actor: { id: user.id, name: user.name }, before: existing[0], after: { ...existing[0], ...payload, photo_ids: photoIds },
      });
    } else {
      const surveyNo = await nextCode(conn, 'survey', 'SV', { period: dayPeriod(), separator: '-', width: 4 });
      const [inserted] = await conn.query(
        `INSERT INTO surveys
         (project_id, survey_no, engineer_id, engineer_name, survey_date, roof_type, roof_area, roof_condition,
          grid_phase, meter_no, remarks, photo_ids, status, created_by)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [projectId, surveyNo, engineerId, engineerName, str(payload.survey_date, { max: 20 }) || today(),
          str(payload.roof_type, { max: 40 }), money(payload.roof_area, 0), str(payload.roof_condition, { max: 255 }),
          str(payload.grid_phase, { max: 20 }), str(payload.meter_no, { max: 80 }),
          str(payload.remarks, { max: 1000 }), photoIds, 'draft', user.id]
      );
      survey = { id: inserted.insertId, survey_no: surveyNo };
      await record(conn, {
        module: 'project', entity: 'survey', entityId: inserted.insertId, action: 'create',
        actor: { id: user.id, name: user.name }, after: { project_id: projectId, survey_no: surveyNo },
      });
    }
    await conn.query(
      'UPDATE projects SET surveyor_id = ?, surveyor_name = ?, status = ? WHERE id = ?',
      [engineerUserId, engineerName, STATUS.SURVEYING, projectId]
    );
    return survey;
  });
}

async function submitSurvey(db, projectId, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.SURVEYING]);
  if (isEngineer(user) && Number(project.surveyor_id) !== Number(user.id)) fail('surveyor_forbidden', 403);
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM surveys WHERE project_id = ? LIMIT 1', [projectId]);
    if (!rows.length) badRequest('survey_required');
    await conn.query("UPDATE surveys SET status = 'submitted', submitted_at = NOW() WHERE id = ?", [rows[0].id]);
    await conn.query('UPDATE projects SET status = ? WHERE id = ?', [STATUS.SURVEYED, projectId]);
    await record(conn, {
      module: 'project', entity: 'survey', entityId: rows[0].id, action: 'submit',
      actor: { id: user.id, name: user.name }, after: { status: 'submitted' },
    });
    return { project_status: STATUS.SURVEYED };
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
  const items = Array.isArray(payload.items) ? payload.items : [];
  if (!items.length) badRequest('quote_items_required');
  for (const item of items) {
    if (!Number(item.product_id)) badRequest('product_id_required');
  }
  const productIds = [...new Set(items.map((item) => Number(item.product_id)))];
  const [products] = await db.query(
    `SELECT * FROM products WHERE id IN (${productIds.map(() => '?').join(',')})`, productIds
  );
  const productMap = new Map(products.map((product) => [Number(product.id), product]));
  const snapshotIds = products
    .filter((product) => product.product_type === 'package' || product.product_type === 'combination')
    .map((product) => Number(product.id));
  const snapshotMap = snapshotIds.length ? await pdmService.packageSnapshot(db, snapshotIds) : new Map();

  // 单价/名称/单位以产品资料为准，客户传入的价格不参与计算
  const normalized = items.map((item) => {
    const product = productMap.get(Number(item.product_id));
    if (!product) badRequest('product_not_found');
    const qtyValue = qty(item.qty);
    const unitPrice = Number(product.sale_price);
    const isExpandable = product.product_type === 'package' || product.product_type === 'combination';
    const components = isExpandable ? (snapshotMap.get(Number(product.id)) || []) : [];
    return {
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
    };
  });
  // 已审批通过的结构工程报价自动并入新版方案报价
  const structuralItems = await approvedStructuralQuoteItems(db, projectId);
  const quoteItems = normalized.concat(structuralItems);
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
  const isSurveyor = ['electrical_engineer', 'structural_engineer'].includes(user.role)
    && Number(project.surveyor_id) === Number(user.id);
  if (!isSurveyor) fail('structural_quote_edit_forbidden', 403);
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
    const merged = baseItems.filter((item) => !item.structural).concat(structuralItems);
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
// 合同 + 收款计划
// ---------------------------------------------------------------------------
async function signContract(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.QUOTED]);
  const [approved] = await db.query(
    "SELECT * FROM quotes WHERE project_id = ? AND status = 'approved' ORDER BY id DESC LIMIT 1", [projectId]
  );
  const amount = money(payload.amount, approved.length ? Number(approved[0].final_amount) : 0);
  if (amount <= 0) badRequest('contract_amount_required');
  const depositRatio = money(payload.deposit_ratio, 30);
  if (depositRatio <= 0 || depositRatio >= 100) badRequest('invalid_deposit_ratio');

  return withTransaction(db, async (conn) => {
    const [existing] = await conn.query('SELECT id FROM contracts WHERE project_id = ? LIMIT 1', [projectId]);
    if (existing.length) fail('contract_exists', 409);
    const contractNo = await nextCode(conn, 'contract', 'CT', { period: monthPeriod(), separator: '-', width: 4 });
    const [inserted] = await conn.query(
      `INSERT INTO contracts (project_id, contract_no, amount, deposit_ratio, signed_at, file_id, status, created_by)
       VALUES (?,?,?,?,?,?,?,?)`,
      [projectId, contractNo, amount, depositRatio, str(payload.signed_at, { max: 20 }) || today(),
        payload.file_id || null, 'signed', user.id]
    );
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
        [projectId, inserted.insertId, index + 1, ratios[index].name, ratios[index].ratio, planAmount, (index + 1) * 15]
      );
      planRows.push({ id: plan.insertId, name: ratios[index].name, ratio: ratios[index].ratio, amount: planAmount });
    }
    await conn.query('UPDATE projects SET contract_amount = ?, status = ? WHERE id = ?', [amount, STATUS.CONTRACTED, projectId]);
    await record(conn, {
      module: 'project', entity: 'contract', entityId: inserted.insertId, action: 'sign',
      actor: { id: user.id, name: user.name }, after: { contract_no: contractNo, amount, deposit_ratio: depositRatio },
    });
    return { id: inserted.insertId, contract_no: contractNo, amount, plans: planRows, project_status: STATUS.CONTRACTED };
  });
}

// ---------------------------------------------------------------------------
// 施工
// ---------------------------------------------------------------------------
async function startConstruction(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.CONTRACTED, STATUS.MATERIAL_ISSUED]);

  let captainId = payload.captain_user_id ? Number(payload.captain_user_id) : null;
  let captainName = null;
  const crewId = payload.crew_id ? Number(payload.crew_id) : null;
  if (crewId) {
    const [crews] = await db.query('SELECT * FROM crews WHERE id = ? LIMIT 1', [crewId]);
    if (!crews.length) badRequest('crew_not_found');
    if (!captainId) captainId = crews[0].captain_user_id;
    captainName = crews[0].leader_name;
  }
  if (captainId) {
    const [users] = await db.query("SELECT * FROM users WHERE id = ? AND role = 'construction_captain' LIMIT 1", [captainId]);
    if (!users.length) badRequest('captain_not_found');
    captainName = users[0].name;
  } else {
    badRequest('captain_required');
  }

  return withTransaction(db, async (conn) => {
    const [existing] = await conn.query('SELECT id FROM constructions WHERE project_id = ? LIMIT 1', [projectId]);
    if (existing.length) {
      await conn.query(
        `UPDATE constructions SET captain_user_id = ?, captain_name = ?, crew_id = ?, start_date = ?, status = 'in_progress'
         WHERE project_id = ?`,
        [captainId, captainName, crewId, str(payload.start_date, { max: 20 }) || today(), projectId]
      );
    } else {
      await conn.query(
        `INSERT INTO constructions (project_id, captain_user_id, captain_name, crew_id, start_date, progress, status)
         VALUES (?,?,?,?,?,0,'in_progress')`,
        [projectId, captainId, captainName, crewId, str(payload.start_date, { max: 20 }) || today()]
      );
    }
    await conn.query(
      'UPDATE projects SET captain_user_id = ?, captain_name = ?, crew_id = ?, status = ? WHERE id = ?',
      [captainId, captainName, crewId, STATUS.CONSTRUCTING, projectId]
    );
    await record(conn, {
      module: 'project', entity: 'construction', entityId: projectId, action: 'assign',
      actor: { id: user.id, name: user.name }, after: { captain_user_id: captainId, captain_name: captainName },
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
// 验收 + 并网
// ---------------------------------------------------------------------------
async function createAcceptance(db, projectId, payload, user) {
  const project = await getProject(db, projectId, user);
  assertStatus(project, [STATUS.CONSTRUCTED, STATUS.ACCEPTED]);
  const gridStatus = ['pending', 'submitted', 'connected'].includes(payload.grid_status)
    ? payload.grid_status : 'pending';
  const nextStatus = gridStatus === 'connected' ? STATUS.GRID_CONNECTED : STATUS.ACCEPTED;

  return withTransaction(db, async (conn) => {
    const [existing] = await conn.query('SELECT * FROM acceptances WHERE project_id = ? LIMIT 1', [projectId]);
    const docIds = JSON.stringify(Array.isArray(payload.doc_ids) ? payload.doc_ids : []);
    let id;
    if (existing.length) {
      await conn.query(
        `UPDATE acceptances SET result = ?, accepted_at = ?, grid_status = ?, grid_connection_no = ?, doc_ids = ?, remark = ?
         WHERE id = ?`,
        [payload.result === 'failed' ? 'failed' : 'passed', str(payload.accepted_at, { max: 20 }) || today(),
          gridStatus, str(payload.grid_connection_no, { max: 80 }), docIds,
          str(payload.remark, { max: 500 }), existing[0].id]
      );
      id = existing[0].id;
    } else {
      const acceptanceNo = await nextCode(conn, 'acceptance', 'AC', { period: dayPeriod(), separator: '-', width: 4 });
      const [inserted] = await conn.query(
        `INSERT INTO acceptances
         (project_id, acceptance_no, result, accepted_at, grid_status, grid_connection_no, doc_ids, remark, created_by)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        [projectId, acceptanceNo, payload.result === 'failed' ? 'failed' : 'passed',
          str(payload.accepted_at, { max: 20 }) || today(), gridStatus,
          str(payload.grid_connection_no, { max: 80 }), docIds, str(payload.remark, { max: 500 }), user.id]
      );
      id = inserted.insertId;
    }
    await conn.query('UPDATE projects SET status = ? WHERE id = ?', [nextStatus, projectId]);
    // 验收属于关键变更，必须留审计
    await record(conn, {
      module: 'project', entity: 'acceptance', entityId: id, action: 'accept',
      actor: { id: user.id, name: user.name },
      after: { project_id: projectId, grid_status: gridStatus, project_status: nextStatus },
    });
    return { id, grid_status: gridStatus, project_status: nextStatus };
  });
}

// ---------------------------------------------------------------------------
// 质保（尾款结清后自动登记）
// ---------------------------------------------------------------------------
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
  await record(conn, {
    module: 'project', entity: 'project', entityId: projectId, action: 'settle',
    actor, before: { status: project.status }, after: { status: STATUS.SETTLED },
  });
  return warranty;
}

async function statusSummary(db, user) {
  const filter = projectFilter(user, 'p');
  const where = filter.sql ? `WHERE ${filter.sql}` : '';
  const [rows] = await db.query(
    `SELECT p.status, COUNT(*) AS total FROM projects p ${where} GROUP BY p.status`,
    filter.params
  );
  return rows;
}

module.exports = {
  STATUS,
  listCustomers, createCustomer, updateCustomer, deleteCustomer, getCustomerOrders,
  requestCustomerDelete, listCustomerDeleteRequests, reviewCustomerDeleteRequest,
  listCustomerOwners,
  listCustomerLevelChangeRequests, reviewCustomerLevelChangeRequest,
  listCustomerOwnerChangeRequests, reviewCustomerOwnerChangeRequest,
  listCustomerLevels, customerLevelOptions, createCustomerLevel, updateCustomerLevel, deleteCustomerLevel,
  listLeads, listLeadOwners, createLead, claimLead, getLeadDetail, updateLead, deleteLead, addLeadFollowup, convertLeadToCustomer,
  reviewLeadClaimRequest,
  getStructuralQuote, saveStructuralQuote, submitStructuralQuote, reviewStructuralQuote,
  listProjects, getProjectRaw, getProject, getProjectByNo, getProjectBundle, createFromOrder,
  createOpportunity, updateProjectBasics,
  saveSurvey, submitSurvey,
  createQuote, approveQuote, rejectQuote,
  signContract,
  startConstruction, addConstructionLog, completeConstruction,
  markMaterialIssued,
  createAcceptance,
  markSettled, statusSummary,
};
