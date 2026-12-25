'use strict';

const { withTransaction } = require('../common/db');
const { nextCode, dayPeriod } = require('../common/codes');
const { record } = require('../common/audit');
const { badRequest, notFound, fail, money, str, pageParams, paged, today, sortClause } = require('../common/http');
const { storeFilter, assertStore } = require('../common/scope');
const projectService = require('../project/service');
const commissionService = require('../project/commission-service');
const settlementRules = require('../project/settlement-rules');

/** 应收单：来源可为销售单定金或合同收款计划。 */
async function createReceivable(conn, data) {
  const [inserted] = await conn.query(
    `INSERT INTO receivables (project_id, store_id, source_type, source_id, name, amount, due_date, status)
     VALUES (?,?,?,?,?,?,?,?)`,
    [data.projectId || null, data.storeId || null, data.sourceType || 'payment_plan', data.sourceId || null,
      data.name, money(data.amount, 0), data.dueDate || null, data.status || 'pending']
  );
  return inserted.insertId;
}

/** 合同签订后，把收款计划同步为应收单。 */
async function createReceivablesForPlans(db, projectId) {
  const [plans] = await db.query('SELECT * FROM payment_plans WHERE project_id = ? ORDER BY seq', [projectId]);
  const [projects] = await db.query('SELECT store_id FROM projects WHERE id = ? LIMIT 1', [projectId]);
  const storeId = projects.length ? projects[0].store_id : null;
  return withTransaction(db, async (conn) => {
    const ids = [];
    for (const plan of plans) {
      const [exists] = await conn.query(
        "SELECT id FROM receivables WHERE source_type = 'payment_plan' AND source_id = ? LIMIT 1", [plan.id]
      );
      if (exists.length) { ids.push(exists[0].id); continue; }
      ids.push(await createReceivable(conn, {
        projectId, storeId, sourceType: 'payment_plan', sourceId: plan.id,
        name: plan.name, amount: plan.amount, dueDate: plan.due_date,
      }));
    }
    return ids;
  });
}

/** 销售单定金：直接生成一条已结清应收 + 收款流水。 */
async function createDepositReceipt(conn, data) {
  const amount = money(data.amount, 0);
  if (amount <= 0) return null;
  const receivableId = await createReceivable(conn, {
    projectId: data.projectId, storeId: data.storeId, sourceType: 'sales_order',
    sourceId: data.salesOrderId, name: '销售定金', amount, dueDate: today(), status: 'paid',
  });
  await conn.query('UPDATE receivables SET received_amount = ? WHERE id = ?', [amount, receivableId]);
  const receiptNo = await nextCode(conn, 'receipt', 'RC', { period: dayPeriod(), separator: '-', width: 4 });
  const [inserted] = await conn.query(
    `INSERT INTO receipts (receipt_no, project_id, sales_order_id, receivable_id, amount, method, received_at, status, remark, operator_id, operator_name)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    [receiptNo, data.projectId || null, data.salesOrderId || null, receivableId, amount,
      data.method || 'bank', data.receivedAt || today(), 'confirmed', data.remark || '销售单定金',
      data.user ? data.user.id : null, data.user ? data.user.name : null]
  );
  await record(conn, {
    module: 'finance', entity: 'receipt', entityId: inserted.insertId, action: 'create',
    actor: { id: data.user ? data.user.id : null, name: data.user ? data.user.name : null },
    after: { receipt_no: receiptNo, amount, receivable_id: receivableId },
  });
  return { receiptId: inserted.insertId, receipt_no: receiptNo, receivableId };
}

async function listReceivables(db, query, user) {
  const { page, pageSize, offset } = pageParams(query);
  const filter = storeFilter(user, 'r.store_id');
  const where = [];
  const params = [];
  if (filter.sql) { where.push(filter.sql); params.push(...filter.params); }
  if (query.status) { where.push('r.status = ?'); params.push(query.status); }
  if (query.project_id) { where.push('r.project_id = ?'); params.push(Number(query.project_id)); }
  const order = sortClause(query, {
    id: 'r.id',
    project_no: 'p.project_no',
    customer_name: 'p.customer_name',
    name: 'r.name',
    amount: 'r.amount',
    received_amount: 'r.received_amount',
    due_date: 'r.due_date',
    status: 'r.status',
  }, "r.status IN ('pending','partial') DESC, r.due_date ASC, r.id DESC");
  if (query.overdue === '1') {
    where.push("r.status IN ('pending','partial') AND r.due_date < CURDATE()");
  }
  if (query.keyword) {
    where.push('(p.project_no LIKE ? OR p.customer_name LIKE ? OR r.name LIKE ?)');
    const like = `%${query.keyword}%`;
    params.push(like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total FROM receivables r
     LEFT JOIN projects p ON p.id = r.project_id ${clause}`, params
  );
  const [items] = await db.query(
    `SELECT r.*, p.project_no, p.customer_name,
       (SELECT COALESCE(SUM(rc.amount), 0) FROM receipts rc
        WHERE rc.receivable_id = r.id AND rc.status = 'pending') AS pending_amount
     FROM receivables r LEFT JOIN projects p ON p.id = r.project_id
     ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(items, total, page, pageSize);
}

/** 收款录入：仅财务录入，生成待销售经理确认的收款单，确认后才核销应收。 */
async function receive(db, payload, user) {
  // 客户付款金额只能由公司财务或系统管理员录入（服务层硬校验，防止权限页覆盖绕过）
  if (!['admin', 'finance'].includes(user.role)) fail('receipt_finance_only', 403);
  const receivableId = Number(payload.receivable_id);
  const amount = money(payload.amount, 0);
  if (!receivableId) badRequest('receivable_required');
  if (amount <= 0) badRequest('invalid_amount');

  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM receivables WHERE id = ? FOR UPDATE', [receivableId]);
    if (!rows.length) notFound('receivable_not_found');
    const receivable = rows[0];
    // 店长只能核销本门店应收；公司财务跨门店
    assertStore(user, receivable.store_id);
    if (receivable.status === 'paid') fail('receivable_already_paid', 409);
    const [[pending]] = await conn.query(
      "SELECT COALESCE(SUM(amount), 0) AS total FROM receipts WHERE receivable_id = ? AND status = 'pending'",
      [receivableId]
    );
    const remaining = Math.round(
      (Number(receivable.amount) - Number(receivable.received_amount) - Number(pending.total || 0)) * 100
    ) / 100;
    if (amount - remaining > 0.001) {
      fail('over_receipt', 400, { remaining });
    }

    const receiptNo = await nextCode(conn, 'receipt', 'RC', { period: dayPeriod(), separator: '-', width: 4 });
    const [inserted] = await conn.query(
      `INSERT INTO receipts (receipt_no, project_id, receivable_id, amount, method, received_at, status, remark, operator_id, operator_name)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [receiptNo, receivable.project_id, receivableId, amount, payload.method || 'bank',
        str(payload.received_at, { max: 20 }) || today(), 'pending', str(payload.remark, { max: 255 }),
        user.id, user.name]
    );
    await record(conn, {
      module: 'finance', entity: 'receipt', entityId: inserted.insertId, action: 'create',
      actor: { id: user.id, name: user.name },
      after: { receipt_no: receiptNo, amount, receivable_id: receivableId, status: 'pending' },
    });
    return {
      receipt_id: inserted.insertId, receipt_no: receiptNo, status: 'pending',
      receivable_status: receivable.status, settled: null,
    };
  });
}

/** 销售经理确认收款：确认后核销应收、同步收款计划，全部结清后自动登记质保。 */
async function confirmReceipt(db, receiptId, user) {
  if (!['admin', 'store_manager'].includes(user.role)) fail('receipt_manager_confirm_only', 403);
  if (!Number(receiptId)) badRequest('receipt_required');
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM receipts WHERE id = ? FOR UPDATE', [receiptId]);
    if (!rows.length) notFound('receipt_not_found');
    const receipt = rows[0];
    if (receipt.status !== 'pending') fail('receipt_already_confirmed', 409);
    if (!receipt.receivable_id) badRequest('receivable_required');
    const [recvRows] = await conn.query('SELECT * FROM receivables WHERE id = ? FOR UPDATE', [receipt.receivable_id]);
    if (!recvRows.length) notFound('receivable_not_found');
    const receivable = recvRows[0];
    const projectId = receivable.project_id || receipt.project_id || null;
    let storeId = receivable.store_id;
    if (!storeId && projectId) {
      const [projects] = await conn.query('SELECT store_id FROM projects WHERE id = ? LIMIT 1', [projectId]);
      storeId = projects.length ? projects[0].store_id : null;
    }
    // 店长仅可确认本门店项目的收款；管理员跨门店
    assertStore(user, storeId);
    if (receivable.status === 'paid') fail('receivable_already_paid', 409);
    const amount = money(receipt.amount, 0);
    const receivedAmount = Math.round((Number(receivable.received_amount) + amount) * 100) / 100;
    if (receivedAmount - Number(receivable.amount) > 0.001) {
      const remaining = Math.round((Number(receivable.amount) - Number(receivable.received_amount)) * 100) / 100;
      fail('over_receipt', 400, { remaining });
    }
    const status = receivedAmount >= Number(receivable.amount) - 0.001 ? 'paid' : 'partial';
    await conn.query('UPDATE receivables SET received_amount = ?, status = ? WHERE id = ?', [receivedAmount, status, receivable.id]);
    await conn.query(
      "UPDATE receipts SET status = 'confirmed', confirmed_by = ?, confirmed_by_name = ?, confirmed_at = NOW() WHERE id = ?",
      [user.id, user.name, receipt.id]
    );
    // 关联收款计划的款项，确认后同步计划到账状态
    if (receivable.source_type === 'payment_plan' && receivable.source_id) {
      if (status === 'paid') {
        await conn.query(
          `UPDATE payment_plans SET received_amount = ?, status = 'paid', paid_at = COALESCE(paid_at, NOW()),
             confirmed_by = ?, confirmed_by_name = ?, confirmed_at = NOW() WHERE id = ? AND project_id = ?`,
          [receivedAmount, user.id, user.name, receivable.source_id, projectId]
        );
      } else {
        await conn.query(
          'UPDATE payment_plans SET received_amount = ? WHERE id = ? AND project_id = ?',
          [receivedAmount, receivable.source_id, projectId]
        );
      }
    }
    await record(conn, {
      module: 'finance', entity: 'receipt', entityId: receipt.id, action: 'confirm',
      actor: { id: user.id, name: user.name },
      before: { status: 'pending', receivable_status: receivable.status, received_amount: Number(receivable.received_amount) },
      after: { status: 'confirmed', receipt_no: receipt.receipt_no, receivable_status: status, received_amount: receivedAmount },
    });
    let settled = null;
    // 全款收讫但未完成竣工验收时，降级为「全款收讫待结清」，禁止自动 markSettled（2026-12 P3）
    let settlementPending = null;
    if (projectId) {
      const [[{ open }]] = await conn.query(
        "SELECT COUNT(*) AS open FROM receivables WHERE project_id = ? AND status IN ('pending','partial')",
        [projectId]
      );
      if (Number(open) === 0) {
        const [projectRows] = await conn.query(
          'SELECT status FROM projects WHERE id = ? LIMIT 1', [projectId]
        );
        const projectStatus = projectRows[0] ? projectRows[0].status : null;
        const [acceptanceRows] = await conn.query(
          "SELECT id FROM acceptances WHERE project_id = ? AND result = 'passed' LIMIT 1",
          [projectId]
        );
        const gate = settlementRules.canAutoSettleAfterReceipt({
          projectStatus,
          acceptancePassed: acceptanceRows.length > 0,
        });
        if (gate.allowed) {
          settled = await projectService.markSettled(conn, projectId, { id: user.id, name: user.name });
        } else if (gate.reason === 'acceptance_required_for_settlement') {
          settlementPending = {
            code: 'acceptance_required_for_settlement',
            project_id: projectId,
            project_status: projectStatus,
            message: '全款已收讫，但项目尚未完成竣工验收；验收通过后由店长在验收结清阶段执行结清',
          };
          await record(conn, {
            module: 'finance', entity: 'receipt', entityId: receipt.id, action: 'settlement_pending_acceptance',
            actor: { id: user.id, name: user.name },
            after: { project_id: projectId, project_status: projectStatus, receipt_id: receipt.id },
          });
        }
      }
    }
    // 提成触发节点（兜底）：尾款收款确认后，若该订单累计已确认回款达到全额，立即核算。
    // 零售单在订单确认时已满足闸口并幂等落账，此处会命中 already_allocated 直接返回。
    let commission = null;
    let commissionOrderId = receipt.sales_order_id || null;
    if (!commissionOrderId && projectId) {
      const [projectRows] = await conn.query(
        'SELECT sales_order_id FROM projects WHERE id = ? LIMIT 1', [projectId]
      );
      commissionOrderId = projectRows[0] && projectRows[0].sales_order_id
        ? Number(projectRows[0].sales_order_id) : null;
    }
    if (commissionOrderId) {
      commission = await commissionService.settleOrderAfterPayment(conn, commissionOrderId, {
        actor: user, trigger: 'receipt_paid',
      });
    }
    return {
      receipt_id: Number(receipt.id), receipt_no: receipt.receipt_no, amount,
      status: 'confirmed', receivable_status: status, settled, project_id: projectId,
      settlement_pending: settlementPending, commission,
    };
  });
}

async function listReceipts(db, query, user) {
  const { page, pageSize, offset } = pageParams(query);
  // 收款单本身没有门店字段，按所属项目门店过滤
  const filter = storeFilter(user, 'p.store_id');
  const where = [];
  const params = [];
  if (filter.sql) { where.push(filter.sql); params.push(...filter.params); }
  if (query.project_id) { where.push('r.project_id = ?'); params.push(Number(query.project_id)); }
  if (query.status) { where.push('r.status = ?'); params.push(query.status); }
  if (query.keyword) {
    where.push('(r.receipt_no LIKE ? OR p.project_no LIKE ?)');
    params.push(`%${query.keyword}%`, `%${query.keyword}%`);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const order = sortClause(query, {
    id: 'r.id',
    receipt_no: 'r.receipt_no',
    project_no: 'p.project_no',
    customer_name: 'p.customer_name',
    amount: 'r.amount',
    method: 'r.method',
    received_at: 'r.received_at',
    operator_name: 'r.operator_name',
    status: 'r.status',
    confirmed_by_name: 'r.confirmed_by_name',
    created_at: 'r.created_at',
  }, 'r.id DESC');
  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total FROM receipts r LEFT JOIN projects p ON p.id = r.project_id ${clause}`, params
  );
  const [items] = await db.query(
    `SELECT r.*, p.project_no, p.customer_name FROM receipts r
     LEFT JOIN projects p ON p.id = r.project_id ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(items, total, page, pageSize);
}

async function addProjectCost(conn, data) {
  await conn.query(
    `INSERT INTO project_costs (project_id, type, amount, ref_type, ref_id, remark, created_by)
     VALUES (?,?,?,?,?,?,?)`,
    [data.projectId, data.type || 'material', money(data.amount, 0), data.refType || null,
      data.refId || null, data.remark || null, data.userId || null]
  );
}

async function getProjectFinance(db, projectId) {
  const [receivables] = await db.query(
    `SELECT r.*, (SELECT COALESCE(SUM(rc.amount), 0) FROM receipts rc
       WHERE rc.receivable_id = r.id AND rc.status = 'pending') AS pending_amount
     FROM receivables r WHERE r.project_id = ? ORDER BY r.id`, [projectId]
  );
  const [receipts] = await db.query('SELECT * FROM receipts WHERE project_id = ? ORDER BY id DESC', [projectId]);
  const [costs] = await db.query('SELECT * FROM project_costs WHERE project_id = ? ORDER BY id DESC', [projectId]);
  const receivableTotal = receivables.reduce((sum, row) => sum + Number(row.amount), 0);
  const receivedTotal = receivables.reduce((sum, row) => sum + Number(row.received_amount), 0);
  const costTotal = costs.reduce((sum, row) => sum + Number(row.amount), 0);
  return {
    receivables,
    receipts,
    costs,
    totals: {
      receivable: Math.round(receivableTotal * 100) / 100,
      received: Math.round(receivedTotal * 100) / 100,
      outstanding: Math.round((receivableTotal - receivedTotal) * 100) / 100,
      cost: Math.round(costTotal * 100) / 100,
      profit: Math.round((receivedTotal - costTotal) * 100) / 100,
    },
  };
}

/** 供看板与 Agent 使用：待收款汇总（按数据范围）。 */
async function outstandingSummary(db, user) {
  const filter = storeFilter(user, 'r.store_id');
  const where = ["r.status IN ('pending','partial')"];
  const params = [];
  if (filter.sql) { where.push(filter.sql); params.push(...filter.params); }
  const [rows] = await db.query(
    `SELECT r.*, p.project_no, p.customer_name, DATEDIFF(CURDATE(), r.due_date) AS overdue_days
     FROM receivables r LEFT JOIN projects p ON p.id = r.project_id
     WHERE ${where.join(' AND ')} ORDER BY r.due_date ASC, r.id ASC`,
    params
  );
  const total = rows.reduce((sum, row) => sum + (Number(row.amount) - Number(row.received_amount)), 0);
  return {
    items: rows,
    total: Math.round(total * 100) / 100,
    overdue: rows.filter((row) => Number(row.overdue_days) > 0),
  };
}

async function todayReceiptsSummary(db, user) {
  // 收款单本身没有门店字段，按所属项目门店过滤
  const filter = storeFilter(user, 'p.store_id');
  const where = ["DATE(r.created_at) = CURDATE()", "r.status = 'confirmed'"];
  const params = [];
  if (filter.sql) { where.push(filter.sql); params.push(...filter.params); }
  const [[row]] = await db.query(
    `SELECT COALESCE(SUM(r.amount), 0) AS amount, COUNT(*) AS count FROM receipts r
     LEFT JOIN projects p ON p.id = r.project_id
     WHERE ${where.join(' AND ')}`, params
  );
  return { amount: Number(row.amount), count: Number(row.count) };
}

module.exports = {
  createReceivable, createReceivablesForPlans, createDepositReceipt,
  listReceivables, receive, confirmReceipt, listReceipts,
  addProjectCost, getProjectFinance, outstandingSummary, todayReceiptsSummary,
};
