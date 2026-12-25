'use strict';

/**
 * 未绑定商机的项目工单创建申请（防恶意抢单）。
 *
 * 规则（2026-12）：
 *  - 创建项目工单时不绑定任何商机：不直接生成 projects，先写 project_create_requests(pending)；
 *  - 所属门店店长审批通过后，在同一事务内创建正式 projects 工单（status=created），
 *    created_by 固定为申请人（后续该工单产生项目订单时，其个人提成归工单创建人）；
 *  - 驳回则不产生工单，完整保留申请与审计；审批结果由审批中心路由通知申请人。
 *  - 已绑定商机的工单走 POST /project/opportunities，且绑定权限受 sales-rules 约束。
 */

const { withTransaction } = require('../common/db');
const { record } = require('../common/audit');
const { nextCode, dayPeriod } = require('../common/codes');
const { badRequest, notFound, fail, str, money } = require('../common/http');
const { isAdmin } = require('../common/scope');

const PROJECT_STATUS_CREATED = 'created';

function parseGridFlag(value) {
  if (value === undefined || value === null || value === '') return null;
  if (value === true || value === 1 || value === '1' || value === 'yes') return 1;
  if (value === false || value === 0 || value === '0' || value === 'no') return 0;
  return null;
}

async function resolveStoreId(db, payload, user) {
  if (isAdmin(user)) {
    const storeId = Number(payload.store_id || 0);
    if (!storeId) badRequest('store_required');
    const [rows] = await db.query('SELECT id FROM stores WHERE id = ? LIMIT 1', [storeId]);
    if (!rows.length) badRequest('store_not_found');
    return storeId;
  }
  if (!user.store_id) badRequest('store_required');
  return Number(user.store_id);
}

/** 提交无商机项目工单创建申请。 */
async function createProjectRequest(db, payload, user) {
  const customerName = str(payload.customer_name, { required: true, max: 120, field: 'customer_name' });
  const customerPhone = str(payload.customer_phone, { max: 40 });
  const customerAddress = str(payload.customer_address, { max: 255 });
  const capacityKw = money(payload.capacity_kw, 0);
  if (capacityKw < 0) badRequest('invalid_capacity_kw');
  const systemType = str(payload.system_type, { max: 30 }) || 'roof';
  const hasGrid = parseGridFlag(payload.has_grid_connection);
  const requirements = str(payload.requirements, { max: 1000 });
  const remark = str(payload.remark, { max: 500 });

  return withTransaction(db, async (conn) => {
    const storeId = await resolveStoreId(conn, payload, user);
    const requestNo = await nextCode(conn, 'project_create_request', 'PCR', {
      period: dayPeriod(), separator: '-', width: 4,
    });
    const [inserted] = await conn.query(
      `INSERT INTO project_create_requests
       (request_no, store_id, customer_name, customer_phone, customer_address,
        capacity_kw, system_type, has_grid_connection, requirements, remark, payload_json,
        status, requested_by, requested_by_name)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,'pending',?,?)`,
      [requestNo, storeId, customerName, customerPhone, customerAddress,
        capacityKw, systemType, hasGrid, requirements, remark,
        JSON.stringify(payload || {}), user.id, user.name]
    );
    await record(conn, {
      module: 'project', entity: 'project_create_request', entityId: inserted.insertId,
      action: 'request', actor: { id: user.id, name: user.name },
      after: { request_no: requestNo, store_id: storeId, customer_name: customerName },
    });
    return {
      id: Number(inserted.insertId),
      request_no: requestNo,
      store_id: storeId,
      status: 'pending',
      approval_required: true,
      message: '未绑定商机的项目工单需店长审批通过后创建',
    };
  });
}

/** 店长/管理员审批；通过后创建正式项目工单。 */
async function reviewProjectCreateRequest(db, requestId, approve, payload, user) {
  const id = Number(requestId);
  if (!id) badRequest('invalid_approval_id');
  const reviewRemark = str(payload && payload.remark, { max: 255 }) || null;

  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      'SELECT * FROM project_create_requests WHERE id = ? FOR UPDATE', [id]
    );
    if (!rows.length) notFound('approval_not_found');
    const request = rows[0];
    if (request.status !== 'pending') fail('approval_processed', 409);
    if (!isAdmin(user)) {
      if (user.role !== 'store_manager' || Number(request.store_id) !== Number(user.store_id)) {
        fail('approval_forbidden', 403);
      }
    }

    if (!approve) {
      await conn.query(
        `UPDATE project_create_requests
         SET status = 'rejected', reviewed_by = ?, reviewed_by_name = ?, reviewed_at = NOW(), review_remark = ?
         WHERE id = ?`,
        [user.id, user.name, reviewRemark, id]
      );
      await record(conn, {
        module: 'project', entity: 'project_create_request', entityId: id,
        action: 'reject', actor: { id: user.id, name: user.name },
        before: { status: 'pending' }, after: { status: 'rejected', review_remark: reviewRemark },
      });
      return { id, status: 'rejected', requested_by: Number(request.requested_by), store_id: Number(request.store_id) };
    }

    const projectNo = await nextCode(conn, 'project', 'PJ', {
      period: (() => {
        const d = new Date();
        return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`;
      })(),
      separator: '-', width: 4,
    });
    // 工单创建人固定为申请人：后续未绑商机工单的个人提成归属该创建人
    const [projectInsert] = await conn.query(
      `INSERT INTO projects
       (project_no, prospect_id, sales_order_id, store_id, customer_id,
        customer_name, customer_phone, customer_address,
        capacity_kw, system_type, status, requirements, remark, created_by, has_grid_connection)
       VALUES (?,NULL,NULL,?,NULL,?,?,?,?,?,'created',?,?,?,?)`,
      [projectNo, request.store_id, request.customer_name, request.customer_phone || null,
        request.customer_address || null, request.capacity_kw || 0, request.system_type || 'roof',
        request.requirements || null, request.remark || null,
        request.requested_by, request.has_grid_connection]
    );
    const projectId = Number(projectInsert.insertId);

    await conn.query(
      `UPDATE project_create_requests
       SET status = 'approved', reviewed_by = ?, reviewed_by_name = ?, reviewed_at = NOW(),
           review_remark = ?, created_project_id = ?
       WHERE id = ?`,
      [user.id, user.name, reviewRemark, projectId, id]
    );
    await record(conn, {
      module: 'project', entity: 'project', entityId: projectId, action: 'create_from_request',
      actor: { id: request.requested_by, name: request.requested_by_name },
      after: {
        project_no: projectNo, status: PROJECT_STATUS_CREATED,
        project_create_request_id: id, approved_by: user.id, approved_by_name: user.name,
      },
      remark: `无商机工单申请 ${request.request_no} 审批通过`,
    });
    await record(conn, {
      module: 'project', entity: 'project_create_request', entityId: id,
      action: 'approve', actor: { id: user.id, name: user.name },
      before: { status: 'pending' },
      after: { status: 'approved', created_project_id: projectId, review_remark: reviewRemark },
    });
    return {
      id, status: 'approved',
      project_id: projectId, project_no: projectNo,
      requested_by: Number(request.requested_by), store_id: Number(request.store_id),
    };
  });
}

module.exports = {
  createProjectRequest,
  reviewProjectCreateRequest,
};
