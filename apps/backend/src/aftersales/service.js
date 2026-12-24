'use strict';

const { withTransaction } = require('../common/db');
const { nextCode, dayPeriod } = require('../common/codes');
const { record } = require('../common/audit');
const {
  badRequest, notFound, fail, money, str, pageParams, paged, sortClause,
} = require('../common/http');
const { storeFilter, assertStore, isAdmin } = require('../common/scope');
const projectService = require('../project/service');
const { phoneKeywordCondition } = require('../common/phone');

const MODULE = 'aftersales';
const ENGINEER_ROLES = ['electrical_engineer', 'structural_engineer', 'construction_captain'];

function isFieldRole(user) { return ENGINEER_ROLES.includes(user.role); }
function isStoreRole(user) { return ['store_manager', 'store_clerk'].includes(user.role); }

/**
 * 售后数据范围：
 *   - 管理员：全部
 *   - 店长 / 店员：本门店
 *   - 工程师 / 施工队长：仅指派给自己的请求与工单
 */
function requestScope(user, alias = 'r') {
  if (user.role === 'admin') return { sql: '', params: [] };
  if (isStoreRole(user)) return { sql: `${alias}.store_id = ?`, params: [user.store_id] };
  if (isFieldRole(user)) return { sql: `${alias}.assigned_to = ?`, params: [user.id] };
  return { sql: '1 = 0', params: [] };
}

function orderScope(user, alias = 'o') {
  if (user.role === 'admin') return { sql: '', params: [] };
  if (isStoreRole(user)) return { sql: `${alias}.store_id = ?`, params: [user.store_id] };
  if (isFieldRole(user)) return { sql: `${alias}.engineer_id = ?`, params: [user.id] };
  return { sql: '1 = 0', params: [] };
}

function canAccessRequest(user, request) {
  if (!user || !request) return false;
  if (user.role === 'admin') return true;
  if (isStoreRole(user)) return Number(request.store_id) === Number(user.store_id);
  if (isFieldRole(user)) return Number(request.assigned_to) === Number(user.id);
  return false;
}

function canAccessOrder(user, order) {
  if (!user || !order) return false;
  if (user.role === 'admin') return true;
  if (isStoreRole(user)) return Number(order.store_id) === Number(user.store_id);
  if (isFieldRole(user)) return Number(order.engineer_id) === Number(user.id);
  return false;
}

function actorOfUser(user) {
  return { id: user.id, name: user.name };
}

async function findRequest(conn, id) {
  const [rows] = await conn.query('SELECT * FROM service_requests WHERE id = ? LIMIT 1', [id]);
  if (!rows.length) notFound('service_request_not_found');
  return rows[0];
}

async function findOrder(conn, id) {
  const [rows] = await conn.query('SELECT * FROM service_orders WHERE id = ? LIMIT 1', [id]);
  if (!rows.length) notFound('service_order_not_found');
  return rows[0];
}

/* ============================ 服务请求 ============================ */

async function listRequests(db, query, user) {
  const { page, pageSize, offset } = pageParams(query);
  const filter = requestScope(user, 'r');
  const where = [];
  const params = [];
  if (filter.sql) { where.push(filter.sql); params.push(...filter.params); }
  if (query.status) { where.push('r.status = ?'); params.push(query.status); }
  if (query.category) { where.push('r.category = ?'); params.push(query.category); }
  if (query.keyword) {
    const like = `%${query.keyword}%`;
    const phoneCond = phoneKeywordCondition('r.customer_phone', query.keyword);
    if (phoneCond) {
      where.push(`(r.request_no LIKE ? OR r.customer_name LIKE ? OR r.customer_phone LIKE ? OR ${phoneCond.sql})`);
      params.push(like, like, like, ...phoneCond.params);
    } else {
      where.push('(r.request_no LIKE ? OR r.customer_name LIKE ? OR r.customer_phone LIKE ?)');
      params.push(like, like, like);
    }
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const order = sortClause(query, {
    id: 'r.id',
    request_no: 'r.request_no',
    customer_name: 'r.customer_name',
    customer_phone: 'r.customer_phone',
    category: 'r.category',
    priority: 'r.priority',
    project_no: 'p.project_no',
    sales_order_no: 'so.order_no',
    assigned_to_name: 'r.assigned_to_name',
    status: 'r.status',
    created_at: 'r.created_at',
  }, 'r.id DESC');
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM service_requests r ${clause}`, params);
  const [items] = await db.query(
    `SELECT r.*, p.project_no, so.order_no AS sales_order_no
     FROM service_requests r
     LEFT JOIN projects p ON p.id = r.project_id
     LEFT JOIN sales_orders so ON so.id = r.sales_order_id
     ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(items, total, page, pageSize);
}

async function getRequest(db, id, user) {
  const request = await findRequest(db, id);
  if (!canAccessRequest(user, request)) fail('request_forbidden', 403);
  const [orders] = await db.query(
    'SELECT * FROM service_orders WHERE request_id = ? ORDER BY id DESC', [id]
  );
  const [claims] = await db.query(
    'SELECT * FROM warranty_claims WHERE request_id = ? ORDER BY id DESC', [id]
  );
  return { ...request, orders, claims };
}

async function createRequest(db, payload, user) {
  const actor = actorOfUser(user);
  return withTransaction(db, async (conn) => {
    // 必须选择已有客户档案，姓名/电话以档案为准
    const customerId = Number(payload.customer_id);
    if (!customerId) badRequest('customer_required');
    const [customers] = await conn.query('SELECT * FROM customers WHERE id = ? LIMIT 1', [customerId]);
    if (!customers.length) badRequest('customer_not_found');
    const customer = customers[0];
    // 客户档案全局化：不再校验客户所属门店；工单门店以项目/订单/提交人为准（见下方单据校验）

    // 售后工单必须绑定项目订单或零售订单（二选一）
    const projectId = payload.project_id ? Number(payload.project_id) : null;
    const salesOrderId = payload.sales_order_id ? Number(payload.sales_order_id) : null;
    if (!projectId && !salesOrderId) badRequest('aftersales_order_required');
    if (projectId && salesOrderId) badRequest('aftersales_order_conflict');

    let project = null;
    if (projectId) {
      project = await projectService.getProjectRaw(conn, projectId);
      assertStore(user, project.store_id);
      if (project.customer_id && Number(project.customer_id) !== customerId) {
        badRequest('project_customer_mismatch');
      }
    }

    let salesOrder = null;
    if (salesOrderId) {
      const [orders] = await conn.query('SELECT * FROM sales_orders WHERE id = ? LIMIT 1', [salesOrderId]);
      if (!orders.length) badRequest('sales_order_not_found');
      salesOrder = orders[0];
      assertStore(user, salesOrder.store_id);
      if (salesOrder.status === 'cancelled') badRequest('sales_order_cancelled');
      if (salesOrder.customer_id && Number(salesOrder.customer_id) !== customerId) {
        badRequest('sales_order_customer_mismatch');
      }
    }

    // 工单自身的门店绑定保持不变：管理员取显式指定 → 项目门店 → 零售单门店；门店角色取本人门店
    const storeId = isAdmin(user)
      ? (payload.store_id
        ? Number(payload.store_id)
        : (project ? Number(project.store_id) : (salesOrder ? Number(salesOrder.store_id) : null)))
      : user.store_id;
    if (!storeId) badRequest('store_required');

    const requestNo = await nextCode(conn, 'service_request', 'SR', { period: dayPeriod(), separator: '-', width: 4 });
    // 判定质保内/外并明确响应时限：质保内 24h 响应 / 48h 到场，质保外 48h / 72h
    let warrantyStatus = 'unknown';
    if (project) {
      const [warranties] = await conn.query(
        "SELECT * FROM warranties WHERE project_id = ? AND status = 'active' ORDER BY id DESC LIMIT 1",
        [project.id]
      );
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);
      const end = warranties.length && warranties[0].end_date ? new Date(warranties[0].end_date) : null;
      warrantyStatus = end && end >= todayStart ? 'in_warranty' : 'out_of_warranty';
    }
    const inWarranty = warrantyStatus === 'in_warranty';
    const responseHours = inWarranty ? 24 : 48;
    const onsiteHours = inWarranty ? 48 : 72;
    const quoteRequired = warrantyStatus === 'out_of_warranty' ? 1 : 0;
    const [res] = await conn.query(
      `INSERT INTO service_requests
       (request_no, store_id, customer_id, customer_name, customer_phone, project_id, sales_order_id, warranty_status,
        source, category, priority, response_due_at, onsite_due_at, quote_required, title, description,
        status, created_by, created_by_name)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,DATE_ADD(NOW(), INTERVAL ? HOUR),DATE_ADD(NOW(), INTERVAL ? HOUR),?,?,?,?,?,?)`,
      [
        requestNo, storeId, customer.id, customer.name, customer.phone || null,
        project ? project.id : null, salesOrder ? salesOrder.id : null, warrantyStatus,
        str(payload.source, { max: 20 }) || 'phone',
        str(payload.category, { max: 20 }) || 'repair',
        str(payload.priority, { max: 10 }) || 'normal',
        responseHours, onsiteHours, quoteRequired,
        str(payload.title, { max: 120 }),
        str(payload.description, { max: 2000 }),
        'pending', actor.id, actor.name,
      ]
    );
    const after = {
      request_no: requestNo, customer_id: customer.id, customer_name: customer.name,
      project_id: project ? Number(project.id) : null,
      sales_order_id: salesOrder ? Number(salesOrder.id) : null,
      category: payload.category || 'repair', status: 'pending',
      warranty_status: warrantyStatus, response_due_at: `${responseHours}h`, onsite_due_at: `${onsiteHours}h`,
    };
    await record(conn, { module: MODULE, entity: 'service_request', entityId: res.insertId, action: 'create', actor, after });
    return { id: res.insertId, request_no: requestNo };
  });
}

/** 售后建单时全局检索客户档案（客户档案不绑定门店；门店角色也可检索任意客户）。 */
async function listCustomerOptions(db, query, user) {
  // 仅售后门店角色/管理员可使用客户检索；客户维度不再按门店过滤
  if (!isAdmin(user) && !isStoreRole(user)) return { items: [] };
  const where = [];
  const params = [];
  const keyword = str(query.keyword, { max: 80 });
  if (keyword) {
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
  const [rows] = await db.query(
    `SELECT c.id, c.code, c.name, c.phone, c.address, c.store_id, s.name AS store_name
     FROM customers c LEFT JOIN stores s ON s.id = c.store_id
     ${clause} ORDER BY c.id DESC LIMIT 20`,
    params
  );
  return { items: rows };
}

/** 客户名下项目及质保/售后服务有效期。 */
async function customerWarranty(db, customerId, user) {
  const [customers] = await db.query('SELECT * FROM customers WHERE id = ? LIMIT 1', [customerId]);
  if (!customers.length) notFound('customer_not_found');
  const customer = customers[0];
  // 客户档案全局化：质保查询不再按客户门店拦截（单据/工单门店校验在各自接口保留）

  const [projects] = await db.query(
    `SELECT p.id, p.project_no, p.status, p.capacity_kw, p.created_at,
            w.warranty_no, w.start_date, w.end_date, w.scope,
            w.status AS warranty_status
     FROM projects p
     LEFT JOIN warranties w ON w.project_id = p.id
     WHERE p.customer_id = ?
     ORDER BY p.id DESC`,
    [customerId]
  );
  const [orders] = await db.query(
    `SELECT o.id, o.order_no, o.total_amount, o.status, o.created_at
     FROM sales_orders o
     WHERE o.customer_id = ? AND o.status <> 'cancelled'
       AND NOT EXISTS (SELECT 1 FROM projects p WHERE p.sales_order_id = o.id)
     ORDER BY o.id DESC`,
    [customerId]
  );
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const items = projects.map((row) => {
    const end = row.end_date ? new Date(row.end_date) : null;
    const active = Boolean(end) && row.warranty_status === 'active' && end >= today;
    return {
      ...row,
      warranty_active: active,
      warranty_days_left: active ? Math.ceil((end - today) / 86400000) : 0,
    };
  });
  return {
    customer: {
      id: customer.id, code: customer.code, name: customer.name,
      phone: customer.phone, address: customer.address,
    },
    projects: items,
    orders,
    has_active_warranty: items.some((item) => item.warranty_active),
    active_project_id: (items.find((item) => item.warranty_active) || {}).id || null,
  };
}

/** 派工：生成服务工单，并把请求置为已指派。 */
async function assignRequest(db, id, payload, user) {
  const actor = actorOfUser(user);
  return withTransaction(db, async (conn) => {
    const request = await findRequest(conn, id);
    assertStore(user, request.store_id);
    if (['resolved', 'closed', 'cancelled'].includes(request.status)) badRequest('invalid_status');

    const engineerId = Number(payload.engineer_id);
    if (!engineerId) badRequest('engineer_required');
    const [engineers] = await conn.query(
      `SELECT id, name FROM users WHERE id = ? AND status = 'active'
       AND role IN (${ENGINEER_ROLES.map(() => '?').join(',')}) LIMIT 1`,
      [engineerId, ...ENGINEER_ROLES]
    );
    if (!engineers.length) badRequest('engineer_not_found');
    const engineer = engineers[0];

    const orderNo = await nextCode(conn, 'service_order', 'SVO', { period: dayPeriod(), separator: '-', width: 4 });
    const [orderRes] = await conn.query(
      `INSERT INTO service_orders
       (order_no, request_id, project_id, sales_order_id, customer_id, store_id, type, engineer_id, engineer_name,
        status, scheduled_at, description, created_by, created_by_name)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        orderNo, request.id, request.project_id, request.sales_order_id, request.customer_id, request.store_id,
        str(payload.type, { max: 20 }) || request.category || 'repair',
        engineer.id, engineer.name, 'dispatched',
        payload.scheduled_at || null,
        str(payload.description, { max: 2000 }) || request.description,
        actor.id, actor.name,
      ]
    );
    await conn.query(
      `UPDATE service_requests SET status = ?, assigned_to = ?, assigned_to_name = ?, assigned_at = NOW(),
         first_response_at = COALESCE(first_response_at, NOW()) WHERE id = ?`,
      ['assigned', engineer.id, engineer.name, request.id]
    );
    await record(conn, {
      module: MODULE, entity: 'service_order', entityId: orderRes.insertId, action: 'dispatch', actor,
      before: { request_status: request.status }, after: { order_no: orderNo, engineer_id: engineer.id, engineer_name: engineer.name },
    });
    return { order_id: orderRes.insertId, order_no: orderNo, engineer_name: engineer.name };
  });
}

/* ============================ 服务工单 ============================ */

async function listOrders(db, query, user) {
  const { page, pageSize, offset } = pageParams(query);
  const filter = orderScope(user, 'o');
  const where = [];
  const params = [];
  if (filter.sql) { where.push(filter.sql); params.push(...filter.params); }
  if (query.status) { where.push('o.status = ?'); params.push(query.status); }
  if (query.type) { where.push('o.type = ?'); params.push(query.type); }
  if (query.keyword) {
    where.push('(o.order_no LIKE ? OR o.engineer_name LIKE ? OR r.customer_name LIKE ?)');
    const like = `%${query.keyword}%`;
    params.push(like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const order = sortClause(query, {
    id: 'o.id',
    order_no: 'o.order_no',
    request_no: 'r.request_no',
    customer_name: 'r.customer_name',
    project_no: 'p.project_no',
    sales_order_no: 'so.order_no',
    engineer_name: 'o.engineer_name',
    status: 'o.status',
    total_cost: 'o.total_cost',
    created_at: 'o.created_at',
  }, 'o.id DESC');
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM service_orders o ${clause}`, params);
  const [items] = await db.query(
    `SELECT o.*, r.request_no, r.customer_name, r.customer_phone, p.project_no, so.order_no AS sales_order_no
     FROM service_orders o
     LEFT JOIN service_requests r ON r.id = o.request_id
     LEFT JOIN projects p ON p.id = o.project_id
     LEFT JOIN sales_orders so ON so.id = o.sales_order_id
     ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(items, total, page, pageSize);
}

async function getOrder(db, id, user) {
  const order = await findOrder(db, id);
  if (!canAccessOrder(user, order)) fail('order_forbidden', 403);
  const [visits] = await db.query('SELECT * FROM service_visits WHERE order_id = ? ORDER BY id DESC', [id]);
  return { ...order, visits };
}

async function startOrder(db, id, user) {
  const actor = actorOfUser(user);
  return withTransaction(db, async (conn) => {
    const order = await findOrder(conn, id);
    if (!canAccessOrder(user, order)) fail('order_forbidden', 403);
    if (!['created', 'dispatched'].includes(order.status)) badRequest('invalid_status');
    await conn.query("UPDATE service_orders SET status = 'on_site', started_at = NOW() WHERE id = ?", [id]);
    if (order.request_id) {
      await conn.query("UPDATE service_requests SET status = 'processing' WHERE id = ? AND status IN ('pending','assigned')", [order.request_id]);
    }
    await record(conn, {
      module: MODULE, entity: 'service_order', entityId: id, action: 'start', actor,
      before: { status: order.status }, after: { status: 'on_site' },
    });
    return { ok: true, status: 'on_site' };
  });
}

async function completeOrder(db, id, payload, user) {
  const actor = actorOfUser(user);
  return withTransaction(db, async (conn) => {
    const order = await findOrder(conn, id);
    if (!canAccessOrder(user, order)) fail('order_forbidden', 403);
    if (order.status === 'completed' || order.status === 'closed') badRequest('invalid_status');
    if (order.request_id) {
      const [requests] = await conn.query(
        'SELECT quote_required, quote_confirmed_at FROM service_requests WHERE id = ? LIMIT 1', [order.request_id]
      );
      // 质保外维修须事前报价并经客户确认
      if (requests.length && requests[0].quote_required && !requests[0].quote_confirmed_at) {
        fail('service_quote_confirmation_required', 409);
      }
    }

    const labor = money(payload.labor_cost);
    const material = money(payload.material_cost);
    const solution = str(payload.solution, { max: 2000 });
    await conn.query(
      `UPDATE service_orders
       SET status = 'completed', completed_at = NOW(), solution = ?, labor_cost = ?, material_cost = ?, total_cost = ?
       WHERE id = ?`,
      [solution, labor, material, money(labor + material), id]
    );
    if (order.request_id) {
      await conn.query(
        "UPDATE service_requests SET status = 'resolved', resolved_at = NOW() WHERE id = ? AND status <> 'cancelled'",
        [order.request_id]
      );
    }
    await record(conn, {
      module: MODULE, entity: 'service_order', entityId: id, action: 'complete', actor,
      before: { status: order.status },
      after: { status: 'completed', solution, labor_cost: labor, material_cost: material },
    });
    return { ok: true, status: 'completed' };
  });
}

async function addVisit(db, id, payload, user) {
  const actor = actorOfUser(user);
  return withTransaction(db, async (conn) => {
    const order = await findOrder(conn, id);
    if (!canAccessOrder(user, order)) fail('order_forbidden', 403);
    const result = str(payload.result, { max: 20 }) || 'pending';
    const [res] = await conn.query(
      `INSERT INTO service_visits (order_id, engineer_id, engineer_name, arrived_at, left_at, result, note)
       VALUES (?,?,?,?,?,?,?)`,
      [
        id, user.id, user.name,
        payload.arrived_at || null, payload.left_at || null,
        result, str(payload.note, { max: 1000 }),
      ]
    );
    if (order.status === 'dispatched') {
      await conn.query("UPDATE service_orders SET status = 'on_site', started_at = NOW() WHERE id = ?", [id]);
    }
    await record(conn, {
      module: MODULE, entity: 'service_visit', entityId: res.insertId, action: 'create', actor,
      after: { order_id: id, result },
    });
    return { id: res.insertId };
  });
}

/* ============================ 质保索赔 ============================ */

/** 质保外维修报价：事前告知客户并确认后方可施工。 */
async function confirmQuote(db, id, payload, user) {
  const actor = actorOfUser(user);
  return withTransaction(db, async (conn) => {
    const request = await findRequest(conn, id);
    assertStore(user, request.store_id);
    const amount = money(payload.quote_amount, 0);
    if (amount <= 0) badRequest('quote_amount_required');
    await conn.query(
      `UPDATE service_requests SET quote_required = 1, quote_amount = ?, quote_confirmed_at = NOW(),
         quote_confirmed_by_name = ? WHERE id = ?`,
      [amount, actor.name, id]
    );
    await record(conn, {
      module: MODULE, entity: 'service_request', entityId: id, action: 'quote_confirm', actor,
      after: { quote_amount: amount, quote_confirmed: true },
    });
    return { id: Number(id), quote_amount: amount, quote_confirmed: true };
  });
}

async function listClaims(db, query, user) {
  const { page, pageSize, offset } = pageParams(query);
  const filter = storeFilter(user, 'c.store_id');
  const where = [];
  const params = [];
  if (filter.sql) { where.push(filter.sql); params.push(...filter.params); }
  if (query.status) { where.push('c.status = ?'); params.push(query.status); }
  if (query.keyword) {
    where.push('(c.claim_no LIKE ? OR p.project_no LIKE ?)');
    const like = `%${query.keyword}%`;
    params.push(like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const order = sortClause(query, {
    id: 'c.id',
    claim_no: 'c.claim_no',
    project_no: 'p.project_no',
    customer_name: 'p.customer_name',
    issue_type: 'c.issue_type',
    claim_amount: 'c.claim_amount',
    approved_amount: 'c.approved_amount',
    status: 'c.status',
    created_at: 'c.created_at',
  }, 'c.id DESC');
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM warranty_claims c ${clause}`, params);
  const [items] = await db.query(
    `SELECT c.*, p.project_no, p.customer_name
     FROM warranty_claims c
     LEFT JOIN projects p ON p.id = c.project_id
     ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(items, total, page, pageSize);
}

async function createClaim(db, payload, user) {
  const actor = actorOfUser(user);
  return withTransaction(db, async (conn) => {
    const projectId = Number(payload.project_id);
    if (!projectId) badRequest('project_required');
    const project = await projectService.getProjectRaw(conn, projectId);
    assertStore(user, project.store_id);

    const [warranties] = await conn.query('SELECT * FROM warranties WHERE project_id = ? LIMIT 1', [projectId]);
    const warranty = warranties[0] || null;
    if (!warranty) badRequest('warranty_not_found');
    if (warranty.end_date && new Date(warranty.end_date) < new Date()) badRequest('warranty_expired');

    const claimNo = await nextCode(conn, 'warranty_claim', 'WC', { period: dayPeriod(), separator: '-', width: 4 });
    const [res] = await conn.query(
      `INSERT INTO warranty_claims
       (claim_no, store_id, project_id, warranty_id, request_id, service_order_id,
        issue_type, description, status, claim_amount, created_by, created_by_name)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        claimNo, project.store_id, projectId, warranty.id,
        payload.request_id || null, payload.service_order_id || null,
        str(payload.issue_type, { max: 40 }),
        str(payload.description, { max: 2000 }),
        'submitted', money(payload.claim_amount), actor.id, actor.name,
      ]
    );
    await record(conn, {
      module: MODULE, entity: 'warranty_claim', entityId: res.insertId, action: 'create', actor,
      after: { claim_no: claimNo, project_id: projectId, claim_amount: money(payload.claim_amount) },
    });
    return { id: res.insertId, claim_no: claimNo };
  });
}

async function reviewClaim(db, id, payload, user) {
  const actor = actorOfUser(user);
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM warranty_claims WHERE id = ? LIMIT 1', [id]);
    if (!rows.length) notFound('claim_not_found');
    const claim = rows[0];
    assertStore(user, claim.store_id);
    const decision = String(payload.status || '').trim();
    if (!['reviewing', 'approved', 'rejected', 'settled'].includes(decision)) badRequest('invalid_status');

    const approvedAmount = decision === 'approved' || decision === 'settled'
      ? money(payload.approved_amount, claim.claim_amount)
      : claim.approved_amount;
    await conn.query(
      `UPDATE warranty_claims
       SET status = ?, approved_amount = ?, reviewer_id = ?, reviewer_name = ?, reviewed_at = NOW(), review_note = ?
       WHERE id = ?`,
      [decision, approvedAmount, actor.id, actor.name, str(payload.review_note, { max: 255 }), id]
    );
    await record(conn, {
      module: MODULE, entity: 'warranty_claim', entityId: id, action: 'review', actor,
      before: { status: claim.status, approved_amount: claim.approved_amount },
      after: { status: decision, approved_amount: approvedAmount },
      remark: str(payload.review_note, { max: 255 }),
    });
    return { ok: true, status: decision };
  });
}

/* ============================ 回访 / 满意度 ============================ */

async function listFeedback(db, query, user) {
  const { page, pageSize, offset } = pageParams(query);
  // 工程师/队长仅看自己录入的回访；门店角色看本店；管理员看全部
  const filter = isFieldRole(user) ? { sql: 'f.created_by = ?', params: [user.id] } : storeFilter(user, 'f.store_id');
  const where = [];
  const params = [];
  if (filter.sql) { where.push(filter.sql); params.push(...filter.params); }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM service_feedback f ${clause}`, params);
  const [items] = await db.query(
    `SELECT f.*, p.project_no FROM service_feedback f
     LEFT JOIN projects p ON p.id = f.project_id
     ${clause} ORDER BY f.id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(items, total, page, pageSize);
}

async function createFeedback(db, payload, user) {
  const actor = actorOfUser(user);
  return withTransaction(db, async (conn) => {
    let storeId = isAdmin(user) && payload.store_id ? Number(payload.store_id) : user.store_id;
    let customerName = str(payload.customer_name, { max: 80 });
    if (payload.order_id) {
      const order = await findOrder(conn, Number(payload.order_id));
      storeId = order.store_id;
      if (!customerName && order.request_id) {
        const request = await findRequest(conn, order.request_id);
        customerName = request.customer_name;
      }
    }
    if (!storeId) badRequest('store_required');
    const score = Math.min(5, Math.max(1, Number(payload.score) || 5));
    const [res] = await conn.query(
      `INSERT INTO service_feedback
       (store_id, order_id, request_id, project_id, customer_name, score, tags, comment, channel, created_by, created_by_name)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [
        storeId, payload.order_id || null, payload.request_id || null, payload.project_id || null,
        customerName, score, str(payload.tags, { max: 255 }), str(payload.comment, { max: 1000 }),
        str(payload.channel, { max: 20 }) || 'phone', actor.id, actor.name,
      ]
    );
    await record(conn, {
      module: MODULE, entity: 'service_feedback', entityId: res.insertId, action: 'create', actor,
      after: { score, order_id: payload.order_id || null },
    });
    return { id: res.insertId };
  });
}

/* ============================ 概览 ============================ */

async function listEngineers(db) {
  // 附带 home store_id 与 user_stores 关联门店，供工单任务指派按门店排序/筛选
  const [rows] = await db.query(
    `SELECT u.id, u.name, u.role, u.store_id,
            (SELECT GROUP_CONCAT(us.store_id) FROM user_stores us WHERE us.user_id = u.id) AS linked_store_ids
     FROM users u
     WHERE u.status = 'active' AND u.role IN (${ENGINEER_ROLES.map(() => '?').join(',')})
     ORDER BY u.id`,
    ENGINEER_ROLES
  );
  return rows.map((r) => {
    const storeIds = new Set();
    if (r.store_id != null) storeIds.add(Number(r.store_id));
    String(r.linked_store_ids || '').split(',').forEach((x) => {
      const n = Number(x);
      if (n) storeIds.add(n);
    });
    return {
      id: Number(r.id), name: r.name, role: r.role,
      store_id: r.store_id != null ? Number(r.store_id) : null,
      store_ids: [...storeIds],
    };
  });
}

/** 现场角色待处理工单：指派给自己且未完成的工单，供概览页展示。 */
async function pendingOrders(db, user, limit = 5) {
  const filter = orderScope(user, 'o');
  const where = [filter.sql, "o.status IN ('created','dispatched','on_site')"].filter(Boolean);
  const params = [...filter.params];
  const clause = `WHERE ${where.join(' AND ')}`;
  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total FROM service_orders o ${clause}`, params
  );
  const [items] = await db.query(
    `SELECT o.id, o.order_no, o.type, o.status, o.scheduled_at, o.engineer_name,
            r.customer_name, r.customer_phone, p.project_no
     FROM service_orders o
     LEFT JOIN service_requests r ON r.id = o.request_id
     LEFT JOIN projects p ON p.id = o.project_id
     ${clause}
     ORDER BY o.scheduled_at IS NULL, o.scheduled_at, o.id DESC LIMIT ?`,
    [...params, Number(limit)]
  );
  return { total: Number(total), items };
}

async function summary(db, user) {  const reqFilter = requestScope(user, 'service_requests');
  const reqWhere = reqFilter.sql ? `WHERE ${reqFilter.sql}` : '';
  const [reqStatus] = await db.query(
    `SELECT status, COUNT(*) AS cnt FROM service_requests ${reqWhere} GROUP BY status`, reqFilter.params
  );
  const orderFilter = orderScope(user, 'service_orders');
  const orderWhere = orderFilter.sql ? `WHERE ${orderFilter.sql}` : '';
  const [orderStatus] = await db.query(
    `SELECT status, COUNT(*) AS cnt FROM service_orders ${orderWhere} GROUP BY status`, orderFilter.params
  );
  // 索赔仅门店/管理员可见；现场角色统计自己录入的回访
  const claimFilter = isFieldRole(user) ? { sql: '1 = 0', params: [] } : storeFilter(user, 'store_id');
  const claimWhere = claimFilter.sql ? `WHERE ${claimFilter.sql}` : '';
  const [[claimPending]] = await db.query(
    `SELECT COUNT(*) AS cnt FROM warranty_claims ${claimWhere ? `${claimWhere} AND` : 'WHERE'} status IN ('submitted','reviewing')`,
    claimFilter.params
  );
  const feedbackFilter = isFieldRole(user) ? { sql: 'created_by = ?', params: [user.id] } : storeFilter(user, 'store_id');
  const feedbackWhere = feedbackFilter.sql ? `WHERE ${feedbackFilter.sql}` : '';
  const [[todayFeedback]] = await db.query(
    `SELECT COUNT(*) AS cnt FROM service_feedback ${feedbackWhere ? `${feedbackWhere} AND` : 'WHERE'} DATE(created_at) = CURDATE()`,
    feedbackFilter.params
  );
  const toMap = (rows) => rows.reduce((acc, row) => ({ ...acc, [row.status]: Number(row.cnt) }), {});
  return {
    requests: toMap(reqStatus),
    orders: toMap(orderStatus),
    claims_pending: Number(claimPending.cnt),
    feedback_today: Number(todayFeedback.cnt),
  };
}

module.exports = {
  listRequests, getRequest, createRequest, assignRequest, confirmQuote,
  listCustomerOptions, customerWarranty,
  listOrders, getOrder, startOrder, completeOrder, addVisit,
  pendingOrders,
  listClaims, createClaim, reviewClaim,
  listFeedback, createFeedback,
  listEngineers,
  summary,
};
