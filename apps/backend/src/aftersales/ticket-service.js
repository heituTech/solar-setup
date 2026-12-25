'use strict';

/**
 * 售后工单 + 工单任务 + SLA 规则（轻量全栈切片）
 *
 * 与既有 service_requests / service_orders 并行：
 * - 工单可绑定销售订单，也可直接绑定门店；owner 固定为该店 active 店长。
 * - 可见范围：admin 全部；店长/店员限本店；跨店角色（工程师/队长/财务/仓管等）
 *   可见「user_stores 门店 ∪ 我是 owner/创建人/任务指派人」。
 * - listKanbanTicketsForStores 供 orgchart 看板聚合复用，本模块不反向依赖 orgchart。
 */

const { withTransaction } = require('../common/db');
const { nextCode, dayPeriod } = require('../common/codes');
const { record } = require('../common/audit');
const {
  badRequest, notFound, fail, str, pageParams, paged, positiveInt,
} = require('../common/http');
const { resolveDefaultTicketOwner } = require('./ticket-owner-rules');

const TICKET_STATUSES = ['open', 'in_progress', 'resolved', 'closed'];
const TASK_STATUSES = ['todo', 'doing', 'done', 'cancelled'];
const PRIORITIES = ['low', 'normal', 'high', 'urgent'];

function isAdmin(user) {
  return !!user && user.role === 'admin';
}

function isStoreStaff(user) {
  return !!user && (user.role === 'store_manager' || user.role === 'store_clerk');
}

function actorOfUser(user) {
  return { id: user && user.id ? Number(user.id) : null, name: user && user.name ? user.name : null };
}

/**
 * 工单可见范围 SQL 片段（主表别名固定为 t）。
 * admin 不加条件；店长/店员限本店；其余角色走 user_stores + 个人关联兜底。
 */
function visibilityClause(user) {
  if (!user) return { sql: '1 = 0', params: [] };
  if (isAdmin(user)) return { sql: '', params: [] };
  if (isStoreStaff(user)) {
    if (!user.store_id) return { sql: '1 = 0', params: [] };
    return { sql: 't.store_id = ?', params: [Number(user.store_id)] };
  }
  const uid = Number(user.id) || 0;
  return {
    sql: `(
      t.store_id IN (SELECT us.store_id FROM user_stores us WHERE us.user_id = ?)
      OR t.owner_user_id = ?
      OR t.creator_user_id = ?
      OR EXISTS (
        SELECT 1 FROM aftersales_ticket_tasks att
        WHERE att.ticket_id = t.id AND att.assignee_user_id = ?
      )
    )`,
    params: [uid, uid, uid, uid],
  };
}

/** 非 admin 的工单级可见性断言（详情/写操作前置读）。 */
async function assertTicketVisible(db, user, ticket) {
  if (isAdmin(user)) return;
  const clause = visibilityClause(user);
  if (!clause.sql) return;
  const [rows] = await db.query(
    `SELECT t.id FROM aftersales_tickets t WHERE t.id = ? AND ${clause.sql} LIMIT 1`,
    [ticket.id, ...clause.params]
  );
  if (!rows.length) fail('ticket_forbidden', 403);
}

/** 店长/admin 管理权限：admin、本店店长（含 owner 快照）。 */
function canManageTicket(user, ticket) {
  if (!user || !ticket) return false;
  if (isAdmin(user)) return true;
  if (Number(ticket.owner_user_id) === Number(user.id)) return true;
  return user.role === 'store_manager' && Number(user.store_id) === Number(ticket.store_id);
}

/** 工单可编辑内容字段：admin / 本店店长 / 创建人。 */
function canEditTicketContent(user, ticket) {
  if (canManageTicket(user, ticket)) return true;
  return !!user && Number(ticket.creator_user_id) === Number(user.id);
}

function hasOwn(payload, key) {
  return !!payload && Object.prototype.hasOwnProperty.call(payload, key) && payload[key] !== undefined;
}

/** 日期时间入参归一化：空值 → null；Date/ISO/YYYY-MM-DD HH:mm:ss → MySQL 字符串。 */
function normalizeDateTime(value) {
  if (value === undefined || value === null || value === '') return null;
  if (value instanceof Date) {
    const p = (n) => String(n).padStart(2, '0');
    return `${value.getFullYear()}-${p(value.getMonth() + 1)}-${p(value.getDate())} `
      + `${p(value.getHours())}:${p(value.getMinutes())}:${p(value.getSeconds())}`;
  }
  const text = String(value).trim().replace('T', ' ');
  // 截掉毫秒/时区尾巴，保留 yyyy-MM-dd HH:mm:ss
  return text.slice(0, 19);
}

/* ------------------------------ 订单搜索 ------------------------------ */

async function searchOrders(db, keyword) {
  const where = [];
  const params = [];
  const kw = str(keyword, { max: 80 });
  if (kw) {
    const like = `%${kw}%`;
    where.push('(o.order_no LIKE ? OR o.customer_name LIKE ? OR o.customer_phone LIKE ?)');
    params.push(like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [items] = await db.query(
    `SELECT o.id, o.order_no, o.customer_name, o.customer_phone, o.store_id, o.status,
            s.name AS store_name
     FROM sales_orders o
     LEFT JOIN stores s ON s.id = o.store_id
     ${clause}
     ORDER BY o.id DESC
     LIMIT 10`,
    params
  );
  return { items };
}

/* ------------------------------ SLA 规则 ------------------------------ */

async function listSlaRules(db) {
  const [items] = await db.query('SELECT * FROM aftersales_sla_rules ORDER BY id ASC');
  return { items };
}

async function getEnabledSlaRule(db, priority) {
  const wanted = PRIORITIES.includes(priority) ? priority : 'normal';
  const [rows] = await db.query(
    'SELECT * FROM aftersales_sla_rules WHERE priority = ? AND enabled = 1 LIMIT 1',
    [wanted]
  );
  if (rows.length) return rows[0];
  if (wanted !== 'normal') {
    const [fallback] = await db.query(
      "SELECT * FROM aftersales_sla_rules WHERE priority = 'normal' AND enabled = 1 LIMIT 1"
    );
    if (fallback.length) return fallback[0];
  }
  return null;
}

async function updateSlaRule(db, id, payload) {
  const ruleId = positiveInt(id, null);
  if (!ruleId) notFound('sla_rule_not_found');
  const [rows] = await db.query('SELECT * FROM aftersales_sla_rules WHERE id = ? LIMIT 1', [ruleId]);
  if (!rows.length) notFound('sla_rule_not_found');

  const sets = [];
  const params = [];
  if (hasOwn(payload, 'name')) {
    const name = str(payload.name, { required: true, max: 64, field: 'name' });
    sets.push('name = ?');
    params.push(name);
  }
  for (const field of ['response_minutes', 'resolve_minutes']) {
    if (hasOwn(payload, field)) {
      const value = positiveInt(payload[field], null);
      if (value === null) badRequest(`invalid_${field}`);
      sets.push(`${field} = ?`);
      params.push(value);
    }
  }
  if (hasOwn(payload, 'enabled')) {
    sets.push('enabled = ?');
    params.push(payload.enabled ? 1 : 0);
  }
  if (sets.length) {
    params.push(ruleId);
    await db.query(`UPDATE aftersales_sla_rules SET ${sets.join(', ')} WHERE id = ?`, params);
  }
  const [after] = await db.query('SELECT * FROM aftersales_sla_rules WHERE id = ? LIMIT 1', [ruleId]);
  return after[0];
}

/* ------------------------------- 工单查询 ------------------------------ */

const TICKET_SELECT = `
  SELECT t.*, s.name AS store_name,
    (SELECT COUNT(*) FROM aftersales_ticket_tasks tt WHERE tt.ticket_id = t.id) AS task_count,
    (SELECT COUNT(*) FROM aftersales_ticket_tasks tt
      WHERE tt.ticket_id = t.id AND tt.status NOT IN ('done', 'cancelled')) AS open_task_count
  FROM aftersales_tickets t
  LEFT JOIN stores s ON s.id = t.store_id`;

async function listTickets(db, query, user) {
  const { page, pageSize, offset } = pageParams(query);
  const visibility = visibilityClause(user);
  const where = [];
  const params = [];
  if (visibility.sql) {
    where.push(visibility.sql);
    params.push(...visibility.params);
  }
  if (query.store_id) {
    const storeId = positiveInt(query.store_id, null);
    if (storeId) {
      where.push('t.store_id = ?');
      params.push(storeId);
    }
  }
  if (query.status) {
    const status = String(query.status).trim();
    if (TICKET_STATUSES.includes(status)) {
      where.push('t.status = ?');
      params.push(status);
    }
  }
  if (query.priority) {
    const priority = String(query.priority).trim();
    if (PRIORITIES.includes(priority)) {
      where.push('t.priority = ?');
      params.push(priority);
    }
  }
  const keyword = str(query.keyword, { max: 120 });
  if (keyword) {
    const like = `%${keyword}%`;
    where.push('(t.ticket_no LIKE ? OR t.title LIKE ? OR t.customer_name LIKE ? OR t.order_no LIKE ?)');
    params.push(like, like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const [[countRow]] = await db.query(
    `SELECT COUNT(*) AS total FROM aftersales_tickets t ${clause}`,
    params
  );
  const [items] = await db.query(
    `${TICKET_SELECT} ${clause} ORDER BY t.id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(items, countRow.total, page, pageSize);
}

async function getTicketRow(db, id) {
  const ticketId = positiveInt(id, null);
  if (!ticketId) notFound('ticket_not_found');
  const [rows] = await db.query(
    `${TICKET_SELECT} WHERE t.id = ? LIMIT 1`,
    [ticketId]
  );
  if (!rows.length) notFound('ticket_not_found');
  return rows[0];
}

async function getTicketDetail(db, id, user) {
  const ticket = await getTicketRow(db, id);
  await assertTicketVisible(db, user, ticket);
  const [tasks] = await db.query(
    'SELECT * FROM aftersales_ticket_tasks WHERE ticket_id = ? ORDER BY id ASC',
    [ticket.id]
  );
  let sla = null;
  if (ticket.sla_rule_id) {
    const [rules] = await db.query(
      'SELECT * FROM aftersales_sla_rules WHERE id = ? LIMIT 1',
      [ticket.sla_rule_id]
    );
    sla = rules[0] || null;
  }
  return { ticket, tasks, sla, store_name: ticket.store_name || null };
}

/* ------------------------------- 工单创建 ------------------------------ */

async function findStoreManager(conn, storeId) {
  const [rows] = await conn.query(
    `SELECT id, name FROM users
     WHERE role = 'store_manager' AND status = 'active' AND store_id = ?
     ORDER BY id LIMIT 1`,
    [storeId]
  );
  return rows[0] || null;
}

async function createTicket(db, payload, user) {
  const actor = actorOfUser(user);
  const title = str(payload.title, { required: true, max: 200, field: 'title' });
  const description = str(payload.description, { max: 5000 });
  const category = str(payload.category, { max: 64 });
  const priority = PRIORITIES.includes(payload.priority) ? payload.priority : 'normal';
  const customerNameInput = str(payload.customer_name, { max: 120 });
  const customerPhoneInput = str(payload.customer_phone, { max: 40 });

  return withTransaction(db, async (conn) => {
    let storeId = null;
    let salesOrderId = null;
    let orderNo = null;
    let customerName = customerNameInput;
    let customerPhone = customerPhoneInput;

    const orderId = positiveInt(payload.order_id, null);
    if (orderId) {
      const [orders] = await conn.query(
        `SELECT id, order_no, store_id, customer_name, customer_phone, status
         FROM sales_orders WHERE id = ? LIMIT 1`,
        [orderId]
      );
      if (!orders.length) notFound('order_not_found');
      const order = orders[0];
      salesOrderId = Number(order.id);
      storeId = Number(order.store_id);
      orderNo = order.order_no;
      // 订单快照为默认值，创建表单显式传入的客户信息可覆盖
      if (!customerName) customerName = order.customer_name || null;
      if (!customerPhone) customerPhone = order.customer_phone || null;
    } else {
      storeId = positiveInt(payload.store_id, null);
      if (!storeId) badRequest('store_or_order_required');
    }

    const [stores] = await conn.query('SELECT id, name FROM stores WHERE id = ? LIMIT 1', [storeId]);
    if (!stores.length) badRequest('store_not_found');
    const storeName = stores[0].name;

    // 默认负责人（2026-12 D3 调整）：显式指定店长 → 创建店长本人 → 最早在职店长兜底
    let explicitOwner = null;
    const explicitOwnerId = positiveInt(payload.owner_user_id, null);
    if (explicitOwnerId) {
      const [ownerRows] = await conn.query(
        "SELECT id, name, role, store_id, status FROM users WHERE id = ? LIMIT 1",
        [explicitOwnerId]
      );
      const ownerRow = ownerRows[0];
      if (!ownerRow || ownerRow.status !== 'active'
        || ownerRow.role !== 'store_manager' || Number(ownerRow.store_id) !== Number(storeId)) {
        badRequest('invalid_ticket_owner');
      }
      explicitOwner = { id: ownerRow.id, name: ownerRow.name };
    }
    const earliestManager = await findStoreManager(conn, storeId);
    const manager = resolveDefaultTicketOwner({
      explicitOwner,
      creator: {
        id: actor.id,
        name: actor.name,
        role: user.role,
        storeMatch: Number(user.store_id) === Number(storeId),
      },
      earliestManager,
    });
    const sla = await getEnabledSlaRule(conn, priority);
    const ticketNo = await nextCode(conn, 'aftersales_ticket', 'TK', {
      period: dayPeriod(), separator: '', width: 6,
    });

    const responseDueSql = sla ? 'DATE_ADD(NOW(), INTERVAL ? MINUTE)' : 'NULL';
    const resolveDueSql = sla ? 'DATE_ADD(NOW(), INTERVAL ? MINUTE)' : 'NULL';
    const insertParams = [
      ticketNo, title, description, category, priority,
      storeId, salesOrderId, orderNo, customerName, customerPhone,
      manager ? Number(manager.id) : null, manager ? manager.name : null,
      actor.id, actor.name,
      sla ? sla.id : null,
    ];
    if (sla) insertParams.push(sla.response_minutes, sla.resolve_minutes);

    const [result] = await conn.query(
      `INSERT INTO aftersales_tickets
       (ticket_no, title, description, category, priority, status, store_id, sales_order_id, order_no,
        customer_name, customer_phone, owner_user_id, owner_name, creator_user_id, creator_name,
        sla_rule_id, response_due_at, resolve_due_at)
       VALUES (?,?,?,?,?, 'open', ?,?,?,?,?,?,?,?,?,?, ${responseDueSql}, ${resolveDueSql})`,
      insertParams
    );
    const ticketId = result.insertId;

    await record(conn, {
      module: 'aftersales', entity: 'aftersales_ticket', entityId: ticketId, action: 'create',
      actor,
      after: {
        ticket_no: ticketNo, title, priority, status: 'open',
        store_id: storeId, store_name: storeName,
        sales_order_id: salesOrderId, order_no: orderNo,
        owner_user_id: manager ? Number(manager.id) : null,
        sla_rule_id: sla ? sla.id : null,
      },
    });

    const [rows] = await conn.query(`${TICKET_SELECT} WHERE t.id = ? LIMIT 1`, [ticketId]);
    return rows[0];
  });
}

/* ------------------------------- 工单更新 ------------------------------ */

async function updateTicket(db, id, payload, user) {
  const ticketId = positiveInt(id, null);
  if (!ticketId) notFound('ticket_not_found');

  return withTransaction(db, async (conn) => {
    const [ticketRows] = await conn.query('SELECT * FROM aftersales_tickets WHERE id = ? LIMIT 1', [ticketId]);
    if (!ticketRows.length) notFound('ticket_not_found');
    const ticket = ticketRows[0];

    // 先做可见性（事务连接上复用同一套 SQL）
    await assertTicketVisible(conn, user, ticket);

    const manageAllowed = canManageTicket(user, ticket);
    const contentAllowed = canEditTicketContent(user, ticket);
    if ((hasOwn(payload, 'status') || hasOwn(payload, 'priority') || hasOwn(payload, 'owner_user_id'))
      && !manageAllowed) {
      fail('ticket_forbidden', 403);
    }
    if ((hasOwn(payload, 'title') || hasOwn(payload, 'description') || hasOwn(payload, 'category'))
      && !contentAllowed) {
      fail('ticket_forbidden', 403);
    }

    const sets = [];
    const params = [];
    const before = {
      status: ticket.status, priority: ticket.priority, owner_user_id: ticket.owner_user_id,
      title: ticket.title, category: ticket.category,
    };

    if (hasOwn(payload, 'title')) {
      sets.push('title = ?');
      params.push(str(payload.title, { required: true, max: 200, field: 'title' }));
    }
    if (hasOwn(payload, 'description')) {
      sets.push('description = ?');
      params.push(str(payload.description, { max: 5000 }));
    }
    if (hasOwn(payload, 'category')) {
      sets.push('category = ?');
      params.push(str(payload.category, { max: 64 }));
    }

    let nextStatus = ticket.status;
    if (hasOwn(payload, 'status')) {
      nextStatus = String(payload.status || '').trim();
      if (!TICKET_STATUSES.includes(nextStatus)) badRequest('invalid_ticket_status');
      sets.push('status = ?');
      params.push(nextStatus);
      // 首次进入处理中：记录首次响应时间
      if (nextStatus === 'in_progress' && !ticket.first_responded_at) {
        sets.push('first_responded_at = NOW()');
      }
      if (nextStatus === 'resolved') {
        sets.push('resolved_at = NOW()');
      }
      if (nextStatus === 'closed') {
        sets.push('closed_at = NOW()');
        if (!ticket.resolved_at) sets.push('resolved_at = NOW()');
      }
    }

    let nextPriority = ticket.priority;
    let priorityChanged = false;
    if (hasOwn(payload, 'priority')) {
      nextPriority = String(payload.priority || '').trim();
      if (!PRIORITIES.includes(nextPriority)) badRequest('invalid_priority');
      if (nextPriority !== ticket.priority) priorityChanged = true;
      sets.push('priority = ?');
      params.push(nextPriority);
    }

    if (hasOwn(payload, 'owner_user_id')) {
      const ownerId = positiveInt(payload.owner_user_id, null);
      if (ownerId) {
        const [users] = await conn.query(
          "SELECT id, name FROM users WHERE id = ? AND status = 'active' LIMIT 1",
          [ownerId]
        );
        if (!users.length) badRequest('invalid_owner');
        sets.push('owner_user_id = ?', 'owner_name = ?');
        params.push(Number(users[0].id), users[0].name);
      } else {
        sets.push('owner_user_id = ?', 'owner_name = ?');
        params.push(null, null);
      }
    }

    // 优先级变化且工单尚未解决/关闭：按新规则始终重算 SLA 截止时间
    if (priorityChanged && nextStatus !== 'resolved' && nextStatus !== 'closed') {
      const sla = await getEnabledSlaRule(conn, nextPriority);
      if (sla) {
        sets.push('sla_rule_id = ?');
        params.push(sla.id);
        sets.push('response_due_at = DATE_ADD(NOW(), INTERVAL ? MINUTE)');
        params.push(sla.response_minutes);
        sets.push('resolve_due_at = DATE_ADD(NOW(), INTERVAL ? MINUTE)');
        params.push(sla.resolve_minutes);
      } else {
        sets.push('sla_rule_id = ?', 'response_due_at = ?', 'resolve_due_at = ?');
        params.push(null, null, null);
      }
    }

    if (!sets.length) {
      const [rows] = await conn.query(`${TICKET_SELECT} WHERE t.id = ? LIMIT 1`, [ticketId]);
      return rows[0];
    }

    params.push(ticketId);
    await conn.query(`UPDATE aftersales_tickets SET ${sets.join(', ')} WHERE id = ?`, params);

    await record(conn, {
      module: 'aftersales', entity: 'aftersales_ticket', entityId: ticketId, action: 'update',
      actor: actorOfUser(user), before, after: payload,
    });

    const [rows] = await conn.query(`${TICKET_SELECT} WHERE t.id = ? LIMIT 1`, [ticketId]);
    return rows[0];
  });
}

/* -------------------------------- 任务 -------------------------------- */

async function createTask(db, ticketId, payload, user) {
  const tid = positiveInt(ticketId, null);
  if (!tid) notFound('ticket_not_found');
  const [ticketRows] = await db.query('SELECT * FROM aftersales_tickets WHERE id = ? LIMIT 1', [tid]);
  if (!ticketRows.length) notFound('ticket_not_found');
  const ticket = ticketRows[0];
  await assertTicketVisible(db, user, ticket);
  if (!canManageTicket(user, ticket)) fail('task_forbidden', 403);

  const title = str(payload.title, { required: true, max: 200, field: 'title' });
  const description = str(payload.description, { max: 5000 });
  const dueAt = normalizeDateTime(payload.due_at);
  // 兼容历史/缓存前端可能提交的 assignee_id 别名（2026-12 D1 线上旧包排查）
  let assigneeId = positiveInt(payload.assignee_user_id ?? payload.assignee_id, null);
  let assigneeName = null;
  if (assigneeId) {
    const [users] = await db.query(
      "SELECT id, name FROM users WHERE id = ? AND status = 'active' LIMIT 1",
      [assigneeId]
    );
    if (!users.length) badRequest('assignee_not_found');
    assigneeId = Number(users[0].id);
    assigneeName = users[0].name;
  }
  const actor = actorOfUser(user);

  const [result] = await db.query(
    `INSERT INTO aftersales_ticket_tasks
     (ticket_id, title, description, status, assignee_user_id, assignee_name, due_at,
      created_by, created_by_name)
     VALUES (?, ?, ?, 'todo', ?, ?, ?, ?, ?)`,
    [tid, title, description, assigneeId, assigneeName, dueAt, actor.id, actor.name]
  );
  const taskId = result.insertId;
  await record(db, {
    module: 'aftersales', entity: 'aftersales_ticket_task', entityId: taskId, action: 'create',
    actor, after: { ticket_id: tid, title, assignee_user_id: assigneeId, due_at: dueAt },
  });
  const [rows] = await db.query('SELECT * FROM aftersales_ticket_tasks WHERE id = ? LIMIT 1', [taskId]);
  return rows[0];
}

/**
 * 更新任务。
 * admin/店长可改全部字段；任务 assignee 本人仅可改 status。
 * 返回 { task, ticket, notifyAssigneeId }，路由层据此发通知。
 */
async function updateTask(db, taskId, payload, user) {
  const id = positiveInt(taskId, null);
  if (!id) notFound('task_not_found');
  const [taskRows] = await db.query('SELECT * FROM aftersales_ticket_tasks WHERE id = ? LIMIT 1', [id]);
  if (!taskRows.length) notFound('task_not_found');
  const task = taskRows[0];

  const [ticketRows] = await db.query(
    'SELECT * FROM aftersales_tickets WHERE id = ? LIMIT 1',
    [task.ticket_id]
  );
  if (!ticketRows.length) notFound('ticket_not_found');
  const ticket = ticketRows[0];
  await assertTicketVisible(db, user, ticket);

  const managerAllowed = canManageTicket(user, ticket);
  const isAssignee = !!user && Number(task.assignee_user_id) === Number(user.id);
  if (!managerAllowed && !isAssignee) fail('task_forbidden', 403);

  // 指派人本人只允许提交 status
  if (!managerAllowed) {
    for (const key of Object.keys(payload || {})) {
      if (key !== 'status') fail('task_forbidden', 403);
    }
  }

  const sets = [];
  const params = [];
  let notifyAssigneeId = null;

  if (hasOwn(payload, 'status')) {
    const status = String(payload.status || '').trim();
    if (!TASK_STATUSES.includes(status)) badRequest('invalid_task_status');
    sets.push('status = ?');
    params.push(status);
    if (status === 'done') {
      sets.push('completed_at = NOW()');
    } else if (task.status === 'done') {
      // 从 done 改回其他状态：清空完成时间
      sets.push('completed_at = ?');
      params.push(null);
    }
  }

  if (managerAllowed) {
    if (hasOwn(payload, 'title')) {
      sets.push('title = ?');
      params.push(str(payload.title, { required: true, max: 200, field: 'title' }));
    }
    if (hasOwn(payload, 'description')) {
      sets.push('description = ?');
      params.push(str(payload.description, { max: 5000 }));
    }
    if (hasOwn(payload, 'due_at')) {
      sets.push('due_at = ?');
      params.push(normalizeDateTime(payload.due_at));
    }
    if (hasOwn(payload, 'assignee_user_id')) {
      const assigneeId = positiveInt(payload.assignee_user_id, null);
      if (assigneeId) {
        const [users] = await db.query(
          "SELECT id, name FROM users WHERE id = ? AND status = 'active' LIMIT 1",
          [assigneeId]
        );
        if (!users.length) badRequest('assignee_not_found');
        const nextId = Number(users[0].id);
        sets.push('assignee_user_id = ?', 'assignee_name = ?');
        params.push(nextId, users[0].name);
        if (nextId !== Number(task.assignee_user_id)) notifyAssigneeId = nextId;
      } else {
        sets.push('assignee_user_id = ?', 'assignee_name = ?');
        params.push(null, null);
      }
    }
  }

  if (!sets.length) {
    return { task, ticket, notifyAssigneeId: null };
  }

  params.push(id);
  await db.query(`UPDATE aftersales_ticket_tasks SET ${sets.join(', ')} WHERE id = ?`, params);
  await record(db, {
    module: 'aftersales', entity: 'aftersales_ticket_task', entityId: id, action: 'update',
    actor: actorOfUser(user), before: { status: task.status, assignee_user_id: task.assignee_user_id },
    after: payload,
  });

  const [rows] = await db.query('SELECT * FROM aftersales_ticket_tasks WHERE id = ? LIMIT 1', [id]);
  return { task: rows[0], ticket, notifyAssigneeId };
}

/* --------------------------- orgchart 看板聚合 -------------------------- */

/**
 * 看板用工单精简行。
 * @param {object} db 数据库连接
 * @param {number[]|null|undefined} storeIds [] → []；null/undefined → 全部门店；数组 → IN 过滤
 * @returns {Promise<Array<{id:number,ticket_no:string,title:string,status:string,priority:string,
 *   store_id:number,owner_user_id:?number,assignee_ids:number[]}>>}
 */
async function listKanbanTicketsForStores(db, storeIds) {
  if (Array.isArray(storeIds) && storeIds.length === 0) return [];

  let sql = `SELECT id, ticket_no, title, status, priority, store_id, owner_user_id
             FROM aftersales_tickets`;
  const params = [];
  if (Array.isArray(storeIds)) {
    const ids = storeIds.map(Number).filter((n) => Number.isInteger(n) && n > 0);
    if (!ids.length) return [];
    sql += ` WHERE store_id IN (${ids.map(() => '?').join(',')})`;
    params.push(...ids);
  }
  sql += ' ORDER BY id DESC';
  const [tickets] = await db.query(sql, params);
  if (!tickets.length) return [];

  const ticketIds = tickets.map((t) => Number(t.id));
  const [tasks] = await db.query(
    `SELECT ticket_id, assignee_user_id FROM aftersales_ticket_tasks
     WHERE ticket_id IN (${ticketIds.map(() => '?').join(',')})
       AND assignee_user_id IS NOT NULL`,
    ticketIds
  );
  const assigneeMap = new Map();
  for (const task of tasks) {
    const tid = Number(task.ticket_id);
    const aid = Number(task.assignee_user_id);
    if (!assigneeMap.has(tid)) assigneeMap.set(tid, new Set());
    assigneeMap.get(tid).add(aid);
  }

  return tickets.map((t) => ({
    id: Number(t.id),
    ticket_no: t.ticket_no,
    title: t.title,
    status: t.status,
    priority: t.priority,
    store_id: Number(t.store_id),
    owner_user_id: t.owner_user_id ? Number(t.owner_user_id) : null,
    assignee_ids: [...(assigneeMap.get(Number(t.id)) || [])],
  }));
}

module.exports = {
  // 工单
  searchOrders,
  listTickets,
  getTicketDetail,
  createTicket,
  updateTicket,
  // 任务
  createTask,
  updateTask,
  // SLA
  listSlaRules,
  updateSlaRule,
  // 跨模块聚合
  listKanbanTicketsForStores,
};
