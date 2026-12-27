'use strict';

/**
 * 线索 / 商机单对象移交服务。
 *
 * 规则（2026-12）：
 *  - 系统管理员、店长默认拥有移交权限；其他角色由权限页单独授权（路由层 roles() + role_permissions）。
 *  - 店长仅可操作本门店对象；管理员可跨店。
 *  - 普通移交：同事务内完成归属更新 + lead_transfers/audit 留痕。
 *  - 特殊移交：店长把销售（店员）名下对象移交至本人时，生成 pending_admin 审批单，
 *    归属暂不变更；系统管理员审批通过后才生效，驳回则终止并保留原归属（结果由审批中心路由通知发起人）。
 */

const { withTransaction } = require('../common/db');
const { record } = require('../common/audit');
const { badRequest, notFound, fail, str } = require('../common/http');
const { isAdmin } = require('../common/scope');
const rules = require('./sales-rules');

const OBJECT_TYPES = {
  lead: { table: 'leads', noColumn: 'lead_no', label: '线索', ownerColumn: 'owner_user_id', ownerNameColumn: 'owner_user_name' },
  prospect: { table: 'prospects', noColumn: 'prospect_no', label: '商机', ownerColumn: 'owner_user_id', ownerNameColumn: 'owner_user_name' },
  // 绩效回收订单：归属人为下单/成交销售 created_by；审批通过时同步 projects.sales_user_id
  order: { table: 'sales_orders', noColumn: 'order_no', label: '订单', ownerColumn: 'created_by', ownerNameColumn: 'created_by_name' },
};

/** 统一读取对象当前归属人（lead/prospect=owner_user_id；order=created_by）。 */
function ownerOf(objectType, row) {
  const meta = OBJECT_TYPES[objectType];
  if (!meta || !row) return { id: null, name: null };
  return {
    id: rules.toId(row[meta.ownerColumn]),
    name: row[meta.ownerNameColumn] || null,
  };
}

async function loadObject(db, objectType, objectId, lock = false) {
  const meta = OBJECT_TYPES[objectType];
  if (!meta) badRequest('invalid_transfer_object_type');
  const id = Number(objectId);
  if (!id) notFound('transfer_object_not_found');
  const [rows] = await db.query(
    `SELECT * FROM ${meta.table} WHERE id = ? LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
    [id]
  );
  if (!rows.length) notFound(`${objectType}_not_found`);
  return rows[0];
}

async function loadActiveUser(db, userId) {
  const id = rules.toId(userId);
  if (!id) badRequest('transfer_target_required');
  const [rows] = await db.query(
    "SELECT id, name, role, store_id, status FROM users WHERE id = ? LIMIT 1", [id]
  );
  if (!rows.length) badRequest('transfer_target_not_found');
  if (rows[0].status !== 'active') badRequest('transfer_target_inactive');
  return rows[0];
}

/** 写线索移交流水（与 project/service.writeLeadTransfer 同表同口径）。 */
async function insertLeadTransfer(conn, { lead, target, reason, user, requestId = null }) {
  await conn.query(
    `INSERT INTO lead_transfers
     (lead_id, store_id, from_owner_id, from_owner_name, to_owner_id, to_owner_name,
      reason, created_by, created_by_name)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [lead.id, lead.store_id,
      lead.owner_user_id || null, lead.owner_user_name || null,
      target.id, target.name,
      reason || (requestId ? `移交审批单 #${requestId} 通过` : '线索移交'),
      user.id, user.name]
  );
}

async function applyOwnershipChange(conn, objectType, objectRow, target, reason, operator, requestId = null) {
  const meta = OBJECT_TYPES[objectType];
  const previousOwner = ownerOf(objectType, objectRow);
  if (objectType === 'order') {
    // 订单归属 = 下单销售 created_by；同步同店关联项目的成交负责人
    await conn.query(
      'UPDATE sales_orders SET created_by = ?, created_by_name = ? WHERE id = ?',
      [target.id, target.name, objectRow.id]
    );
    await conn.query(
      `UPDATE projects SET sales_user_id = ?, sales_user_name = ?
       WHERE sales_order_id = ? AND store_id = ?`,
      [target.id, target.name, objectRow.id, objectRow.store_id]
    );
  } else {
    await conn.query(
      `UPDATE ${meta.table} SET owner_user_id = ?, owner_user_name = ? WHERE id = ?`,
      [target.id, target.name, objectRow.id]
    );
    if (objectType === 'lead') {
      await insertLeadTransfer(conn, { lead: objectRow, target, reason, user: operator, requestId });
    }
  }
  await record(conn, {
    module: 'project', entity: objectType, entityId: objectRow.id, action: 'transfer',
    actor: { id: operator.id, name: operator.name },
    before: { owner_user_id: previousOwner.id, owner_user_name: previousOwner.name },
    after: {
      owner_user_id: target.id, owner_user_name: target.name,
      transfer_reason: reason || null, transfer_request_id: requestId,
    },
  });
}

/**
 * 发起移交（直移 或 店长自移交审批）。
 * @returns {Promise<object>}
 */
async function createTransfer(db, payload, user) {
  const objectType = String(payload.object_type || '').trim();
  const objectId = Number(payload.object_id);
  const reason = str(payload.reason, { max: 500 }) || null;
  const meta = OBJECT_TYPES[objectType];
  if (!meta) badRequest('invalid_transfer_object_type');
  if (!objectId) badRequest('transfer_object_id_required');

  const target = await loadActiveUser(db, payload.to_user_id);

  return withTransaction(db, async (conn) => {
    const objectRow = await loadObject(conn, objectType, objectId, true);
    const storeId = Number(objectRow.store_id);

    // 功能权限由路由层 roles('admin','store_manager') + 权限页 role_permissions 覆盖控制：
    // 其他角色经管理员单独授权后亦可调用；服务层只保留数据范围硬校验——
    // 非管理员只能操作本人门店对象，目标归属人必须属于对象所在门店。
    if (!isAdmin(user) && Number(user.store_id) !== storeId) fail('store_forbidden', 403);
    if (!rules.isLegalTransferTarget(target, storeId)) badRequest('invalid_transfer_target');

    const currentOwnerInfo = ownerOf(objectType, objectRow);
    const currentOwnerId = currentOwnerInfo.id;
    // 移交仅适用于「已有归属人」的对象。无主线索应走管理员/店长「分配」入口
    // （PATCH /project/leads/:id，同步写 owner + claim_stage + status），
    // 避免分配/移交两个入口语义重叠且移交漏更新线索状态。
    if (objectType === 'lead' && !currentOwnerId) fail('transfer_without_owner', 409);
    if (currentOwnerId && currentOwnerId === target.id) fail('transfer_same_owner', 409);

    let currentOwner = null;
    if (currentOwnerId) {
      const [ownerRows] = await conn.query(
        'SELECT id, name, role, store_id FROM users WHERE id = ? LIMIT 1', [currentOwnerId]
      );
      currentOwner = ownerRows[0] || null;
    }

    // 同一对象存在待审批移交单时禁止重复发起
    const [pending] = await conn.query(
      `SELECT id FROM ownership_transfer_requests
       WHERE object_type = ? AND object_id = ? AND status = 'pending_admin' LIMIT 1`,
      [objectType, objectId]
    );
    if (pending.length) fail('transfer_request_pending', 409);

    const selfTakeover = rules.isManagerSelfTakeover({
      actor: user,
      targetUserId: target.id,
      currentOwnerId,
      currentOwnerRole: currentOwner ? currentOwner.role : null,
    });

    if (selfTakeover) {
      const [inserted] = await conn.query(
        `INSERT INTO ownership_transfer_requests
         (object_type, object_id, object_no, store_id,
          from_user_id, from_user_name, to_user_id, to_user_name,
          requested_by, requested_by_name, reason, status)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,'pending_admin')`,
        [objectType, objectRow.id, objectRow[meta.noColumn] || null, storeId,
          currentOwnerId, currentOwnerInfo.name || (currentOwner && currentOwner.name) || null,
          target.id, target.name, user.id, user.name, reason]
      );
      await record(conn, {
        module: 'project', entity: 'ownership_transfer_request', entityId: inserted.insertId,
        action: 'request', actor: { id: user.id, name: user.name },
        after: {
          object_type: objectType, object_id: objectRow.id, object_no: objectRow[meta.noColumn] || null,
          from_user_id: currentOwnerId, to_user_id: target.id, reason,
        },
      });
      return {
        approval_required: true,
        request_id: Number(inserted.insertId),
        status: 'pending_admin',
        object_type: objectType,
        object_id: objectRow.id,
        message: '店长将销售名下' + meta.label + '移交至本人，需系统管理员审批后生效',
      };
    }

    await applyOwnershipChange(conn, objectType, objectRow, target, reason, user);
    return {
      approval_required: false,
      status: 'transferred',
      object_type: objectType,
      object_id: objectRow.id,
      owner_user_id: target.id,
      owner_user_name: target.name,
    };
  });
}

/** 审批中心：管理员审批移交申请；通过后在同事务完成归属变更。 */
async function reviewTransferRequest(db, requestId, approve, payload, user) {
  const id = Number(requestId);
  if (!id) badRequest('invalid_approval_id');
  if (user.role !== 'admin') fail('approval_forbidden', 403);
  const reviewRemark = str(payload && payload.remark, { max: 255 }) || null;

  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      'SELECT * FROM ownership_transfer_requests WHERE id = ? FOR UPDATE', [id]
    );
    if (!rows.length) notFound('approval_not_found');
    const request = rows[0];
    if (request.status !== 'pending_admin') fail('approval_processed', 409);

    if (!approve) {
      await conn.query(
        `UPDATE ownership_transfer_requests
         SET status = 'rejected', reviewed_by = ?, reviewed_by_name = ?, reviewed_at = NOW(), review_remark = ?
         WHERE id = ?`,
        [user.id, user.name, reviewRemark, id]
      );
      await record(conn, {
        module: 'project', entity: 'ownership_transfer_request', entityId: id,
        action: 'reject', actor: { id: user.id, name: user.name },
        before: request, after: { status: 'rejected', review_remark: reviewRemark },
      });
      return { id, status: 'rejected', object_type: request.object_type, object_id: Number(request.object_id) };
    }

    const objectRow = await loadObject(conn, request.object_type, request.object_id, true);
    // 审批期间归属若已变化，保守中止，避免覆盖 intervening 变更
    if (ownerOf(request.object_type, objectRow).id !== rules.toId(request.from_user_id)) {
      fail('transfer_state_changed', 409);
    }
    const target = await loadActiveUser(conn, request.to_user_id);
    if (Number(target.store_id) !== Number(request.store_id)) fail('store_forbidden', 403);
    if (request.object_type === 'order') {
      const [commissionRows] = await conn.query(
        'SELECT id FROM commission_records WHERE order_id = ? LIMIT 1',
        [request.object_id]
      );
      if (commissionRows.length) fail('order_financial_locked', 409);
    }

    await applyOwnershipChange(
      conn, request.object_type, objectRow, target,
      request.reason || reviewRemark, user, id
    );
    await conn.query(
      `UPDATE ownership_transfer_requests
       SET status = 'approved', reviewed_by = ?, reviewed_by_name = ?, reviewed_at = NOW(), review_remark = ?
       WHERE id = ?`,
      [user.id, user.name, reviewRemark, id]
    );
    await record(conn, {
      module: 'project', entity: 'ownership_transfer_request', entityId: id,
      action: 'approve', actor: { id: user.id, name: user.name },
      before: { status: 'pending_admin' }, after: { status: 'approved', to_user_id: target.id },
    });
    return {
      id, status: 'approved',
      object_type: request.object_type, object_id: Number(request.object_id),
      owner_user_id: target.id, owner_user_name: target.name,
      requested_by: Number(request.requested_by),
      store_id: Number(request.store_id),
    };
  });
}

module.exports = {
  OBJECT_TYPES,
  createTransfer,
  reviewTransferRequest,
  // 绩效回收在同一事务内复用的底层能力（带行锁加载 / 直接归属变更，含 order 项目联动与 lead_transfers）
  loadTransferObject: loadObject,
  applyOwnershipChange,
  ownerOf,
};
