'use strict';

/**
 * 系统定时任务（单 worker 部署，app.ready 启动）：
 *   1) notification_cleanup 每日 00:05（柬埔寨时间 UTC+7）物理删除 30 天前通知；
 *   2) monthly_commission 每月最后一天 23:59（柬埔寨时间）执行月度提成批量结算，
 *      按员工汇总订单提成(V1)/商机结算(V2)/店长到账提成，逐人发送站内+邮件账单，并给 admin 发汇总。
 * 所有执行写 scheduled_job_logs（run_key 唯一幂等）；失败写 failed 并向管理员推送告警。
 */

const notificationService = require('../notification/service');
const targetRules = require('../targets/target-rules');
const orderSimulationLifecycle = require('../order-simulator/lifecycle');
const pdmService = require('../pdm/service');

const KH_OFFSET_MS = 7 * 60 * 60 * 1000;
const TICK_MS = 30 * 1000;
let timer = null;
const firedKeys = new Set();

function khNow() {
  // 平移到 UTC+7 后用 UTC getter 读取，保证容器为任意时区时口径一致
  const shifted = new Date(Date.now() + KH_OFFSET_MS);
  return {
    date: shifted,
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  };
}

function khDateStr(d = khNow()) {
  return `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
}

function currentMonth() {
  const d = khNow();
  return `${d.year}-${String(d.month).padStart(2, '0')}`;
}

function isLastDayOfMonth(d = khNow()) {
  return d.day === new Date(Date.UTC(d.year, d.month, 0)).getUTCDate();
}

/** 带执行日志/幂等/失败告警的任务包装器。 */
async function withJobLog(app, jobName, runKey, fn) {
  try {
    await app.db.query(
      `INSERT INTO scheduled_job_logs (job_name, run_key, status, started_at)
       VALUES (?, ?, 'running', NOW())`,
      [jobName, runKey]
    );
  } catch (error) {
    if (error && (error.code === 'ER_DUP_ENTRY' || /Duplicate entry/.test(error.message || ''))) {
      app.logger?.info?.('[scheduler] skip duplicate run %s %s', jobName, runKey);
      return { skipped: true, run_key: runKey };
    }
    throw error;
  }
  try {
    const summary = await fn();
    await app.db.query(
      `UPDATE scheduled_job_logs SET status='success', finished_at=NOW(), summary_json=?
       WHERE job_name=? AND run_key=?`,
      [JSON.stringify(summary || {}), jobName, runKey]
    );
    app.logger?.info?.('[scheduler] %s success: %j', jobName, summary);
    return summary;
  } catch (error) {
    const message = String(error?.message || error).slice(0, 2000);
    app.logger?.error?.('[scheduler] %s failed: %s', jobName, message);
    await app.db.query(
      `UPDATE scheduled_job_logs SET status='failed', finished_at=NOW(), error_message=?
       WHERE job_name=? AND run_key=?`,
      [message, jobName, runKey]
    ).catch(() => {});
    await notificationService.dispatch(app, {
      roles: ['admin'],
      title: `定时任务执行失败：${jobName}`,
      content: `任务 ${jobName}（${runKey}）执行失败：${message}。请检查服务日志与 scheduled_job_logs。`,
      type: 'system', bizType: 'scheduled_job_failed', bizId: null,
    }).catch(() => {});
    throw error;
  }
}

/** 清理 30 天前通知。 */
async function runNotificationCleanup(app) {
  const runKey = `notification_cleanup:${khDateStr()}`;
  return withJobLog(app, 'notification_cleanup', runKey, async () => {
    const result = await notificationService.deleteExpired(app, 30);
    return result;
  });
}

/** 每日 00:00 扫描订单模拟 5 天提醒、7 天待删除与恢复窗口关闭；扫描内部还有 MySQL 分布式锁。 */
async function runOrderSimulationLifecycleJob(app) {
  const runKey = `order_simulation_lifecycle:${khDateStr()}`;
  return withJobLog(app, 'order_simulation_lifecycle', runKey, async () => {
    return orderSimulationLifecycle.runLifecycleScan(app.db);
  });
}

function addAmount(map, userId, userName, group, amount) {
  const id = Number(userId);
  if (!id) return;
  const entry = map.get(id) || {
    user_id: id, name: userName || `#${id}`,
    order_commission: 0, prospect_commission: 0, manager_commission: 0, refund_adjustment: 0, total: 0,
  };
  if (userName && (!entry.name || entry.name.startsWith('#'))) entry.name = userName;
  const value = Math.round(Number(amount || 0) * 100) / 100;
  if (group === 'order') entry.order_commission = Math.round((entry.order_commission + value) * 100) / 100;
  if (group === 'prospect') entry.prospect_commission = Math.round((entry.prospect_commission + value) * 100) / 100;
  if (group === 'manager') entry.manager_commission = Math.round((entry.manager_commission + value) * 100) / 100;
  // 锁账后跨月退款生成的负向提成调整（金额本身为负），单独列示并计入应发合计
  if (group === 'refund') entry.refund_adjustment = Math.round((entry.refund_adjustment + value) * 100) / 100;
  // 发放口径只认 V1 逐单提成 + 店长到账提成 + 退款负向调整；V2 商机聚合结算当前为试算分析台账
  // （runMonth 为全量累计口径，尚未做按月增量），不得并入员工应发合计，避免同一笔订单重复发放。
  entry.total = Math.round((entry.order_commission + entry.manager_commission + entry.refund_adjustment) * 100) / 100;
  map.set(id, entry);
}

/**
 * 月度提成任务：重算当月商机/店长结算（应用生效中的长/临时规则），
 * 汇总员工账单并发送站内+邮件通知，最后给 admin 发汇总。
 */
async function runMonthlyCommissionJob(app, options = {}) {
  const month = options.rule_month || currentMonth();
  const manual = Boolean(options.triggeredBy);
  const runKey = manual
    ? `monthly_commission_manual:${month}:${Date.now()}`
    : `monthly_commission:${month}`;
  return withJobLog(app, 'monthly_commission', runKey, async () => {
    const { prospectCommissionService } = require('../project');
    const systemUser = {
      id: options.triggeredBy?.id || null,
      name: options.triggeredBy?.name || '系统定时任务',
      role: 'admin',
    };
    // 1) 重算全部门店当月 V2 商机结算 + 店长到账提成（内部按生效策略取规则）
    const runResult = await prospectCommissionService.runMonth(app.db, { rule_month: month }, systemUser);

    // 2) 汇总当月应发员工账单：V1 逐单订单提成（提供人 + 跟进人）+ 店长到账提成快照。
    //    V2 商机聚合结算只试算、不汇总（见下方说明）。
    const employeeMap = new Map();
    const [orderRows] = await app.db.query(
      `SELECT provider_user_id AS uid, provider_user_name AS uname, provider_amount AS amount
       FROM commission_records WHERE rule_month=? AND status='active' AND provider_user_id IS NOT NULL
       UNION ALL
       SELECT owner_user_id, owner_user_name, owner_amount
       FROM commission_records WHERE rule_month=? AND status='active' AND owner_user_id IS NOT NULL`,
      [month, month]
    );
    for (const row of orderRows) addAmount(employeeMap, row.uid, row.uname, 'order', row.amount);

    // 2.1) 锁账后跨月退款的负向提成调整（计入退款发生月账单，金额为负）
    const [refundAdjustRows] = await app.db.query(
      `SELECT user_id AS uid, user_name AS uname, amount
       FROM commission_refund_adjustments
       WHERE rule_month = ? AND status = 'active' AND user_id IS NOT NULL`,
      [month]
    );
    for (const row of refundAdjustRows) addAmount(employeeMap, row.uid, row.uname, 'refund', row.amount);

    // 注意：V2 商机聚合结算（prospect_commission_settlements）不进入员工账单汇总。
    // 其 runMonth 目前按商机全量订单累计、跨月结算单均为 active，直接汇总将导致同一笔
    // 订单在多个月份重复计付。待增量结算明细改造完成并与 V1 双跑对账后，再由管理员决定
    // 切换为唯一发放台账。V2 计算仍保留（runMonth 同时产出店长到账提成快照），数据可用于试算。

    const [managerRows] = await app.db.query(
      `SELECT manager_user_id AS uid, manager_user_name AS uname, commission_amount AS amount
       FROM manager_commission_snapshots WHERE rule_month=? AND status='active' AND manager_user_id IS NOT NULL`,
      [month]
    );
    for (const row of managerRows) addAmount(employeeMap, row.uid, row.uname, 'manager', row.amount);

    // 3) 逐人发送账单（dispatch 自动给有邮箱的员工发邮件）
    let notified = 0;
    for (const emp of employeeMap.values()) {
      const lines = [
        `提成月份：${month}`,
        `订单提成（逐单计提）：$${emp.order_commission.toFixed(2)}`,
        `店长到账提成：$${emp.manager_commission.toFixed(2)}`,
      ];
      if (Math.abs(emp.refund_adjustment || 0) > 0.001) {
        lines.push(`退款跨月冲正调整：$${emp.refund_adjustment.toFixed(2)}`);
      }
      lines.push(
        `本期应发合计（订单提成 + 店长到账提成 + 退款冲正调整）：$${emp.total.toFixed(2)}`,
        '说明：商机聚合结算为试算分析台账，暂不参与发放；请勿将其与订单提成重复相加。',
      );
      await notificationService.dispatch(app, {
        userIds: [emp.user_id],
        title: `月度提成账单（${month}）`,
        content: lines.join('\n'),
        type: 'commission', bizType: 'monthly_commission_statement', bizId: null,
      });
      notified += 1;
    }

    // 4) 管理员汇总通知（admin 角色全员，含 admin 账号；有邮箱自动邮件）
    const totals = runResult.totals || {};
    const storeErrors = (runResult.stores || []).flatMap((s) => (s.errors || []).map((e) => `门店#${s.store_id}: ${e.error}`));
    const summaryLines = [
      `触发方式：${manual ? `管理员手动补跑（${systemUser.name}）` : '每月最后一天 23:59 定时触发'}`,
      `提成月份：${month}`,
      `商机结算：${totals.prospects || 0} 笔；店长提成快照：${totals.managers || 0} 份`,
      `商机归属人提成合计：$${Number(totals.owner_amount || 0).toFixed(2)}；线索归属人：$${Number(totals.lead_amount || 0).toFixed(2)}；店长：$${Number(totals.manager_amount || 0).toFixed(2)}`,
      `生成员工账单：${notified} 份`,
      '账单发放口径：V1 订单提成 + 店长到账提成；V2 商机结算仅试算，未计入员工账单合计。',
      storeErrors.length ? `部分门店错误：\n${storeErrors.slice(0, 10).join('\n')}` : '全部门店计算无错误',
    ];
    await notificationService.dispatch(app, {
      roles: ['admin'],
      title: `月度提成批量计算完成（${month}）`,
      content: summaryLines.join('\n'),
      type: 'commission', bizType: 'monthly_commission_job', bizId: null,
    });

    return {
      month, run_key: runKey, prospects: totals.prospects || 0, manager_snapshots: totals.managers || 0,
      employees: employeeMap.size, notified, totals, store_errors: storeErrors.length,
    };
  });
}

/**
 * 月度销售绩效评估任务：每月 1 日 00:20（柬埔寨时间）评估上一自然月。
 * 幂等键 performance_evaluation:YYYY-MM（评估月份），同月重复触发由 job_logs 唯一键与
 * 案例 last_evaluated_month 双重去重。
 */
async function runPerformanceEvaluationJob(app, options = {}) {
  const month = options.month || targetRules.previousMonth(currentMonth());
  const manual = Boolean(options.triggeredBy);
  const runKey = manual
    ? `performance_evaluation_manual:${month}:${Date.now()}`
    : `performance_evaluation:${month}`;
  return withJobLog(app, 'performance_evaluation', runKey, async () => {
    const performanceService = require('../targets/performance-service');
    const systemUser = {
      id: options.triggeredBy?.id || null,
      name: options.triggeredBy?.name || '系统定时任务',
      role: 'admin',
    };
    const result = await performanceService.evaluateCases(app.db, { month }, systemUser, app);
    const stores = result.stores || [];
    const subjects = stores.reduce((sum, store) => sum + ((store.subjects && store.subjects.length) || 0), 0);
    const storeErrors = stores.filter((store) => store.error);
    return {
      month, run_key: runKey, stores: stores.length, subjects,
      store_errors: storeErrors.length,
      errors: storeErrors.slice(0, 10).map((s) => ({ store_id: s.store_id, error: s.error })),
    };
  });
}

async function tick(app) {
  const now = khNow();
  const minuteKey = `${khDateStr(now)} ${String(now.hour).padStart(2, '0')}:${String(now.minute).padStart(2, '0')}`;
  if (firedKeys.has(minuteKey)) return;
  try {
    // 每分钟扫描商品上下架定时计划（到期 pending 立即执行）；无到期时直接跳过不写日志
    const planScan = await pdmService.runSaleStatusPlanScan(app.db);
    if (planScan.executed > 0 || planScan.failed > 0) {
      app.logger?.info?.('[scheduler] sale_status_plans executed=%s failed=%s', planScan.executed, planScan.failed);
    }
    // 每日 00:00 处理订单模拟到期提醒/待删除/恢复窗口
    if (now.hour === 0 && now.minute === 0) {
      firedKeys.add(minuteKey);
      await runOrderSimulationLifecycleJob(app);
    }
    // 每日 00:05 清理 30 天前通知
    if (now.hour === 0 && now.minute === 5) {
      firedKeys.add(minuteKey);
      await runNotificationCleanup(app);
    }
    // 每月 1 日 00:20 评估上一月销售绩效（连续未达标案例推进/关闭）
    if (now.day === 1 && now.hour === 0 && now.minute === 20) {
      firedKeys.add(minuteKey);
      await runPerformanceEvaluationJob(app);
    }
    // 每月最后一天 23:59 月度提成任务
    if (isLastDayOfMonth(now) && now.hour === 23 && now.minute === 59) {
      firedKeys.add(minuteKey);
      await runMonthlyCommissionJob(app);
    }
    // 清理内存集合，避免长期增长（仅保留当日键）
    if (firedKeys.size > 200) firedKeys.clear();
  } catch (error) {
    app.logger?.error?.('[scheduler] tick error: %s', error.message);
  }
}

function startScheduledJobs(app) {
  if (timer) clearInterval(timer);
  timer = setInterval(() => { tick(app).catch(() => {}); }, TICK_MS);
  app.logger?.info?.('[scheduler] scheduled jobs started (order_simulation_lifecycle 00:00 KH, notification_cleanup 00:05 KH, performance_evaluation day-1 00:20 KH, monthly_commission last-day 23:59 KH)');
  return timer;
}

function stopScheduledJobs() {
  if (timer) clearInterval(timer);
  timer = null;
}

module.exports = {
  startScheduledJobs,
  stopScheduledJobs,
  runNotificationCleanup,
  runOrderSimulationLifecycleJob,
  runMonthlyCommissionJob,
  runPerformanceEvaluationJob,
  khNow,
  currentMonth,
  isLastDayOfMonth,
};
