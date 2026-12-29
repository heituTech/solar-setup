'use strict';

/**
 * 订单模拟器生命周期定时扫描：
 * 第 5 天提醒创建人延期；第 7 天未延期进入 pending_deletion；软删除恢复窗口 7 天后关闭恢复能力。
 * 扫描使用 MySQL named lock 多实例互斥，scheduled_job_logs 的 run_key 负责日级幂等。
 */

const { withDistributedLock } = require('../common/distributed-lock');
const notificationService = require('../notification/service');
const { logOperation } = require('./operation-log');

const REMINDER_DAY = 5;
const VALID_DAYS = 7;
const RESTORE_WINDOW_DAYS = 7;
const LOCK_NAME = 'solar_order_simulation_lifecycle';
const SYSTEM_ACTOR = Object.freeze({ id: null, name: '系统定时任务', role: 'scheduler' });

function addDays(date, days) {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + Number(days));
  return result;
}

function toTime(value, fallback = null) {
  if (value instanceof Date) return value.getTime();
  if (value === null || value === undefined || value === '') return fallback;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : fallback;
}

/** 纯策略：供单元测试覆盖固定时钟；生产扫描使用 SQL NOW()。 */
function lifecycleDecision(row, now = new Date()) {
  if (!row) return null;
  const nowTime = now instanceof Date ? now.getTime() : Number(now);
  const createdAt = toTime(row.created_at, nowTime);
  const remindAt = toTime(row.remind_at, createdAt + REMINDER_DAY * 86400000);
  const expiresAt = toTime(row.expires_at, createdAt + VALID_DAYS * 86400000);
  const restoreDeadline = toTime(row.restore_deadline, null);

  if (row.status === 'active') {
    if (!row.reminder_sent_at && remindAt <= nowTime) return 'remind';
    if (expiresAt <= nowTime) return 'pending_deletion';
  }
  if (
    (row.status === 'pending_deletion' || row.status === 'deleted')
    && restoreDeadline !== null
    && restoreDeadline < nowTime
    && !row.recovery_closed_at
  ) {
    return 'close_recovery';
  }
  return null;
}

async function logSystemAction(db, entry) {
  return logOperation(db, { source: 'scheduler', actor: SYSTEM_ACTOR, ip: '127.0.0.1', ...entry }).catch(() => null);
}

function truncate(value, max) {
  const text = String(value || '');
  return text.length > max ? text.slice(0, max) : text;
}

async function sendReminders(db) {
  const [rows] = await db.query(
    `SELECT id, sim_no, name, created_by, created_by_name, expires_at
     FROM order_simulations
     WHERE status = 'active'
       AND reminder_sent_at IS NULL
       AND remind_at <= NOW()
     ORDER BY id ASC
     LIMIT 500`
  );
  const result = { candidates: rows.length, notified: 0, skipped: 0, ids: [] };
  for (const row of rows) {
    try {
      if (!row.created_by) {
        result.skipped += 1;
        await logSystemAction(db, {
          simulation_id: row.id,
          action: 'lifecycle_remind_skipped',
          operation_content: `模拟单 ${row.sim_no || row.id} 无创建人，跳过延期提醒`,
          result: 'skipped',
          metadata: { sim_no: row.sim_no },
        });
        continue;
      }
      const title = truncate(`项目订单模拟「${row.name || row.sim_no || row.id}」即将到期`, 150);
      const content = truncate(
        `该项目订单模拟单保存期限至 ${row.expires_at || '第7天'}。如仍需使用，请在 7 天有效期内点击“延长 7 天”；逾期未操作将进入待删除状态，管理员可在随后 7 天内恢复。`,
        900
      );
      const dispatch = await notificationService.dispatch({ db }, {
        userIds: [Number(row.created_by)],
        title,
        content,
        type: 'system',
        bizType: 'order_simulation_extension',
        bizId: Number(row.id),
      });
      const sent = Number(dispatch?.sent || 0);
      if (sent > 0) {
        await db.query(
          `UPDATE order_simulations
           SET reminder_sent_at = NOW(),
               reminder_notification_id = (
                 SELECT n.id FROM notifications n
                 WHERE n.biz_type = 'order_simulation_extension' AND n.biz_id = ?
                 ORDER BY n.id DESC LIMIT 1
               )
           WHERE id = ?`,
          [row.id, row.id]
        );
        result.notified += 1;
        result.ids.push(Number(row.id));
      } else {
        result.skipped += 1;
      }
      await logSystemAction(db, {
        simulation_id: row.id,
        action: 'lifecycle_remind',
        operation_content: sent
          ? `第5天延期提醒已发送给创建人 ${row.created_by_name || row.created_by}`
          : `第5天延期提醒未送达创建人 ${row.created_by_name || row.created_by}，保留待重试`,
        result: sent ? 'success' : 'skipped',
        metadata: { sim_no: row.sim_no, created_by: row.created_by, dispatch },
      });
    } catch (error) {
      result.skipped += 1;
      await logSystemAction(db, {
        simulation_id: row.id,
        action: 'lifecycle_remind_failed',
        operation_content: '第5天延期提醒处理失败，已跳过本条并继续扫描',
        result: 'failed',
        error_message: error?.message || String(error),
        metadata: { sim_no: row.sim_no },
      });
    }
  }
  return result;
}

async function markPendingDeletion(db) {
  const [rows] = await db.query(
    `SELECT id, sim_no, name, created_by
     FROM order_simulations
     WHERE status = 'active'
       AND expires_at <= NOW()
     ORDER BY id ASC
     LIMIT 500`
  );
  const result = { candidates: rows.length, marked: 0, failed: 0, ids: [] };
  for (const row of rows) {
    try {
      await db.query(
        `UPDATE order_simulations
         SET status = 'pending_deletion',
             delete_source = 'scheduler',
             deleted_at = NOW(),
             delete_reason = 'expired_without_extension',
             restore_deadline = DATE_ADD(NOW(), INTERVAL ? DAY)
         WHERE id = ? AND status = 'active'`,
        [RESTORE_WINDOW_DAYS, row.id]
      );
      result.marked += 1;
      result.ids.push(Number(row.id));
      await logSystemAction(db, {
        simulation_id: row.id,
        action: 'lifecycle_pending',
        operation_content: `有效期满未延期，系统标记为待删除，恢复窗口 ${RESTORE_WINDOW_DAYS} 天`,
        metadata: { sim_no: row.sim_no, created_by: row.created_by, restore_window_days: RESTORE_WINDOW_DAYS },
      });
    } catch (error) {
      result.failed += 1;
      await logSystemAction(db, {
        simulation_id: row.id,
        action: 'lifecycle_pending_failed',
        operation_content: '标记待删除失败，已跳过本条并继续扫描',
        result: 'failed',
        error_message: error?.message || String(error),
        metadata: { sim_no: row.sim_no },
      });
    }
  }
  return result;
}

async function closeRecoveryWindows(db) {
  const [rows] = await db.query(
    `SELECT id, sim_no, status, restore_deadline
     FROM order_simulations
     WHERE status IN ('pending_deletion', 'deleted')
       AND restore_deadline IS NOT NULL
       AND restore_deadline < NOW()
       AND recovery_closed_at IS NULL
     ORDER BY id ASC
     LIMIT 500`
  );
  const result = { candidates: rows.length, closed: 0, failed: 0, ids: [] };
  for (const row of rows) {
    try {
      await db.query(
        `UPDATE order_simulations SET recovery_closed_at = NOW() WHERE id = ?`,
        [row.id]
      );
      result.closed += 1;
      result.ids.push(Number(row.id));
      await logSystemAction(db, {
        simulation_id: row.id,
        action: 'lifecycle_recovery_close',
        operation_content: '7天管理员恢复窗口已关闭；数据仍保留在数据库中用于审计',
        metadata: { sim_no: row.sim_no, status: row.status, restore_deadline: row.restore_deadline },
      });
    } catch (error) {
      result.failed += 1;
      await logSystemAction(db, {
        simulation_id: row.id,
        action: 'lifecycle_recovery_close_failed',
        operation_content: '关闭恢复窗口失败，已跳过本条并继续扫描',
        result: 'failed',
        error_message: error?.message || String(error),
        metadata: { sim_no: row.sim_no },
      });
    }
  }
  return result;
}

/**
 * 执行一次生命周期扫描。
 * @param {object} db service-kit database pool
 * @param {object} options { useLock = true }
 */
async function runLifecycleScan(db, options = {}) {
  const useLock = options.useLock !== false;
  const execute = async () => {
    const reminders = await sendReminders(db);
    const pending = await markPendingDeletion(db);
    const recoveryClosed = await closeRecoveryWindows(db);
    return {
      scanned_at: new Date().toISOString(),
      reminder_day: REMINDER_DAY,
      valid_days: VALID_DAYS,
      restore_window_days: RESTORE_WINDOW_DAYS,
      reminders,
      pending,
      recovery_closed: recoveryClosed,
    };
  };
  if (!useLock) return execute();
  const lockResult = await withDistributedLock(db, LOCK_NAME, execute, { waitSeconds: 0 });
  if (lockResult.skipped) return { skipped: true, lock_name: LOCK_NAME };
  return lockResult;
}

module.exports = {
  REMINDER_DAY,
  VALID_DAYS,
  RESTORE_WINDOW_DAYS,
  LOCK_NAME,
  addDays,
  lifecycleDecision,
  runLifecycleScan,
  sendReminders,
  markPendingDeletion,
  closeRecoveryWindows,
};
