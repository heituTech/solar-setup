'use strict';

/**
 * 销售绩效改进闭环（spec sales-target-performance Tasks 4-5）：
 *   - 个人/门店连续未达标案例查询、事件时间线；
 *   - 按月幂等评估（豁免月中立、达标关闭、未达标按连续月数推进阶段）；
 *   - 复盘/辅导/帮扶无效/关闭事件；
 *   - recovery_ready 案例的可回收对象查询与批量回收（lead/prospect/order）；
 *   - 店长本人接收时转为 pending_admin 自移交审批（复用 ownership_transfer_requests）。
 *
 * 数据访问全部走调用方传入的 db / 事务连接；通知失败不影响主事务。
 */

const { withTransaction } = require('../common/db');
const { record } = require('../common/audit');
const {
  badRequest, forbidden, notFound, conflict, pageParams, paged, str,
} = require('../common/http');
const rules = require('./target-rules');
const targetsService = require('./service');
const transferService = require('../project/transfer-service');
const notificationService = require('../notification/service');

const REVIEW_EVENT_TYPES = ['review', 'coaching', 'note'];
const CASE_EVENT_TYPES = [...REVIEW_EVENT_TYPES, 'assistance_failed', 'close'];

// 线索已脱离「可回收」池的状态（converted/lost 为历史英文值，兼容存量）
const EXCLUDED_LEAD_STATUSES = new Set([
  'converted', 'qualified', 'lost', 'lost_lead', 'disqualified',
]);
const EXCLUDED_PROSPECT_STATUSES = new Set(['won', 'lost']);

function currentMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function parseMetadata(value) {
  if (!value) return null;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return null; }
}

function serializeCase(row) {
  if (!row) return null;
  const consecutiveMissCount = Number(row.consecutive_miss_count) || 0;
  let performanceReward = row.performance_reward ?? null;
  if (!performanceReward) {
    if (row.reward_eligible === 1) {
      performanceReward = { eligible: true, status: 'achieved', reason: '最近一次评估达标' };
    } else if (row.reward_eligible === 0) {
      performanceReward = {
        eligible: false,
        status: 'missed',
        reason: `连续 ${consecutiveMissCount} 个月未达标，暂不具备绩效奖励资格`,
      };
    } else if (row.status === 'active') {
      performanceReward = { eligible: null, status: 'pending', reason: '等待月度评估或豁免配置' };
    }
  }
  return {
    ...row,
    month: row.last_evaluated_month || row.target_month || row.start_month || null,
    consecutive_miss_count: consecutiveMissCount,
    consecutive_missed_months: consecutiveMissCount,
    user_name: row.user_name || row.responsible_name || null,
    performance_reward: performanceReward,
  };
}

function serializeEvent(row) {
  if (!row) return null;
  return { ...row, metadata: parseMetadata(row.metadata_json), metadata_json: undefined };
}

/** 案例可见性：admin 全量；店长限本店；店员仅本人 personal 案例。 */
function assertCaseAccess(row, user) {
  if (!row) notFound('performance_case_not_found');
  if (user.role === 'admin') return;
  if (Number(row.store_id) !== Number(user.store_id || 0)) forbidden('store_forbidden');
  if (user.role === 'store_clerk'
    && (row.scope !== 'personal' || Number(row.user_id) !== Number(user.id))) {
    forbidden('performance_case_forbidden');
  }
}

/** 写事件（必须在事务连接上）。 */
async function insertCaseEvent(conn, event) {
  const [result] = await conn.query(
    `INSERT INTO sales_performance_case_events
       (case_id, store_id, user_id, event_month, event_type, stage_from, stage_to,
        content, metadata_json, created_by, created_by_name)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    [
      event.case_id, event.store_id, event.user_id ?? null, event.event_month ?? null,
      event.event_type, event.stage_from ?? null, event.stage_to ?? null,
      event.content ?? null,
      event.metadata ? JSON.stringify(event.metadata) : null,
      event.actor?.id ?? null, event.actor?.name ?? null,
    ]
  );
  return result.insertId;
}

async function safeNotify(app, payload) {
  if (!app || !payload) return;
  try {
    await notificationService.dispatch(app, payload);
  } catch (error) {
    if (app.logger) app.logger.warn('performance notify failed: %s', error.message);
  }
}

// ---------------------------------------------------------------------------
// 查询：案例列表 / 事件时间线
// ---------------------------------------------------------------------------

async function listCases(db, query = {}, user) {
  const { page, pageSize, offset } = pageParams(query);
  const where = [];
  const params = [];

  if (user.role === 'admin') {
    if (query.store_id) { where.push('c.store_id = ?'); params.push(Number(query.store_id)); }
  } else if (user.role === 'store_manager') {
    where.push('c.store_id = ?');
    params.push(Number(user.store_id || 0));
  } else {
    // store_clerk：强制本人 personal
    where.push('c.scope = ?');
    params.push('personal');
    where.push('c.user_id = ?');
    params.push(Number(user.id));
  }

  if (query.scope) { where.push('c.scope = ?'); params.push(String(query.scope)); }
  if (query.status) { where.push('c.status = ?'); params.push(String(query.status)); }

  // month 缺省当前月：返回该月仍在生命周期内的案例（未关闭 或 末次评估不早于该月）
  const month = query.month || query.year_month || currentMonth();
  if (month) {
    if (!rules.isValidMonth(month)) badRequest('invalid_month');
    where.push('c.start_month <= ?');
    params.push(month);
    where.push(`(c.status = 'active' OR COALESCE(c.last_evaluated_month, c.target_month) >= ?)`);
    params.push(month);
  }

  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total FROM sales_performance_cases c ${clause}`, params
  );
  const [rows] = await db.query(
    `SELECT c.*, s.name AS store_name, u.name AS user_name, u.status AS user_status
     FROM sales_performance_cases c
     LEFT JOIN stores s ON s.id = c.store_id
     LEFT JOIN users u ON u.id = c.user_id
     ${clause}
     ORDER BY (c.status = 'active') DESC,
              FIELD(c.stage, 'recovery_ready','assistance','review','warning','closed'),
              c.last_event_at DESC, c.id DESC
     LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(rows.map(serializeCase), total, page, pageSize);
}

async function getCaseById(db, id) {
  const caseId = Number(id);
  if (!caseId) notFound('performance_case_not_found');
  const [rows] = await db.query(
    `SELECT c.*, s.name AS store_name
     FROM sales_performance_cases c
     LEFT JOIN stores s ON s.id = c.store_id
     WHERE c.id = ? LIMIT 1`,
    [caseId]
  );
  return rows[0] || null;
}

async function listEvents(db, caseId, user) {
  const caseRow = await getCaseById(db, caseId);
  assertCaseAccess(caseRow, user);
  const [rows] = await db.query(
    `SELECT e.* FROM sales_performance_case_events e
     WHERE e.case_id = ? ORDER BY e.id ASC`,
    [Number(caseId)]
  );
  return { case: serializeCase(caseRow), events: rows.map(serializeEvent) };
}

// ---------------------------------------------------------------------------
// 月度评估（幂等）
// ---------------------------------------------------------------------------

/**
 * 单个考核主体（personal 店员 / store 店长门店）的评估写入，独立事务。
 * 返回 { action, case_id?, notify? }。
 */
async function evaluateSubject(db, input, actor, app) {
  const {
    scope, storeId, userId, responsibleName, month,
    actual, target, mode, exemptFromReward, exempt,
  } = input;

  const outcome = await withTransaction(db, async (conn) => {
    const [caseRows] = await conn.query(
      `SELECT * FROM sales_performance_cases
       WHERE scope = ? AND store_id = ? AND user_id = ? AND status = 'active'
       ORDER BY id DESC LIMIT 1`,
      [scope, storeId, userId]
    );
    const existing = caseRows[0] || null;

    // 幂等：同一案例同月已评估，直接返回，不重复写事件/通知/递增
    if (existing && existing.last_evaluated_month === month) {
      return {
        action: 'skipped_same_month', case_id: existing.id,
        stage: existing.stage, consecutive_miss_count: existing.consecutive_miss_count,
      };
    }

    // 幂等：若同月已达标关单，即使当前没有 active 案例，也不得重跑并新建重复案例。
    if (!existing) {
      const [closedRows] = await conn.query(
        `SELECT * FROM sales_performance_cases
         WHERE scope = ? AND store_id = ? AND user_id = ?
           AND status = 'closed' AND last_evaluated_month = ?
         ORDER BY id DESC LIMIT 1`,
        [scope, storeId, userId, month]
      );
      const closedSameMonth = closedRows[0] || null;
      if (closedSameMonth) {
        return {
          action: 'skipped_closed_same_month',
          case_id: closedSameMonth.id,
          stage: closedSameMonth.stage,
          consecutive_miss_count: closedSameMonth.consecutive_miss_count,
        };
      }
    }

    // 豁免月中立：不增 count、不清零、不生成 warning，仅更新评估月并留痕
    if (exempt) {
      if (existing) {
        await conn.query(
          `UPDATE sales_performance_cases
           SET last_evaluated_month = ?, last_event_at = NOW()
           WHERE id = ?`,
          [month, existing.id]
        );
        await insertCaseEvent(conn, {
          case_id: existing.id, store_id: storeId, user_id: userId, event_month: month,
          event_type: 'exempt_neutral', stage_from: existing.stage, stage_to: existing.stage,
          content: `${month} 为豁免/免考核月，连续未达标计数保持 ${existing.consecutive_miss_count}，不生成预警`,
          metadata: { actual, target, mode, exempt: true }, actor,
        });
      }
      return { action: 'exempt_neutral', case_id: existing?.id || null };
    }

    const eligibility = rules.performanceEligibility({
      actual, target, mode, exemptFromReward, exempt: false,
    });

    // 达标：关闭 active 案例
    if (eligibility.eligible) {
      if (!existing) return { action: 'achieved_no_case' };
      await conn.query(
        `UPDATE sales_performance_cases
         SET status = 'closed', stage = 'closed', reward_eligible = 1,
             last_evaluated_month = ?, last_event_at = NOW(),
             closed_by = ?, closed_by_name = ?, closed_at = NOW(),
             close_reason = 'target_achieved'
         WHERE id = ?`,
        [month, actor?.id || null, actor?.name || null, existing.id]
      );
      await insertCaseEvent(conn, {
        case_id: existing.id, store_id: storeId, user_id: userId, event_month: month,
        event_type: 'auto_close', stage_from: existing.stage, stage_to: 'closed',
        content: `${month} 成交金额 ${eligibility.actual} 达到目标 ${eligibility.target}，案例自动关闭`,
        metadata: { eligibility }, actor,
      });
      await record(conn, {
        module: 'performance', entity: 'sales_performance_case', entityId: existing.id,
        action: 'auto_close', actor, before: existing,
        after: { status: 'closed', stage: 'closed', reward_eligible: 1 },
      });
      return {
        action: 'closed', case_id: existing.id,
        notify: {
          userIds: [userId].filter(Boolean),
          roles: scope === 'personal' ? ['store_manager'] : [],
          storeId, type: 'performance_case_closed', bizType: 'performance_case', bizId: existing.id,
          title: '绩效改进案例已关闭',
          content: `${responsibleName || ''} ${month} 达标（${eligibility.actual}/${eligibility.target}），绩效案例关闭。`,
        },
      };
    }

    // 未达标：连续计数（断月重置 / 同月幂等）
    const count = rules.nextMissCount(
      Number(existing?.consecutive_miss_count) || 0,
      existing?.last_evaluated_month || null,
      month
    );
    // 已进入可回收阶段后，月度评估不得把阶段回退
    const stage = existing?.stage === rules.STAGES.RECOVERY_READY
      ? rules.STAGES.RECOVERY_READY
      : rules.stageForStreak(count);
    const stageFrom = existing?.stage || null;
    const stageChanged = stageFrom !== stage;
    let caseId = existing?.id || null;

    if (!existing) {
      const [inserted] = await conn.query(
        `INSERT INTO sales_performance_cases
           (scope, store_id, user_id, responsible_name, target_month, start_month,
            last_evaluated_month, consecutive_miss_count, stage, status, reward_eligible,
            last_event_at)
         VALUES (?,?,?,?,?,?,?,?,?,'active',0,NOW())`,
        [scope, storeId, userId, responsibleName || null, month, month, month, count, stage]
      );
      caseId = inserted.insertId;
    } else {
      await conn.query(
        `UPDATE sales_performance_cases
         SET consecutive_miss_count = ?, stage = ?, reward_eligible = 0,
             last_evaluated_month = ?, last_event_at = NOW()
         WHERE id = ?`,
        [count, stage, month, existing.id]
      );
    }

    await insertCaseEvent(conn, {
      case_id: caseId, store_id: storeId, user_id: userId, event_month: month,
      event_type: 'monthly_evaluation', stage_from: stageFrom, stage_to: stage,
      content: `${month} 未达标：成交 ${eligibility.actual} / 目标 ${eligibility.target}；连续 ${count} 月，阶段 ${stage}`,
      metadata: {
        month, actual: eligibility.actual, target: eligibility.target,
        consecutive_miss_count: count, stage_changed: stageChanged, eligibility,
      },
      actor,
    });
    await record(conn, {
      module: 'performance', entity: 'sales_performance_case', entityId: caseId,
      action: existing ? 'evaluate_miss' : 'create_miss', actor,
      before: existing,
      after: {
        id: caseId, scope, store_id: storeId, user_id: userId,
        consecutive_miss_count: count, stage, last_evaluated_month: month,
      },
    });

    // 新案例或阶段变化时通知当事人/店长
    const shouldNotify = !existing || stageChanged;
    return {
      action: existing ? 'advanced' : 'created',
      case_id: caseId, stage, consecutive_miss_count: count, stage_changed: stageChanged,
      notify: shouldNotify ? {
        userIds: [userId].filter(Boolean),
        roles: scope === 'personal' ? ['store_manager'] : ['admin'],
        storeId, type: 'performance_case_update', bizType: 'performance_case', bizId: caseId,
        title: stage === 'warning' ? '销售绩效预警' : '绩效改进阶段更新',
        content: `${responsibleName || ''} ${month} 未达标（${eligibility.actual}/${eligibility.target}），连续 ${count} 月，当前阶段：${stage}。`,
      } : null,
    };
  });

  if (outcome.notify) await safeNotify(app, outcome.notify);
  return outcome;
}

/** 评估单个门店的全部 active 店员 personal 案例与 active 店长 store 案例。 */
async function evaluateStore(db, storeId, month, actor, app) {
  const [[store]] = await db.query('SELECT id, name FROM stores WHERE id = ? LIMIT 1', [storeId]);
  if (!store) notFound('store_not_found');
  const results = [];

  const [clerks] = await db.query(
    "SELECT id, name FROM users WHERE store_id = ? AND role = 'store_clerk' AND status = 'active' ORDER BY id",
    [storeId]
  );
  for (const clerk of clerks) {
    const effective = await targetsService.effectiveStaffTarget(db, storeId, month, clerk.id);
    const actual = await targetsService.personalDealAmount(db, storeId, month, clerk.id);
    const exempt = rules.isExemptMonth(effective, month);
    const outcome = await evaluateSubject(db, {
      scope: 'personal', storeId, userId: clerk.id, responsibleName: clerk.name, month,
      actual,
      target: effective.sales_amount_target,
      mode: effective.assessment_mode,
      exemptFromReward: effective.exempt_from_reward,
      exempt,
    }, actor, app);
    results.push({ scope: 'personal', user_id: clerk.id, user_name: clerk.name, ...outcome });
  }

  const [managers] = await db.query(
    "SELECT id, name FROM users WHERE store_id = ? AND role = 'store_manager' AND status = 'active' ORDER BY id",
    [storeId]
  );
  const [storeTargetRows] = await db.query(
    'SELECT * FROM store_monthly_targets WHERE store_id = ? AND target_month = ? LIMIT 1',
    [storeId, month]
  );
  const storeTarget = storeTargetRows[0] || null;
  const amountTarget = await targetsService.resolveStoreAmountTarget(db, storeId, month, storeTarget);
  const storeMode = storeTarget?.equivalent_mode || 'capacity';
  const storeActual = await targetsService.storeDealAmount(db, storeId, month, storeMode);
  for (const manager of managers) {
    const outcome = await evaluateSubject(db, {
      scope: 'store', storeId, userId: manager.id, responsibleName: manager.name, month,
      actual: storeActual,
      target: amountTarget.effective_deal_amount,
      mode: 'standard', exemptFromReward: 1, exempt: false,
    }, actor, app);
    results.push({ scope: 'store', user_id: manager.id, user_name: manager.name, ...outcome });
  }

  return {
    store_id: storeId, store_name: store.name, month,
    amount_target_mode: amountTarget.amount_target_mode,
    store_target: amountTarget.effective_deal_amount,
    store_actual: storeActual,
    subjects: results,
  };
}

/**
 * 手动/定时评估。
 * admin：可指定 store_id，缺省评估全部门店；store_manager：强制本店。
 * month 缺省上一自然月。
 */
async function evaluateCases(db, payload = {}, user, app = null) {
  const month = payload.month || payload.target_month || rules.previousMonth(currentMonth());
  if (!rules.isValidMonth(month)) badRequest('invalid_month');

  let stores;
  if (user.role === 'store_manager') {
    stores = [{ id: Number(user.store_id || 0) }];
    if (!stores[0].id) forbidden('manager_without_store');
  } else if (payload.store_id) {
    stores = [{ id: Number(payload.store_id) }];
  } else {
    [stores] = await db.query('SELECT id, name FROM stores ORDER BY id ASC');
  }

  const actor = { id: user.id || null, name: user.name || (user.role === 'admin' ? '系统管理员' : '系统') };
  const storeResults = [];
  for (const store of stores) {
    // 单店失败不影响其他门店（定时任务全量跑时尤为重要）
    try {
      storeResults.push(await evaluateStore(db, Number(store.id), month, actor, app));
    } catch (error) {
      storeResults.push({ store_id: Number(store.id), error: error.message });
      if (app?.logger) app.logger.error('performance evaluate store %s failed: %s', store.id, error.message);
    }
  }
  return { month, evaluated_at: new Date().toISOString(), stores: storeResults };
}

// ---------------------------------------------------------------------------
// 事件：复盘 / 辅导 / 备注 / 帮扶无效 / 关闭
// ---------------------------------------------------------------------------

async function addCaseEvent(db, caseId, payload = {}, user, app = null) {
  const caseRow = await getCaseById(db, caseId);
  assertCaseAccess(caseRow, user);
  if (user.role === 'store_clerk') forbidden('performance_event_forbidden');

  const eventType = str(payload.event_type, { max: 40 });
  if (!CASE_EVENT_TYPES.includes(eventType)) badRequest('invalid_event_type');
  const content = str(payload.content, { max: 1000 }) || null;
  if (REVIEW_EVENT_TYPES.includes(eventType) && !content) badRequest('event_content_required');

  const result = await withTransaction(db, async (conn) => {
    const [lockedRows] = await conn.query(
      'SELECT * FROM sales_performance_cases WHERE id = ? FOR UPDATE',
      [Number(caseId)]
    );
    const locked = lockedRows[0];
    if (!locked) notFound('performance_case_not_found');
    if (locked.status === 'closed' && eventType !== 'close') conflict('performance_case_closed');

    let stageTo = locked.stage;
    let statusTo = locked.status;
    let closedFields = {};

    if (eventType === 'assistance_failed') {
      if (locked.stage !== rules.STAGES.ASSISTANCE) {
        conflict('assistance_stage_required');
      }
      if (Number(locked.consecutive_miss_count || 0) < 3) {
        badRequest('recovery_requires_three_consecutive_misses');
      }
      const [helpRows] = await conn.query(
        `SELECT id FROM sales_performance_case_events
         WHERE case_id = ? AND event_type IN ('coaching','note') LIMIT 1`,
        [Number(caseId)]
      );
      if (!helpRows.length) badRequest('assistance_record_required');
      stageTo = rules.STAGES.RECOVERY_READY;
      await conn.query(
        `UPDATE sales_performance_cases SET stage = ?, last_event_at = NOW() WHERE id = ?`,
        [stageTo, Number(caseId)]
      );
    } else if (eventType === 'close') {
      stageTo = rules.STAGES.CLOSED;
      statusTo = 'closed';
      closedFields = {
        closed_by: user.id || null, closed_by_name: user.name || null,
        closed_at: new Date(), close_reason: content || payload.close_reason || 'manual_close',
      };
      await conn.query(
        `UPDATE sales_performance_cases
         SET status = 'closed', stage = 'closed', last_event_at = NOW(),
             closed_by = ?, closed_by_name = ?, closed_at = NOW(), close_reason = ?
         WHERE id = ?`,
        [user.id || null, user.name || null, closedFields.close_reason, Number(caseId)]
      );
    } else {
      await conn.query(
        'UPDATE sales_performance_cases SET last_event_at = NOW() WHERE id = ?',
        [Number(caseId)]
      );
    }

    const eventId = await insertCaseEvent(conn, {
      case_id: Number(caseId), store_id: locked.store_id, user_id: locked.user_id,
      event_month: payload.event_month || payload.month || currentMonth(),
      event_type: eventType, stage_from: locked.stage, stage_to: stageTo,
      content, metadata: payload.metadata || null, actor: user,
    });
    await record(conn, {
      module: 'performance', entity: 'sales_performance_case_event', entityId: eventId,
      action: eventType, actor: user, before: { stage: locked.stage, status: locked.status },
      after: { stage: stageTo, status: statusTo, content },
    });
    return { event_id: eventId, stage: stageTo, status: statusTo, userId: locked.user_id, storeId: locked.store_id };
  });

  if (eventType === 'assistance_failed') {
    await safeNotify(app, {
      userIds: [result.userId].filter(Boolean), roles: ['admin'], storeId: result.storeId,
      type: 'performance_recovery_ready', bizType: 'performance_case', bizId: Number(caseId),
      title: '绩效案例进入可回收阶段',
      content: `案例 #${caseId} 已记录帮扶无效，可对名下线索/商机/订单执行回收再分配。`,
    });
  }
  if (eventType === 'close') {
    await safeNotify(app, {
      userIds: [result.userId].filter(Boolean), storeId: result.storeId,
      type: 'performance_case_closed', bizType: 'performance_case', bizId: Number(caseId),
      title: '绩效改进案例已关闭', content: content || '管理员/店长手动关闭了绩效案例。',
    });
  }

  const fresh = await getCaseById(db, caseId);
  return { case: serializeCase(fresh), event_id: result.event_id };
}

// ---------------------------------------------------------------------------
// 可回收对象 & 回收执行
// ---------------------------------------------------------------------------

async function assertRecoveryCase(db, caseId, user) {
  const caseRow = await getCaseById(db, caseId);
  assertCaseAccess(caseRow, user);
  if (user.role === 'store_clerk') forbidden('performance_recover_forbidden');
  if (caseRow.scope !== 'personal') badRequest('recovery_requires_personal_case');
  if (caseRow.status !== 'active') conflict('performance_case_closed');
  if (Number(caseRow.consecutive_miss_count || 0) < 3) {
    conflict('recovery_requires_three_consecutive_misses');
  }
  if (caseRow.stage !== rules.STAGES.RECOVERY_READY) conflict('recovery_not_ready');
  const [events] = await db.query(
    `SELECT id FROM sales_performance_case_events
     WHERE case_id = ? AND event_type = 'assistance_failed' LIMIT 1`,
    [Number(caseId)]
  );
  if (!events.length) badRequest('assistance_failed_required');
  return caseRow;
}

async function recoverableObjects(db, caseId, user) {
  const c = await assertRecoveryCase(db, caseId, user);

  const [leads] = await db.query(
    `SELECT id, lead_no AS object_no, contact_name AS object_name, status,
            CAST(NULL AS DECIMAL(14,2)) AS amount
     FROM leads
     WHERE store_id = ? AND owner_user_id = ?
       AND status NOT IN (${[...EXCLUDED_LEAD_STATUSES].map(() => '?').join(',')})
     ORDER BY id DESC`,
    [c.store_id, c.user_id, ...EXCLUDED_LEAD_STATUSES]
  );
  const [prospects] = await db.query(
    `SELECT id, prospect_no AS object_no, name AS object_name, status,
            expected_amount AS amount
     FROM prospects
     WHERE store_id = ? AND owner_user_id = ? AND status NOT IN ('won','lost')
     ORDER BY id DESC`,
    [c.store_id, c.user_id]
  );
  const [orders] = await db.query(
    `SELECT o.id, o.order_no AS object_no, o.status, o.total_amount AS amount,
            CASE WHEN EXISTS (SELECT 1 FROM commission_records cr WHERE cr.order_id = o.id)
                 THEN 1 ELSE 0 END AS has_commission
     FROM sales_orders o
     WHERE o.store_id = ? AND o.created_by = ? AND o.status <> 'cancelled'
     ORDER BY o.id DESC`,
    [c.store_id, c.user_id]
  );

  return {
    case: serializeCase(c),
    leads: leads.map((r) => ({ ...r, financial_locked: false, lock_reason: null, selectable: true })),
    prospects: prospects.map((r) => ({ ...r, financial_locked: false, lock_reason: null, selectable: true })),
    orders: orders.map((r) => ({
      ...r,
      has_commission: Number(r.has_commission) === 1,
      financial_locked: Number(r.has_commission) === 1,
      lock_reason: Number(r.has_commission) === 1 ? 'commission_record_exists' : null,
      selectable: Number(r.has_commission) !== 1,
    })),
  };
}

/** 事务内加载并校验单个待回收对象（归属/门店/状态/财务锁定）。 */
async function loadRecoverableObject(conn, objectType, objectId, c) {
  const id = Number(objectId);
  if (!id) badRequest('invalid_object_id');
  let row;
  if (objectType === 'lead') {
    const [rows] = await conn.query('SELECT * FROM leads WHERE id = ? FOR UPDATE', [id]);
    row = rows[0];
    if (!row) notFound('lead_not_found');
    if (Number(row.store_id) !== Number(c.store_id)) forbidden('object_store_mismatch');
    if (Number(row.owner_user_id) !== Number(c.user_id)) conflict('object_owner_mismatch');
    if (EXCLUDED_LEAD_STATUSES.has(row.status)) conflict('object_not_recoverable');
  } else if (objectType === 'prospect') {
    const [rows] = await conn.query('SELECT * FROM prospects WHERE id = ? FOR UPDATE', [id]);
    row = rows[0];
    if (!row) notFound('prospect_not_found');
    if (Number(row.store_id) !== Number(c.store_id)) forbidden('object_store_mismatch');
    if (Number(row.owner_user_id) !== Number(c.user_id)) conflict('object_owner_mismatch');
    if (EXCLUDED_PROSPECT_STATUSES.has(row.status)) conflict('object_not_recoverable');
  } else {
    const [rows] = await conn.query('SELECT * FROM sales_orders WHERE id = ? FOR UPDATE', [id]);
    row = rows[0];
    if (!row) notFound('order_not_found');
    if (Number(row.store_id) !== Number(c.store_id)) forbidden('object_store_mismatch');
    if (Number(row.created_by) !== Number(c.user_id)) conflict('object_owner_mismatch');
    if (row.status === 'cancelled') conflict('object_not_recoverable');
    const [comm] = await conn.query(
      'SELECT id FROM commission_records WHERE order_id = ? LIMIT 1', [id]
    );
    if (comm.length) conflict('order_financial_locked');
  }
  return row;
}

function normalizeObjectIds(value) {
  const list = Array.isArray(value) ? value : String(value || '').split(',');
  const ids = [...new Set(list.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0))];
  if (!ids.length) badRequest('object_ids_required');
  if (ids.length > 100) badRequest('object_ids_too_many');
  return ids;
}

async function recoverCaseObjects(db, caseId, payload = {}, user, app = null) {
  const c0 = await assertRecoveryCase(db, caseId, user);
  const objectType = str(payload.object_type, { max: 20 });
  if (!['lead', 'prospect', 'order'].includes(objectType)) badRequest('invalid_object_type');
  const objectIds = normalizeObjectIds(payload.object_ids);
  const toUserId = Number(payload.to_user_id || 0);
  if (!toUserId) badRequest('target_user_required');
  const reason = str(payload.reason, { max: 500 }) || '绩效改进：帮扶无效后回收再分配';

  const [targetRows] = await db.query(
    "SELECT id, name, role, store_id, status FROM users WHERE id = ? LIMIT 1",
    [toUserId]
  );
  const target = targetRows[0];
  if (!target || target.status !== 'active') badRequest('target_user_invalid');
  if (Number(target.store_id) !== Number(c0.store_id)) forbidden('target_store_mismatch');

  // 店长收回本人名下：不直接执行，创建 pending_admin 自移交申请（审批中心管理员决定）
  const selfTakeover = user.role === 'store_manager' && toUserId === Number(user.id);
  if (!selfTakeover && target.role !== 'store_clerk') badRequest('invalid_recovery_target');

  const result = await withTransaction(db, async (conn) => {
    const [caseRows] = await conn.query(
      'SELECT * FROM sales_performance_cases WHERE id = ? FOR UPDATE', [Number(caseId)]
    );
    const lockedCase = caseRows[0];
    if (!lockedCase || lockedCase.status !== 'active'
      || lockedCase.stage !== rules.STAGES.RECOVERY_READY) {
      conflict('recovery_not_ready');
    }

    if (selfTakeover) {
      const requestIds = [];
      const items = [];
      for (const objectId of objectIds) {
        const obj = await loadRecoverableObject(conn, objectType, objectId, lockedCase);
        const [dup] = await conn.query(
          `SELECT id FROM ownership_transfer_requests
           WHERE object_type = ? AND object_id = ? AND status = 'pending_admin' LIMIT 1`,
          [objectType, objectId]
        );
        if (dup.length) conflict('transfer_pending_exists');
        const objectNo = objectType === 'lead' ? obj.lead_no
          : objectType === 'prospect' ? obj.prospect_no : obj.order_no;
        const [inserted] = await conn.query(
          `INSERT INTO ownership_transfer_requests
             (object_type, object_id, object_no, store_id,
              from_user_id, from_user_name, to_user_id, to_user_name,
              requested_by, requested_by_name, reason, status)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,'pending_admin')`,
          [objectType, objectId, objectNo, lockedCase.store_id,
            lockedCase.user_id, lockedCase.responsible_name,
            target.id, target.name, user.id || null, user.name || null, reason]
        );
        requestIds.push(inserted.insertId);
        items.push({ object_id: objectId, request_id: inserted.insertId });
      }
      await insertCaseEvent(conn, {
        case_id: lockedCase.id, store_id: lockedCase.store_id, user_id: lockedCase.user_id,
        event_month: currentMonth(), event_type: 'recover',
        stage_from: 'recovery_ready', stage_to: 'recovery_ready',
        content: `发起 ${objectType} 回收 ${objectIds.length} 项至店长本人，等待管理员审批`,
        metadata: {
          mode: 'self_takeover_pending', object_type: objectType, object_ids: objectIds,
          request_ids: requestIds, to_user_id: target.id, reason,
        },
        actor: user,
      });
      await record(conn, {
        module: 'performance', entity: 'sales_performance_case', entityId: lockedCase.id,
        action: 'recover_request_self_takeover', actor: user,
        after: { object_type: objectType, object_ids: objectIds, request_ids: requestIds },
      });
      return { approval_required: true, request_ids: requestIds, items, count: objectIds.length };
    }

    // 直接批量回收：同一事务，任一失败整体回滚；复用 transfer-service 的归属变更（含审计/lead_transfers/项目联动）
    const recovered = [];
    for (const objectId of objectIds) {
      const obj = await loadRecoverableObject(conn, objectType, objectId, lockedCase);
      await transferService.applyOwnershipChange(
        conn, objectType, obj, { id: target.id, name: target.name },
        reason, user, null
      );
      recovered.push({ object_id: objectId, transferred_to: target.id });
    }
    await insertCaseEvent(conn, {
      case_id: lockedCase.id, store_id: lockedCase.store_id, user_id: lockedCase.user_id,
      event_month: currentMonth(), event_type: 'recover',
      stage_from: 'recovery_ready', stage_to: 'recovery_ready',
      content: `回收并再分配 ${objectType} ${objectIds.length} 项给 ${target.name}`,
      metadata: {
        mode: 'direct', object_type: objectType, object_ids: objectIds,
        to_user_id: target.id, to_user_name: target.name, reason, recovered,
      },
      actor: user,
    });
    await record(conn, {
      module: 'performance', entity: 'sales_performance_case', entityId: lockedCase.id,
      action: 'recover_direct', actor: user,
      after: { object_type: objectType, object_ids: objectIds, to_user_id: target.id },
    });
    return {
      approval_required: false, recovered, count: recovered.length,
      to_user: { id: target.id, name: target.name },
    };
  });

  if (!result.approval_required) {
    await safeNotify(app, {
      userIds: [toUserId], storeId: Number(c0.store_id),
      type: 'performance_objects_recovered', bizType: 'performance_case', bizId: Number(caseId),
      title: '您有新的回收分配对象',
      content: `绩效案例 #${caseId} 回收了 ${result.count} 个 ${objectType} 并分配给您，请及时跟进。`,
    });
  }
  return result;
}

module.exports = {
  listCases,
  listEvents,
  evaluateCases,
  evaluateStore,
  addCaseEvent,
  recoverableObjects,
  recoverCaseObjects,
  // 供定时任务复用
  currentMonth,
};
