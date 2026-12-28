'use strict';

/**
 * Prospect（商机）：Lead 合格后进入，成交后转 Customer。
 * 数据权限：同门店可读；店员仅本人名下可写；归属变更仅店长/管理员。
 */

const { withTransaction } = require('../common/db');
const { record } = require('../common/audit');
const { nextCode, dayPeriod } = require('../common/codes');
const {
  badRequest, notFound, conflict, fail, str, money, pageParams, paged, sortClause,
} = require('../common/http');
const {
  isAdmin, prospectFilter, canAccessProspect, assertProspectWritable, assertLeadWritable,
} = require('../common/scope');
const {
  recomputeCustomerTier, leadCompleteness, matchCustomerByPhone,
  syncLeadCustomerProfile, createCustomerProfile, updateCustomerProfile,
  isCustomerInfoComplete,
} = require('./service');
const { resolveProspectLevelByScore } = require('./level');
const transferService = require('./transfer-service');
const { normalizePhone, phoneKeywordCondition } = require('../common/phone');

const PROSPECT_STATUS = ['in_progress', 'quoted', 'negotiating', 'won', 'lost', 'on_hold'];
const QUIZ_FIELDS = [
  'quiz_willingness', 'quiz_requirement', 'quiz_budget', 'quiz_timeline', 'quiz_authority',
];

/** 转商机问卷：5 题必须全部作答，每题 0-20 分。 */
function parseProspectQuiz(payload) {
  const values = {};
  let total = 0;
  for (const field of QUIZ_FIELDS) {
    const raw = payload[field];
    if (raw === undefined || raw === null || raw === '') return null;
    const score = Number(raw);
    if (!Number.isFinite(score) || score < 0 || score > 20) return null;
    values[field] = Math.round(score);
    total += values[field];
  }
  values.quiz_total = total;
  return values;
}

function prospectStatusOf(value, fallback = null) {
  const status = str(value, { max: 30 });
  return PROSPECT_STATUS.includes(status) ? status : fallback;
}

/** 仅接受 YYYY-MM-DD；空值归一为 null（预计成交日期，2026-12 新增）。 */
function dateOnly(value, errorCode = 'invalid_date') {
  if (value === undefined || value === null || value === '') return null;
  const text = String(value).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) badRequest(errorCode);
  const date = new Date(`${text}T00:00:00`);
  if (Number.isNaN(date.getTime())) badRequest(errorCode);
  return text;
}

async function getProspectRaw(db, id) {
  const prospectId = Number(id);
  if (!prospectId) notFound('prospect_not_found');
  const [rows] = await db.query('SELECT * FROM prospects WHERE id = ? LIMIT 1', [prospectId]);
  if (!rows.length) notFound('prospect_not_found');
  return rows[0];
}

function assertProspectReadable(user, prospect) {
  if (!canAccessProspect(user, prospect)) fail('prospect_forbidden', 403);
}

function duplicateApprovalResult(lead, customer, duplicate, arbitration, isNew) {
  return {
    requires_approval: true,
    new_approval: isNew,
    arbitration_id: Number(arbitration.id),
    arbitration_status: arbitration.status || 'pending',
    lead_id: Number(lead.id),
    lead_no: lead.lead_no,
    customer_id: Number(customer.id),
    customer_name: customer.name || lead.contact_name,
    duplicate_prospect_id: Number(duplicate.id),
    duplicate_prospect_no: duplicate.prospect_no,
    duplicate_owner_user_name: duplicate.owner_user_name || null,
    store_id: Number(lead.store_id),
  };
}

/**
 * 转商机重复检查：同一客户已有未成交商机时，生成/复用店长审批单并暂缓新增商机。
 * 店长审批为独立机会后可继续新增；审批为重复则关闭该线索。
 */
async function checkDuplicateProspectApproval(conn, lead, user) {
  let customer = null;
  if (lead.customer_id) {
    const [rows] = await conn.query('SELECT id, code, name FROM customers WHERE id = ? LIMIT 1', [lead.customer_id]);
    customer = rows[0] || null;
  }
  if (!customer && lead.phone) {
    customer = await matchCustomerByPhone(conn, lead.store_id, lead.phone);
  }
  if (!customer) return null;
  const [openProspects] = await conn.query(
    `SELECT id, prospect_no, owner_user_id, owner_user_name, status
     FROM prospects
     WHERE customer_id = ? AND status IN ('in_progress','quoted','negotiating','on_hold')
     ORDER BY id DESC LIMIT 1`,
    [customer.id]
  );
  if (!openProspects.length) return null;
  const duplicate = openProspects[0];
  const [arbRows] = await conn.query(
    'SELECT * FROM lead_duplicate_arbitrations WHERE lead_id = ? LIMIT 1 FOR UPDATE', [lead.id]
  );
  if (arbRows.length) {
    const arbitration = arbRows[0];
    if (arbitration.status === 'independent') return null;
    if (arbitration.status === 'closed_duplicate') fail('duplicate_prospect_rejected', 409);
    return duplicateApprovalResult(lead, customer, duplicate, arbitration, false);
  }
  const [inserted] = await conn.query(
    `INSERT INTO lead_duplicate_arbitrations
     (store_id, customer_id, customer_code, customer_name, lead_id, lead_no,
      prospect_id, prospect_no, new_owner_user_id, new_owner_user_name,
      original_owner_user_id, original_owner_user_name, status, reason)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'pending',?)`,
    [lead.store_id, customer.id, customer.code || null, customer.name || null,
      lead.id, lead.lead_no, duplicate.id, duplicate.prospect_no,
      lead.owner_user_id || user.id, lead.owner_user_name || user.name,
      duplicate.owner_user_id || null, duplicate.owner_user_name || null,
      '同一客户已存在未成交商机，转商机需店长审批是否允许新增']
  );
  await record(conn, {
    module: 'project', entity: 'lead_duplicate_arbitration', entityId: inserted.insertId,
    action: 'create', actor: { id: user.id, name: user.name },
    after: {
      lead_id: Number(lead.id), lead_no: lead.lead_no, customer_id: Number(customer.id),
      prospect_id: Number(duplicate.id), prospect_no: duplicate.prospect_no,
    },
  });
  return duplicateApprovalResult(lead, customer, duplicate, { id: inserted.insertId, status: 'pending' }, true);
}

/**
 * Lead 合格转商机：继承归属与门店，一个 Lead 只能生成一个 Prospect。
 * options.approvedRequest=true：店长/管理员审批转化申请通过后的内部重放，跳过店员审批分支；
 * options.trustedApproval=true：调用方（审批服务）已完成审批权限校验，跳过线索写权限断言。
 */
async function qualifyLead(db, leadId, payload, user, options = {}) {
  const id = Number(leadId);
  if (!id) notFound('lead_not_found');
  return withTransaction(db, (conn) => qualifyLeadInTx(conn, id, payload, user, options));
}

async function qualifyLeadInTx(conn, leadId, payload, user, options = {}) {
  const id = Number(leadId);
  if (!id) notFound('lead_not_found');
  const [leadRows] = await conn.query('SELECT * FROM leads WHERE id = ? FOR UPDATE', [id]);
  if (!leadRows.length) notFound('lead_not_found');
  const lead = leadRows[0];
  if (!options.trustedApproval) assertLeadWritable(user, lead);
  if (lead.status !== 'qualified') fail('lead_not_qualified', 409);
  // 转商机前置校验：联系人、联系方式、意向描述、负责人、已合格
  const info = leadCompleteness(lead);
  if (!info.convertible) fail('lead_info_incomplete', 409, { missing: info.missing_fields });
  // 转商机必须完成问卷，问卷总分决定商机等级
  const quiz = parseProspectQuiz(payload);
  if (!quiz) badRequest('prospect_quiz_required');
  const [existing] = await conn.query('SELECT id FROM prospects WHERE lead_id = ? LIMIT 1', [lead.id]);
  if (existing.length) conflict('prospect_exists');

  // 同客户存在未成交商机时，需店长审批通过后才能新增商机
  const approval = await checkDuplicateProspectApproval(conn, lead, user);
  if (approval) return approval;

  // 销售人员（store_clerk）发起转化：不直接建商机，先落转化审批申请，
  // 店长/管理员审批通过后由 reviewConversionRequest 以 approvedRequest 重放本函数。
  if (!options.approvedRequest && user.role === 'store_clerk') {
    return createConversionRequestInTx(conn, lead, payload, user, quiz);
  }

  // 客户信息齐全时，转商机同步/创建客户档案；仅中间人信息齐全时允许先建商机，不构造空客户。
  const email = str(payload.email, { max: 120 });
  const customerInfoComplete = isCustomerInfoComplete(lead);
  const customer = customerInfoComplete
    ? await syncLeadCustomerProfile(conn, lead, user, { email })
    : null;
  const prospectName = customer?.name || lead.contact_name || lead.referrer_name;
  const prospectPhone = customer
    ? (normalizePhone(customer.phone || lead.phone) || null)
    : normalizePhone(lead.phone);

  const amount = money(payload.expected_amount, 0);
  const expectedCloseDate = dateOnly(payload.expected_close_date, 'invalid_expected_close_date');
  const levelInfo = await resolveProspectLevelByScore(conn, quiz.quiz_total);
  const prospectNo = await nextCode(conn, 'prospect', 'PS', { width: 4 });
  const [inserted] = await conn.query(
    `INSERT INTO prospects
     (prospect_no, lead_id, customer_id, store_id, name, phone, email, source, status,
      level_id, level_name, level_score,
      quiz_willingness, quiz_requirement, quiz_budget, quiz_timeline, quiz_authority, quiz_total,
      owner_user_id, owner_user_name, converter_user_id, converter_user_name, converted_at,
      expected_amount, expected_close_date, qualified_at, created_by, created_by_name)
     VALUES (?,?,?,?,?,?,?,?,'in_progress',?,?,?,?,?,?,?,?,?,?,?,?,?,NOW(),?,?,NOW(),?,?)`,
    [prospectNo, lead.id, customer ? customer.id : null, lead.store_id,
      prospectName, prospectPhone,
      customer ? (email || customer.email || null) : (email || null), lead.source,
      levelInfo.id, levelInfo.name, levelInfo.score,
      quiz.quiz_willingness, quiz.quiz_requirement, quiz.quiz_budget,
      quiz.quiz_timeline, quiz.quiz_authority, quiz.quiz_total,
      lead.owner_user_id, lead.owner_user_name, user.id, user.name,
      amount, expectedCloseDate, user.id, user.name]
  );
  await record(conn, {
    module: 'project', entity: 'prospect', entityId: inserted.insertId, action: 'create',
    actor: { id: user.id, name: user.name },
    after: {
      prospect_no: prospectNo, lead_id: Number(lead.id),
      store_id: Number(lead.store_id), owner_user_id: Number(lead.owner_user_id),
      conversion_request_id: options.conversionRequestId || null,
    },
  });
  const [rows] = await conn.query('SELECT * FROM prospects WHERE id = ?', [inserted.insertId]);
  return rows[0];
}

/**
 * 店员提交线索转化商机申请：完整保存转化问卷原文，审批通过后原样重放。
 * 同一线索存在 pending 申请时拒绝重复提交（线索行已在 qualifyLeadInTx 内 FOR UPDATE）。
 */
async function createConversionRequestInTx(conn, lead, payload, user, quiz) {
  const [existing] = await conn.query(
    "SELECT id FROM prospect_conversion_requests WHERE lead_id = ? AND status = 'pending' LIMIT 1 FOR UPDATE",
    [lead.id]
  );
  if (existing.length) fail('conversion_request_pending', 409);
  const requestNo = await nextCode(conn, 'prospect_conversion_request', 'PCV', {
    period: dayPeriod(), separator: '-', width: 4,
  });
  const amount = money(payload.expected_amount, 0);
  const customerName = lead.contact_name || lead.referrer_name || null;
  const [inserted] = await conn.query(
    `INSERT INTO prospect_conversion_requests
     (request_no, store_id, lead_id, lead_no, customer_id, customer_name,
      quiz_total, expected_amount, payload_json, status,
      requested_by, requested_by_name, requested_by_role)
     VALUES (?,?,?,?,?,?,?,? ,?,'pending',?,?,?)`,
    [requestNo, lead.store_id, lead.id, lead.lead_no || null, lead.customer_id || null, customerName,
      quiz.quiz_total, amount, JSON.stringify(payload || {}),
      user.id, user.name, user.role || 'store_clerk']
  );
  await record(conn, {
    module: 'project', entity: 'prospect_conversion_request', entityId: inserted.insertId,
    action: 'request', actor: { id: user.id, name: user.name },
    after: {
      request_no: requestNo, lead_id: Number(lead.id), lead_no: lead.lead_no || null,
      store_id: Number(lead.store_id), quiz_total: quiz.quiz_total,
    },
  });
  return {
    conversion_approval_required: true,
    request_id: Number(inserted.insertId),
    request_no: requestNo,
    status: 'pending',
    lead_id: Number(lead.id),
    lead_no: lead.lead_no || null,
    store_id: Number(lead.store_id),
    quiz_total: quiz.quiz_total,
  };
}

/**
 * 店长/管理员审批线索转化申请：
 *  - 驳回：仅更新申请单状态并写审计，不产生商机；
 *  - 通过：以申请人身份重放问卷内容走统一转化核心（保留问卷评分/等级/客户同步/重复仲裁），
 *    成功后回写申请单与 prospect id。审批权限由 approvals 服务统一校验（店长限本店）。
 */
async function reviewConversionRequest(db, requestId, approve, payload, user) {
  const id = Number(requestId);
  if (!id) badRequest('invalid_approval_id');
  const reviewRemark = str(payload && payload.remark, { max: 255 }) || null;

  if (!approve) {
    return withTransaction(db, async (conn) => {
      const [rows] = await conn.query(
        'SELECT * FROM prospect_conversion_requests WHERE id = ? FOR UPDATE', [id]
      );
      if (!rows.length) notFound('approval_not_found');
      const request = rows[0];
      if (request.status !== 'pending') fail('approval_processed', 409);
      await conn.query(
        `UPDATE prospect_conversion_requests
         SET status = 'rejected', reviewed_by = ?, reviewed_by_name = ?, reviewed_at = NOW(), review_remark = ?
         WHERE id = ?`,
        [user.id, user.name, reviewRemark, id]
      );
      await record(conn, {
        module: 'project', entity: 'prospect_conversion_request', entityId: id,
        action: 'reject', actor: { id: user.id, name: user.name },
        before: { status: 'pending' }, after: { status: 'rejected', review_remark: reviewRemark },
      });
      return {
        id, status: 'rejected',
        requested_by: Number(request.requested_by) || null, store_id: Number(request.store_id),
      };
    });
  }

  // 通过：先在独立事务内执行统一转化核心（与 reviewProspectLoss 同一编排风格，避免跨事务嵌套）。
  const [reqRows] = await db.query(
    'SELECT * FROM prospect_conversion_requests WHERE id = ? LIMIT 1', [id]
  );
  if (!reqRows.length) notFound('approval_not_found');
  const request = reqRows[0];
  if (request.status !== 'pending') fail('approval_processed', 409);

  let storedPayload = {};
  try {
    storedPayload = JSON.parse(request.payload_json || '{}') || {};
  } catch {
    storedPayload = {};
  }
  // 转化产生的商机归属/创建/转化人沿用申请销售（与无商机工单 created_by=申请人 同口径）。
  const converterUser = {
    id: request.requested_by,
    name: request.requested_by_name,
    role: request.requested_by_role || 'store_clerk',
    store_id: request.store_id,
  };
  const prospect = await qualifyLead(
    db, request.lead_id, storedPayload, converterUser,
    { approvedRequest: true, trustedApproval: true, conversionRequestId: id }
  );
  // 极端并发：审批通过重放时撞上重复商机仲裁，仲裁单已在转化事务内落库，申请单保持 pending 供仲裁后复审。
  if (prospect && prospect.requires_approval) {
    fail('conversion_blocked_by_arbitration', 409, { arbitration_id: prospect.arbitration_id });
  }

  await withTransaction(db, async (conn) => {
    const [locked] = await conn.query(
      'SELECT id FROM prospect_conversion_requests WHERE id = ? FOR UPDATE', [id]
    );
    if (!locked.length) notFound('approval_not_found');
    await conn.query(
      `UPDATE prospect_conversion_requests
       SET status = 'approved', reviewed_by = ?, reviewed_by_name = ?, reviewed_at = NOW(),
           review_remark = ?, created_prospect_id = ?, created_prospect_no = ?
       WHERE id = ? AND status = 'pending'`,
      [user.id, user.name, reviewRemark, prospect.id, prospect.prospect_no, id]
    );
    await record(conn, {
      module: 'project', entity: 'prospect_conversion_request', entityId: id,
      action: 'approve', actor: { id: user.id, name: user.name },
      before: { status: 'pending' },
      after: {
        status: 'approved', review_remark: reviewRemark,
        prospect_id: Number(prospect.id), prospect_no: prospect.prospect_no,
      },
    });
  });
  return {
    id, status: 'approved',
    prospect_id: Number(prospect.id), prospect_no: prospect.prospect_no,
    requested_by: Number(request.requested_by) || null, store_id: Number(request.store_id),
  };
}

/**
 * 更新商机问卷：问卷总分变化时同步重算商机等级（商机等级的唯一维护入口）。
 */
async function updateProspectQuiz(db, id, payload, user) {
  const prospect = await getProspectRaw(db, id);
  assertProspectWritable(user, prospect);
  const quiz = parseProspectQuiz(payload);
  if (!quiz) badRequest('prospect_quiz_required');
  const level = await resolveProspectLevelByScore(db, quiz.quiz_total);
  return withTransaction(db, async (conn) => {
    await conn.query(
      `UPDATE prospects SET quiz_willingness = ?, quiz_requirement = ?, quiz_budget = ?,
         quiz_timeline = ?, quiz_authority = ?, quiz_total = ?,
         level_id = ?, level_name = ?, level_score = ?, updated_at = NOW()
       WHERE id = ?`,
      [quiz.quiz_willingness, quiz.quiz_requirement, quiz.quiz_budget,
        quiz.quiz_timeline, quiz.quiz_authority, quiz.quiz_total,
        level.id, level.name, level.score, prospect.id]
    );
    await record(conn, {
      module: 'project', entity: 'prospect', entityId: prospect.id, action: 'update_quiz',
      actor: { id: user.id, name: user.name },
      after: { quiz_total: quiz.quiz_total, level_id: level.id, level_name: level.name },
    });
    const [rows] = await conn.query('SELECT * FROM prospects WHERE id = ?', [prospect.id]);
    return rows[0];
  });
}

async function listProspects(db, query, user) {
  const { page, pageSize, offset } = pageParams(query);
  const filter = prospectFilter(user, 'pr');
  const where = [];
  const params = [];
  if (filter.sql) { where.push(filter.sql); params.push(...filter.params); }
  if (query.status) { where.push('pr.status = ?'); params.push(String(query.status)); }
  // 默认隐藏已流失商机；显式 status=lost 或 include_lost=1 时可查询
  else if (String(query.include_lost || '') !== '1') { where.push("pr.status <> 'lost'"); }
  if (query.owner_user_id) { where.push('pr.owner_user_id = ?'); params.push(Number(query.owner_user_id)); }
  if (query.level_id) { where.push('pr.level_id = ?'); params.push(Number(query.level_id)); }
  if (query.store_id && isAdmin(user)) { where.push('pr.store_id = ?'); params.push(Number(query.store_id)); }
  if (query.keyword) {
    const like = `%${query.keyword}%`;
    const phoneCond = phoneKeywordCondition('pr.phone', query.keyword);
    if (phoneCond) {
      where.push(`(pr.prospect_no LIKE ? OR pr.name LIKE ? OR pr.phone LIKE ? OR ${phoneCond.sql})`);
      params.push(like, like, like, ...phoneCond.params);
    } else {
      where.push('(pr.prospect_no LIKE ? OR pr.name LIKE ? OR pr.phone LIKE ?)');
      params.push(like, like, like);
    }
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const order = sortClause(query, {
    id: 'pr.id', prospect_no: 'pr.prospect_no', name: 'pr.name', phone: 'pr.phone',
    status: 'pr.status', owner_user_name: 'pr.owner_user_name', store_name: 's.name',
    expected_amount: 'pr.expected_amount', expected_close_date: 'pr.expected_close_date',
    quoted_amount: 'pr.quoted_amount',
    won_amount: 'pr.won_amount', level_name: 'pr.level_name', level_score: 'pr.level_score',
    created_at: 'pr.created_at',
  }, 'pr.id DESC');
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM prospects pr ${clause}`, params);
  const [items] = await db.query(
    `SELECT pr.*, s.name AS store_name, l.lead_no, c.code AS customer_code, c.address AS customer_address,
            (SELECT r.id FROM prospect_loss_requests r
             WHERE r.prospect_id = pr.id AND r.status = 'pending'
             ORDER BY r.id DESC LIMIT 1) AS pending_loss_request_id
     FROM prospects pr
     LEFT JOIN stores s ON s.id = pr.store_id
     LEFT JOIN leads l ON l.id = pr.lead_id
     LEFT JOIN customers c ON c.id = pr.customer_id
     ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(items, total, page, pageSize);
}

async function getProspect(db, id, user) {
  const prospect = await getProspectRaw(db, id);
  assertProspectReadable(user, prospect);
  const [leads] = prospect.lead_id
    ? await db.query('SELECT id, lead_no, contact_name, phone, intent FROM leads WHERE id = ? LIMIT 1', [prospect.lead_id])
    : [[]];
  const [customers] = prospect.customer_id
    ? await db.query('SELECT id, code, name, phone, email, address FROM customers WHERE id = ? LIMIT 1', [prospect.customer_id])
    : [[]];
  return { prospect, lead: leads[0] || null, customer: customers[0] || null };
}

/** 归属变更仅店长/管理员，且负责人必须属于本门店。 */
async function resolveProspectOwner(db, payload, user, prospect) {
  if (!isAdmin(user) && user.role !== 'store_manager') fail('prospect_owner_change_forbidden', 403);
  if (!isAdmin(user) && Number(prospect.store_id) !== Number(user.store_id)) fail('store_forbidden', 403);
  const ownerId = Number(payload.owner_user_id || 0);
  if (!ownerId) badRequest('lead_owner_not_found');
  const [rows] = await db.query(
    "SELECT id, name, store_id, role FROM users WHERE id = ? AND status = 'active' LIMIT 1", [ownerId]
  );
  if (!rows.length) badRequest('lead_owner_not_found');
  const owner = rows[0];
  if (!['store_manager', 'store_clerk'].includes(owner.role)) badRequest('invalid_lead_owner');
  if (Number(owner.store_id) !== Number(prospect.store_id)) fail('store_forbidden', 403);
  return owner;
}

async function updateProspect(db, id, payload, user) {
  const prospect = await getProspectRaw(db, id);
  assertProspectWritable(user, prospect);

  // 归属人变更统一收敛到移交服务，防止经通用 PATCH 通道绕过「店长自移交需 admin 审批」：
  //  - 店员仍不得通过 PATCH 改 owner（与 resolveProspectOwner 原限制一致；被单独授权的店员
  //    应走专用 POST /prospects/:id/transfer）；
  //  - admin/店长的普通改派在移交服务内同事务直移并写审计/流水；
  //  - 店长把他人（销售）名下商机移交给本人时，移交服务落 pending_admin 审批单，归属暂不变。
  if (payload.owner_user_id !== undefined && payload.owner_user_id !== null && payload.owner_user_id !== '') {
    if (!isAdmin(user) && user.role !== 'store_manager') fail('prospect_owner_change_forbidden', 403);
    const nextOwnerId = Number(payload.owner_user_id);
    if (nextOwnerId && nextOwnerId !== Number(prospect.owner_user_id || 0)) {
      return transferService.createTransfer(db, {
        object_type: 'prospect',
        object_id: prospect.id,
        to_user_id: nextOwnerId,
        reason: str(payload.transfer_reason, { max: 500 }) || undefined,
      }, user);
    }
  }

  // 超级管理员可直接调整任意状态；从未成交改为已成交时仍走成交逻辑，确保生成/关联客户
  const adminWin = isAdmin(user)
    && prospectStatusOf(payload.status) === 'won'
    && prospect.status !== 'won';

  // 商机流失审批：门店店员提交「流失」不直接生效，转为店长审批申请；店长/管理员可直接执行
  const requestedStatus = payload.status !== undefined ? prospectStatusOf(payload.status) : null;
  if (requestedStatus === 'lost' && prospect.status !== 'lost' && user.role === 'store_clerk') {
    return createLossRequest(db, prospect, str(payload.lost_reason, { max: 255 }) || null, user);
  }

  const sets = [];
  const params = [];
  let ownerChanged = false;
  let previousOwnerId = prospect.owner_user_id ? Number(prospect.owner_user_id) : null;
  if (payload.name !== undefined) {
    sets.push('name = ?');
    params.push(str(payload.name, { required: true, max: 120, field: 'name' }));
  }
  if (payload.phone !== undefined) {
    sets.push('phone = ?');
    params.push(normalizePhone(payload.phone));
  }
  if (payload.email !== undefined) {
    sets.push('email = ?');
    params.push(str(payload.email, { max: 120 }));
  }
  if (payload.expected_amount !== undefined) {
    sets.push('expected_amount = ?');
    params.push(money(payload.expected_amount, 0));
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'expected_close_date')) {
    sets.push('expected_close_date = ?');
    params.push(dateOnly(payload.expected_close_date, 'invalid_expected_close_date'));
  }
  if (payload.quoted_amount !== undefined) {
    sets.push('quoted_amount = ?');
    params.push(money(payload.quoted_amount, 0));
  }
  if (payload.status !== undefined && !adminWin) {
    const status = prospectStatusOf(payload.status);
    if (!status) badRequest('invalid_prospect_status');
    if (status === 'won' && !isAdmin(user)) badRequest('prospect_win_required');
    sets.push('status = ?');
    params.push(status);
    if (status === 'lost') {
      sets.push('lost_at = NOW()', 'lost_reason = ?');
      params.push(str(payload.lost_reason, { max: 255 }));
    } else if (status === 'on_hold') {
      sets.push('on_hold_reason = ?');
      params.push(str(payload.on_hold_reason, { max: 255 }));
    }
  }
  if (payload.owner_user_id !== undefined) {
    const owner = await resolveProspectOwner(db, payload, user, prospect);
    ownerChanged = Number(owner.id) !== Number(prospect.owner_user_id || 0);
    if (ownerChanged) previousOwnerId = prospect.owner_user_id ? Number(prospect.owner_user_id) : null;
    sets.push('owner_user_id = ?', 'owner_user_name = ?');
    params.push(owner.id, owner.name);
  }
  if (!sets.length && !adminWin) badRequest('nothing_to_update');
  if (sets.length) {
    params.push(prospect.id);
    await withTransaction(db, async (conn) => {
      await conn.query(`UPDATE prospects SET ${sets.join(', ')} WHERE id = ?`, params);
      const [rows] = await conn.query('SELECT * FROM prospects WHERE id = ?', [prospect.id]);
      await record(conn, {
        module: 'project', entity: 'prospect', entityId: prospect.id, action: ownerChanged ? 'transfer' : 'update',
        actor: { id: user.id, name: user.name }, before: prospect,
        after: {
          ...rows[0],
          ...(ownerChanged ? { transfer_reason: str(payload.transfer_reason, { max: 500 }) || '商机负责人移交' } : {}),
        },
      });
    });
  }
  if (adminWin) await winProspect(db, prospect.id, payload, user);
  // 已关联客户的商机状态变化（如撤销成交）需重算客户累计成交额与分层
  if (!adminWin && payload.status !== undefined && prospect.customer_id) {
    await withTransaction(db, (conn) => recomputeCustomerTier(conn, prospect.customer_id));
  }
  const [latest] = await db.query('SELECT * FROM prospects WHERE id = ?', [prospect.id]);
  return { ...latest[0], owner_changed: ownerChanged, previous_owner_user_id: previousOwnerId };
}

/**
 * 商机流失申请（店员提交）：写 prospect_loss_requests，不改变商机状态。
 * 同一商机存在待审批申请时拒绝重复提交。
 */
async function createLossRequest(db, prospect, reason, user) {
  return withTransaction(db, async (conn) => {
    const [existing] = await conn.query(
      "SELECT id FROM prospect_loss_requests WHERE prospect_id = ? AND status = 'pending' LIMIT 1",
      [prospect.id]
    );
    if (existing.length) fail('prospect_loss_request_pending', 409);
    const [inserted] = await conn.query(
      `INSERT INTO prospect_loss_requests (prospect_id, store_id, reason, requested_by, requested_by_name)
       VALUES (?, ?, ?, ?, ?)`,
      [prospect.id, prospect.store_id, reason, user.id, user.name]
    );
    await record(conn, {
      module: 'project', entity: 'prospect_loss_request', entityId: inserted.insertId,
      action: 'request', actor: { id: user.id, name: user.name },
      after: { prospect_id: prospect.id, prospect_no: prospect.prospect_no, reason },
    });
    return {
      ...prospect,
      loss_approval_required: true,
      loss_request_id: Number(inserted.insertId),
      loss_request_status: 'pending',
    };
  });
}

/** 店长/管理员审批商机流失申请；通过后才把商机置为 lost。 */
async function reviewProspectLoss(db, requestId, approve, payload, user) {
  const id = Number(requestId);
  if (!id) badRequest('invalid_approval_id');
  const [rows] = await db.query('SELECT * FROM prospect_loss_requests WHERE id = ? LIMIT 1', [id]);
  if (!rows.length) notFound('approval_not_found');
  const request = rows[0];
  if (request.status !== 'pending') fail('approval_processed', 409);
  if (user.role !== 'admin') {
    if (user.role !== 'store_manager' || Number(request.store_id) !== Number(user.store_id)) {
      fail('approval_forbidden', 403);
    }
  }
  const reviewRemark = str(payload && payload.remark, { max: 255 }) || null;

  if (!approve) {
    await withTransaction(db, async (conn) => {
      await conn.query(
        `UPDATE prospect_loss_requests
         SET status = 'rejected', reviewed_by = ?, reviewed_by_name = ?, reviewed_at = NOW(), review_remark = ?
         WHERE id = ?`,
        [user.id, user.name, reviewRemark, id]
      );
      await record(conn, {
        module: 'project', entity: 'prospect_loss_request', entityId: id,
        action: 'reject', actor: { id: user.id, name: user.name },
        before: request, after: { status: 'rejected', review_remark: reviewRemark },
      });
    });
    return { id, status: 'rejected' };
  }

  const [prospectRows] = await db.query('SELECT * FROM prospects WHERE id = ? LIMIT 1', [request.prospect_id]);
  if (!prospectRows.length) notFound('prospect_not_found');
  if (prospectRows[0].status !== 'lost') {
    // 审批人（店长/管理员）具备写权限；复用统一状态流转以保留 lost_at/lost_reason/审计/客户分层重算
    await updateProspect(
      db, request.prospect_id,
      { status: 'lost', lost_reason: request.reason || reviewRemark || undefined },
      user
    );
  }
  await db.query(
    `UPDATE prospect_loss_requests
     SET status = 'approved', reviewed_by = ?, reviewed_by_name = ?, reviewed_at = NOW(), review_remark = ?
     WHERE id = ?`,
    [user.id, user.name, reviewRemark, id]
  );
  await record(db, {
    module: 'project', entity: 'prospect_loss_request', entityId: id,
    action: 'approve', actor: { id: user.id, name: user.name },
    before: request, after: { status: 'approved', review_remark: reviewRemark },
  });
  return { id, status: 'approved', prospect_id: Number(request.prospect_id) };
}

/** 商机成交：创建或关联客户，继承归属；客户初始状态待安装。 */
async function winProspect(db, id, payload, user) {
  const prospect = await getProspectRaw(db, id);
  assertProspectWritable(user, prospect);
  if (prospect.status === 'won') fail('prospect_already_won', 409);

  return withTransaction(db, async (conn) => {
    const [locked] = await conn.query('SELECT * FROM prospects WHERE id = ? FOR UPDATE', [prospect.id]);
    if (!locked.length) notFound('prospect_not_found');
    const current = locked[0];
    if (current.status === 'won') fail('prospect_already_won', 409);

    let customerId = current.customer_id;
    let customerCode = null;
    let customerName = null;
    if (customerId) {
      const [customers] = await conn.query('SELECT * FROM customers WHERE id = ? LIMIT 1', [customerId]);
      if (customers.length) {
        // 成交前再同步一次商机的最新客户信息项
        const synced = await updateCustomerProfile(conn, customers[0], {
          name: current.name, phone: current.phone, email: current.email,
        }, user);
        customerCode = synced.code;
        customerName = synced.name;
      } else {
        customerId = null;
      }
    }

    if (!customerId) {
      // 继承线索已关联的客户档案，保证客户资料唯一
      const [leadCustomer] = current.lead_id
        ? await conn.query('SELECT * FROM leads WHERE id = ? LIMIT 1', [current.lead_id])
        : [[]];
      if (leadCustomer.length) {
        const linked = await syncLeadCustomerProfile(conn, leadCustomer[0], user, {
          name: current.name, phone: current.phone, email: current.email,
        });
        customerId = linked.id;
        customerCode = linked.code;
        customerName = linked.name;
      }
    }

    if (!customerId) {
      const created = await createCustomerProfile(conn, {
        store_id: current.store_id, name: current.name, phone: current.phone, email: current.email,
        source: 'prospect',
        owner_user_id: current.owner_user_id || user.id,
        owner_user_name: current.owner_user_name || user.name,
      }, user);
      customerId = created.id;
      customerCode = created.code;
      customerName = created.name;
    }

    const wonAmount = payload.won_amount !== undefined
      ? money(payload.won_amount, 0)
      : money(current.quoted_amount || current.expected_amount, 0);

    // 成交一致性告警（不阻断操作）：提示手动赢单与销售订单事实的差异，供前端二次确认展示。
    const warnings = [];
    const [linkedOrderRows] = await conn.query(
      `SELECT id, order_no, total_amount, status
       FROM sales_orders WHERE prospect_id = ? AND status <> 'cancelled' ORDER BY id LIMIT 1`,
      [current.id]
    );
    if (linkedOrderRows.length) {
      const linkedOrder = linkedOrderRows[0];
      if (wonAmount > 0 && Math.abs(Number(linkedOrder.total_amount) - wonAmount) > 1) {
        warnings.push({
          code: 'won_amount_differs_from_order',
          order_no: linkedOrder.order_no,
          order_amount: Number(linkedOrder.total_amount),
          won_amount: wonAmount,
        });
      }
    } else {
      warnings.push({ code: 'win_without_order' });
    }
    // 商机等级由线索问卷总分维护，成交不改变等级；此处只刷新客户价值分层
    await conn.query(
      `UPDATE prospects SET status = 'won', customer_id = ?, won_amount = ?,
         won_at = NOW(), updated_at = NOW() WHERE id = ?`,
      [customerId, wonAmount, current.id]
    );
    await recomputeCustomerTier(conn, customerId);
    if (current.lead_id) {
      await conn.query(
        `UPDATE leads SET status = 'qualified', customer_id = ?,
           converted_at = COALESCE(converted_at, NOW()) WHERE id = ?`,
        [customerId, current.lead_id]
      );
    }
    await record(conn, {
      module: 'project', entity: 'prospect', entityId: current.id, action: 'win',
      actor: { id: user.id, name: user.name },
      before: { status: current.status },
      after: {
        status: 'won', customer_id: customerId, customer_code: customerCode, won_amount: wonAmount,
      },
    });
    return {
      prospect_id: Number(current.id), status: 'won',
      customer_id: customerId, customer_code: customerCode, customer_name: customerName,
      won_amount: wonAmount, warnings,
    };
  });
}

module.exports = {
  PROSPECT_STATUS,
  qualifyLead,
  listProspects,
  getProspect,
  updateProspect,
  updateProspectQuiz,
  winProspect,
  createLossRequest,
  reviewProspectLoss,
  reviewConversionRequest,
};
