'use strict';

/**
 * 项目结清规则（纯函数，无 DB 依赖，可直接 node --test）。
 *
 * 2026-12 P3：财务「确认收款」不得在未完成施工验收时自动结清项目。
 * 正规结清入口 settleProject 的口径为：
 *   - acceptances 存在 result='passed' 的竣工验收记录；
 *   - 项目主状态进入 accepted（已验收待并网）/ grid_connected（已并网）/ settled（已结清）。
 * 收款自动核销链路复用同一口径，避免两条入口规则漂移。
 */

// 验收通过后允许结清（含已结清幂等）的项目状态
const SETTLEMENT_READY_STATUSES = ['accepted', 'grid_connected', 'settled'];

/**
 * 全款收讫时是否允许自动结清（生成质保/回访并置 settled）。
 * @param {object} input
 * @param {string} input.projectStatus          projects.status 当前状态
 * @param {boolean} input.acceptancePassed      是否存在 result=passed 的验收单
 * @returns {{allowed:boolean, reason:(string|null)}}
 */
function canAutoSettleAfterReceipt({ projectStatus, acceptancePassed } = {}) {
  if (projectStatus === 'settled') return { allowed: false, reason: 'already_settled' };
  if (!acceptancePassed) return { allowed: false, reason: 'acceptance_required_for_settlement' };
  if (!SETTLEMENT_READY_STATUSES.includes(projectStatus)) {
    return { allowed: false, reason: 'acceptance_required_for_settlement' };
  }
  return { allowed: true, reason: null };
}

/**
 * 列表异常标记：已结清但缺少 passed 竣工验收记录（如历史脏数据 PJ202612-0019）。
 * @param {object} input
 * @param {string} input.projectStatus
 * @param {boolean} input.acceptancePassed
 */
function isSettlementAnomaly({ projectStatus, acceptancePassed } = {}) {
  return projectStatus === 'settled' && !acceptancePassed;
}

module.exports = {
  SETTLEMENT_READY_STATUSES,
  canAutoSettleAfterReceipt,
  isSettlementAnomaly,
};
