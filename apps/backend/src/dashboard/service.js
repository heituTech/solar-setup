'use strict';

/**
 * 角色概览统一数据协议：
 *   { scope, scope_label, cards[], charts[], lists[] }
 * 前端按协议通用渲染（卡片 + D3 图表 + 明细列表），各角色差异只在统计口径。
 * 口径原则：
 *   - admin：全公司经营面（销售、收款、应收、库存、项目）
 *   - store_manager：本店经营面 + 本月目标达成 + 团队业绩
 *   - store_clerk：仅本人开单、业绩、线索与客户
 *   - finance：收款、应收与逾期结构，不展示库存与项目施工细节
 *   - 电气/结构工程师：仅本人负责项目的阶段分布与售后工单，不展示任何金额
 *   - 施工队长：仅本人施工项目的施工/验收进度
 *   - warehouse：库存规模、预警、发料与出入库，不展示经营金额
 */

const { projectFilter } = require('../common/scope');
const projectService = require('../project/service');
const salesService = require('../sales/service');
const financeService = require('../finance/service');
const inventoryService = require('../inventory/service');
const aftersalesService = require('../aftersales/service');
const targetsService = require('../targets/service');
const leadProspectStats = require('../project/lead-prospect-stats');

const { STATUS } = projectService;
const DAY_MS = 24 * 60 * 60 * 1000;

// 项目状态口径：主链路顺序与中文标签，用于阶段分布图
const STAGE_ORDER = [
  STATUS.CREATED, STATUS.SURVEYING, STATUS.SURVEYED, STATUS.QUOTED, STATUS.CONTRACTED,
  STATUS.MATERIAL_ISSUED, STATUS.CONSTRUCTING, STATUS.CONSTRUCTED, STATUS.ACCEPTED,
  STATUS.GRID_CONNECTED, STATUS.SETTLED, STATUS.CLOSED,
];
const STAGE_LABEL = {
  created: '待勘测', surveying: '勘测中', surveyed: '已勘测', quoted: '已报价',
  contracted: '已签约', material_issued: '已领料', constructing: '施工中',
  constructed: '施工完成', accepted: '已验收待并网', grid_connected: '已并网',
  settled: '已结清', closed: '已闭环',
};
const DONE_STATUSES = [STATUS.SETTLED, STATUS.CLOSED];

const LEAD_STATUS_LABEL = {
  new: '新建', unassigned: '未分配', assigned: '已分配', contacted: '已联系',
  qualified: '已合格', disqualified: '不合格', lost_lead: '流失线索',
};

const METHOD_LABEL = {
  cash: '现金', bank: '银行转账/二维码', wechat: '微信', alipay: '支付宝', payment_gateway: '支付渠道',
};
const CATEGORY_LABEL = {
  module: '光伏组件', inverter: '逆变器', battery: '电池', bracket: '支架',
  cable: '线缆', distribution_box: '配电箱', other: '其他', package: '套餐',
};

// ---------------------------------------------------------------------------
// 通用小工具
// ---------------------------------------------------------------------------
const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;
const hint = (key, params) => ({ key, params: params || {} });

function card(key, label, value, options = {}) {
  return {
    key,
    label,
    value: options.format === 'text' ? value : round2(value),
    hint: options.hint || null,
    format: options.format || 'number',
    tone: options.tone || 'default',
  };
}

function chart(key, type, title, data, options = {}) {
  return {
    key,
    type,
    title,
    unit: options.unit || 'number',
    horizontal: Boolean(options.horizontal),
    data: data || [],
  };
}

function ring(key, title, value, options = {}) {
  return {
    key,
    type: 'ring',
    title,
    unit: options.unit || 'percent',
    value: round2(value),
    max: options.max || 100,
    caption: options.caption || '',
  };
}

function list(key, title, rows, options = {}) {
  return {
    key,
    title,
    empty: options.empty || '暂无数据',
    link: options.link || '',
    link_label: options.link_label || '',
    rows: rows || [],
  };
}

function row(primary, secondary, value, options = {}) {
  return {
    primary: primary || '-',
    secondary: secondary || '',
    value: value === null || value === undefined || Number.isNaN(Number(value)) ? null : round2(value),
    format: options.format || 'number',
    tag: options.tag || '',
    tag_params: options.tag_params || null,
    tag_type: options.tag_type || 'info',
    link: options.link || '',
  };
}

async function timeContext(db) {
  const [[rowset]] = await db.query(
    `SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS today,
            DATE_FORMAT(CURDATE(), '%Y-%m') AS month,
            DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 1 MONTH), '%Y-%m') AS prev_month`
  );
  return rowset;
}

/** 以数据库当天为终点，倒推 n 天的 YYYY-MM-DD 键（避免应用与数据库时区不一致）。 */
function dayKeys(today, days) {
  const base = new Date(`${today}T00:00:00Z`).getTime();
  const keys = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    keys.push(new Date(base - i * DAY_MS).toISOString().slice(0, 10));
  }
  return keys;
}

/** 把按天分组的查询结果补齐为连续序列，缺失日期补 0。 */
async function dailySeries(db, sql, params, keys) {
  const [rows] = await db.query(sql, params);
  const map = new Map(rows.map((item) => [String(item.d), Number(item.v) || 0]));
  return keys.map((key) => ({ label: key.slice(5), value: map.get(key) || 0 }));
}

async function stageRows(db, user) {
  const filter = projectFilter(user, 'p');
  const where = [`p.status <> '${STATUS.CANCELLED}'`];
  const params = [];
  if (filter.sql) { where.push(filter.sql); params.push(...filter.params); }
  const [rows] = await db.query(
    `SELECT p.status, COUNT(*) AS total FROM projects p WHERE ${where.join(' AND ')} GROUP BY p.status`,
    params
  );
  const counts = new Map(rows.map((item) => [item.status, Number(item.total)]));
  return STAGE_ORDER
    .filter((status) => counts.get(status))
    .map((status) => ({ label: STAGE_LABEL[status], value: counts.get(status) }));
}

function stageCounts(rows) {
  const map = new Map(rows.map((item) => [item.label, Number(item.value)]));
  const totalOf = (labels) => labels.reduce((sum, label) => sum + (map.get(label) || 0), 0);
  return {
    total: rows.reduce((sum, item) => sum + Number(item.value), 0),
    of: (...labels) => totalOf(labels),
  };
}

function moneyText(value) {
  return `$${Number(value || 0).toFixed(2)}`;
}

// ---------------------------------------------------------------------------
// 经营面：管理员（全公司）与店长（本店）共用
// ---------------------------------------------------------------------------
async function shopPayload(db, user, tc, storeId) {
  const storeSql = storeId ? ' AND store_id = ?' : '';
  const storeParams = storeId ? [storeId] : [];
  const keys30 = dayKeys(tc.today, 30);

  const [
    salesToday, receiptsToday, outstanding, lowStockItems, stages, salesTrend,
    monthSalesRow, prevSalesRow,
  ] = await Promise.all([
    salesService.todaySummary(db, user),
    financeService.todayReceiptsSummary(db, user),
    financeService.outstandingSummary(db, user),
    inventoryService.lowStock(db, user),
    stageRows(db, user),
    dailySeries(db,
      `SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS d, COALESCE(SUM(total_amount), 0) AS v
       FROM sales_orders
       WHERE status <> 'cancelled' AND created_at >= DATE_SUB(CURDATE(), INTERVAL 29 DAY)${storeSql}
       GROUP BY d`, storeParams, keys30),
    db.query(
      `SELECT COALESCE(SUM(total_amount), 0) AS amount, COUNT(*) AS count FROM sales_orders
       WHERE status <> 'cancelled' AND DATE_FORMAT(created_at, '%Y-%m') = ?${storeSql}`,
      [tc.month, ...storeParams]
    ),
    db.query(
      `SELECT COALESCE(SUM(total_amount), 0) AS amount FROM sales_orders
       WHERE status <> 'cancelled' AND DATE_FORMAT(created_at, '%Y-%m') = ?${storeSql}`,
      [tc.prev_month, ...storeParams]
    ),
  ]);

  const monthAmount = round2(monthSalesRow[0][0].amount);
  const monthCount = Number(monthSalesRow[0][0].count);
  const prevAmount = round2(prevSalesRow[0][0].amount);
  const monthHint = prevAmount > 0
    ? hint('较上月 {pct}%', { pct: `${monthAmount >= prevAmount ? '+' : ''}${round2(((monthAmount - prevAmount) / prevAmount) * 100)}` })
    : hint('上月无销售');

  const stagesInfo = stageCounts(stages);
  const overdueAmount = round2(outstanding.overdue.reduce(
    (sum, item) => sum + (Number(item.amount) - Number(item.received_amount)), 0
  ));
  // 线索/商机统一口径：admin 全公司，店长本门店；已转化 qualified 线索不在线索维度重复计数
  const salesStats = await leadProspectStats.loadLeadProspectStats(db, { storeId: storeId || null });

  const cards = [
    card('today_sales', '今日销售', salesToday.amount, {
      format: 'money', hint: hint('{n} 单', { n: salesToday.count }),
    }),
    card('today_receipts', '今日收款', receiptsToday.amount, {
      format: 'money', hint: hint('{n} 笔', { n: receiptsToday.count }),
    }),
    card('outstanding', '待收账款', outstanding.total, {
      format: 'money', hint: hint('含逾期款项'),
      tone: overdueAmount > 0 ? 'warning' : 'success',
    }),
    card('low_stock', '库存预警', lowStockItems.length, {
      hint: hint('低于安全库存'), tone: lowStockItems.length ? 'danger' : 'success',
    }),
    card('active_projects', '在建项目', stagesInfo.total - stagesInfo.of('已结清', '已闭环'), {
      hint: hint('未结清项目'),
    }),
    card('pending_leads', '待跟进线索', salesStats.lead.pending, {
      hint: hint('不含已转化为商机的线索'),
    }),
    card('pending_prospects', '待跟进商机', salesStats.prospect.pending, {
      hint: hint('进行中商机'),
    }),
    card('won_prospects', '已成交商机', salesStats.prospect.won, {
      tone: salesStats.prospect.won ? 'success' : 'default',
    }),
    card('month_sales', '本月销售', monthAmount, {
      format: 'money', hint: monthHint,
    }),
  ];

  const charts = [
    chart('sales_trend', 'area', '近 30 天销售趋势', salesTrend, { unit: 'money' }),
    chart('stage_donut', 'donut', '项目阶段分布', stages, { unit: 'number' }),
    chart('lead_prospect_queue', 'bar', '线索/商机跟进统计', salesStats.queue, { horizontal: true }),
    chart('lead_pending_donut', 'donut', '待跟进线索状态', salesStats.lead.pending_breakdown, { unit: 'number' }),
    chart('prospect_status_donut', 'donut', '商机状态分布', salesStats.prospect.status_breakdown, { unit: 'number' }),
  ];

  const lists = [
    list('outstanding', '待收款项', outstanding.items.slice(0, 5).map((item) => {
      const left = Number(item.amount) - Number(item.received_amount);
      const overdueDays = Number(item.overdue_days) || 0;
      return row(item.project_no || item.name, item.customer_name || '', left, {
        format: 'money',
        tag: overdueDays > 0 ? '逾期 {n} 天' : '未逾期',
        tag_params: overdueDays > 0 ? { n: overdueDays } : null,
        tag_type: overdueDays > 0 ? 'danger' : 'info',
        link: item.project_id ? `/projects/${item.project_id}` : '',
      });
    }), { empty: '暂无待收款项', link: '/finance', link_label: '去处理收款' }),
    list('low_stock', '库存预警明细', lowStockItems.slice(0, 5).map((item) => row(
      item.product_name,
      item.store_name || '',
      null,
      { tag: `${item.qty} / ${item.safety_qty} ${item.unit}`, tag_type: 'danger', link: '/inventory' }
    )), { empty: '库存充足，无预警', link: '/inventory', link_label: '库存管理' }),
  ];

  // 管理员额外：门店业绩对比 + 库存金额类别占比 + 最近开单
  if (!storeId) {
    const [storeRank, categoryRows, recentOrders] = await Promise.all([
      db.query(
        `SELECT s.name AS label, COALESCE(SUM(o.total_amount), 0) AS v
         FROM sales_orders o JOIN stores s ON s.id = o.store_id
         WHERE o.status <> 'cancelled' AND DATE_FORMAT(o.created_at, '%Y-%m') = ?
         GROUP BY s.id, s.name ORDER BY v DESC LIMIT 6`, [tc.month]
      ),
      db.query(
        `SELECT p.category AS label, COALESCE(SUM(st.qty * st.cost_price), 0) AS v
         FROM stocks st JOIN products p ON p.id = st.product_id
         GROUP BY p.category ORDER BY v DESC`
      ),
      db.query(
        `SELECT o.order_no, o.customer_name, o.total_amount, o.status, o.created_at, s.name AS store_name
         FROM sales_orders o LEFT JOIN stores s ON s.id = o.store_id
         ORDER BY o.id DESC LIMIT 5`
      ),
    ]);
    charts.push(chart('store_rank', 'bar', '门店本月业绩',
      storeRank[0].map((item) => ({ label: item.label, value: round2(item.v) })), { unit: 'money', horizontal: true }));
    charts.push(chart('stock_category', 'donut', '库存金额类别占比',
      categoryRows[0].map((item) => ({
        label: CATEGORY_LABEL[item.label] || item.label, value: round2(item.v),
      })), { unit: 'money' }));
    lists.push(list('recent_orders', '最近开单', recentOrders[0].map((item) => row(
      item.order_no, `${item.store_name || '-'} · ${item.customer_name || '-'}`, item.total_amount,
      { format: 'money', link: '/sales' }
    )), { empty: '暂无开单记录', link: '/sales', link_label: '门店开单' }));
  } else {
    // 店长额外：本月目标达成率（环形）+ 团队本月业绩
    let summary = null;
    try {
      summary = await targetsService.targetSummary(db, {}, user);
    } catch (error) {
      summary = null;
    }
    const achievement = summary && summary.achievement ? Number(summary.achievement.deal_amount) || 0 : 0;
    const targetAmount = summary && summary.effective_target ? Number(summary.effective_target.deal_amount) || 0 : 0;
    const actualAmount = summary && summary.actual ? Number(summary.actual.deal_amount) || 0 : 0;
    cards.push(card('month_target', '本月目标达成', achievement, {
      format: 'percent',
      hint: targetAmount > 0 ? hint('目标 {amount}', { amount: moneyText(targetAmount) }) : hint('本月未设目标'),
      tone: achievement >= 100 ? 'success' : achievement >= 60 ? 'warning' : 'danger',
    }));
    charts.push(ring('target_ring', '本月目标达成', achievement, {
      caption: targetAmount > 0 ? `${moneyText(actualAmount)} / ${moneyText(targetAmount)}` : moneyText(actualAmount),
    }));
    // 团队业绩按本月开单金额排名，避免未配置提成规则时图表为空
    const [teamRows] = await db.query(
      `SELECT u.name AS label, COALESCE(SUM(o.total_amount), 0) AS v
       FROM users u
       LEFT JOIN sales_orders o ON o.created_by = u.id AND o.status <> 'cancelled'
         AND DATE_FORMAT(o.created_at, '%Y-%m') = ?
       WHERE u.store_id = ? AND u.role = 'store_clerk' AND u.status = 'active'
       GROUP BY u.id, u.name ORDER BY v DESC LIMIT 10`,
      [tc.month, storeId]
    );
    const members = teamRows
      .map((item) => ({ label: item.label, value: round2(item.v) }))
      .filter((item) => item.value > 0);
    charts.push(chart('team_rank', 'bar', '团队本月业绩', members, { unit: 'money', horizontal: true }));
    const [leadRows] = await db.query(
      `SELECT l.contact_name, l.lead_no, l.status, l.phone, l.created_at
       FROM leads l WHERE l.store_id = ? AND l.status IN ('new', 'assigned', 'contacted', 'qualified')
       ORDER BY l.id DESC LIMIT 5`, [storeId]
    );
    lists.push(list('recent_leads', '最近线索', leadRows.map((item) => row(
      item.contact_name || item.lead_no, item.phone || '', null,
      { tag: LEAD_STATUS_LABEL[item.status] || item.status, tag_type: item.status === 'qualified' ? 'success' : 'warning', link: '/leads' }
    )), { empty: '暂无线索', link: '/leads', link_label: '线索管理' }));
  }

  return {
    scope: storeId ? 'store' : 'company',
    scope_label: storeId ? '本门店数据' : '全公司数据',
    cards,
    charts,
    lists,
  };
}

// ---------------------------------------------------------------------------
// 门店店员：仅本人数据
// ---------------------------------------------------------------------------
async function clerkPayload(db, user, tc) {
  const storeId = Number(user.store_id || 0);
  const keys14 = dayKeys(tc.today, 14);
  const [
    todayRow, monthRow, myTrend, customerRow, stageRow, activeProjects, myLeads,
  ] = await Promise.all([
    db.query(
      `SELECT COALESCE(SUM(total_amount), 0) AS amount, COUNT(*) AS count FROM sales_orders
       WHERE status <> 'cancelled' AND created_by = ? AND DATE(created_at) = CURDATE()`, [user.id]
    ),
    db.query(
      `SELECT COALESCE(SUM(total_amount), 0) AS amount, COUNT(*) AS count FROM sales_orders
       WHERE status <> 'cancelled' AND created_by = ? AND DATE_FORMAT(created_at, '%Y-%m') = ?`,
      [user.id, tc.month]
    ),
    dailySeries(db,
      `SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS d, COALESCE(SUM(total_amount), 0) AS v
       FROM sales_orders
       WHERE status <> 'cancelled' AND created_by = ? AND created_at >= DATE_SUB(CURDATE(), INTERVAL 13 DAY)
       GROUP BY d`, [user.id], keys14),
    // 客户档案全局化后无 owner 绑定：「我的客户」改按本人下单/成交项目服务过的去重客户统计
    db.query(
      `SELECT COUNT(DISTINCT c.id) AS total FROM customers c
       WHERE EXISTS (
         SELECT 1 FROM sales_orders o
         WHERE o.customer_id = c.id AND o.created_by = ?
       ) OR EXISTS (
         SELECT 1 FROM projects p
         WHERE p.customer_id = c.id AND (p.sales_user_id = ? OR p.created_by = ?)
       )`,
      [user.id, user.id, user.id]
    ),
    db.query(
      `SELECT p.status, COUNT(*) AS total FROM projects p
       WHERE p.status <> 'cancelled' AND p.status NOT IN (?, ?)
         AND (p.sales_user_id = ? OR p.created_by = ?)
       GROUP BY p.status`, [STATUS.SETTLED, STATUS.CLOSED, user.id, user.id]
    ),
    db.query(
      `SELECT p.id, p.project_no, p.customer_name, p.status, p.updated_at FROM projects p
       WHERE p.status <> 'cancelled' AND p.status NOT IN (?, ?)
         AND (p.sales_user_id = ? OR p.created_by = ?)
       ORDER BY p.updated_at DESC, p.id DESC LIMIT 5`,
      [STATUS.SETTLED, STATUS.CLOSED, user.id, user.id]
    ),
    db.query(
      `SELECT lead_no, contact_name, phone, status FROM leads
       WHERE owner_user_id = ? ORDER BY id DESC LIMIT 5`, [user.id]
    ),
  ]);

  let summary = null;
  try {
    summary = await targetsService.targetSummary(db, {}, user);
  } catch (error) {
    summary = null;
  }
  const rate = summary && summary.achievement ? Number(summary.achievement.converted_deal) || 0 : 0;
  const actTarget = summary && summary.effective_target ? Number(summary.effective_target.converted_deal) || 0 : 0;
  const actActual = summary && summary.actual ? Number(summary.actual.converted_deal) || 0 : 0;
  // 我的线索/商机统一按 owner_user_id 统计；已转化线索只计入商机，不重复留在待跟进线索
  const salesStats = await leadProspectStats.loadLeadProspectStats(db, { ownerId: user.id });
  const leadCounts = salesStats.lead.pending_breakdown;
  const pendingLeads = salesStats.lead.pending;
  const projectCount = stageRow[0].reduce((sum, item) => sum + Number(item.total), 0);

  return {
    scope: 'self',
    scope_label: '我的数据',
    cards: [
      card('today_orders', '我的今日开单', todayRow[0][0].amount, {
        format: 'money', hint: hint('{n} 单', { n: Number(todayRow[0][0].count) }),
      }),
      card('month_sales', '我的本月业绩', monthRow[0][0].amount, {
        format: 'money', hint: hint('{n} 单', { n: Number(monthRow[0][0].count) }),
      }),
      card('month_target', '本月目标达成', rate, {
        format: 'percent',
        hint: actTarget > 0 ? hint('目标 {amount}', { amount: `${round2(actTarget)} kW` }) : hint('本月未设目标'),
        tone: rate >= 100 ? 'success' : rate >= 60 ? 'warning' : 'danger',
      }),
      card('my_leads', '待跟进线索', pendingLeads, { hint: hint('不含已转化为商机的线索') }),
      card('my_pending_prospects', '待跟进商机', salesStats.prospect.pending, {
        hint: hint('进行中商机'),
      }),
      card('my_customers', '我的客户', customerRow[0][0].total, { hint: hint('客户档案') }),
      card('my_projects', '我的在建项目', projectCount, { hint: hint('未结清项目') }),
    ],
    charts: [
      chart('my_trend', 'bar', '近 14 天我的开单', myTrend, { unit: 'money' }),
      chart('my_lead_prospect_queue', 'bar', '线索/商机跟进统计', salesStats.queue, { horizontal: true }),
      chart('lead_donut', 'donut', '待跟进线索状态', leadCounts, { unit: 'number' }),
      chart('my_prospect_status_donut', 'donut', '商机状态分布', salesStats.prospect.status_breakdown, { unit: 'number' }),
      ring('target_ring', '本月目标达成', rate, {
        caption: actTarget > 0 ? `${round2(actActual)} / ${round2(actTarget)} kW` : `${round2(actActual)} kW`,
      }),
    ],
    lists: [
      list('my_projects', '我的在建项目', activeProjects[0].map((item) => row(
        item.project_no, item.customer_name, null,
        { tag: STAGE_LABEL[item.status] || item.status, link: `/projects/${item.id}` }
      )), { empty: '暂无在建项目', link: '/projects', link_label: '项目工单' }),
      list('recent_leads', '我的线索', myLeads[0].map((item) => row(
        item.contact_name || item.lead_no, item.phone || '', null,
        { tag: LEAD_STATUS_LABEL[item.status] || item.status, tag_type: item.status === 'qualified' ? 'success' : 'warning', link: '/leads' }
      )), { empty: '暂无线索', link: '/leads', link_label: '线索管理' }),
    ],
  };
}

// ---------------------------------------------------------------------------
// 公司财务：收款、应收与逾期
// ---------------------------------------------------------------------------
async function financePayload(db, user, tc) {
  const keys30 = dayKeys(tc.today, 30);
  const [today, outstanding, trendRows, monthRow, monthReceivable, methodRows, recentReceipts] = await Promise.all([
    financeService.todayReceiptsSummary(db, user),
    financeService.outstandingSummary(db, user),
    dailySeries(db,
      `SELECT DATE_FORMAT(r.created_at, '%Y-%m-%d') AS d, COALESCE(SUM(r.amount), 0) AS v
       FROM receipts r WHERE r.status = 'confirmed' AND r.created_at >= DATE_SUB(CURDATE(), INTERVAL 29 DAY) GROUP BY d`, [], keys30),
    db.query(
      `SELECT COALESCE(SUM(amount), 0) AS amount, COUNT(*) AS count FROM receipts
       WHERE status = 'confirmed' AND DATE_FORMAT(created_at, '%Y-%m') = ?`, [tc.month]
    ),
    db.query(
      `SELECT COALESCE(SUM(amount), 0) AS amount, COUNT(*) AS count FROM receivables
       WHERE DATE_FORMAT(created_at, '%Y-%m') = ?`, [tc.month]
    ),
    db.query(
      `SELECT method, COALESCE(SUM(amount), 0) AS v FROM receipts
       WHERE status = 'confirmed' AND DATE_FORMAT(created_at, '%Y-%m') = ? GROUP BY method ORDER BY v DESC`, [tc.month]
    ),
    db.query(
      `SELECT r.receipt_no, r.amount, r.method, r.created_at, p.project_no, p.customer_name
       FROM receipts r LEFT JOIN projects p ON p.id = r.project_id
       WHERE r.status = 'confirmed'
       ORDER BY r.id DESC LIMIT 5`
    ),
  ]);

  // 账龄：未逾期 / 1-30 / 31-60 / 61-90 / 90 天以上
  const buckets = [
    { label: '未逾期', min: -Infinity, max: 0 },
    { label: '1-30 天', min: 0, max: 30 },
    { label: '31-60 天', min: 30, max: 60 },
    { label: '61-90 天', min: 60, max: 90 },
    { label: '90 天以上', min: 90, max: Infinity },
  ].map((bucket) => ({ label: bucket.label, value: 0, min: bucket.min, max: bucket.max }));
  const customerMap = new Map();
  let overdueAmount = 0;
  let overdueCount = 0;
  for (const item of outstanding.items) {
    const left = Number(item.amount) - Number(item.received_amount);
    const overdueDays = Number(item.overdue_days) || 0;
    const bucket = buckets.find((entry) => overdueDays > entry.min && overdueDays <= entry.max) || buckets[0];
    bucket.value = round2(bucket.value + left);
    const key = item.customer_name || item.project_no || '-';
    customerMap.set(key, round2((customerMap.get(key) || 0) + left));
    if (overdueDays > 0) { overdueAmount = round2(overdueAmount + left); overdueCount += 1; }
  }
  const topCustomers = [...customerMap.entries()]
    .sort((left, right) => right[1] - left[1])
    .slice(0, 5)
    .map(([label, value]) => ({ label, value }));

  return {
    scope: 'company',
    scope_label: '全公司财务数据',
    cards: [
      card('today_receipts', '今日收款', today.amount, {
        format: 'money', hint: hint('{n} 笔', { n: today.count }),
      }),
      card('month_receipts', '本月收款', monthRow[0][0].amount, {
        format: 'money', hint: hint('{n} 笔', { n: Number(monthRow[0][0].count) }),
      }),
      card('outstanding', '待收账款', outstanding.total, {
        format: 'money', hint: hint('含逾期款项'), tone: overdueAmount > 0 ? 'warning' : 'success',
      }),
      card('overdue', '逾期应收', overdueAmount, {
        format: 'money', hint: hint('{n} 笔', { n: overdueCount }), tone: overdueAmount > 0 ? 'danger' : 'success',
      }),
      card('month_receivable', '本月新增应收', monthReceivable[0][0].amount, {
        format: 'money', hint: hint('{n} 笔', { n: Number(monthReceivable[0][0].count) }),
      }),
    ],
    charts: [
      chart('receipts_trend', 'area', '近 30 天收款趋势', trendRows, { unit: 'money' }),
      chart('aging', 'bar', '应收账龄分布', buckets.map((item) => ({ label: item.label, value: item.value })),
        { unit: 'money', horizontal: true }),
      chart('top_customers', 'bar', '客户应收 TOP5', topCustomers, { unit: 'money', horizontal: true }),
      chart('method_donut', 'donut', '本月收款方式', methodRows[0].map((item) => ({
        label: METHOD_LABEL[item.method] || item.method || '其他', value: round2(item.v),
      })), { unit: 'money' }),
    ],
    lists: [
      list('overdue', '逾期应收', outstanding.overdue.slice(0, 5).map((item) => row(
        item.project_no || item.name,
        item.customer_name || '',
        Number(item.amount) - Number(item.received_amount),
        {
          format: 'money',
          tag: '逾期 {n} 天',
          tag_params: { n: Number(item.overdue_days) || 0 },
          tag_type: 'danger',
          link: item.project_id ? `/projects/${item.project_id}` : '',
        }
      )), { empty: '暂无逾期应收', link: '/finance', link_label: '去处理收款' }),
      list('recent_receipts', '最近收款', recentReceipts[0].map((item) => row(
        item.receipt_no, `${item.project_no || '-'} · ${item.customer_name || '-'}`, item.amount,
        { format: 'money', tag: METHOD_LABEL[item.method] || item.method || '', link: '/finance' }
      )), { empty: '暂无收款记录', link: '/finance', link_label: '去处理收款' }),
    ],
  };
}

// ---------------------------------------------------------------------------
// 现场角色：电气/结构工程师、施工队长（只看本人项目，不涉及金额）
// ---------------------------------------------------------------------------
async function fieldPayload(db, user, tc) {
  const keys14 = dayKeys(tc.today, 14);
  const isCaptainRole = user.role === 'construction_captain';
  const stages = await stageRows(db, user);

  if (isCaptainRole) {
    const [pendingAccept, newProjects] = await Promise.all([
      db.query(
        `SELECT p.id, p.project_no, p.customer_name, p.customer_address, p.status, p.capacity_kw, p.updated_at
         FROM projects p
         WHERE p.captain_user_id = ? AND p.status = 'constructed'
         ORDER BY p.updated_at DESC, p.id DESC LIMIT 5`, [user.id]
      ),
      dailySeries(db,
        `SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS d, COUNT(*) AS v FROM projects
         WHERE captain_user_id = ? AND status <> 'cancelled' AND created_at >= DATE_SUB(CURDATE(), INTERVAL 13 DAY)
         GROUP BY d`, [user.id], keys14),
    ]);
    const [newMonth] = await db.query(
      `SELECT COUNT(*) AS total FROM projects
       WHERE captain_user_id = ? AND status <> 'cancelled' AND DATE_FORMAT(created_at, '%Y-%m') = ?`,
      [user.id, tc.month]
    );
    const info = stageCounts(stages);
    const [activeRows] = await db.query(
      `SELECT p.id, p.project_no, p.customer_name, p.status, p.customer_address
       FROM projects p
       WHERE p.captain_user_id = ? AND p.status IN ('material_issued', 'constructing', 'constructed')
       ORDER BY p.updated_at DESC, p.id DESC LIMIT 5`, [user.id]
    );
    return {
      scope: 'project',
      scope_label: '我的施工项目',
      cards: [
        card('constructing', '施工中', info.of('已领料', '施工中'), { hint: hint('施工中 / 已领料') }),
        card('pending_accept', '待验收', info.of('施工完成'), {
          hint: hint('已完工待验收'), tone: info.of('施工完成') ? 'warning' : 'success',
        }),
        card('completed', '累计完工', info.of('施工完成', '已验收待并网', '已并网', '已结清', '已闭环'), {
          hint: hint('全部完成项目'),
        }),
        card('new_projects', '本月新增', newMonth[0].total, { hint: hint('本月新开工单') }),
      ],
      charts: [
        chart('stage_donut', 'donut', '施工阶段分布', stages, { unit: 'number' }),
        chart('new_trend', 'bar', '近 14 天新增项目', newProjects, { unit: 'number' }),
      ],
      lists: [
        list('active_projects', '我的施工项目', activeRows.map((item) => row(
          item.project_no, item.customer_name, null,
          { tag: STAGE_LABEL[item.status] || item.status, link: `/projects/${item.id}` }
        )), { empty: '暂无在建项目', link: '/projects', link_label: '项目工单' }),
        list('pending_accept', '待验收项目', pendingAccept[0].map((item) => row(
          item.project_no, item.customer_name, Number(item.capacity_kw) || null,
          { tag: STAGE_LABEL[item.status] || item.status, tag_type: 'warning', link: `/projects/${item.id}` }
        )), { empty: '暂无待验收项目', link: '/projects', link_label: '项目工单' }),
      ],
    };
  }

  const [overview, serviceOrders, newProjects] = await Promise.all([
    projectService.engineerOverview(db, user),
    aftersalesService.pendingOrders(db, user, 5),
    dailySeries(db,
      `SELECT DATE_FORMAT(p.created_at, '%Y-%m-%d') AS d, COUNT(*) AS v FROM projects p
       WHERE p.status <> 'cancelled' AND p.created_at >= DATE_SUB(CURDATE(), INTERVAL 13 DAY)
         AND (p.surveyor_id = ? OR EXISTS (
           SELECT 1 FROM project_engineers pe WHERE pe.project_id = p.id AND pe.user_id = ?))
       GROUP BY d`, [user.id, user.id], keys14),
  ]);
  const info = stageCounts(stages);
  const activeProjects = overview.active_projects || [];

  return {
    scope: 'self',
    scope_label: '我负责的项目',
    cards: [
      card('active_projects', '在建项目', overview.in_progress, { hint: hint('未结清项目') }),
      card('pending_survey', '待勘测', info.of('待勘测', '勘测中'), { hint: hint('待上门勘测') }),
      card('pending_accept', '待验收', info.of('施工完成', '已验收待并网'), {
        hint: hint('施工完成与待并网'), tone: info.of('施工完成', '已验收待并网') ? 'warning' : 'success',
      }),
      card('service_orders', '待处理售后工单', serviceOrders.total, {
        hint: hint('已派工 / 上门中'), tone: serviceOrders.total ? 'warning' : 'success',
      }),
    ],
    charts: [
      chart('stage_donut', 'donut', '项目阶段分布', stages, { unit: 'number' }),
      chart('new_trend', 'bar', '近 14 天新增项目', newProjects, { unit: 'number' }),
    ],
    lists: [
      list('active_projects', '我的在建项目', activeProjects.map((item) => row(
        item.project_no, item.customer_name, null,
        { tag: STAGE_LABEL[item.status] || item.status, link: `/projects/${item.id}` }
      )), { empty: '暂无在建项目', link: '/projects', link_label: '项目工单' }),
      list('service_orders', '待处理售后工单', (serviceOrders.items || []).map((item) => row(
        item.order_no, item.customer_name || item.project_no || '', null,
        { tag: item.status === 'on_site' ? '上门中' : item.status === 'dispatched' ? '已派工' : '待派工', tag_type: 'warning', link: '/aftersales' }
      )), { empty: '暂无待处理工单', link: '/aftersales', link_label: '售后服务' }),
    ],
  };
}

// ---------------------------------------------------------------------------
// 公司仓库：库存、预警、发料与出入库
// ---------------------------------------------------------------------------
async function warehousePayload(db, user, tc) {
  const keys7 = dayKeys(tc.today, 7);
  const [overview, moveSeries, categoryRows] = await Promise.all([
    inventoryService.warehouseOverview(db, user),
    dailySeries(db,
      `SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS d, COUNT(*) AS v FROM stock_movements
       WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 6 DAY) GROUP BY d`, [], keys7),
    db.query(
      `SELECT p.category AS label, COALESCE(SUM(st.qty * st.cost_price), 0) AS v
       FROM stocks st JOIN products p ON p.id = st.product_id
       GROUP BY p.category ORDER BY v DESC`
    ),
  ]);

  return {
    scope: 'warehouse',
    scope_label: '全公司库存数据',
    cards: [
      card('sku_count', '在库品类', overview.stocks.sku_count, {
        hint: hint('库存总量 {n}', { n: overview.stocks.total_qty }),
      }),
      card('stock_value', '库存金额', overview.stocks.value, { format: 'money', hint: hint('按成本价估算') }),
      card('low_stock', '库存预警', overview.low_stock.total, {
        hint: hint('低于安全库存'), tone: overview.low_stock.total ? 'danger' : 'success',
      }),
      card('pending_issues', '待发料领料单', overview.pending_issues.total, {
        hint: hint('待审批 / 待出库'), tone: overview.pending_issues.total ? 'warning' : 'success',
      }),
    ],
    charts: [
      chart('movement_trend', 'area', '近 7 天出入库', moveSeries, { unit: 'number' }),
      chart('stock_category', 'donut', '库存金额类别占比', categoryRows[0].map((item) => ({
        label: CATEGORY_LABEL[item.label] || item.label, value: round2(item.v),
      })), { unit: 'money' }),
    ],
    lists: [
      list('pending_issues', '待发料领料单', (overview.pending_issues.items || []).map((item) => row(
        item.issue_no, item.customer_name || item.project_no || '', null,
        {
          tag: item.status === 'approved' ? '已审批待出库' : '待审批',
          tag_type: 'warning',
          link: '/inventory',
        }
      )), { empty: '暂无待发料单', link: '/inventory', link_label: '去处理领料' }),
      list('low_stock', '库存预警明细', (overview.low_stock.items || []).map((item) => row(
        item.product_name, item.store_name || '', null,
        { tag: `${item.qty} / ${item.safety_qty} ${item.unit}`, tag_type: 'danger', link: '/inventory' }
      )), { empty: '库存充足，无预警', link: '/inventory', link_label: '库存管理' }),
      list('recent_movements', '最近出入库流水', (overview.recent_movements || []).map((item) => row(
        `${item.product_code || ''} ${item.product_name || ''}`.trim(),
        `${item.operator_name || '-'} · ${item.created_at || ''}`,
        item.qty,
        {
          tag: item.type === 'in' ? '入库' : item.type === 'out' ? '出库' : item.type === 'return' ? '退料' : '盘点',
          tag_type: item.type === 'out' ? 'danger' : item.type === 'in' ? 'success' : 'warning',
          link: '/inventory',
        }
      )), { empty: '暂无出入库记录', link: '/inventory', link_label: '库存管理' }),
    ],
  };
}

function emptyPayload() {
  return {
    scope: 'self',
    scope_label: '我的数据',
    cards: [],
    charts: [],
    lists: [],
  };
}

async function overview(db, user) {
  const tc = await timeContext(db);
  switch (user.role) {
    case 'warehouse':
      return warehousePayload(db, user, tc);
    case 'finance':
      return financePayload(db, user, tc);
    case 'admin':
      return shopPayload(db, user, tc, null);
    case 'store_manager':
      return shopPayload(db, user, tc, Number(user.store_id));
    case 'store_clerk':
      return clerkPayload(db, user, tc);
    case 'electrical_engineer':
    case 'structural_engineer':
    case 'construction_captain':
      return fieldPayload(db, user, tc);
    default:
      return emptyPayload();
  }
}

module.exports = { overview };
