'use strict';

/**
 * 销售核心业务规则（纯函数，无 DB / 框架依赖，可直接 node --test）。
 *
 * 覆盖 2026-12 需求中的四类判定，便于全场景测试与审计复用：
 *   1. 线索/商机移交：店长把销售名下对象移交至自身 → 必须系统管理员审批；
 *   2. 创建项目工单时的商机绑定权限：仅商机 owner 与所属门店店长（admin 兜底）；
 *   3. 零售订单禁止绑定商机；
 *   4. 提成资格：成交 + 全款闸口、实际回款基数、转化操作人唯一线索提成、
 *      店长全程独立完成无个人提成、未绑商机工单创建人拿全部个人提成、零售单不参与个人提成。
 */

const MANAGER_ROLE = 'store_manager';
const CLERK_ROLE = 'store_clerk';

function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function toId(value) {
  if (value === null || value === undefined || value === '') return null;
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// ---------------------------------------------------------------------------
// 1. 移交规则
// ---------------------------------------------------------------------------

/**
 * 是否属于「店长将销售名下线索/商机移交至自身」的特殊场景。
 * 命中后移交不直接生效，必须生成 pending_admin 审批单。
 *
 * @param {object} p
 * @param {{id:number, role:string}} p.actor           当前操作人
 * @param {number|string} p.targetUserId               移交目标人
 * @param {number|string|null} p.currentOwnerId        对象当前归属人
 * @param {string} [p.currentOwnerRole]                当前归属人角色（可选，用于精确识别销售）
 * @returns {boolean}
 */
function isManagerSelfTakeover({ actor, targetUserId, currentOwnerId, currentOwnerRole } = {}) {
  if (!actor || actor.role !== MANAGER_ROLE) return false;
  const target = toId(targetUserId);
  const owner = toId(currentOwnerId);
  if (!target || target !== toId(actor.id)) return false;
  // 无原归属（公共池分配）不属于「从销售名下移交」，走普通分配/移交
  if (!owner || owner === target) return false;
  // 提供了原归属角色时，仅店员（销售）/店长触发；未知角色保守按强管控处理
  if (currentOwnerRole && ![CLERK_ROLE, MANAGER_ROLE].includes(currentOwnerRole)) return false;
  return true;
}

/** 移交目标人必须是同门店有效销售角色（店长/店员）。 */
function isLegalTransferTarget(targetUser, storeId) {
  if (!targetUser || targetUser.status && targetUser.status !== 'active') return false;
  if (![MANAGER_ROLE, CLERK_ROLE].includes(targetUser.role)) return false;
  if (storeId && Number(targetUser.store_id) !== Number(storeId)) return false;
  return true;
}

// ---------------------------------------------------------------------------
// 2. 项目工单创建时的商机绑定权限
// ---------------------------------------------------------------------------

/**
 * 仅商机当前归属人(owner)、所属门店店长可在创建项目工单时绑定该商机；admin 兜底。
 * @returns {{allowed:boolean, code?:string}}
 */
function canBindProspectOnProjectCreate(user, prospect) {
  if (!user || !prospect) return { allowed: false, code: 'prospect_required' };
  if (user.role === 'admin') return { allowed: true };
  if (![MANAGER_ROLE, CLERK_ROLE].includes(user.role)) {
    return { allowed: false, code: 'prospect_bind_forbidden' };
  }
  if (toId(user.store_id) && Number(prospect.store_id) !== Number(user.store_id)) {
    return { allowed: false, code: 'store_forbidden' };
  }
  if (user.role === MANAGER_ROLE) return { allowed: true };
  // 店员必须是商机当前归属人
  if (toId(prospect.owner_user_id) !== toId(user.id)) {
    return { allowed: false, code: 'prospect_bind_forbidden' };
  }
  return { allowed: true };
}

// ---------------------------------------------------------------------------
// 3. 零售订单关联规则
// ---------------------------------------------------------------------------

/** 零售订单一律不得关联商机；调用方在收到 prospect_id 时直接拒绝。 */
function retailProspectViolation(prospectId) {
  if (prospectId === undefined || prospectId === null || prospectId === '') return null;
  return { code: 'retail_order_prospect_forbidden' };
}

/**
 * 单个商机仅可关联一个有效（未作废）项目订单的判定（纯谓词，DB 查询由调用方完成）。
 * @param {Array<{id:number|string,status:string}>} activeOrders 该商机已绑定的有效订单
 * @param {number|string} [excludeOrderId] 当前订单（更新场景排除自身）
 */
function findProspectOrderConflict(activeOrders, excludeOrderId = null) {
  const exclude = toId(excludeOrderId);
  for (const order of Array.isArray(activeOrders) ? activeOrders : []) {
    if (order.status === 'cancelled') continue;
    if (exclude && toId(order.id) === exclude) continue;
    return order;
  }
  return null;
}

// ---------------------------------------------------------------------------
// 4. 提成触发与资格
// ---------------------------------------------------------------------------

/**
 * 全款闸口：订单状态必须为 confirmed（系统口径即「成交」），
 * 且累计已确认收款 >= 订单应收（允许 0.01 容差）。
 */
function isOrderFullyPaid({ status, totalAmount, paidAmount } = {}) {
  const total = round2(totalAmount);
  const paid = round2(paidAmount);
  if (String(status || '') !== 'confirmed') {
    return { complete: false, reason: 'order_not_confirmed', total, paidAmount: paid };
  }
  if (total <= 0) return { complete: true, reason: null, total, paidAmount: paid };
  const complete = paid + 0.01 >= total;
  return { complete, reason: complete ? null : 'payment_incomplete', total, paidAmount: paid };
}

/**
 * 提成主体资格判定（纯函数）。
 *
 * @param {object} input
 * @param {'retail'|'project'} input.kind            订单来源类型（有项目工单=project，否则 retail）
 * @param {object} input.order                        sales_orders 行
 * @param {object|null} input.project                 关联 projects 行
 * @param {object|null} input.prospect                关联 prospects 行
 * @param {object|null} input.lead                    关联 leads 行
 * @param {Map<number,object>|object} [input.users]   id -> {id,name,role}
 * @param {number} input.paidAmount                   触发时实际回款合计（提成唯一基数）
 * @returns {object} 判定结果（可直接写入 commission_records.qualification_json）
 */
function resolveCommissionParties(input = {}) {
  const kind = input.kind === 'project' ? 'project' : 'retail';
  const order = input.order || {};
  const project = input.project || null;
  const prospect = input.prospect || null;
  const lead = input.lead || null;
  const paidAmount = round2(input.paidAmount !== undefined ? input.paidAmount : order.total_amount);
  const users = input.users instanceof Map ? input.users : new Map(Object.entries(input.users || {}));
  const userOf = (id) => users.get(toId(id)) || null;

  const base = {
    kind,
    basis: paidAmount,
    trigger: input.trigger || null,
    flags: {},
    owner: null,
    lead: null,
    personal: true,
    skip_reason: null,
  };

  // 规则三：零售订单业绩只计门店团队，完全不参与个人提成
  if (kind === 'retail' || !project) {
    return { ...base, personal: false, skip_reason: 'retail_team_performance_only' };
  }

  // 特殊场景：项目工单未绑定任何商机 → 不产生线索转商机提成，
  // 创建该工单的个人按当月提成规则获取全部个人提成
  if (!prospect || !toId(prospect.id)) {
    const creatorId = toId(project.created_by);
    const creator = userOf(creatorId);
    return {
      ...base,
      owner: creatorId ? { id: creatorId, name: creator?.name || project.created_by_name || null } : null,
      lead: null,
      mode: 'unbound_project_creator_full',
      flags: { unbound_project: true },
    };
  }

  // 常规场景：商机归属人（prospect.owner_user_id）拿商机跟进提成；
  // 线索侧提成唯一归「线索归属人」（leads.owner_user_id）——即被赋予 Owner 且其线索已转化为商机的销售。
  // 线索必须已转化：本分支 prospect 存在且 lead_id 非空（prospects.uk_prospects_lead 保证 1:1）。
  // converter_user_id（实际点转化的操作人）仅用于审计与下方店长全程独立判定：
  //   管理员/店长代转化不改变提成归属，也不作为线索提成主体；
  //   线索创建人 created_by 与历史 provider_user_id（原「提供人」）同样不参与提成。
  const ownerId = toId(prospect.owner_user_id);
  const converterId = toId(prospect.converter_user_id);
  const leadOwnerId = toId(lead && lead.owner_user_id);
  const leadSubjectId = leadOwnerId;
  const ownerUser = userOf(ownerId);

  const flags = {
    prospect_bound: true,
    converted: Boolean(prospect.lead_id),
    converter_recorded: Boolean(converterId),
    lead_owner_present: Boolean(leadOwnerId),
    lead_owner_same_person: Boolean(leadSubjectId && ownerId && leadSubjectId === ownerId),
    manager_self_full_flow: false,
  };

  let ownerParty = ownerId ? { id: ownerId, name: prospect.owner_user_name || ownerUser?.name || null } : null;
  let leadParty = leadSubjectId
    ? { id: leadSubjectId, name: lead?.owner_user_name || null }
    : null;

  // 规则二：店长全程独立完成「线索转商机」+「商机转订单」→ 无个人提成，仅团队当月到账提成。
  // 判定：存在同一位店长 M 同时是转化操作人与订单/项目销售操作人，
  // 且商机未归属给某个销售店员（owner 为空，或 owner 就是 M 本人）。
  const orderCreatorId = toId(order.created_by);
  const orderSalesUserId = toId(project.sales_user_id);
  const orderActorId = orderCreatorId || orderSalesUserId;
  const selfManager = [converterId, orderCreatorId, orderSalesUserId]
    .map((id) => (id ? userOf(id) : null))
    .find((u) => u && u.role === MANAGER_ROLE
      && u.id === converterId
      && u.id === orderActorId
      && (!ownerId || ownerId === u.id)) || null;
  if (selfManager) {
    flags.manager_self_full_flow = true;
    return {
      ...base,
      owner: ownerParty,
      lead: leadParty,
      personal: true,
      suppress_personal: true,
      skip_reason: 'manager_self_full_flow_team_receipt_only',
      mode: 'manager_self_full_flow_suppressed',
      flags,
    };
  }

  // 线索主体与跟进主体为同一人时不重复发放线索部分（其通过 owner 份额取得）
  if (flags.lead_owner_same_person) leadParty = null;

  return {
    ...base,
    owner: ownerParty,
    lead: leadParty,
    mode: 'prospect_split',
    flags,
  };
}

module.exports = {
  MANAGER_ROLE,
  CLERK_ROLE,
  round2,
  toId,
  isManagerSelfTakeover,
  isLegalTransferTarget,
  canBindProspectOnProjectCreate,
  retailProspectViolation,
  findProspectOrderConflict,
  isOrderFullyPaid,
  resolveCommissionParties,
};
