'use strict';

/**
 * 基于 MySQL named lock 的轻量分布式锁。
 * 适用于定时任务多实例互斥：锁绑定从连接池取出的连接，释放/归还均在 finally 中完成。
 */
async function withDistributedLock(db, lockName, fn, options = {}) {
  const waitSeconds = Number.isFinite(Number(options.waitSeconds)) ? Number(options.waitSeconds) : 0;
  const connection = await db.getConnection();
  let acquired = false;
  try {
    const [rows] = await connection.query('SELECT GET_LOCK(?, ?) AS acquired', [
      String(lockName).slice(0, 64),
      waitSeconds,
    ]);
    acquired = Number(rows?.[0]?.acquired) === 1;
    if (!acquired) return { skipped: true, lock_name: lockName };
    return await fn(connection);
  } finally {
    if (acquired) {
      await connection.query('SELECT RELEASE_LOCK(?)', [String(lockName).slice(0, 64)]).catch(() => {});
    }
    connection.release();
  }
}

module.exports = { withDistributedLock };
