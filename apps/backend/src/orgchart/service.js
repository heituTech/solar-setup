'use strict';

/**
 * 员工信息管理（独立模块，与账号管理分离）
 *
 * 实体层级：Solarhub总部 → 门店
 * - 门店固定角色：store_manager(店长)、store_clerk(销售员)，归属单一门店
 * - 跨门店角色：electrical_engineer(电气工程师)、structural_engineer(结构工程师)、
 *   construction_captain(Captain)，通过 user_stores 关联多门店
 *
 * 本模块仅做员工信息的可视化组织管理与数据概览，不涉及账号密码等管理功能。
 */

const { withTransaction } = require('../common/db');
const { record } = require('../common/audit');
const { badRequest, notFound, fail } = require('../common/http');
const { leadProspectStats: { leadNotConvertedCondition } } = require('../project');
const ticketService = require('../aftersales/ticket-service');

/**
 * 组织架构图数据：门店簇 + 跨门店角色节点 + 关联连线
 */
async function orgChart(db, user) {
  const isAdmin = user.role === 'admin';
  // 门店固定角色（店长 + 销售员）
  const [storeUsers] = await db.query(
    `SELECT id, name, role, store_id, phone, email, status
     FROM users
     WHERE role IN ('store_manager', 'store_clerk') AND status = 'active'
     ORDER BY store_id, role, id`
  );
  // 跨门店角色（工程师 + Captain）
  const [crossUsers] = await db.query(
    `SELECT id, name, role, phone, email, status
     FROM users
     WHERE role IN ('electrical_engineer', 'structural_engineer', 'construction_captain')
       AND status = 'active'
     ORDER BY role, id`
  );
  // 门店列表
  const [stores] = await db.query(
    "SELECT id, code, name FROM stores WHERE status = 'active' ORDER BY id"
  );
  // 跨门店关联
  const [userStores] = await db.query(
    `SELECT us.user_id, us.store_id, s.name AS store_name
     FROM user_stores us
     JOIN stores s ON s.id = us.store_id
     WHERE s.status = 'active'
     ORDER BY us.user_id, us.store_id`
  );

  // 按门店分组，并标注上下级从属（销售员的直属上级为本店店长）
  const storeMap = new Map(stores.map((s) => [s.id, { ...s, members: [] }]));
  for (const u of storeUsers) {
    const store = storeMap.get(Number(u.store_id));
    if (store) store.members.push(u);
  }
  for (const store of storeMap.values()) {
    const manager = store.members.find((m) => m.role === 'store_manager');
    for (const member of store.members) {
      member.manager_id = member.role === 'store_clerk' && manager ? Number(manager.id) : null;
    }
  }
  // 跨门店关联映射
  const crossStoreMap = new Map();
  for (const row of userStores) {
    if (!crossStoreMap.has(Number(row.user_id))) crossStoreMap.set(Number(row.user_id), []);
    crossStoreMap.get(Number(row.user_id)).push({ store_id: Number(row.store_id), store_name: row.store_name });
  }
  for (const u of crossUsers) {
    u.store_links = crossStoreMap.get(Number(u.id)) || [];
  }

  // 店长只能看到自己门店的数据
  if (!isAdmin) {
    if (user.role === 'store_manager' && user.store_id) {
      const storeId = Number(user.store_id);
      const filteredStores = stores.filter((s) => s.id === storeId);
      const filteredStoreMap = new Map(filteredStores.map((s) => [s.id, { ...s, members: (storeMap.get(s.id) || { members: [] }).members }]));
      return {
        stores: [...filteredStoreMap.values()],
        cross_roles: crossUsers, // 工程师/Captain 信息对店长只读可见
      };
    }
    // 销售员等普通角色：也只看本店
    if (user.store_id) {
      const storeId = Number(user.store_id);
      const store = storeMap.get(storeId);
      return {
        stores: store ? [store] : [],
        cross_roles: [],
      };
    }
  }

  return {
    stores: [...storeMap.values()],
    cross_roles: crossUsers,
  };
}

/**
 * 销售数据概览：每个销售员 → lead/prospect/order 节点
 */
async function salesOverview(db, user, query = {}) {
  const isAdmin = user.role === 'admin';
  const { lead_status, prospect_status, order_status } = query;
  // 特殊配置：手动开启显示已合格(Qualified)线索。默认隐藏；
  // 已转化为商机的 Qualified Lead 始终以 Prospect 节点展示，不作为 Lead 节点重复返回。
  const includeQualified = String(query.include_qualified_leads || '') === '1'
    || String(query.include_qualified_leads || '') === 'true';

  // 确定可见的销售员范围
  let salesFilter = '';
  const salesParams = [];
  if (!isAdmin && user.store_id) {
    salesFilter = 'store_id = ?';
    salesParams.push(Number(user.store_id));
  }

  // 销售员列表
  let salesMen;
  if (salesFilter) {
    [salesMen] = await db.query(
      `SELECT id, name, store_id FROM users WHERE role = 'store_clerk' AND status = 'active' AND ${salesFilter} ORDER BY id`,
      salesParams
    );
  } else {
    [salesMen] = await db.query(
      "SELECT id, name, store_id FROM users WHERE role = 'store_clerk' AND status = 'active' ORDER BY id"
    );
  }
  const salesIds = salesMen.map((s) => Number(s.id));
  const salesMap = new Map(salesMen.map((s) => [Number(s.id), s]));

  // 按销售员聚合 leads
  let leadWhere = 'owner_user_id IS NOT NULL AND owner_user_id IN (?)';
  const leadParams = [salesIds.length ? salesIds : [0]];
  if (lead_status) {
    // 显式状态筛选优先（销售在状态下拉中主动选择 qualified 时仍可查询）
    leadWhere += ' AND status = ?';
    leadParams.push(lead_status);
  } else if (includeQualified) {
    // 手动开启：仍排除“已映射为商机”的合格线索，避免与 Prospect 节点重复（与概览统计共用口径）
    leadWhere += ` AND ${leadNotConvertedCondition('l')}`;
  } else {
    // 默认隐藏所有 Qualified Lead 节点
    leadWhere += " AND l.status <> 'qualified'";
  }
  const [leads] = await db.query(
    `SELECT l.id, l.lead_no, l.contact_name AS name, l.status, l.owner_user_id, l.store_id,
            l.created_at, l.customer_id
     FROM leads l WHERE ${leadWhere} ORDER BY l.id`,
    leadParams
  );

  // 按销售员聚合 prospects（created_at 即转化为商机的日期）
  let prospectWhere = 'owner_user_id IS NOT NULL AND owner_user_id IN (?)';
  const prospectParams = [salesIds.length ? salesIds : [0]];
  if (prospect_status) { prospectWhere += ' AND status = ?'; prospectParams.push(prospect_status); }
  const [prospects] = await db.query(
    `SELECT p.id, p.prospect_no, p.name, p.status, p.owner_user_id, p.store_id,
            p.created_at, p.qualified_at, p.lead_id, p.customer_id
     FROM prospects p WHERE ${prospectWhere} ORDER BY p.id`,
    prospectParams
  );

  // 按销售员聚合 orders
  let orderWhere = 'created_by IS NOT NULL AND created_by IN (?)';
  const orderParams = [salesIds.length ? salesIds : [0]];
  if (order_status) { orderWhere += ' AND status = ?'; orderParams.push(order_status); }
  const [orders] = await db.query(
    `SELECT id, order_no, customer_name, status, total_amount, created_by, store_id
     FROM sales_orders WHERE ${orderWhere} ORDER BY id`,
    orderParams
  );

  // 按销售员聚合 customers（客户档案无状态字段，随线索/商机/订单一起做类型筛选）
  const [customers] = await db.query(
    `SELECT id, code, name, phone, owner_user_id, store_id
     FROM customers
     WHERE owner_user_id IS NOT NULL AND owner_user_id IN (?)
     ORDER BY id`,
    [salesIds.length ? salesIds : [0]]
  );

  // 组装：每个销售员一个簇
  const clusters = salesMen.map((sales) => {
    const sid = Number(sales.id);
    return {
      sales_person: sales,
      leads: leads.filter((l) => Number(l.owner_user_id) === sid),
      prospects: prospects.filter((p) => Number(p.owner_user_id) === sid),
      orders: orders.filter((o) => Number(o.created_by) === sid),
      customers: customers.filter((c) => Number(c.owner_user_id) === sid),
    };
  });

  return {
    sales_persons: salesMen,
    clusters,
    totals: {
      leads: leads.length,
      prospects: prospects.length,
      orders: orders.length,
      customers: customers.length,
    },
  };
}

/**
 * 销售看板（原任务树）聚合：按门店 → 人员（店长/销售/结构/电气/队长）→ 类型分组 → 叶子。
 * 与 salesOverview 的区别：
 * - 支持门店选择：admin 全量/指定门店；店长、店员固定本店；工程师/队长可取 user_stores 负责门店（含自身 store_id 兜底）
 * - 人员节点包含店长与跨门店角色（售后工单任务 Owner 可能是他们）
 * - 叶子包含 lead/prospect/order/aftersales_ticket，不再包含 customer
 * - 线索/商机/订单按 store_id 聚合（含未分配），不再仅按销售员 owner/created_by
 */
const KANBAN_ROLES = [
  'admin', 'store_manager', 'store_clerk',
  'electrical_engineer', 'structural_engineer', 'construction_captain',
];
const CROSS_STORE_ROLES = ['electrical_engineer', 'structural_engineer', 'construction_captain'];
const KANBAN_LEAD_HIDDEN_STATUSES = ['lost_lead', 'disqualified'];
const KANBAN_REVIEW_PROSPECT_STATUSES = ['in_progress', 'quoted', 'negotiating', 'on_hold'];

const ENGINEERING_KANBAN_ROLES = [
  'admin', 'store_manager', 'electrical_engineer', 'structural_engineer', 'construction_captain',
];
const ENGINEERING_PROJECT_COLUMNS = Object.freeze([
  { key: 'pending_survey', statuses: ['created', 'surveying'] },
  { key: 'surveyed_quoted', statuses: ['surveyed', 'quoted'] },
  { key: 'contracted_material', statuses: ['contracted', 'material_issued'] },
  { key: 'constructing', statuses: ['constructing'] },
  { key: 'acceptance_grid', statuses: ['constructed', 'accepted', 'grid_connected'] },
  { key: 'settled_closed', statuses: ['settled', 'closed'] },
]);
const ENGINEERING_TICKET_COLUMNS = Object.freeze([
  { key: 'open', statuses: ['open'] },
  { key: 'in_progress', statuses: ['in_progress'] },
  { key: 'resolved', statuses: ['resolved'] },
  { key: 'closed', statuses: ['closed'] },
]);

async function managedStoreIds(db, user) {
  if (user.role === 'admin') return null; // null = 全部门店
  const ids = new Set();
  if (user.store_id) ids.add(Number(user.store_id));
  if (CROSS_STORE_ROLES.includes(user.role)) {
    const [rows] = await db.query(
      'SELECT store_id FROM user_stores WHERE user_id = ?',
      [Number(user.id)]
    );
    rows.forEach((r) => ids.add(Number(r.store_id)));
  }
  return [...ids];
}

async function kanbanOverview(db, user, query = {}) {
  if (!KANBAN_ROLES.includes(user.role)) fail('forbidden', 403);

  const [allStores] = await db.query(
    "SELECT id, code, name FROM stores WHERE status = 'active' ORDER BY id"
  );
  const activeStoreIds = allStores.map((s) => Number(s.id));

  const scopeIds = await managedStoreIds(db, user);
  const selectableStores = scopeIds === null
    ? allStores
    : allStores.filter((s) => scopeIds.includes(Number(s.id)));
  const selectableIds = selectableStores.map((s) => Number(s.id));

  // 当前选中门店：query.store_id 必须在可见范围内；非 admin 只有一个门店时强制该门店
  let currentStoreId = query.store_id ? Number(query.store_id) : null;
  if (currentStoreId && !selectableIds.includes(currentStoreId)) fail('store_forbidden', 403);
  if (!currentStoreId && user.role !== 'admin' && selectableIds.length === 1) {
    currentStoreId = selectableIds[0];
  }
  const effectiveStoreIds = currentStoreId
    ? [currentStoreId]
    : (scopeIds === null ? activeStoreIds : selectableIds);

  const emptyResult = {
    viewer: { id: Number(user.id), role: user.role, name: user.name },
    can_select_store: selectableStores.length > 1 || user.role === 'admin',
    stores: selectableStores,
    current_store_id: currentStoreId,
    store_nodes: [],
    totals: { leads: 0, prospects: 0, orders: 0, tickets: 0 },
  };
  if (!effectiveStoreIds.length) return emptyResult;

  const placeholders = effectiveStoreIds.map(() => '?').join(',');

  // 门店固定人员（店长 + 店员）
  const [fixedUsers] = await db.query(
    `SELECT id, name, role, store_id FROM users
     WHERE status = 'active' AND role IN ('store_manager', 'store_clerk')
       AND store_id IN (${placeholders})
     ORDER BY store_id, FIELD(role, 'store_manager', 'store_clerk'), id`,
    effectiveStoreIds
  );
  // 跨门店角色：user_stores 关联
  const [linkedCross] = await db.query(
    `SELECT DISTINCT u.id, u.name, u.role, us.store_id
     FROM users u
     JOIN user_stores us ON us.user_id = u.id
     WHERE u.status = 'active' AND u.role IN (?, ?, ?)
       AND us.store_id IN (${placeholders})
     ORDER BY u.role, u.id`,
    [...CROSS_STORE_ROLES, ...effectiveStoreIds]
  );
  // 跨门店角色兜底：users.store_id 命中但 user_stores 无记录
  const [fallbackCross] = await db.query(
    `SELECT id, name, role, store_id FROM users
     WHERE status = 'active' AND role IN (?, ?, ?)
       AND store_id IN (${placeholders})
     ORDER BY role, id`,
    [...CROSS_STORE_ROLES, ...effectiveStoreIds]
  );

  // 线索（含未分配）；qualified 且已转商机的不重复出现
  const includeQualified = String(query.include_qualified_leads || '') === '1'
    || String(query.include_qualified_leads || '') === 'true';
  let leadSql = `SELECT l.id, l.lead_no, l.contact_name AS name, l.status,
                        l.owner_user_id, l.owner_user_name, l.store_id,
                        l.created_at, l.customer_id, l.claim_stage,
                        l.referrer_name, l.referrer_contact, l.referrer_relationship
                 FROM leads l
                 WHERE l.store_id IN (${placeholders})`;
  const leadParams = [...effectiveStoreIds];
  if (query.lead_status) {
    leadSql += ' AND l.status = ?';
    leadParams.push(String(query.lead_status));
  } else if (includeQualified) {
    leadSql += ` AND ${leadNotConvertedCondition('l')}`;
  } else {
    leadSql += " AND l.status <> 'qualified'";
  }
  leadSql += ' ORDER BY l.id';
  const [leads] = await db.query(leadSql, leadParams);

  // 商机
  let prospectSql = `SELECT p.id, p.prospect_no, p.name, p.status,
                            p.owner_user_id, p.owner_user_name, p.store_id,
                            p.created_at, p.qualified_at, p.lead_id, p.customer_id
                     FROM prospects p
                     WHERE p.store_id IN (${placeholders})`;
  const prospectParams = [...effectiveStoreIds];
  if (query.prospect_status) {
    prospectSql += ' AND p.status = ?';
    prospectParams.push(String(query.prospect_status));
  }
  prospectSql += ' ORDER BY p.id';
  const [prospects] = await db.query(prospectSql, prospectParams);

  // 订单
  let orderSql = `SELECT o.id, o.order_no, o.customer_name, o.status,
                         o.total_amount, o.created_by, o.store_id
                  FROM sales_orders o
                  WHERE o.store_id IN (${placeholders})`;
  const orderParams = [...effectiveStoreIds];
  if (query.order_status) {
    orderSql += ' AND o.status = ?';
    orderParams.push(String(query.order_status));
  }
  orderSql += ' ORDER BY o.id';
  const [orders] = await db.query(orderSql, orderParams);

  // 售后工单（来自新 aftersales_tickets 模块；模块缺失/异常时不阻断看板）
  let tickets = [];
  try {
    const ticketService = require('../aftersales/ticket-service');
    if (typeof ticketService.listKanbanTicketsForStores === 'function') {
      tickets = await ticketService.listKanbanTicketsForStores(
        db,
        currentStoreId ? [currentStoreId] : effectiveStoreIds
      );
    }
  } catch (err) {
    tickets = [];
  }

  // 组装门店节点
  const storeNodes = effectiveStoreIds.map((sid) => {
    const storeInfo = allStores.find((s) => Number(s.id) === sid) || { id: sid, name: `#${sid}` };
    const people = [];
    const personMap = new Map();
    const addPerson = (u, relation) => {
      const pid = Number(u.id);
      if (personMap.has(pid)) return personMap.get(pid);
      const person = {
        id: pid,
        name: u.name,
        role: u.role,
        relation, // fixed=门店固定成员；cross=负责本店的跨门店角色
        leads: [], prospects: [], orders: [], tickets: [],
      };
      personMap.set(pid, person);
      people.push(person);
      return person;
    };

    fixedUsers.filter((u) => Number(u.store_id) === sid).forEach((u) => addPerson(u, 'fixed'));
    linkedCross.filter((u) => Number(u.store_id) === sid).forEach((u) => addPerson(u, 'cross'));
    fallbackCross
      .filter((u) => Number(u.store_id) === sid && !personMap.has(Number(u.id)))
      .forEach((u) => addPerson(u, 'cross'));

    // 未分配/无法归属的实体统一挂到门店虚拟节点
    const unassigned = {
      id: `unassigned-${sid}`,
      virtual: true,
      name: '未分配',
      role: 'unassigned',
      relation: 'virtual',
      leads: [], prospects: [], orders: [], tickets: [],
    };

    for (const lead of leads.filter((x) => Number(x.store_id) === sid)) {
      const owner = lead.owner_user_id ? personMap.get(Number(lead.owner_user_id)) : null;
      (owner || unassigned).leads.push(lead);
    }
    for (const prospect of prospects.filter((x) => Number(x.store_id) === sid)) {
      const owner = prospect.owner_user_id ? personMap.get(Number(prospect.owner_user_id)) : null;
      (owner || unassigned).prospects.push(prospect);
    }
    for (const order of orders.filter((x) => Number(x.store_id) === sid)) {
      const creator = order.created_by ? personMap.get(Number(order.created_by)) : null;
      (creator || unassigned).orders.push(order);
    }
    for (const ticket of tickets.filter((x) => Number(x.store_id) === sid)) {
      const delivered = new Set();
      const pushTicket = (person) => {
        if (!person || delivered.has(person.id)) return;
        delivered.add(person.id);
        person.tickets.push(ticket);
      };
      if (ticket.owner_user_id) pushTicket(personMap.get(Number(ticket.owner_user_id)));
      (ticket.assignee_ids || []).forEach((aid) => pushTicket(personMap.get(Number(aid))));
      if (!delivered.size) unassigned.tickets.push(ticket);
    }

    if (unassigned.leads.length || unassigned.prospects.length
      || unassigned.orders.length || unassigned.tickets.length) {
      people.push(unassigned);
    }

    return { store: storeInfo, people };
  });

  return {
    viewer: emptyResult.viewer,
    can_select_store: emptyResult.can_select_store,
    stores: selectableStores,
    current_store_id: currentStoreId,
    store_nodes: storeNodes,
    totals: {
      leads: leads.length,
      prospects: prospects.length,
      orders: orders.length,
      tickets: tickets.length,
    },
  };
}

/**
 * 工程看板：面向电气/结构工程师、施工队长和店长，按其所属/负责的一个或多个门店，
 * 聚合项目阶段卡片与售后工单状态卡片。默认看门店全部，assigned_only=1 时只看本人负责/指派。
 */
async function engineeringKanban(db, user, query = {}) {
  if (!ENGINEERING_KANBAN_ROLES.includes(user?.role)) fail('forbidden', 403);

  const [allStores] = await db.query(
    "SELECT id, code, name FROM stores WHERE status = 'active' ORDER BY id"
  );
  const activeStoreIds = allStores.map((store) => Number(store.id));
  const scopeIds = await managedStoreIds(db, user);
  const selectableStores = scopeIds === null
    ? allStores
    : allStores.filter((store) => scopeIds.includes(Number(store.id)));
  const selectableIds = selectableStores.map((store) => Number(store.id));

  let currentStoreId = query.store_id ? Number(query.store_id) : null;
  if (currentStoreId && !selectableIds.includes(currentStoreId)) fail('store_forbidden', 403);
  const storeIds = currentStoreId
    ? [currentStoreId]
    : (scopeIds === null ? activeStoreIds : selectableIds);

  const assignedOnly = ['1', 'true', 'yes'].includes(String(query.assigned_only || '').toLowerCase());
  const keyword = String(query.keyword || '').trim();
  const empty = {
    viewer: { id: Number(user.id), role: user.role, name: user.name },
    stores: selectableStores,
    current_store_id: currentStoreId,
    assigned_only: assignedOnly,
    project_columns: ENGINEERING_PROJECT_COLUMNS.map((column) => ({ ...column, items: [] })),
    ticket_columns: ENGINEERING_TICKET_COLUMNS.map((column) => ({ ...column, items: [] })),
    summary: {
      project_total: 0,
      ticket_total: 0,
      open_ticket: 0,
      urgent_ticket: 0,
      constructing_project: 0,
      acceptance_project: 0,
    },
  };
  if (!storeIds.length) return empty;

  const placeholders = storeIds.map(() => '?').join(',');
  const projectParams = [...storeIds];
  let projectSql = `
    SELECT p.id, p.project_no, p.customer_name, p.customer_phone, p.store_id,
           p.status, p.captain_user_id, p.captain_name, p.surveyor_id, p.surveyor_name,
           p.created_at, s.name AS store_name
    FROM projects p
    LEFT JOIN stores s ON s.id = p.store_id
    WHERE p.store_id IN (${placeholders})
      AND p.status <> 'cancelled'`;
  if (assignedOnly) {
    projectSql += `
      AND (
        p.surveyor_id = ? OR p.captain_user_id = ?
        OR EXISTS (SELECT 1 FROM project_engineers pe WHERE pe.project_id = p.id AND pe.user_id = ?)
      )`;
    projectParams.push(Number(user.id), Number(user.id), Number(user.id));
  }
  if (keyword) {
    const like = `%${keyword}%`;
    projectSql += ' AND (p.project_no LIKE ? OR p.customer_name LIKE ? OR p.customer_phone LIKE ?)';
    projectParams.push(like, like, like);
  }
  projectSql += ' ORDER BY p.id DESC LIMIT 200';
  const [projects] = await db.query(projectSql, projectParams);

  let tickets = await ticketService.listKanbanTicketsForStores(db, storeIds);
  if (assignedOnly) {
    const uid = Number(user.id);
    tickets = tickets.filter((ticket) => (
      Number(ticket.owner_user_id) === uid
      || (ticket.assignee_ids || []).map(Number).includes(uid)
    ));
  }
  if (keyword) {
    const lowered = keyword.toLowerCase();
    tickets = tickets.filter((ticket) => [ticket.ticket_no, ticket.title]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(lowered)));
  }

  const projectColumns = ENGINEERING_PROJECT_COLUMNS.map((column) => ({
    ...column,
    items: projects.filter((project) => column.statuses.includes(project.status)),
  }));
  const ticketColumns = ENGINEERING_TICKET_COLUMNS.map((column) => ({
    ...column,
    items: tickets.filter((ticket) => column.statuses.includes(ticket.status)),
  }));

  return {
    ...empty,
    project_columns: projectColumns,
    ticket_columns: ticketColumns,
    summary: {
      project_total: projects.length,
      ticket_total: tickets.length,
      open_ticket: tickets.filter((ticket) => ['open', 'in_progress'].includes(ticket.status)).length,
      urgent_ticket: tickets.filter((ticket) => ticket.priority === 'urgent' && ticket.status !== 'closed').length,
      constructing_project: projects.filter((project) => ['constructing', 'material_issued'].includes(project.status)).length,
      acceptance_project: projects.filter((project) => ['constructed', 'accepted', 'grid_connected'].includes(project.status)).length,
    },
  };
}

/**
 * 店长/管理员 Review 队列：返回当前门店所有「待处理」线索、商机、订单的有序引用，
 * 供看板 Review Task 模式逐个点开处理。
 */
async function reviewQueue(db, user, query = {}) {
  if (!['admin', 'store_manager'].includes(user.role)) fail('forbidden', 403);
  let storeId = query.store_id ? Number(query.store_id) : null;
  if (user.role === 'store_manager') {
    if (!user.store_id) fail('store_forbidden', 403);
    storeId = Number(user.store_id);
  }
  if (!storeId) badRequest('store_id_required');

  const [stores] = await db.query(
    "SELECT id, name FROM stores WHERE id = ? AND status = 'active' LIMIT 1",
    [storeId]
  );
  if (!stores.length) notFound('store_not_found');

  const [leadRows] = await db.query(
    `SELECT l.id, 'lead' AS type, l.lead_no AS no, l.contact_name AS name,
            l.status, l.created_at
     FROM leads l
     WHERE l.store_id = ?
       AND l.status NOT IN (?, ?)
       AND ${leadNotConvertedCondition('l')}
     ORDER BY l.id`,
    [storeId, ...KANBAN_LEAD_HIDDEN_STATUSES]
  );
  const [prospectRows] = await db.query(
    `SELECT p.id, 'prospect' AS type, p.prospect_no AS no, p.name,
            p.status, p.created_at
     FROM prospects p
     WHERE p.store_id = ? AND p.status IN (?, ?, ?, ?)
     ORDER BY p.id`,
    [storeId, ...KANBAN_REVIEW_PROSPECT_STATUSES]
  );
  const [orderRows] = await db.query(
    `SELECT o.id, 'order' AS type, o.order_no AS no, o.customer_name AS name,
            o.status, o.created_at
     FROM sales_orders o
     WHERE o.store_id = ? AND o.status = 'draft'
     ORDER BY o.id`,
    [storeId]
  );

  const items = [...leadRows, ...prospectRows, ...orderRows].map((r) => ({
    id: Number(r.id), type: r.type, no: r.no, name: r.name,
    status: r.status, created_at: r.created_at,
  }));
  return { store_id: storeId, store_name: stores[0].name, total: items.length, items };
}

/**
 * 拖拽调整 lead/prospect 的 owner（仅店长/管理员）
 */
async function reassignOwner(db, user, body = {}) {
  const { entity_type, entity_id, new_owner_id } = body;
  if (!['lead', 'prospect'].includes(entity_type)) badRequest('invalid_entity_type');
  const entityId = Number(entity_id);
  const newOwnerId = Number(new_owner_id);
  if (!entityId || !newOwnerId) badRequest('invalid_params');

  // 权限：仅店长或管理员可调整
  if (!['admin', 'store_manager'].includes(user.role)) fail('forbidden', 403);

  // 验证新 owner 是销售员
  const [owners] = await db.query(
    "SELECT id, name, role, store_id FROM users WHERE id = ? AND role = 'store_clerk' AND status = 'active'",
    [newOwnerId]
  );
  if (!owners.length) badRequest('invalid_owner');
  const newOwner = owners[0];

  // 店长只能调整本门店的
  if (user.role === 'store_manager' && user.store_id && Number(newOwner.store_id) !== Number(user.store_id)) {
    badRequest('cross_store_forbidden');
  }

  const table = entity_type === 'lead' ? 'leads' : 'prospects';
  const idField = entity_type === 'lead' ? 'id' : 'id';

  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(`SELECT * FROM ${table} WHERE ${idField} = ? LIMIT 1`, [entityId]);
    if (!rows.length) notFound(`${entity_type}_not_found`);
    const before = rows[0];

    // 店长只能调整本门店的实体
    if (user.role === 'store_manager' && user.store_id && Number(before.store_id) !== Number(user.store_id)) {
      fail('forbidden', 403);
    }

    if (entity_type === 'lead' && !before.owner_user_id) {
      // 无主线索经 Kanban「分配 / 改派 Owner」首次指派：与线索列表分配同一口径，
      // 同步 claim_stage=claimed，并把分配前状态（new/unassigned）纠正为 assigned，
      // 避免出现「有负责人 + 状态未分配 + 认领阶段未分配」的矛盾数据。
      await conn.query(
        `UPDATE leads
         SET owner_user_id = ?, owner_user_name = ?, claim_stage = 'claimed',
             status = CASE WHEN status IN ('new', 'unassigned') THEN 'assigned' ELSE status END
         WHERE id = ?`,
        [newOwnerId, newOwner.name, entityId]
      );
    } else {
      await conn.query(
        `UPDATE ${table} SET owner_user_id = ?, owner_user_name = ? WHERE ${idField} = ?`,
        [newOwnerId, newOwner.name, entityId]
      );
    }

    await record(conn, {
      module: 'org-chart', entity: entity_type, entityId, action: 'reassign_owner',
      actor: { id: user.id, name: user.name },
      before: { owner_user_id: before.owner_user_id, owner_user_name: before.owner_user_name },
      after: { owner_user_id: newOwnerId, owner_user_name: newOwner.name },
    });

    return {
      ok: true, entity_type, entity_id,
      new_owner_id: newOwnerId, new_owner_name: newOwner.name,
      old_owner_id: before.owner_user_id ? Number(before.owner_user_id) : null,
      old_owner_name: before.owner_user_name || null,
      store_id: Number(before.store_id),
      label: entity_type === 'lead' ? (before.contact_name || before.lead_no || `#${entityId}`) : (before.name || before.prospect_no || `#${entityId}`),
      biz_no: entity_type === 'lead' ? before.lead_no : before.prospect_no,
      lead_id: entity_type === 'prospect' ? (before.lead_id || null) : null,
      provider_user_id: entity_type === 'lead' ? (before.provider_user_id || null) : null,
      created_by: before.created_by || null,
      status: before.status || null,
    };
  });
}

/**
 * 调整工程师/Captain 的门店关联（拖拽连线）
 */
async function updateCrossStoreLinks(db, user, body = {}) {
  // 仅管理员可调整跨门店关联（先验证权限，再验证参数）
  if (user.role !== 'admin') fail('forbidden', 403);

  const { user_id, store_ids } = body;
  const uid = Number(user_id);
  if (!uid) badRequest('invalid_user_id');

  // 验证目标用户是跨门店角色
  const [targets] = await db.query(
    `SELECT id, name, role FROM users WHERE id = ?
     AND role IN ('electrical_engineer', 'structural_engineer', 'construction_captain')
     AND status = 'active'`,
    [uid]
  );
  if (!targets.length) badRequest('invalid_cross_role_user');

  const storeIds = Array.isArray(store_ids) ? [...new Set(store_ids.map(Number).filter(Boolean))] : [];
  if (!storeIds.length) badRequest('store_ids_required');

  // 验证门店有效
  const [stores] = await db.query(
    `SELECT id FROM stores WHERE status = 'active' AND id IN (${storeIds.map(() => '?').join(',')})`,
    storeIds
  );
  if (stores.length !== storeIds.length) badRequest('store_not_found');

  return withTransaction(db, async (conn) => {
    await conn.query('DELETE FROM user_stores WHERE user_id = ?', [uid]);
    for (const sid of storeIds) {
      await conn.query('INSERT IGNORE INTO user_stores (user_id, store_id) VALUES (?,?)', [uid, sid]);
    }
    await record(conn, {
      module: 'org-chart', entity: 'cross_store_links', entityId: uid, action: 'update',
      actor: { id: user.id, name: user.name },
      after: { user_id: uid, store_ids: storeIds },
    });
    return { ok: true, user_id: uid, store_ids: storeIds };
  });
}

/**
 * 调整门店固定成员（店长/销售员）的门店归属（拖拽到其他门店簇）。
 * 仅系统管理员可操作；不涉及账号、权限等其他字段。
 */
async function setMemberStore(db, user, body = {}) {
  if (user.role !== 'admin') fail('forbidden', 403);

  const memberId = Number(body.user_id);
  const storeId = Number(body.store_id);
  if (!memberId) badRequest('invalid_user_id');
  if (!storeId) badRequest('invalid_store_id');

  const [members] = await db.query(
    `SELECT id, name, role, store_id FROM users
     WHERE id = ? AND role IN ('store_manager', 'store_clerk') AND status = 'active'`,
    [memberId]
  );
  if (!members.length) badRequest('invalid_member');
  const member = members[0];

  const [stores] = await db.query(
    "SELECT id, name FROM stores WHERE id = ? AND status = 'active'",
    [storeId]
  );
  if (!stores.length) badRequest('store_not_found');

  if (Number(member.store_id) === storeId) {
    return { ok: true, changed: false, user_id: memberId, store_id: storeId };
  }

  return withTransaction(db, async (conn) => {
    if (member.role === 'store_manager') {
      // 每个门店至多一名店长：目标门店已有店长时拒绝
      const [existing] = await conn.query(
        "SELECT id, name FROM users WHERE role = 'store_manager' AND status = 'active' AND store_id = ? AND id <> ? LIMIT 1",
        [storeId, memberId]
      );
      if (existing.length) badRequest('store_manager_exists');
    }

    await conn.query('UPDATE users SET store_id = ? WHERE id = ?', [storeId, memberId]);
    await record(conn, {
      module: 'org-chart', entity: 'member_store', entityId: memberId, action: 'update',
      actor: { id: user.id, name: user.name },
      before: { store_id: Number(member.store_id) || null },
      after: { store_id: storeId, store_name: stores[0].name, member_name: member.name },
    });
    return {
      ok: true, changed: true, user_id: memberId, store_id: storeId, store_name: stores[0].name,
    };
  });
}

/**
 * 解除工程师/Captain 与单个门店的覆盖关联（拖拽到删除区）。
 * 仅系统管理员可操作。
 */
async function unlinkCrossStore(db, user, body = {}) {
  if (user.role !== 'admin') fail('forbidden', 403);

  const uid = Number(body.user_id);
  const storeId = Number(body.store_id);
  if (!uid) badRequest('invalid_user_id');
  if (!storeId) badRequest('invalid_store_id');

  const [targets] = await db.query(
    `SELECT id, name FROM users WHERE id = ?
     AND role IN ('electrical_engineer', 'structural_engineer', 'construction_captain')
     AND status = 'active'`,
    [uid]
  );
  if (!targets.length) badRequest('invalid_cross_role_user');

  return withTransaction(db, async (conn) => {
    const [result] = await conn.query(
      'DELETE FROM user_stores WHERE user_id = ? AND store_id = ?',
      [uid, storeId]
    );
    if (!result.affectedRows) badRequest('link_not_found');
    await record(conn, {
      module: 'org-chart', entity: 'cross_store_links', entityId: uid, action: 'unlink',
      actor: { id: user.id, name: user.name },
      before: { user_id: uid, store_id: storeId },
    });
    return { ok: true, user_id: uid, store_id: storeId };
  });
}

module.exports = {
  KANBAN_ROLES,
  ENGINEERING_KANBAN_ROLES,
  ENGINEERING_PROJECT_COLUMNS,
  ENGINEERING_TICKET_COLUMNS,
  orgChart,
  salesOverview,
  kanbanOverview,
  engineeringKanban,
  reviewQueue,
  managedStoreIds,
  reassignOwner,
  updateCrossStoreLinks,
  setMemberStore,
  unlinkCrossStore,
};
