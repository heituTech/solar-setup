'use strict';

/**
 * 订单模拟器专用操作日志：用户 HTTP 操作与定时任务系统动作统一落表。
 * 与 audit_logs 的业务前后值审计互补；本表面向“谁在何时、从哪个 IP、做了什么、结果如何”。
 */

function safeJson(value) {
  if (value === undefined) return null;
  try {
    return JSON.stringify(value);
  } catch {
    return JSON.stringify({ note: 'metadata_not_serializable' });
  }
}

async function logOperation(db, entry = {}) {
  if (!db || typeof db.query !== 'function') return null;
  const actor = entry.actor || {};
  const metadata = entry.metadata === undefined ? null : safeJson(entry.metadata);
  const content = String(entry.operation_content || entry.action || 'operation').slice(0, 1000);
  const errorMessage = entry.error_message ? String(entry.error_message).slice(0, 1000) : null;
  const [result] = await db.query(
    `INSERT INTO order_simulation_operation_logs
      (simulation_id, action, source, operator_id, operator_name, operator_role,
       operation_content, ip, user_agent, result, error_message, request_id, metadata_json)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      entry.simulation_id === undefined || entry.simulation_id === null ? null : Number(entry.simulation_id),
      String(entry.action || 'unknown').slice(0, 60),
      String(entry.source || 'user').slice(0, 20),
      actor.id === undefined || actor.id === null ? null : Number(actor.id),
      actor.name ? String(actor.name).slice(0, 80) : null,
      actor.role ? String(actor.role).slice(0, 40) : null,
      content,
      entry.ip ? String(entry.ip).slice(0, 64) : null,
      entry.user_agent ? String(entry.user_agent).slice(0, 255) : null,
      String(entry.result || 'success').slice(0, 20),
      errorMessage,
      entry.request_id ? String(entry.request_id).slice(0, 80) : null,
      metadata,
    ]
  );
  return result?.insertId ? Number(result.insertId) : null;
}

function operationLogger(action, options = {}) {
  return async function operationLoggerMiddleware(ctx, next) {
    const startedAt = Date.now();
    let result = 'success';
    let errorMessage = null;
    let simulationId = ctx.params?.id ? Number(ctx.params.id) : null;
    try {
      await next();
      if (ctx.status >= 400) {
        result = 'failed';
        errorMessage = ctx.body?.error || ctx.body?.message || `http_${ctx.status}`;
      }
      if (options.idFromResponse && ctx.body?.id && Number.isFinite(Number(ctx.body.id))) {
        simulationId = Number(ctx.body.id);
      }
    } catch (error) {
      result = 'failed';
      errorMessage = error?.message || String(error);
      throw error;
    } finally {
      const user = ctx.state.user || {};
      await logOperation(ctx.app?.db, {
        simulation_id: simulationId,
        action,
        source: 'user',
        actor: { id: user.id, name: user.name, role: user.role },
        operation_content: options.content || `${ctx.method} ${ctx.path}`,
        ip: ctx.ip || ctx.request?.ip,
        user_agent: ctx.get?.('user-agent') || ctx.request?.headers?.['user-agent'],
        result,
        error_message: errorMessage,
        request_id: ctx.state.requestId || ctx.get?.('x-request-id'),
        metadata: {
          method: ctx.method,
          path: ctx.path,
          query: ctx.query,
          status: ctx.status,
          duration_ms: Date.now() - startedAt,
        },
      }).catch(() => {});
    }
  };
}

module.exports = { logOperation, operationLogger };
