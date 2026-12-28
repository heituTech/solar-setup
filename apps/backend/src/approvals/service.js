'use strict';

const { withTransaction } = require('../common/db');
const { record } = require('../common/audit');
const {
  fail, badRequest, notFound, conflict, pageParams, paged, sortClause, str,
} = require('../common/http');
const projectService = require('../project/service');
const prospectService = require('../project/prospect-service');
const transferService = require('../project/transfer-service');
const unboundProjectService = require('../project/unbound-project-service');
const inventoryService = require('../inventory/service');
const pdmService = require('../pdm/service');
const targetsService = require('../targets/service');
const refundService = require('../project/refund-service');

const BIZ_TYPES = ['customer_delete', 'customer_level', 'customer_owner', 'quote', 'material_issue', 'lead_claim', 'structural_quote', 'package_publish', 'prospect_loss', 'prospect_conversion', 'ownership_transfer', 'project_create', 'staff_target_change', 'customer_refund'];
const APPROVER_ROLES = ['store_manager', 'admin'];

const UNION_SQL = `
  SELECT 'customer_delete' AS biz_type, r.id AS biz_id,
         r.customer_code AS biz_no, r.customer_name AS title,
         r.reason AS summary, r.customer_id AS customer_id, NULL AS project_id,
         r.requested_by, r.requested_by_name, r.store_id, s.name AS store_name,
         r.status AS raw_status, r.created_at,
         CASE WHEN r.status IN ('pending','pending_manager','pending_admin') THEN 'pending'
              WHEN r.status = 'approved' THEN 'approved' ELSE 'rejected' END AS status_group
  FROM customer_delete_requests r
  LEFT JOIN customers c ON c.id = r.customer_id
  LEFT JOIN stores s ON s.id = r.store_id
  UNION ALL
  SELECT 'customer_level', r.id, r.customer_code, r.customer_name,
         CONCAT(COALESCE(r.old_level_name, ''), ' → ', COALESCE(r.new_level_name, '')),
         r.customer_id, NULL, r.requested_by, r.requested_by_name, r.store_id, s.name,
         r.status, r.created_at,
         CASE WHEN r.status = 'pending_manager' THEN 'pending'
              WHEN r.status = 'approved' THEN 'approved' ELSE 'rejected' END
  FROM customer_level_change_requests r
  LEFT JOIN stores s ON s.id = r.store_id
  UNION ALL
  SELECT 'customer_owner', r.id, r.customer_code, r.customer_name,
         CONCAT(COALESCE(r.old_owner_name, ''), ' → ', COALESCE(r.new_owner_name, '')),
         r.customer_id, NULL, r.requested_by, r.requested_by_name, r.store_id, s.name,
         r.status, r.created_at,
         CASE WHEN r.status = 'pending_admin' THEN 'pending'
              WHEN r.status = 'approved' THEN 'approved' ELSE 'rejected' END
  FROM customer_owner_change_requests r
  LEFT JOIN stores s ON s.id = r.store_id
  UNION ALL
  SELECT 'lead_claim', r.id, r.lead_no, r.contact_name,
         CONCAT('认领申请：', COALESCE(r.requested_by_name, '-')),
         NULL, NULL, r.requested_by, r.requested_by_name, r.store_id, s.name,
         r.status, r.created_at,
         CASE WHEN r.status = 'pending' THEN 'pending'
              WHEN r.status = 'approved' THEN 'approved' ELSE 'rejected' END
  FROM lead_claim_requests r
  LEFT JOIN stores s ON s.id = r.store_id
  UNION ALL
  SELECT 'structural_quote', r.id, p.project_no, p.customer_name,
         CONCAT('结构报价：', COALESCE(r.submitted_by_name, '-'), ' / 合计 ', r.total_amount),
         NULL, r.project_id, r.submitted_by, r.submitted_by_name, p.store_id, s.name,
         r.status, COALESCE(r.submitted_at, r.created_at),
         CASE WHEN r.status = 'pending' THEN 'pending'
              WHEN r.status = 'approved' THEN 'approved' ELSE 'rejected' END
  FROM structural_quotes r
  JOIN projects p ON p.id = r.project_id
  LEFT JOIN stores s ON s.id = p.store_id
  WHERE r.status <> 'draft'
  UNION ALL
  SELECT 'quote', q.id, q.quote_no, q.quote_no,
         CONCAT('v', q.version, ' · $', FORMAT(q.final_amount, 2)),
         NULL, p.id, q.created_by, u.name, p.store_id, s.name,
         q.status, q.created_at,
         CASE WHEN q.status = 'pending' THEN 'pending'
              WHEN q.status = 'approved' THEN 'approved' ELSE 'rejected' END
  FROM quotes q
  LEFT JOIN projects p ON p.id = q.project_id
  LEFT JOIN users u ON u.id = q.created_by
  LEFT JOIN stores s ON s.id = p.store_id
  WHERE q.status IN ('pending', 'approved', 'rejected')
  UNION ALL
  SELECT 'material_issue', mi.id, mi.issue_no, mi.issue_no,
         mi.remark, NULL, mi.project_id, mi.requested_by, mi.requested_by_name,
         mi.store_id, s.name, mi.status, mi.created_at,
         CASE WHEN mi.status = 'draft' THEN 'pending'
              WHEN mi.status = 'approved' THEN 'approved' ELSE 'rejected' END
  FROM material_issues mi
  LEFT JOIN stores s ON s.id = mi.store_id
  WHERE mi.status IN ('draft', 'approved', 'rejected')
  UNION ALL
  SELECT 'package_publish', r.product_id, r.package_code, r.package_name,
         CONCAT('套餐上架 · ', COALESCE(p.code, '-')),
         NULL, NULL, r.requested_by, r.requested_by_name, r.store_id, s.name,
         r.status, r.created_at,
         CASE WHEN r.status = 'pending_manager' THEN 'pending'
              WHEN r.status = 'approved' THEN 'approved' ELSE 'rejected' END
  FROM package_publish_requests r
  LEFT JOIN products p ON p.id = r.product_id
  LEFT JOIN stores s ON s.id = r.store_id
  UNION ALL
  SELECT 'prospect_loss', r.id, pr.prospect_no, pr.name,
         CONCAT('商机流失申请：', COALESCE(r.reason, '-')),
         NULL, r.prospect_id, r.requested_by, r.requested_by_name, r.store_id, s.name,
         r.status, r.created_at,
         CASE WHEN r.status = 'pending' THEN 'pending'
              WHEN r.status = 'approved' THEN 'approved' ELSE 'rejected' END
  FROM prospect_loss_requests r
  JOIN prospects pr ON pr.id = r.prospect_id
  LEFT JOIN stores s ON s.id = r.store_id
  UNION ALL
  SELECT 'prospect_conversion' AS biz_type, r.id AS biz_id,
         r.request_no AS biz_no, COALESCE(r.customer_name, l.contact_name, r.lead_no) AS title,
         CONCAT('线索转化商机申请 · 问卷 ', COALESCE(r.quiz_total, 0), ' 分',
                CASE WHEN COALESCE(r.expected_amount, 0) > 0
                     THEN CONCAT(' · 预计金额 ', FORMAT(r.expected_amount, 2)) ELSE '' END) AS summary,
         r.customer_id, NULL AS project_id,
         r.requested_by, r.requested_by_name, r.store_id, s.name AS store_name,
         r.status AS raw_status, r.created_at,
         CASE WHEN r.status = 'pending' THEN 'pending'
              WHEN r.status = 'approved' THEN 'approved' ELSE 'rejected' END AS status_group
  FROM prospect_conversion_requests r
  LEFT JOIN leads l ON l.id = r.lead_id
  LEFT JOIN stores s ON s.id = r.store_id
  UNION ALL
  SELECT 'ownership_transfer' AS biz_type, r.id AS biz_id,
         COALESCE(r.object_no, CONCAT(r.object_type, '#', r.object_id)) AS biz_no,
         CONCAT(CASE r.object_type WHEN 'lead' THEN '线索移交审批：'
                                  WHEN 'order' THEN '订单移交审批：'
                                  ELSE '商机移交审批：' END,
                COALESCE(r.from_user_name, '-'), ' → ', COALESCE(r.to_user_name, '-')) AS title,
         COALESCE(r.reason, CONCAT('操作人 ', COALESCE(r.requested_by_name, '-'), ' 发起')) AS summary,
         NULL AS customer_id, NULL AS project_id,
         r.requested_by, r.requested_by_name, r.store_id, s.name AS store_name,
         r.status AS raw_status, r.created_at,
         CASE WHEN r.status = 'pending_admin' THEN 'pending'
              WHEN r.status = 'approved' THEN 'approved' ELSE 'rejected' END
  FROM ownership_transfer_requests r
  LEFT JOIN stores s ON s.id = r.store_id
  UNION ALL
  SELECT 'project_create' AS biz_type, r.id AS biz_id,
         r.request_no AS biz_no, r.customer_name AS title,
         CONCAT('无商机项目工单申请：', COALESCE(NULLIF(r.requirements, ''), NULLIF(r.remark, ''), '-')) AS summary,
         NULL AS customer_id, r.created_project_id AS project_id,
         r.requested_by, r.requested_by_name, r.store_id, s.name AS store_name,
         r.status AS raw_status, r.created_at,
         CASE WHEN r.status = 'pending' THEN 'pending'
              WHEN r.status = 'approved' THEN 'approved' ELSE 'rejected' END
  FROM project_create_requests r
  LEFT JOIN stores s ON s.id = r.store_id
  UNION ALL
  SELECT 'staff_target_change' AS biz_type, r.id AS biz_id,
         CONCAT(r.target_month, ' · ', COALESCE(su.name, CONCAT('user#', r.user_id))) AS biz_no,
         CONCAT('个人指标变更：', COALESCE(su.name, '-'), ' ', r.target_month) AS title,
         COALESCE(NULLIF(r.reason, ''), CONCAT('变更类型：', r.change_type)) AS summary,
         NULL AS customer_id, NULL AS project_id,
         r.requested_by, r.requested_by_name, r.store_id, st.name AS store_name,
         r.status AS raw_status, r.created_at,
         CASE WHEN r.status = 'pending_admin' THEN 'pending'
              WHEN r.status = 'approved' THEN 'approved' ELSE 'rejected' END AS status_group
  FROM staff_target_change_requests r
  LEFT JOIN stores st ON st.id = r.store_id
  LEFT JOIN users su ON su.id = r.user_id
  UNION ALL
  SELECT 'customer_refund' AS biz_type, r.id AS biz_id,
         r.refund_no AS biz_no,
         CONCAT('客户退款：', r.refund_no) AS title,
         CONCAT('退款金额 ', FORMAT(r.amount, 2), ' · ', COALESCE(NULLIF(r.reason, ''), '未填写原因')) AS summary,
         r.customer_id, NULL AS project_id,
         r.requested_by, r.requested_by_name, r.store_id, s.name AS store_name,
         r.status AS raw_status, r.created_at,
         CASE WHEN r.status IN ('pending_manager', 'pending_admin') THEN 'pending'
              WHEN r.status = 'completed' THEN 'approved' ELSE 'rejected' END AS status_group
  FROM customer_refunds r
  LEFT JOIN stores s ON s.id = r.store_id
`;

function scopeClause(user) {
  if (user.role === 'admin') return { sql: '', params: [] };
  if (user.role === 'store_manager') {
    return { sql: 'u.store_id = ?', params: [Number(user.store_id || 0)] };
  }
  return { sql: 'u.requested_by = ?', params: [Number(user.id)] };
}

async function flowMap(db) {
  const [rows] = await db.query('SELECT * FROM approval_flows');
  return new Map(rows.map((row) => [row.biz_type, row]));
}

function canDecide(user, row, flow) {
  if (row.status_group !== 'pending') return false;
  if (!flow || !flow.enabled) return false;
  if (user.role === 'admin') {
    if (row.biz_type === 'customer_delete' && row.raw_status !== 'pending_admin') return false;
    return true;
  }
  if (user.role !== 'store_manager') return false;
  if (Number(row.store_id) !== Number(user.store_id)) return false;
  if (row.biz_type === 'customer_owner') return false;
  // 店长发起的个人指标/考核配置变更仅系统管理员可审批
  if (row.biz_type === 'staff_target_change') return false;
  // 店长自移交（销售名下 → 店长本人）必须系统管理员审批，店长不可决策
  if (row.biz_type === 'ownership_transfer') return false;
  if (row.biz_type === 'customer_delete' && row.raw_status !== 'pending_manager') return false;
  // 客户退款：店长仅可初审 pending_manager；pending_admin 由管理员终审（admin 两阶段均可）
  if (row.biz_type === 'customer_refund' && row.raw_status !== 'pending_manager') return false;
  return true;
}

function detailPath(row) {
  if (row.biz_type === 'quote' && row.project_id) return `/projects/${row.project_id}`;
  if (row.biz_type === 'material_issue' && row.project_id) return `/projects/${row.project_id}`;
  if (row.biz_type === 'project_create') return '/projects';
  if (row.biz_type === 'prospect_loss') return '/prospects';
  if (row.biz_type === 'prospect_conversion') return '/leads';
  if (row.biz_type === 'customer_refund' && row.customer_id) {
    return `/customers?customer_id=${row.customer_id}&refund_id=${row.biz_id}`;
  }
  if (row.customer_id) return `/customers?customer_id=${row.customer_id}`;
  return '';
}

async function listApprovals(db, query, user) {
  const { page, pageSize, offset } = pageParams(query);
  const where = [];
  const params = [];
  const scope = scopeClause(user);
  if (scope.sql) { where.push(scope.sql); params.push(...scope.params); }

  const status = str(query.status, { max: 20 });
  if (status && status !== 'all') {
    if (!['pending', 'approved', 'rejected'].includes(status)) badRequest('invalid_status');
    where.push('u.status_group = ?');
    params.push(status);
  }
  const bizType = str(query.biz_type, { max: 40 });
  if (bizType && bizType !== 'all') {
    if (!BIZ_TYPES.includes(bizType)) badRequest('invalid_biz_type');
    where.push('u.biz_type = ?');
    params.push(bizType);
  }
  if (query.keyword) {
    const like = `%${query.keyword}%`;
    where.push('(u.biz_no LIKE ? OR u.title LIKE ? OR u.summary LIKE ? OR u.requested_by_name LIKE ?)');
    params.push(like, like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const order = sortClause(query, {
    created_at: 'u.created_at',
    status: 'u.status_group',
    biz_type: 'u.biz_type',
    biz_no: 'u.biz_no',
    requested_by_name: 'u.requested_by_name',
  }, 'u.created_at DESC, u.biz_id DESC');

  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total FROM (${UNION_SQL}) u ${clause}`, params
  );
  const [rows] = await db.query(
    `SELECT u.* FROM (${UNION_SQL}) u ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  const flows = await flowMap(db);
  const items = rows.map((row) => {
    const flow = flows.get(row.biz_type) || null;
    return {
      ...row,
      biz_id: Number(row.biz_id),
      customer_id: row.customer_id ? Number(row.customer_id) : null,
      project_id: row.project_id ? Number(row.project_id) : null,
      store_id: row.store_id ? Number(row.store_id) : null,
      store_name: row.store_name || '',
      flow_enabled: Boolean(flow && flow.enabled),
      detail_path: detailPath(row),
      can_approve: canDecide(user, row, flow),
      can_reject: canDecide(user, row, flow),
    };
  });
  return paged(items, total, page, pageSize);
}

async function approvalMeta(db, bizType, bizId) {
  if (!BIZ_TYPES.includes(bizType)) badRequest('invalid_biz_type');
  if (bizType === 'customer_delete') {
    const [rows] = await db.query('SELECT * FROM customer_delete_requests WHERE id = ? LIMIT 1', [bizId]);
    if (!rows.length) notFound('approval_not_found');
    return { ...rows[0], biz_no: rows[0].customer_code, title: rows[0].customer_name };
  }
  if (bizType === 'customer_refund') {
    const [rows] = await db.query('SELECT * FROM customer_refunds WHERE id = ? LIMIT 1', [bizId]);
    if (!rows.length) notFound('approval_not_found');
    return { ...rows[0], biz_no: rows[0].refund_no, title: `客户退款 ${rows[0].refund_no}` };
  }
  if (bizType === 'customer_level') {
    const [rows] = await db.query('SELECT * FROM customer_level_change_requests WHERE id = ? LIMIT 1', [bizId]);
    if (!rows.length) notFound('approval_not_found');
    return { ...rows[0], biz_no: rows[0].customer_code, title: rows[0].customer_name };
  }
  if (bizType === 'customer_owner') {
    const [rows] = await db.query('SELECT * FROM customer_owner_change_requests WHERE id = ? LIMIT 1', [bizId]);
    if (!rows.length) notFound('approval_not_found');
    return { ...rows[0], biz_no: rows[0].customer_code, title: rows[0].customer_name };
  }
  if (bizType === 'structural_quote') {
    const [rows] = await db.query(
      `SELECT r.*, p.project_no, p.customer_name, p.store_id AS store_id
       FROM structural_quotes r JOIN projects p ON p.id = r.project_id
       WHERE r.id = ? LIMIT 1`, [bizId]
    );
    if (!rows.length) notFound('approval_not_found');
    return { ...rows[0], biz_no: rows[0].project_no, title: rows[0].customer_name };
  }
  if (bizType === 'lead_claim') {
    const [rows] = await db.query('SELECT * FROM lead_claim_requests WHERE id = ? LIMIT 1', [bizId]);
    if (!rows.length) notFound('approval_not_found');
    return { ...rows[0], biz_no: rows[0].lead_no, title: rows[0].contact_name };
  }
  if (bizType === 'prospect_loss') {
    const [rows] = await db.query(
      `SELECT r.*, pr.prospect_no, pr.name AS prospect_name
       FROM prospect_loss_requests r
       JOIN prospects pr ON pr.id = r.prospect_id
       WHERE r.id = ? LIMIT 1`, [bizId]
    );
    if (!rows.length) notFound('approval_not_found');
    return { ...rows[0], biz_no: rows[0].prospect_no, title: rows[0].prospect_name };
  }
  if (bizType === 'prospect_conversion') {
    const [rows] = await db.query(
      `SELECT r.*, l.contact_name AS lead_contact_name, l.phone AS lead_phone, l.intent AS lead_intent
       FROM prospect_conversion_requests r
       LEFT JOIN leads l ON l.id = r.lead_id
       WHERE r.id = ? LIMIT 1`, [bizId]
    );
    if (!rows.length) notFound('approval_not_found');
    const request = rows[0];
    let payload = null;
    try { payload = JSON.parse(request.payload_json || '{}'); } catch { payload = null; }
    return {
      ...request,
      payload,
      biz_no: request.request_no,
      title: request.customer_name || request.lead_no || `lead#${request.lead_id}`,
    };
  }
  if (bizType === 'ownership_transfer') {
    const [rows] = await db.query('SELECT * FROM ownership_transfer_requests WHERE id = ? LIMIT 1', [bizId]);
    if (!rows.length) notFound('approval_not_found');
    const request = rows[0];
    return {
      ...request,
      biz_no: request.object_no || `${request.object_type}#${request.object_id}`,
      title: `移交 ${request.from_user_name || '-'} → ${request.to_user_name || '-'}`,
    };
  }
  if (bizType === 'project_create') {
    const [rows] = await db.query('SELECT * FROM project_create_requests WHERE id = ? LIMIT 1', [bizId]);
    if (!rows.length) notFound('approval_not_found');
    const request = rows[0];
    return { ...request, biz_no: request.request_no, title: request.customer_name };
  }
  if (bizType === 'staff_target_change') {
    const [rows] = await db.query(
      `SELECT r.*, su.name AS user_name, st.name AS store_name
       FROM staff_target_change_requests r
       LEFT JOIN users su ON su.id = r.user_id
       LEFT JOIN stores st ON st.id = r.store_id
       WHERE r.id = ? LIMIT 1`,
      [bizId]
    );
    if (!rows.length) notFound('approval_not_found');
    const request = rows[0];
    return {
      ...request,
      proposed: (() => { try { return JSON.parse(request.proposed_json); } catch { return null; } })(),
      before: (() => { try { return request.before_json ? JSON.parse(request.before_json) : null; } catch { return null; } })(),
      biz_no: `${request.target_month} · ${request.user_name || request.user_id}`,
      title: `个人指标变更：${request.user_name || '-'} ${request.target_month}`,
    };
  }
  if (bizType === 'quote') {
    const [rows] = await db.query(
      `SELECT q.*, p.store_id, p.project_no FROM quotes q
       LEFT JOIN projects p ON p.id = q.project_id WHERE q.id = ? LIMIT 1`, [bizId]
    );
    if (!rows.length) notFound('approval_not_found');
    return { ...rows[0], biz_no: rows[0].quote_no, title: rows[0].quote_no };
  }
  if (bizType === 'package_publish') {
    const [rows] = await db.query(
      `SELECT r.*, p.name AS package_name, p.sale_price
       FROM package_publish_requests r
       JOIN products p ON p.id = r.product_id
       WHERE r.product_id = ? AND r.status = 'pending_manager'
       ORDER BY r.id DESC LIMIT 1`, [bizId]
    );
    if (!rows.length) notFound('approval_not_found');
    return { ...rows[0], biz_no: rows[0].package_code, title: rows[0].package_name };
  }
  const [rows] = await db.query('SELECT * FROM material_issues WHERE id = ? LIMIT 1', [bizId]);
  if (!rows.length) notFound('approval_not_found');
  return { ...rows[0], biz_no: rows[0].issue_no, title: rows[0].issue_no };
}

function rawGroup(bizType, status) {
  if (bizType === 'quote') {
    if (status === 'pending') return 'pending';
    return status === 'approved' ? 'approved' : 'rejected';
  }
  if (bizType === 'material_issue') {
    if (status === 'draft') return 'pending';
    return status === 'approved' ? 'approved' : 'rejected';
  }
  if (['pending', 'pending_manager', 'pending_admin'].includes(status)) return 'pending';
  return status === 'approved' ? 'approved' : 'rejected';
}

async function decideApproval(db, bizType, bizId, action, payload, user) {
  if (!['approve', 'reject'].includes(action)) badRequest('invalid_action');
  const id = Number(bizId);
  if (!id) badRequest('invalid_approval_id');
  const [flowRows] = await db.query(
    'SELECT * FROM approval_flows WHERE biz_type = ? LIMIT 1', [bizType]
  );
  const flow = flowRows[0];
  if (!flow || !flow.enabled) fail('approval_flow_disabled', 409);

  const meta = await approvalMeta(db, bizType, id);
  if (rawGroup(bizType, meta.status) !== 'pending') fail('approval_processed', 409);
  if (user.role !== 'admin') {
    if (user.role !== 'store_manager' || flow.approver_role !== 'store_manager') {
      fail('approval_forbidden', 403);
    }
    if (Number(meta.store_id) !== Number(user.store_id)) fail('store_forbidden', 403);
    if (bizType === 'customer_owner') fail('approval_forbidden', 403);
    // 店长自移交（销售名下 → 店长本人）仅系统管理员可审批
    if (bizType === 'ownership_transfer') fail('approval_forbidden', 403);
    if (bizType === 'customer_delete' && meta.status !== 'pending_manager') {
      fail('approval_forbidden', 403);
    }
    if (bizType === 'customer_refund' && meta.status !== 'pending_manager') {
      fail('approval_forbidden', 403);
    }
  }
  if (user.role === 'admin' && bizType === 'customer_delete' && meta.status !== 'pending_admin') {
    fail('delete_request_manager_approval_required', 409);
  }

  const approve = action === 'approve';
  let stage = null;
  let detail = null;
  if (bizType === 'customer_delete') {
    const result = await projectService.reviewCustomerDeleteRequest(db, id, approve, payload || {}, user);
    stage = result.stage || null;
  } else if (bizType === 'customer_refund') {
    // 复用退款服务两阶段状态机与终审提成/凭证逻辑（店长初审→pending_admin；admin 可终审/跨阶段直审）
    detail = await refundService.reviewRefund(db, id, approve ? 'approve' : 'reject', payload || {}, user);
    stage = detail?.status === 'pending_admin' ? 'pending_admin' : (approve ? 'completed' : 'rejected');
  } else if (bizType === 'customer_level') {
    await projectService.reviewCustomerLevelChangeRequest(db, id, approve, payload || {}, user);
  } else if (bizType === 'customer_owner') {
    await projectService.reviewCustomerOwnerChangeRequest(db, id, approve, payload || {}, user);
  } else if (bizType === 'quote') {
    if (approve) await projectService.approveQuote(db, meta.project_id, id, user);
    else await projectService.rejectQuote(db, meta.project_id, id, payload || {}, user);
  } else if (bizType === 'material_issue') {
    if (approve) await inventoryService.approveIssue(db, id, user);
    else await inventoryService.rejectIssue(db, id, payload || {}, user);
  } else if (bizType === 'lead_claim') {
    detail = await projectService.reviewLeadClaimRequest(db, id, approve, payload || {}, user);
  } else if (bizType === 'prospect_loss') {
    await prospectService.reviewProspectLoss(db, id, approve, payload || {}, user);
  } else if (bizType === 'prospect_conversion') {
    detail = await prospectService.reviewConversionRequest(db, id, approve, payload || {}, user);
  } else if (bizType === 'ownership_transfer') {
    detail = await transferService.reviewTransferRequest(db, id, approve, payload || {}, user);
  } else if (bizType === 'project_create') {
    detail = await unboundProjectService.reviewProjectCreateRequest(db, id, approve, payload || {}, user);
  } else if (bizType === 'staff_target_change') {
    // 内部事务：应用 proposed_json 到 staff_monthly_targets + 更新申请单 + 审计
    detail = await targetsService.reviewStaffTargetChange(db, id, approve, payload || {}, user);
  } else if (bizType === 'structural_quote') {
    await projectService.reviewStructuralQuote(db, meta.project_id, approve, payload || {}, user);
  } else if (bizType === 'package_publish') {
    await pdmService.reviewPublishRequest(db, id, approve, payload || {}, user);
  }

  return {
    biz_type: bizType,
    biz_id: id,
    biz_no: meta.biz_no,
    status: approve ? 'approved' : 'rejected',
    stage,
    detail,
    requested_by: meta.requested_by ? Number(meta.requested_by) : null,
    store_id: meta.store_id ? Number(meta.store_id) : null,
  };
}

async function listFlows(db) {
  const [items] = await db.query('SELECT * FROM approval_flows ORDER BY id ASC');
  return { items };
}

function flowPayload(payload, before = null) {
  const flowCode = str(payload.flow_code, { max: 40 }) || before?.flow_code;
  const name = str(payload.name, { max: 80, required: true }) || before?.name;
  const bizType = str(payload.biz_type, { max: 40 }) || before?.biz_type;
  const approverRole = str(payload.approver_role, { max: 20 }) || before?.approver_role || 'store_manager';
  if (!flowCode) badRequest('flow_code_required');
  if (!bizType || !/^[a-z0-9_]+$/.test(bizType)) badRequest('invalid_biz_type');
  if (!APPROVER_ROLES.includes(approverRole)) badRequest('invalid_approver_role');
  return {
    flow_code: flowCode,
    name,
    biz_type: bizType,
    approver_role: approverRole,
    enabled: payload.enabled === undefined ? (before?.enabled ?? 1) : (payload.enabled ? 1 : 0),
    description: str(payload.description, { max: 255 }) || before?.description || null,
  };
}

async function createFlow(db, payload, user) {
  const data = flowPayload(payload);
  return withTransaction(db, async (conn) => {
    const [dup] = await conn.query(
      'SELECT id FROM approval_flows WHERE flow_code = ? OR biz_type = ? LIMIT 1',
      [data.flow_code, data.biz_type]
    );
    if (dup.length) conflict('approval_flow_exists');
    const [inserted] = await conn.query(
      `INSERT INTO approval_flows
         (flow_code, name, biz_type, approver_role, enabled, description)
       VALUES (?,?,?,?,?,?)`,
      [data.flow_code, data.name, data.biz_type, data.approver_role, data.enabled, data.description]
    );
    const [rows] = await conn.query('SELECT * FROM approval_flows WHERE id = ?', [inserted.insertId]);
    await record(conn, {
      module: 'approvals', entity: 'approval_flow', entityId: inserted.insertId,
      action: 'create', actor: { id: user.id, name: user.name }, after: rows[0],
    });
    return rows[0];
  });
}

async function updateFlow(db, id, payload, user) {
  const flowId = Number(id);
  if (!flowId) notFound('approval_flow_not_found');
  const [rows] = await db.query('SELECT * FROM approval_flows WHERE id = ? LIMIT 1', [flowId]);
  if (!rows.length) notFound('approval_flow_not_found');
  const before = rows[0];
  const data = flowPayload(payload, before);
  return withTransaction(db, async (conn) => {
    const [dup] = await conn.query(
      'SELECT id FROM approval_flows WHERE (flow_code = ? OR biz_type = ?) AND id <> ? LIMIT 1',
      [data.flow_code, data.biz_type, flowId]
    );
    if (dup.length) conflict('approval_flow_exists');
    await conn.query(
      `UPDATE approval_flows SET flow_code = ?, name = ?, biz_type = ?, approver_role = ?,
         enabled = ?, description = ? WHERE id = ?`,
      [data.flow_code, data.name, data.biz_type, data.approver_role,
        data.enabled, data.description, flowId]
    );
    const [afterRows] = await conn.query('SELECT * FROM approval_flows WHERE id = ?', [flowId]);
    await record(conn, {
      module: 'approvals', entity: 'approval_flow', entityId: flowId,
      action: 'update', actor: { id: user.id, name: user.name }, before, after: afterRows[0],
    });
    return afterRows[0];
  });
}

async function toggleFlow(db, id, user) {
  const flowId = Number(id);
  const [rows] = await db.query('SELECT * FROM approval_flows WHERE id = ? LIMIT 1', [flowId]);
  if (!rows.length) notFound('approval_flow_not_found');
  const before = rows[0];
  const enabled = before.enabled ? 0 : 1;
  return withTransaction(db, async (conn) => {
    await conn.query('UPDATE approval_flows SET enabled = ? WHERE id = ?', [enabled, flowId]);
    const [afterRows] = await conn.query('SELECT * FROM approval_flows WHERE id = ?', [flowId]);
    await record(conn, {
      module: 'approvals', entity: 'approval_flow', entityId: flowId,
      action: enabled ? 'enable' : 'disable', actor: { id: user.id, name: user.name },
      before: { enabled: before.enabled }, after: { enabled },
    });
    return afterRows[0];
  });
}

module.exports = {
  listApprovals, decideApproval,
  listFlows, createFlow, updateFlow, toggleFlow,
  BIZ_TYPES,
};
