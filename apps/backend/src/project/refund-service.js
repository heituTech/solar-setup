'use strict';

/**
 * 客户退款流程：申请 → 店长审批 → 管理员终审完成。
 * 退款完成时按订单确认月追溯扣减销售业绩（在 targets/service.js 聚合时计算）。
 */

const { withTransaction } = require('../common/db');
const { record } = require('../common/audit');
const { nextCode } = require('../common/codes');
const {
  badRequest, notFound, fail, conflict, str, money, pageParams, paged, sortClause,
} = require('../common/http');
const { isAdmin, storeFilter } = require('../common/scope');
const commissionService = require('./commission-service');
const promotionService = require('../promotions/service');

const REFUND_STATUS = ['pending_manager', 'pending_admin', 'completed', 'rejected'];
const REFUND_TYPES = ['full', 'partial'];

async function getRefundRaw(db, id) {
  const refundId = Number(id);
  if (!refundId) notFound('refund_not_found');
  const [rows] = await db.query('SELECT * FROM customer_refunds WHERE id = ? LIMIT 1', [refundId]);
  if (!rows.length) notFound('refund_not_found');
  return rows[0];
}

function assertRefundStore(user, refund) {
  if (!isAdmin(user) && Number(refund.store_id) !== Number(user.store_id)) fail('store_forbidden', 403);
}

async function listRefunds(db, query, user) {
  const { page, pageSize, offset } = pageParams(query);
  const filter = storeFilter(user, 'r.store_id');
  const where = [];
  const params = [];
  if (filter.sql) { where.push(filter.sql); params.push(...filter.params); }
  if (query.status) { where.push('r.status = ?'); params.push(String(query.status)); }
  if (query.customer_id) { where.push('r.customer_id = ?'); params.push(Number(query.customer_id)); }
  if (query.order_id) { where.push('r.order_id = ?'); params.push(Number(query.order_id)); }
  if (query.keyword) {
    where.push('(r.refund_no LIKE ? OR c.name LIKE ? OR r.requested_by_name LIKE ?)');
    const like = `%${query.keyword}%`;
    params.push(like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const order = sortClause(query, {
    id: 'r.id', refund_no: 'r.refund_no', amount: 'r.amount', status: 'r.status',
    customer_name: 'c.name', created_at: 'r.created_at',
  }, 'r.id DESC');
  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total FROM customer_refunds r LEFT JOIN customers c ON c.id = r.customer_id ${clause}`,
    params
  );
  const [items] = await db.query(
    `SELECT r.*, c.name AS customer_name, c.code AS customer_code,
            o.order_no, s.name AS store_name
     FROM customer_refunds r
     LEFT JOIN customers c ON c.id = r.customer_id
     LEFT JOIN sales_orders o ON o.id = r.order_id
     LEFT JOIN stores s ON s.id = r.store_id
     ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(items, total, page, pageSize);
}

/** 申请退款：绑定订单与商机快照，避免多订单客户业绩误扣。 */
async function createRefund(db, payload, user) {
  const customerId = Number(payload.customer_id || 0);
  const orderId = Number(payload.order_id || 0);
  if (!customerId) badRequest('customer_required');
  if (!orderId) badRequest('order_required');
  const refundType = str(payload.refund_type, { max: 10 }) || 'partial';
  if (!REFUND_TYPES.includes(refundType)) badRequest('invalid_refund_type');
  const reason = str(payload.reason, { max: 500 });
  const refundMethod = str(payload.refund_method, { max: 20 }) || null;
  const voucherNo = str(payload.voucher_no, { max: 80 }) || null;
  const amount = money(payload.amount, 0);
  if (amount <= 0) badRequest('invalid_refund_amount');

  return withTransaction(db, async (conn) => {
    const [customers] = await conn.query('SELECT * FROM customers WHERE id = ? LIMIT 1', [customerId]);
    if (!customers.length) notFound('customer_not_found');
    const customer = customers[0];
    // 客户档案全局化：不再按客户门店拦截；退款归属门店以销售订单为准（见下方订单校验）

    const [orders] = await conn.query('SELECT * FROM sales_orders WHERE id = ? LIMIT 1', [orderId]);
    if (!orders.length) notFound('sales_order_not_found');
    const order = orders[0];
    if (Number(order.customer_id) !== Number(customerId)) badRequest('refund_order_mismatch');
    if (order.status !== 'confirmed') fail('refund_order_not_confirmed', 409);
    // 门店角色只能对本店订单发起退款（订单自身的门店绑定保持不变）
    if (!isAdmin(user) && Number(order.store_id) !== Number(user.store_id)) fail('store_forbidden', 403);

    const [completed] = await conn.query(
      `SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS cnt
       FROM customer_refunds WHERE order_id = ? AND status = 'completed'`,
      [orderId]
    );
    const refunded = Number(completed[0].total) || 0;
    const orderTotal = Number(order.total_amount) || 0;
    if (refundType === 'full') {
      if (Number(completed[0].cnt) > 0 || Math.abs(amount - orderTotal) > 0.01) {
        badRequest('invalid_full_refund');
      }
    } else if (refunded + amount > orderTotal) {
      badRequest('refund_amount_exceeded');
    }

    const [pending] = await conn.query(
      "SELECT id FROM customer_refunds WHERE order_id = ? AND status IN ('pending_manager','pending_admin') LIMIT 1",
      [orderId]
    );
    if (pending.length) conflict('refund_pending_exists');

    let prospectId = Number(payload.prospect_id || 0) || null;
    if (!prospectId) {
      const [prospects] = await conn.query(
        "SELECT id FROM prospects WHERE customer_id = ? AND status = 'won' ORDER BY won_at DESC LIMIT 1",
        [customerId]
      );
      prospectId = prospects.length ? Number(prospects[0].id) : null;
    }

    const refundNo = await nextCode(conn, 'customer_refund', 'RF', { width: 4 });
    const [inserted] = await conn.query(
      `INSERT INTO customer_refunds
       (refund_no, customer_id, order_id, prospect_id, store_id, sales_user_id, sales_user_name,
        refund_type, amount, status, reason, refund_method, voucher_no, requested_by, requested_by_name)
       VALUES (?,?,?,?,?,?,?,?,?,'pending_manager',?,?,?,?,?)`,
      [refundNo, customerId, orderId, prospectId, order.store_id,
        order.created_by || null, order.created_by_name || null,
        refundType, amount, reason, refundMethod, voucherNo, user.id, user.name]
    );
    await record(conn, {
      module: 'project', entity: 'customer_refund', entityId: inserted.insertId, action: 'create',
      actor: { id: user.id, name: user.name },
      after: {
        refund_no: refundNo, customer_id: customerId, order_id: orderId,
        refund_type: refundType, amount, status: 'pending_manager',
      },
    });
    const [rows] = await conn.query('SELECT * FROM customer_refunds WHERE id = ?', [inserted.insertId]);
    return rows[0];
  });
}

/** 审批退款：店长审批进入管理员终审；管理员审批即完成。 */
async function reviewRefund(db, id, action, payload, user) {
  const refund = await getRefundRaw(db, id);
  assertRefundStore(user, refund);
  const remark = str(payload.remark, { max: 255 });

  return withTransaction(db, async (conn) => {
    const [locked] = await conn.query('SELECT * FROM customer_refunds WHERE id = ? FOR UPDATE', [refund.id]);
    if (!locked.length) notFound('refund_not_found');
    const current = locked[0];
    if (!['pending_manager', 'pending_admin'].includes(current.status)) {
      fail('refund_already_reviewed', 409);
    }

    if (action === 'reject') {
      await conn.query(
        `UPDATE customer_refunds SET status = 'rejected', reviewed_by = ?, reviewed_by_name = ?,
           reviewed_at = NOW() WHERE id = ?`,
        [user.id, user.name, current.id]
      );
      await record(conn, {
        module: 'project', entity: 'customer_refund', entityId: current.id, action: 'reject',
        actor: { id: user.id, name: user.name }, before: { status: current.status }, after: { status: 'rejected' },
      });
      return {
        id: Number(current.id), status: 'rejected',
        refund_no: current.refund_no, store_id: Number(current.store_id), requested_by: current.requested_by || null,
      };
    }

    // 店长只能审批本店 pending_manager，管理员可直接终审
    if (!isAdmin(user) && user.role !== 'store_manager') fail('approval_forbidden', 403);
    if (!isAdmin(user) && current.status === 'pending_admin') fail('approval_forbidden', 403);

    if (current.status === 'pending_manager' && !isAdmin(user)) {
      await conn.query(
        `UPDATE customer_refunds SET status = 'pending_admin', reviewed_by = ?, reviewed_by_name = ?,
           reviewed_at = NOW() WHERE id = ?`,
        [user.id, user.name, current.id]
      );
      await record(conn, {
        module: 'project', entity: 'customer_refund', entityId: current.id, action: 'manager_approve',
        actor: { id: user.id, name: user.name }, before: { status: 'pending_manager' }, after: { status: 'pending_admin' },
      });
      return {
        id: Number(current.id), status: 'pending_admin',
        refund_no: current.refund_no, store_id: Number(current.store_id), requested_by: current.requested_by || null,
      };
    }

    // 管理员终审：完成退款并扣减业绩；终审时可补登退款方式与凭证号
    const finalMethod = str(payload.refund_method, { max: 20 }) || current.refund_method || null;
    const finalVoucher = str(payload.voucher_no, { max: 80 }) || current.voucher_no || null;
    await conn.query(
      `UPDATE customer_refunds SET status = 'completed', reviewed_by = ?, reviewed_by_name = ?,
         reviewed_at = NOW(), completed_at = NOW(), refund_method = ?, voucher_no = ? WHERE id = ?`,
      [user.id, user.name, finalMethod, finalVoucher, current.id]
    );
    const [orders] = await conn.query('SELECT total_amount FROM sales_orders WHERE id = ? LIMIT 1', [current.order_id]);
    const [sumRows] = await conn.query(
      "SELECT COALESCE(SUM(amount), 0) AS total FROM customer_refunds WHERE order_id = ? AND status = 'completed'",
      [current.order_id]
    );
    const orderTotal = Number(orders[0]?.total_amount) || 0;
    const refundedTotal = Number(sumRows[0].total) || 0;
    await commissionService.refundForOrder(conn, {
      orderId: current.order_id, refundAmount: Number(current.amount),
      refundedTotal, orderTotal, refundId: current.id, user,
    });
    // 退款完成时按累计退款比例回滚促销优惠额度，并写入促销日志
    await promotionService.rollbackForRefund(conn, {
      orderId: current.order_id, refundId: current.id,
      refundedTotal, orderTotal, user,
    });
    await record(conn, {
      module: 'project', entity: 'customer_refund', entityId: current.id, action: 'complete',
      actor: { id: user.id, name: user.name },
      before: { status: current.status },
      after: { status: 'completed', amount: Number(current.amount) },
    });
    return {
      id: Number(current.id), status: 'completed',
      refund_no: current.refund_no, store_id: Number(current.store_id), requested_by: current.requested_by || null,
      refunded_total: refundedTotal, order_total: orderTotal,
      remark: remark || null,
    };
  });
}

module.exports = {
  REFUND_STATUS,
  listRefunds,
  createRefund,
  reviewRefund,
};
