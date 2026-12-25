'use strict';

/**
 * 售后工单默认负责人指派规则（纯函数，可单测）。
 *
 * 2026-12 D3：旧逻辑固定取本门店 user id 最小的在职店长（findStoreManager ORDER BY id），
 * 导致测试/演练单据持续进入最早创建的真实店长（uid14 Zhang Mincan）队列。
 * 新规则按优先级：
 *   1. 建单显式指定且校验通过的门店负责人（explicitOwner，须为本门店 active 店长）；
 *   2. 创建人本人即本门店店长 → 默认归创建人（店长自建/自测单不再派给最早店长）；
 *   3. 兜底：本门店最早创建的在职店长（兼容店员/系统建单的历史口径）；
 *   4. 都没有 → null（通知层 admin 兜底）。
 */
function resolveDefaultTicketOwner({ explicitOwner = null, creator = null, earliestManager = null } = {}) {
  if (explicitOwner && explicitOwner.id) {
    return { id: Number(explicitOwner.id), name: explicitOwner.name || null, source: 'explicit' };
  }
  if (creator && creator.role === 'store_manager' && creator.id && creator.storeMatch) {
    return { id: Number(creator.id), name: creator.name || null, source: 'creator_manager' };
  }
  if (earliestManager && earliestManager.id) {
    return { id: Number(earliestManager.id), name: earliestManager.name || null, source: 'earliest_manager_fallback' };
  }
  return null;
}

module.exports = { resolveDefaultTicketOwner };
