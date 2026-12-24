'use strict';

const fs = require('fs/promises');
const { createDatabase, createAuthMiddleware } = require('@solar/service-kit');
const { loadUser } = require('./src/common/auth');
const permissions = require('./src/common/permissions');

module.exports = (app) => {
  const config = app.config;
  app.db = createDatabase({ connectionLimit: Number(process.env.DB_CONNECTION_LIMIT || 10) });

  // 鉴权中间件：复用 service-kit 的 createAuthMiddleware，
  // loadUser 从 ERP 自己的 users 表查（不走 identity introspect，ERP 是独立业务域）。
  const publicKey = config.jwt && config.jwt.publicKey || undefined;
  let baseAuth;
  if (publicKey) {
    baseAuth = createAuthMiddleware({
      serviceName: config.serviceName,
      internalSecret: config.internal.secret,
      publicKey,
      loadUser: async (payload) => loadUser(app.db, payload.sub),
    });
  } else {
    // 开发 fallback：无密钥时用自写 auth（HS256 回源查 DB）
    const { auth: devAuth } = require('./src/common/auth');
    baseAuth = devAuth;
  }

  // 认证后再做统一接口权限门禁（管理员恒通过，未收录的接口默认放行）
  const authWithPermissions = async (ctx, next) => {
    await baseAuth(ctx, async () => {
      await permissions.checkRequest(ctx);
    });
    await next();
  };
  authWithPermissions.__isAuth = true;
  app.auth = authWithPermissions;

  app.beforeStart(async () => {
    await app.db.query('SELECT 1');
    await fs.mkdir(config.erp.uploadDir, { recursive: true });
    await permissions.syncCatalog(app);
  });

  app.ready(() => {
    const projectService = require('./src/project/service');
    const runReminders = async () => {
      try {
        await projectService.sendSurveyAppointmentReminders(app);
      } catch (error) {
        app.logger.warn('survey appointment reminder failed: %s', error.message);
      }
    };
    runReminders();
    app.surveyAppointmentReminderTimer = setInterval(runReminders, 60 * 60 * 1000);

    // 系统定时任务：通知每日清理、月末月度提成批量结算+账单通知（内部幂等+执行日志+失败告警）
    const scheduledJobs = require('./src/common/scheduled-jobs');
    app.scheduledJobsTimer = scheduledJobs.startScheduledJobs(app);
  });

  app.beforeClose(async () => {
    if (app.surveyAppointmentReminderTimer) clearInterval(app.surveyAppointmentReminderTimer);
    if (app.scheduledJobsTimer) {
      const scheduledJobs = require('./src/common/scheduled-jobs');
      scheduledJobs.stopScheduledJobs();
    }
  });
};
