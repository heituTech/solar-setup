'use strict';

const { roles } = require('../common/auth');
const { withTransaction } = require('../common/db');
const { actorOf, fail } = require('../common/http');
const projectService = require('./service');
const prospectService = require('./prospect-service');
const commissionService = require('./commission-service');
const prospectCommissionService = require('./prospect-commission-service');
const commissionRulePolicyService = require('./commission-rule-policy-service');
const refundService = require('./refund-service');
const transferService = require('./transfer-service');
const unboundProjectService = require('./unbound-project-service');
const financeService = require('../finance/service');
const inventoryService = require('../inventory/service');
const dashboardService = require('../dashboard/service');
const notificationService = require('../notification/service');
const notificationEvents = require('../notification/events');

const storeTeam = roles('store_manager', 'store_clerk');
const managers = roles('store_manager');
// 离职移交：店长处理本店，系统管理员可跨店处理
const handoverManagers = roles('store_manager', 'admin');
// 单对象（线索/商机）移交：店长、系统管理员默认有权；其他角色由权限页单独授权（role_permissions 覆盖）
const transferManagers = roles('admin', 'store_manager');
const surveyTeam = roles('store_manager', 'store_clerk', 'electrical_engineer', 'structural_engineer');
const captains = roles('construction_captain');

async function listProjects(ctx) {
  ctx.body = await projectService.listProjects(ctx.app.db, ctx.query, ctx.state.user);
}

// 店长手动开启下一阶段（阶段完成由系统判定）
async function openProjectStage(ctx) {
  const projectId = Number(ctx.params.id);
  const result = await projectService.openProjectStage(
    ctx.app.db, projectId, ctx.params.stage, ctx.request.body || {}, ctx.state.user
  );
  ctx.body = result;
  // 阶段切换后提醒全部干系人：项目关联人员（销售/勘测员/工程师/施工队长/创建人）与门店店长、店员
  if (result.already_opened) return;
  try {
    const project = await projectService.getProjectRaw(ctx.app.db, projectId);
    await notificationService.dispatch(ctx.app, {
      userIds: [
        project.sales_user_id, project.surveyor_id, project.captain_user_id, project.created_by,
        ...(project.engineer_user_ids || []),
      ],
      roles: ['store_manager', 'store_clerk'], storeId: project.store_id,
      title: `项目阶段已切换：${project.project_no}`,
      content: `客户 ${project.customer_name} 的项目已由 ${ctx.state.user.name} 开启「${result.label}」阶段（负责：${result.owner || '-'}），请相关干系人按职责推进。`,
      type: 'project', bizType: 'project', bizId: project.id,
    });
  } catch (error) {
    ctx.app.logger.warn('project stage notify failed: %s', error.message);
  }
}

async function getProjectDetail(ctx) {
  const id = Number(ctx.params.id);
  const user = ctx.state.user;
  const bundle = await projectService.getProjectBundle(ctx.app.db, id, user);
  const finance = await financeService.getProjectFinance(ctx.app.db, id);
  const issues = await inventoryService.listIssues(ctx.app.db, { project_id: id, page_size: 100 }, user);

  const entityIds = [
    id,
    bundle.survey ? bundle.survey.id : null,
    bundle.survey_appointment ? bundle.survey_appointment.id : null,
    bundle.requirement_sheet ? bundle.requirement_sheet.id : null,
    bundle.compliance_check ? bundle.compliance_check.id : null,
    bundle.solution_confirmation ? bundle.solution_confirmation.id : null,
    ...bundle.quotes.map((quote) => quote.id),
    bundle.structural_quote ? bundle.structural_quote.id : null,
    bundle.electrical_quote ? bundle.electrical_quote.id : null,
    bundle.contract ? bundle.contract.id : null,
    bundle.construction_preparation ? bundle.construction_preparation.id : null,
    bundle.safety_briefing ? bundle.safety_briefing.id : null,
    ...bundle.change_orders.map((item) => item.id),
    ...bundle.assembly_tasks.map((item) => item.id),
    ...bundle.commissioning_checks.map((item) => item.id),
    ...bundle.tool_loans.map((item) => item.id),
    bundle.customer_training ? bundle.customer_training.id : null,
    bundle.acceptance ? bundle.acceptance.id : null,
    bundle.warranty ? bundle.warranty.id : null,
  ].filter(Boolean);
  const [audits] = await ctx.app.db.query(
    `SELECT id, module, entity, entity_id, action, actor_name, before_json, after_json, remark, created_at
     FROM audit_logs WHERE module = 'project' AND entity_id IN (${entityIds.map(() => '?').join(',')})
     ORDER BY id DESC LIMIT 100`,
    entityIds.map(String)
  );

  const fileConds = [
    "(biz_type = 'project' AND biz_id = ?)",
    "(biz_type IN ('contract', 'acceptance', 'training') AND biz_id = ?)",
  ];
  const fileParams = [id, id];
  if (bundle.survey) { fileConds.push("(biz_type = 'survey' AND biz_id = ?)"); fileParams.push(bundle.survey.id); }
  if (bundle.contract) { fileConds.push("(biz_type = 'contract' AND biz_id = ?)"); fileParams.push(bundle.contract.id); }
  if (bundle.acceptance) { fileConds.push("(biz_type = 'acceptance' AND biz_id = ?)"); fileParams.push(bundle.acceptance.id); }
  const [files] = await ctx.app.db.query(
    `SELECT id, file_no, filename, mime, size, biz_type, biz_id, uploaded_by_name, created_at
     FROM files WHERE ${fileConds.join(' OR ')} ORDER BY id DESC`,
    fileParams
  );

  ctx.body = {
    ...bundle,
    finance,
    issues: issues.items,
    files: files.map((row) => ({ ...row, url: `/pv/api/erp/files/${row.id}` })),
    audits,
  };
}

async function updateCustomer(ctx) {
  const result = await projectService.updateCustomer(
    ctx.app.db, ctx.params.id, ctx.request.body || {}, ctx.state.user
  );
  if (result.owner_change_requested) {
    await notificationService.dispatch(ctx.app, {
      roles: ['admin'],
      title: '客户所属销售变更申请（待管理员审批）',
      content: `${ctx.state.user.name} 申请将客户「${result.name}」的所属销售调整为 ${result.owner_request_target_name || '-'}`,
      type: 'approval', bizType: 'customer_owner_change_request', bizId: result.owner_request_id || result.id,
    });
  }
  ctx.body = result;
}

async function deleteCustomer(ctx) {
  ctx.body = await projectService.deleteCustomer(ctx.app.db, Number(ctx.params.id), ctx.state.user);
}

async function projectOperationPrecheck(ctx) {
  ctx.body = await projectService.getProjectOperationPrecheck(
    ctx.app.db, Number(ctx.params.id), ctx.query.action, ctx.state.user
  );
}

async function cancelProject(ctx) {
  ctx.body = await projectService.cancelProject(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
}

async function removeProject(ctx) {
  ctx.body = await projectService.deleteProject(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
}

async function customerOrders(ctx) {
  ctx.body = await projectService.getCustomerOrders(ctx.app.db, Number(ctx.params.id), ctx.state.user);
}

async function listCustomers(ctx) {
  ctx.body = await projectService.listCustomers(ctx.app.db, ctx.query, ctx.state.user);
}

async function checkCustomerDuplicates(ctx) {
  ctx.body = await projectService.checkCustomerDuplicates(ctx.app.db, ctx.query, ctx.state.user);
}

async function listProspectLevels(ctx) {
  ctx.body = await projectService.listProspectLevels(ctx.app.db, ctx.query);
}

async function prospectLevelOptions(ctx) {
  ctx.body = await projectService.prospectLevelOptions(ctx.app.db);
}

async function prospectLevelPackageOptions(ctx) {
  ctx.body = await projectService.prospectLevelPackageOptions(ctx.app.db);
}

async function createProspectLevel(ctx) {
  ctx.body = await projectService.createProspectLevel(ctx.app.db, ctx.request.body || {}, ctx.state.user);
  ctx.status = 201;
}

async function updateProspectLevel(ctx) {
  ctx.body = await projectService.updateProspectLevel(
    ctx.app.db, ctx.params.id, ctx.request.body || {}, ctx.state.user
  );
}

async function deleteProspectLevel(ctx) {
  ctx.body = await projectService.deleteProspectLevel(ctx.app.db, ctx.params.id, ctx.state.user);
}

async function listLeads(ctx) {
  ctx.body = await projectService.listLeads(ctx.app.db, ctx.query, ctx.state.user);
}

async function listLeadOwners(ctx) {
  ctx.body = await projectService.listLeadOwners(ctx.app.db, ctx.state.user);
}

async function leadQuizStats(ctx) {
  ctx.body = await projectService.leadQuizStats(ctx.app.db, ctx.query, ctx.state.user);
}

async function checkDuplicateLeads(ctx) {
  ctx.body = await projectService.checkDuplicateLeads(ctx.app.db, ctx.query, ctx.state.user);
}

async function createLead(ctx) {
  const lead = await projectService.createLead(ctx.app.db, ctx.request.body || {}, ctx.state.user);
  ctx.body = lead;
  ctx.status = 201;
  if (lead.duplicate_arbitration) {
    await notificationService.dispatch(ctx.app, {
      roles: ['store_manager'], storeId: lead.store_id,
      title: '线索重复机会待仲裁',
      content: `线索「${lead.contact_name}」（${lead.lead_no}）与客户 ${lead.duplicate_arbitration.customer_code || ''} 的在途商机重复，请判定是否属于同一业务机会。`,
      type: 'approval', bizType: 'lead_duplicate_arbitration', bizId: lead.duplicate_arbitration.id,
    });
  }
  // 管理员发布到公共池（待店长认领）时通知该门店全部店长
  if (lead.claim_stage === 'manager') {
    await notificationService.dispatch(ctx.app, {
      roles: ['store_manager'], storeId: lead.store_id,
      title: '公共池新线索待认领',
      content: `管理员发布了新线索「${lead.contact_name}」（${lead.lead_no}），请及时认领。`,
      type: 'lead', bizType: 'lead', bizId: lead.id,
    });
  }
}

async function claimLead(ctx) {
  const result = await projectService.claimLead(ctx.app.db, ctx.params.id, ctx.state.user);
  ctx.body = result;
  // 店员提交认领申请后通知本店店长审批
  if (result && result.status === 'pending' && result.claim_request_id) {
    await notificationService.dispatch(ctx.app, {
      roles: ['store_manager'], storeId: result.store_id,
      title: '线索认领申请待审批',
      content: `店员 ${result.requested_by_name} 申请认领线索「${result.contact_name}」（${result.lead_no}），请及时审批。`,
      type: 'lead', bizType: 'lead', bizId: result.lead_id,
    });
  }
}

async function getLeadDetail(ctx) {
  ctx.body = await projectService.getLeadDetail(ctx.app.db, ctx.params.id, ctx.state.user);
}

async function updateLead(ctx) {
  const lead = await projectService.updateLead(
    ctx.app.db, ctx.params.id, ctx.request.body || {}, ctx.state.user
  );
  ctx.body = lead;
  // 线索 Owner 变更（店长/管理员分配）：通知新负责人、线索提供人、创建人等全部干系人
  if (lead.owner_changed) {
    await notificationEvents.notifyLeadOwnerChanged(ctx.app, {
      lead,
      oldOwnerId: lead.previous_owner_user_id || null,
      newOwner: { id: lead.owner_user_id, name: lead.owner_user_name },
      operator: ctx.state.user,
    });
  }
}

async function getCommissionRule(ctx) {
  ctx.body = await commissionService.getRule(ctx.app.db, ctx.query, ctx.state.user);
}

async function putCommissionRule(ctx) {
  ctx.body = await commissionService.putRule(ctx.app.db, ctx.request.body || {}, ctx.state.user);
}

async function listCommissionRecords(ctx) {
  ctx.body = await commissionService.listRecords(ctx.app.db, ctx.query, ctx.state.user);
}

async function adjustCommission(ctx) {
  ctx.body = await commissionService.adjust(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
}

async function listCommissionAdjustments(ctx) {
  ctx.body = await commissionService.listAdjustments(
    ctx.app.db, Number(ctx.params.id), ctx.query, ctx.state.user
  );
}

// ---- 提成月度锁账：确认月度账单后锁定，跨月退款走退款月负向调整 ----
async function listCommissionMonthLocks(ctx) {
  ctx.body = await commissionService.listMonthLocks(ctx.app.db, ctx.query, ctx.state.user);
}

async function lockCommissionMonth(ctx) {
  ctx.body = await commissionService.lockMonth(ctx.app.db, ctx.request.body || {}, ctx.state.user);
}

async function unlockCommissionMonth(ctx) {
  ctx.body = await commissionService.unlockMonth(ctx.app.db, Number(ctx.params.id), ctx.state.user);
}

// ---- 商机维度提成结算 v2：商机关联订单映射 + 聚合结算 + 店长到账提成 ----
async function listProspectOrderLinks(ctx) {
  ctx.body = await prospectCommissionService.listOrderLinks(
    ctx.app.db, Number(ctx.params.id), ctx.state.user
  );
}
async function createProspectOrderLink(ctx) {
  ctx.body = await prospectCommissionService.createOrderLink(
    ctx.app.db, ctx.request.body || {}, ctx.state.user
  );
  ctx.status = 201;
}
async function removeProspectOrderLink(ctx) {
  ctx.body = await prospectCommissionService.removeOrderLink(
    ctx.app.db, Number(ctx.params.id), ctx.state.user
  );
}
async function previewCommissionSettlement(ctx) {
  ctx.body = await prospectCommissionService.previewSettlement(
    ctx.app.db, ctx.request.body || {}, ctx.state.user
  );
}
async function createCommissionSettlement(ctx) {
  ctx.body = await prospectCommissionService.settleProspect(
    ctx.app.db, ctx.request.body || {}, ctx.state.user
  );
  ctx.status = 201;
}
async function runCommissionMonth(ctx) {
  ctx.body = await prospectCommissionService.runMonth(
    ctx.app.db, ctx.request.body || {}, ctx.state.user, ctx.app
  );
}
async function listCommissionSettlements(ctx) {
  ctx.body = await prospectCommissionService.listSettlements(
    ctx.app.db, ctx.query, ctx.state.user
  );
}
async function getCommissionSettlement(ctx) {
  ctx.body = await prospectCommissionService.getSettlement(
    ctx.app.db, Number(ctx.params.id), ctx.state.user
  );
}
async function listManagerCommissions(ctx) {
  ctx.body = await prospectCommissionService.listManagerCommissions(
    ctx.app.db, ctx.query, ctx.state.user
  );
}

async function deleteLead(ctx) {
  ctx.body = await projectService.deleteLead(ctx.app.db, ctx.params.id, ctx.state.user);
}

async function syncLeadCustomer(ctx) {
  ctx.body = await projectService.syncLeadToCustomerProfile(
    ctx.app.db, ctx.params.id, ctx.state.user
  );
}

async function addLeadFollowup(ctx) {
  ctx.body = await projectService.addLeadFollowup(
    ctx.app.db, ctx.params.id, ctx.request.body || {}, ctx.state.user
  );
  ctx.status = 201;
}

// @deprecated 旧“线索直接转客户并虚构一条已成交商机”的侧门已停用（评审 P1-5）：
// 它绕过意愿问卷、线索完整度校验与重复商机仲裁，且会产生无订单的虚假成交与错误业绩。
// 统一正门：POST /leads/:id/qualify（问卷评分 → 合格商机）；
// 成交事实以订单为准：订单确认事务内自动赢单（sales/service.js syncProspectWonOnConfirm）。
// 路由暂时保留，仅为向旧版前端/脚本返回明确错误码，避免静默落入旧流程。
async function convertLead() {
  fail('lead_convert_deprecated_use_qualify', 410);
}

async function respondProspectConversion(ctx, result) {
  ctx.body = result;
  // 店员转化申请：落 pending 审批单，通知本店店长（admin 在审批中心同样可审）
  if (result && result.conversion_approval_required) {
    ctx.status = 202;
    await notificationService.dispatch(ctx.app, {
      roles: ['store_manager'], storeId: result.store_id,
      title: '线索转化商机申请待审批',
      content: `${ctx.state.user.name} 提交线索「${result.lead_no || result.lead_id}」转化商机申请`
        + `（问卷 ${result.quiz_total ?? '-'} 分，单号 ${result.request_no}），请审批；通过后自动创建商机。`,
      type: 'approval', bizType: 'prospect_conversion', bizId: result.request_id,
    });
    return;
  }
  if (result && result.requires_approval) {
    ctx.status = 200;
    if (result.new_approval) {
      await notificationService.dispatch(ctx.app, {
        roles: ['store_manager'], storeId: result.store_id,
        title: '重复商机待店长审批',
        content: `线索「${result.lead_no}」所属客户「${result.customer_name}」已有未成交商机 ${result.duplicate_prospect_no}，销售申请新增商机，请审批是否允许新增。`,
        type: 'approval', bizType: 'lead_duplicate_arbitration', bizId: result.arbitration_id,
      });
    }
    return;
  }
  ctx.status = 201;
}

async function qualifyLead(ctx) {
  const result = await prospectService.qualifyLead(
    ctx.app.db, ctx.params.id, ctx.request.body || {}, ctx.state.user
  );
  await respondProspectConversion(ctx, result);
}

async function updateProspectQuiz(ctx) {
  ctx.body = await prospectService.updateProspectQuiz(
    ctx.app.db, ctx.params.id, ctx.request.body || {}, ctx.state.user
  );
}

async function listDuplicateArbitrations(ctx) {
  ctx.body = await projectService.listDuplicateArbitrations(ctx.app.db, ctx.query, ctx.state.user);
}

async function handleReviewDuplicateArbitration(ctx, decision) {
  const result = await projectService.reviewDuplicateArbitration(
    ctx.app.db, Number(ctx.params.id), decision, ctx.request.body || {}, ctx.state.user
  );
  if (result.new_owner_user_id) {
    await notificationService.dispatch(ctx.app, {
      userIds: [result.new_owner_user_id],
      title: decision === 'duplicate' ? '线索被判为重复机会已关闭' : '线索被判为独立机会',
      content: decision === 'duplicate'
        ? `线索「${result.lead_no || ''}」与已有商机重复，已由店长关闭，不可再转为商机。`
        : `线索「${result.lead_no || ''}」已判定为独立业务机会，可继续跟进并转为商机。`,
      type: 'approval', bizType: 'lead_duplicate_arbitration', bizId: result.id,
    });
  }
  ctx.body = result;
}

async function closeDuplicateArbitration(ctx) {
  await handleReviewDuplicateArbitration(ctx, 'duplicate');
}

async function allowDuplicateArbitration(ctx) {
  await handleReviewDuplicateArbitration(ctx, 'independent');
}

async function getUserHandoverSummary(ctx) {
  ctx.body = await projectService.getUserHandoverSummary(
    ctx.app.db, Number(ctx.params.userId), ctx.state.user
  );
}

async function transferUserOwnership(ctx) {
  const result = await projectService.transferUserOwnership(
    ctx.app.db, ctx.request.body || {}, ctx.state.user
  );
  // 离职/调岗批量移交：通知移交双方（线索/商机/客户归属批量变更）
  if (result?.from?.id && result?.to?.id) {
    const t = result.transferred || {};
    const counts = `线索 ${t.leads ?? 0} 条、商机 ${t.prospects ?? 0} 个、客户 ${t.customers ?? 0} 个`;
    await notificationService.dispatch(ctx.app, {
      userIds: [result.from.id, result.to.id],
      title: '客户资源批量移交完成',
      content: `操作人 ${ctx.state.user.name} 已将 ${result.from.name} 名下资源（${counts}）批量移交给 ${result.to.name}，相关线索/商机 Owner 已统一变更，请做好交接。`,
      type: 'system', bizType: 'user_handover', bizId: result.from.id,
    });
  }
  ctx.body = result;
}

/** 线索/商机单对象移交：直移生效，或店长自移交转 admin 审批。 */
function transferObject(objectType, label) {
  return async function handler(ctx) {
    const body = ctx.request.body || {};
    const result = await transferService.createTransfer(ctx.app.db, {
      object_type: objectType,
      object_id: Number(ctx.params.id),
      to_user_id: body.to_user_id,
      reason: body.reason,
    }, ctx.state.user);
    if (result.approval_required) {
      await notificationService.dispatch(ctx.app, {
        roles: ['admin'],
        title: `${label}移交待系统管理员审批`,
        content: `店长 ${ctx.state.user.name} 发起${label}自移交申请（单号 #${result.request_id}）：${result.message}。审批通过后归属才变更，驳回则保留原归属。`,
        type: 'approval', bizType: 'ownership_transfer', bizId: result.request_id,
      });
      ctx.status = 202;
    } else {
      await notificationService.dispatch(ctx.app, {
        userIds: [result.owner_user_id].filter(Boolean),
        title: `${label}移交完成`,
        content: `操作人 ${ctx.state.user.name} 已将${label} #${result.object_id} 移交给你${body.reason ? `，原因：${body.reason}` : ''}。`,
        type: 'system', bizType: objectType, bizId: result.object_id,
      });
    }
    ctx.body = result;
  };
}
const transferLead = transferObject('lead', '线索');
const transferProspect = transferObject('prospect', '商机');

/** 未绑定商机的项目工单：提交店长审批申请，通过后才创建工单。 */
async function createProjectCreateRequest(ctx) {
  const result = await unboundProjectService.createProjectRequest(
    ctx.app.db, ctx.request.body || {}, ctx.state.user
  );
  await notificationService.dispatch(ctx.app, {
    roles: ['store_manager'], storeId: result.store_id || ctx.state.user.store_id,
    title: '无商机项目工单申请（待店长审批）',
    content: `${ctx.state.user.name} 提交未绑定商机的项目工单申请 ${result.request_no}（客户：${(ctx.request.body || {}).customer_name || '-'}），请审批，通过后正式建单。`,
    type: 'approval', bizType: 'project_create', bizId: result.id,
  });
  ctx.status = 202;
  ctx.body = result;
}

async function listCommissionPolicies(ctx) {
  ctx.body = await commissionRulePolicyService.listPolicies(ctx.app.db, ctx.query, ctx.state.user);
}
async function createCommissionPolicy(ctx) {
  ctx.body = await commissionRulePolicyService.createPolicy(ctx.app.db, ctx.request.body || {}, ctx.state.user);
  ctx.status = 201;
}
async function updateCommissionPolicy(ctx) {
  ctx.body = await commissionRulePolicyService.updatePolicy(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
}
async function deleteCommissionPolicy(ctx) {
  ctx.body = await commissionRulePolicyService.deletePolicy(ctx.app.db, Number(ctx.params.id), ctx.state.user);
}
async function runMonthlyCommissionJob(ctx) {
  const scheduledJobs = require('../common/scheduled-jobs');
  ctx.body = await scheduledJobs.runMonthlyCommissionJob(ctx.app, {
    rule_month: (ctx.request.body || {}).rule_month,
    triggeredBy: ctx.state.user,
  });
}

async function listProspects(ctx) {
  ctx.body = await prospectService.listProspects(ctx.app.db, ctx.query, ctx.state.user);
}

async function createProspect(ctx) {
  const body = ctx.request.body || {};
  const result = await prospectService.qualifyLead(
    ctx.app.db, body.lead_id, body, ctx.state.user
  );
  await respondProspectConversion(ctx, result);
}

async function getProspect(ctx) {
  ctx.body = await prospectService.getProspect(ctx.app.db, ctx.params.id, ctx.state.user);
}

async function updateProspect(ctx) {
  const result = await prospectService.updateProspect(
    ctx.app.db, ctx.params.id, ctx.request.body || {}, ctx.state.user
  );
  // 店员提交商机流失 → 已转店长审批申请，通知本店店长
  if (result && result.loss_approval_required) {
    await notificationService.dispatch(ctx.app, {
      roles: ['store_manager'], storeId: result.store_id,
      title: '商机流失申请（待店长审批）',
      content: `${ctx.state.user.name} 申请将商机「${result.name || result.prospect_no || ctx.params.id}」标记为已流失${ctx.request.body?.lost_reason ? `，原因：${ctx.request.body.lost_reason}` : ''}`,
      type: 'approval', bizType: 'prospect_loss', bizId: result.loss_request_id,
    });
    ctx.status = 202;
  }
  // 商机 Owner 变更：通知新/旧负责人、来源线索提供人、创建人等全部干系人
  if (result && result.owner_changed) {
    await notificationEvents.notifyProspectOwnerChanged(ctx.app, {
      prospect: result,
      oldOwnerId: result.previous_owner_user_id || null,
      newOwner: { id: result.owner_user_id, name: result.owner_user_name },
      operator: ctx.state.user,
      reason: ctx.request.body?.transfer_reason || '',
    });
  }
  ctx.body = result;
}

async function requestProspectLoss(ctx) {
  const result = await prospectService.updateProspect(
    ctx.app.db, ctx.params.id,
    { status: 'lost', lost_reason: ctx.request.body?.reason || ctx.request.body?.lost_reason },
    ctx.state.user
  );
  if (result && result.loss_approval_required) {
    await notificationService.dispatch(ctx.app, {
      roles: ['store_manager'], storeId: result.store_id,
      title: '商机流失申请（待店长审批）',
      content: `${ctx.state.user.name} 申请将商机「${result.name || result.prospect_no || ctx.params.id}」标记为已流失${ctx.request.body?.reason ? `，原因：${ctx.request.body.reason}` : ''}`,
      type: 'approval', bizType: 'prospect_loss', bizId: result.loss_request_id,
    });
    ctx.status = 202;
  }
  ctx.body = result;
}

async function winProspect(ctx) {
  ctx.body = await prospectService.winProspect(
    ctx.app.db, ctx.params.id, ctx.request.body || {}, ctx.state.user
  );
}

async function setProspectStatus(status) {
  return async function handler(ctx) {
    ctx.body = await prospectService.updateProspect(
      ctx.app.db, ctx.params.id, { status }, ctx.state.user
    );
  };
}

async function listRefunds(ctx) {
  ctx.body = await refundService.listRefunds(ctx.app.db, ctx.query, ctx.state.user);
}

async function createRefund(ctx) {
  const refund = await refundService.createRefund(ctx.app.db, ctx.request.body || {}, ctx.state.user);
  ctx.body = refund;
  ctx.status = 201;
  // 新退款申请进入店长初审待办（审批中心与客户退款抽屉同源处理）
  await notificationService.dispatch(ctx.app, {
    roles: ['store_manager'], storeId: Number(refund.store_id),
    title: '新客户退款申请待初审',
    content: `退款单 ${refund.refund_no} 申请金额 $${Number(refund.amount || 0).toFixed(2)}，请及时初审。`,
    type: 'approval', bizType: 'customer_refund', bizId: refund.id,
  });
}

function reviewRefund(action) {
  return async function handler(ctx) {
    const result = await refundService.reviewRefund(
      ctx.app.db, ctx.params.id, action, ctx.request.body || {}, ctx.state.user
    );
    ctx.body = result;
    const refundNo = result?.refund_no || `#${ctx.params.id}`;
    if (result?.status === 'pending_admin') {
      // 店长初审通过 → 管理员终审待办
      await notificationService.dispatch(ctx.app, {
        roles: ['admin'],
        title: '客户退款待管理员终审',
        content: `退款单 ${refundNo} 已通过店长初审，待管理员终审完成退款与提成冲正。`,
        type: 'approval', bizType: 'customer_refund', bizId: Number(ctx.params.id),
      });
    } else if (result?.status === 'completed' || result?.status === 'rejected') {
      // 终审完成或驳回 → 通知申请人
      if (result.requested_by) {
        await notificationService.dispatch(ctx.app, {
          userIds: [Number(result.requested_by)],
          title: result.status === 'completed' ? '退款已完成' : '退款申请已驳回',
          content: result.status === 'completed'
            ? `退款单 ${refundNo} 已终审完成，提成与优惠已按规则处理。`
            : `退款单 ${refundNo} 已被驳回，可在客户档案退款记录中查看原因或重新发起。`,
          type: 'approval', bizType: 'customer_refund', bizId: Number(ctx.params.id),
        });
      }
    }
  };
}

async function requestCustomerDelete(ctx) {
  const user = ctx.state.user;
  const result = await projectService.requestCustomerDelete(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, user
  );
  const content = `${user.name} 申请删除客户「${result.customer_name}」`;
  if (result.status === 'pending_admin') {
    await notificationService.dispatch(ctx.app, {
      roles: ['admin'],
      title: '客户删除申请（待管理员审批）', content, type: 'approval',
      bizType: 'customer_delete_request', bizId: result.id,
    });
  } else {
    await notificationService.dispatch(ctx.app, {
      roles: ['store_manager'], storeId: result.store_id,
      title: '客户删除申请（待店长审批）', content, type: 'approval',
      bizType: 'customer_delete_request', bizId: result.id,
    });
  }
  ctx.status = 201;
  ctx.body = result;
}

async function listCustomerDeleteRequests(ctx) {
  ctx.body = await projectService.listCustomerDeleteRequests(ctx.app.db, ctx.query, ctx.state.user);
}

async function approveCustomerDeleteRequest(ctx) {
  const result = await projectService.reviewCustomerDeleteRequest(
    ctx.app.db, Number(ctx.params.id), true, ctx.request.body || {}, ctx.state.user
  );
  if (result.status === 'pending_admin') {
    // 店长已通过，转系统管理员终审
    await notificationService.dispatch(ctx.app, {
      roles: ['admin'],
      title: '客户删除申请（待管理员终审）',
      content: `客户「${result.customer_name}」的删除申请已通过店长审批，待管理员终审`,
      type: 'approval', bizType: 'customer_delete_request', bizId: result.id,
    });
    await notificationService.dispatch(ctx.app, {
      userIds: [result.requested_by],
      title: '客户删除申请已通过店长审批',
      content: `您申请删除的客户「${result.customer_name}」已通过店长审批，等待管理员终审`,
      type: 'approval', bizType: 'customer_delete_request', bizId: result.id,
    });
  } else {
    await notificationService.dispatch(ctx.app, {
      userIds: [result.requested_by],
      title: '客户删除申请已通过',
      content: `您申请删除的客户「${result.customer_name}」已通过审批并删除`,
      type: 'approval', bizType: 'customer_delete_request', bizId: result.id,
    });
  }
  ctx.body = result;
}

async function rejectCustomerDeleteRequest(ctx) {
  const { remark } = ctx.request.body || {};
  const result = await projectService.reviewCustomerDeleteRequest(
    ctx.app.db, Number(ctx.params.id), false, ctx.request.body || {}, ctx.state.user
  );
  await notificationService.dispatch(ctx.app, {
    userIds: [result.requested_by],
    title: '客户删除申请已驳回',
    content: `您申请删除的客户「${result.customer_name}」已被驳回${remark ? `：${remark}` : ''}`,
    type: 'approval', bizType: 'customer_delete_request', bizId: result.id,
  });
  ctx.body = result;
}

async function listCustomerOwners(ctx) {
  ctx.body = await projectService.listCustomerOwners(ctx.app.db, ctx.query, ctx.state.user);
}

async function listCustomerLevelChangeRequests(ctx) {
  ctx.body = await projectService.listCustomerLevelChangeRequests(ctx.app.db, ctx.query, ctx.state.user);
}

async function approveCustomerLevelChangeRequest(ctx) {
  const result = await projectService.reviewCustomerLevelChangeRequest(
    ctx.app.db, Number(ctx.params.id), true, ctx.request.body || {}, ctx.state.user
  );
  await notificationService.dispatch(ctx.app, {
    userIds: [result.requested_by],
    title: '客户分级变更申请已通过',
    content: `客户「${result.customer_name}」的分级已调整为 ${result.new_level_name}`,
    type: 'approval', bizType: 'customer_level_change_request', bizId: result.id,
  });
  ctx.body = result;
}

async function rejectCustomerLevelChangeRequest(ctx) {
  const result = await projectService.reviewCustomerLevelChangeRequest(
    ctx.app.db, Number(ctx.params.id), false, ctx.request.body || {}, ctx.state.user
  );
  await notificationService.dispatch(ctx.app, {
    userIds: [result.requested_by],
    title: '客户分级变更申请已驳回',
    content: `客户「${result.customer_name}」的分级变更申请已被驳回`,
    type: 'approval', bizType: 'customer_level_change_request', bizId: result.id,
  });
  ctx.body = result;
}

async function listCustomerOwnerChangeRequests(ctx) {
  ctx.body = await projectService.listCustomerOwnerChangeRequests(ctx.app.db, ctx.query, ctx.state.user);
}

async function approveCustomerOwnerChangeRequest(ctx) {
  const result = await projectService.reviewCustomerOwnerChangeRequest(
    ctx.app.db, Number(ctx.params.id), true, ctx.request.body || {}, ctx.state.user
  );
  await notificationService.dispatch(ctx.app, {
    userIds: [result.requested_by],
    title: '客户所属销售变更申请已通过',
    content: `客户「${result.customer_name}」的所属销售已调整为 ${result.new_owner_name}`,
    type: 'approval', bizType: 'customer_owner_change_request', bizId: result.id,
  });
  ctx.body = result;
}

async function rejectCustomerOwnerChangeRequest(ctx) {
  const result = await projectService.reviewCustomerOwnerChangeRequest(
    ctx.app.db, Number(ctx.params.id), false, ctx.request.body || {}, ctx.state.user
  );
  await notificationService.dispatch(ctx.app, {
    userIds: [result.requested_by],
    title: '客户所属销售变更申请已驳回',
    content: `客户「${result.customer_name}」的所属销售变更申请已被驳回`,
    type: 'approval', bizType: 'customer_owner_change_request', bizId: result.id,
  });
  ctx.body = result;
}

async function createCustomer(ctx) {
  // 保留 role 供服务层判断管理员；store_id 取登录用户归属
  const actor = { ...ctx.state.user };
  ctx.body = await withTransaction(ctx.app.db, (conn) => projectService.createCustomer(conn, ctx.request.body || {}, actor));
  ctx.status = 201;
}

async function createOpportunity(ctx) {
  ctx.body = await projectService.createOpportunity(ctx.app.db, ctx.request.body || {}, ctx.state.user);
}

async function updateProjectBasics(ctx) {
  ctx.body = await projectService.updateProjectBasics(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
}

async function saveSurveyAppointment(ctx) {
  const result = await projectService.saveSurveyAppointment(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
  const project = await projectService.getProjectRaw(ctx.app.db, ctx.params.id);
  await notificationService.dispatch(ctx.app, {
    userIds: (project.engineers || []).map((item) => item.user_id),
    title: `勘测预约：${project.project_no}`,
    content: `客户 ${project.customer_name} 的勘测时间已安排为 ${result.scheduled_at}，请按时到场。`,
    type: 'project', bizType: 'survey_appointment', bizId: project.id,
  });
  ctx.body = result;
}

async function confirmSurveyAppointment(ctx) {
  ctx.body = await projectService.confirmSurveyAppointment(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
}

async function arriveSurveyAppointment(ctx) {
  ctx.body = await projectService.arriveSurveyAppointment(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
}

async function confirmSolution(ctx) {
  ctx.body = await projectService.confirmSolution(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
}

async function saveRequirementSheet(ctx) {
  ctx.body = await projectService.saveRequirementSheet(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
}

async function prescreenRequirement(ctx) {
  ctx.body = await projectService.prescreenRequirement(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
}

async function confirmRequirementSheet(ctx) {
  const result = await projectService.confirmRequirementSheet(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
  const project = await projectService.getProjectRaw(ctx.app.db, ctx.params.id);
  await notificationService.dispatch(ctx.app, {
    roles: ['store_manager'], storeId: project.store_id,
    title: `需求确认单已锁定：${project.project_no}`,
    content: `客户 ${project.customer_name} 已确认需求（版本 v${result.revision}），可安排现场勘测。`,
    type: 'project', bizType: 'requirement_sheet', bizId: project.id,
  });
  ctx.body = result;
}

async function saveComplianceCheck(ctx) {
  ctx.body = await projectService.saveComplianceCheck(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
}

async function confirmConstructionSchedule(ctx) {
  ctx.body = await projectService.confirmConstructionSchedule(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
}

async function confirmPaymentPlan(ctx) {
  ctx.body = await projectService.confirmPaymentPlan(
    ctx.app.db, Number(ctx.params.id), Number(ctx.params.planId), ctx.request.body || {}, ctx.state.user
  );
}

async function saveSafetyBriefing(ctx) {
  ctx.body = await projectService.saveSafetyBriefing(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
}

async function confirmSafetyBriefing(ctx) {
  ctx.body = await projectService.confirmSafetyBriefing(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
}

async function createChangeOrder(ctx) {
  ctx.body = await projectService.createChangeOrder(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
  ctx.status = 201;
}

async function confirmChangeOrder(ctx) {
  ctx.body = await projectService.confirmChangeOrder(
    ctx.app.db, Number(ctx.params.id), Number(ctx.params.changeId), ctx.request.body || {}, ctx.state.user
  );
}

async function rejectChangeOrder(ctx) {
  ctx.body = await projectService.rejectChangeOrder(
    ctx.app.db, Number(ctx.params.id), Number(ctx.params.changeId), ctx.request.body || {}, ctx.state.user
  );
}

async function settleProject(ctx) {
  const project = await projectService.getProjectRaw(ctx.app.db, ctx.params.id);
  const result = await projectService.settleProject(
    ctx.app.db, project.id, ctx.request.body || {}, ctx.state.user
  );
  await notificationService.dispatch(ctx.app, {
    roles: ['store_manager'], storeId: project.store_id,
    title: `项目已结清：${project.project_no}`,
    content: `客户 ${project.customer_name} 全款到账并完成验收，质保与回访已启动。`,
    type: 'project', bizType: 'project', bizId: project.id,
  });
  ctx.body = result;
}

async function completeFollowup(ctx) {
  ctx.body = await projectService.completeFollowup(
    ctx.app.db, Number(ctx.params.id), Number(ctx.params.followupId), ctx.request.body || {}, ctx.state.user
  );
}

async function saveSurvey(ctx) {
  ctx.body = await projectService.saveSurvey(ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user);
}

async function submitSurvey(ctx) {
  const result = await projectService.submitSurvey(ctx.app.db, Number(ctx.params.id), ctx.state.user);
  const project = await projectService.getProjectRaw(ctx.app.db, ctx.params.id);
  await notificationService.dispatch(ctx.app, {
    roles: ['store_manager'], storeId: project.store_id,
    title: `勘测已提交：${project.project_no}`,
    content: `客户 ${project.customer_name} 的勘测信息已由 ${ctx.state.user.name} 提交，可继续录入方案报价。`,
    type: 'project', bizType: 'project', bizId: project.id,
  });
  ctx.body = result;
}

async function getStructuralQuote(ctx) {
  ctx.body = await projectService.getStructuralQuote(ctx.app.db, Number(ctx.params.id), ctx.state.user);
}

async function saveStructuralQuote(ctx) {
  ctx.body = await projectService.saveStructuralQuote(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
}

async function submitStructuralQuote(ctx) {
  const result = await projectService.submitStructuralQuote(ctx.app.db, Number(ctx.params.id), ctx.state.user);
  const project = await projectService.getProjectRaw(ctx.app.db, ctx.params.id);
  await notificationService.dispatch(ctx.app, {
    roles: ['store_manager'], storeId: project.store_id,
    title: `结构工程报价待审批：${project.project_no}`,
    content: `${ctx.state.user.name} 提交了项目 ${project.project_no} 的结构工程报价，请审批。`,
    type: 'project', bizType: 'project', bizId: project.id,
  });
  ctx.body = result;
}

async function approveStructuralQuote(ctx) {
  ctx.body = await projectService.reviewStructuralQuote(
    ctx.app.db, Number(ctx.params.id), true, ctx.request.body || {}, ctx.state.user
  );
}

async function rejectStructuralQuote(ctx) {
  ctx.body = await projectService.reviewStructuralQuote(
    ctx.app.db, Number(ctx.params.id), false, ctx.request.body || {}, ctx.state.user
  );
}

async function getElectricalQuote(ctx) {
  ctx.body = await projectService.getElectricalQuote(ctx.app.db, Number(ctx.params.id), ctx.state.user);
}

async function saveElectricalQuote(ctx) {
  ctx.body = await projectService.saveElectricalQuote(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
}

async function submitElectricalQuote(ctx) {
  const result = await projectService.submitElectricalQuote(
    ctx.app.db, Number(ctx.params.id), ctx.state.user
  );
  const project = await projectService.getProjectRaw(ctx.app.db, ctx.params.id);
  await notificationService.dispatch(ctx.app, {
    roles: ['store_manager'], storeId: project.store_id,
    title: `电气工程报价待审批：${project.project_no}`,
    content: `${ctx.state.user.name} 提交了完整电气 BOM 与人天报价，请审批。`,
    type: 'project', bizType: 'electrical_quote', bizId: result.id,
  });
  ctx.body = result;
}

async function approveElectricalQuote(ctx) {
  ctx.body = await projectService.reviewElectricalQuote(
    ctx.app.db, Number(ctx.params.id), true, ctx.request.body || {}, ctx.state.user
  );
}

async function rejectElectricalQuote(ctx) {
  ctx.body = await projectService.reviewElectricalQuote(
    ctx.app.db, Number(ctx.params.id), false, ctx.request.body || {}, ctx.state.user
  );
}

async function listProjectPackages(ctx) {
  ctx.body = await projectService.listProjectPackages(ctx.app.db, ctx.params.id, ctx.state.user);
}

async function createProjectPackage(ctx) {
  ctx.body = await projectService.saveProjectPackage(
    ctx.app.db, ctx.params.id, ctx.request.body || {}, ctx.state.user
  );
  ctx.status = 201;
}

async function updateProjectPackage(ctx) {
  ctx.body = await projectService.saveProjectPackage(
    ctx.app.db, ctx.params.id, ctx.request.body || {}, ctx.state.user, ctx.params.packageId
  );
}

async function deleteProjectPackage(ctx) {
  ctx.body = await projectService.deleteProjectPackage(
    ctx.app.db, ctx.params.id, ctx.params.packageId, ctx.state.user
  );
}

async function createQuote(ctx) {
  const project = await projectService.getProjectRaw(ctx.app.db, ctx.params.id);
  const result = await projectService.createQuote(ctx.app.db, project.id, ctx.request.body || {}, ctx.state.user);
  await notificationService.dispatch(ctx.app, {
    roles: ['store_manager'], storeId: project.store_id,
    title: `报价待审批：${project.project_no}`,
    content: `${ctx.state.user.name} 提交了项目 ${project.project_no} 的报价，金额 ${result.final_amount}，请审批。`,
    type: 'project', bizType: 'project', bizId: project.id,
  });
  ctx.body = result;
}

async function approveQuote(ctx) {
  ctx.body = await projectService.approveQuote(
    ctx.app.db, Number(ctx.params.id), Number(ctx.params.quoteId), ctx.state.user
  );
}

async function signContract(ctx) {
  const project = await projectService.getProjectRaw(ctx.app.db, ctx.params.id);
  const result = await projectService.signContract(ctx.app.db, project.id, ctx.request.body || {}, ctx.state.user);
  await notificationService.dispatch(ctx.app, {
    roles: ['store_manager', 'store_clerk'], storeId: project.store_id,
    title: `合同待客户签字：${project.project_no}`,
    content: `合同 ${result.contract_no} 已创建，金额 ${result.amount}，请完成客户确认与签名附件。`,
    type: 'project', bizType: 'contract', bizId: result.id,
  });
  ctx.body = result;
}

async function confirmContract(ctx) {
  const project = await projectService.getProjectRaw(ctx.app.db, ctx.params.id);
  const result = await projectService.confirmContract(
    ctx.app.db, project.id, ctx.request.body || {}, ctx.state.user
  );
  await notificationService.dispatch(ctx.app, {
    roles: ['store_manager'], storeId: project.store_id,
    title: `合同待公司盖章：${project.project_no}`,
    content: `客户 ${result.customer_name} 已确认并签字，请上传公司盖章附件完成合同生效。`,
    type: 'approval', bizType: 'contract', bizId: result.id,
  });
  ctx.body = result;
}

async function stampContract(ctx) {
  const project = await projectService.getProjectRaw(ctx.app.db, ctx.params.id);
  const result = await projectService.stampContract(
    ctx.app.db, project.id, ctx.request.body || {}, ctx.state.user
  );
  await financeService.createReceivablesForPlans(ctx.app.db, project.id);
  await notificationService.dispatch(ctx.app, {
    roles: ['store_manager'], storeId: project.store_id,
    title: `合同已生效：${project.project_no}`,
    content: `合同金额 ${result.amount}，客户签字与公司盖章已完成，已生成定金/进度款/尾款收款计划。`,
    type: 'finance', bizType: 'project', bizId: project.id,
  });
  ctx.body = result;
}

async function assignConstruction(ctx) {
  const project = await projectService.getProjectRaw(ctx.app.db, ctx.params.id);
  const result = await projectService.assignConstruction(
    ctx.app.db, project.id, ctx.request.body || {}, ctx.state.user
  );
  await notificationService.dispatch(ctx.app, {
    userIds: [result.captain_user_id],
    title: `施工准备任务：${project.project_no}`,
    content: `客户 ${project.customer_name} 的项目已指派你为施工队长，请查看工期、里程碑和施工方法，完成技术交底确认。`,
    type: 'project', bizType: 'project', bizId: project.id,
  });
  ctx.body = result;
}

async function startConstruction(ctx) {
  const project = await projectService.getProjectRaw(ctx.app.db, ctx.params.id);
  const result = await projectService.startConstruction(ctx.app.db, project.id, ctx.request.body || {}, ctx.state.user);
  await notificationService.dispatch(ctx.app, {
    userIds: [result.captain_user_id],
    title: `新施工任务：${project.project_no}`,
    content: `客户 ${project.customer_name}（${project.customer_address || '地址待补'}）已指派你为施工队长。`,
    type: 'project', bizType: 'project', bizId: project.id,
  });
  ctx.body = result;
}

async function addConstructionLog(ctx) {
  ctx.body = await projectService.addConstructionLog(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
}

async function completeConstruction(ctx) {
  const project = await projectService.getProjectRaw(ctx.app.db, ctx.params.id);
  const result = await projectService.completeConstruction(ctx.app.db, project.id, ctx.request.body || {}, ctx.state.user);
  await notificationService.dispatch(ctx.app, {
    roles: ['store_manager'], storeId: project.store_id,
    title: `施工完成：${project.project_no}`,
    content: `客户 ${project.customer_name} 的项目已施工完成，请安排验收与并网资料上传。`,
    type: 'project', bizType: 'project', bizId: project.id,
  });
  ctx.body = result;
}

async function saveConstructionPreparation(ctx) {
  ctx.body = await projectService.saveConstructionPreparation(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
}

async function confirmConstructionPreparation(ctx) {
  const project = await projectService.getProjectRaw(ctx.app.db, ctx.params.id);
  const result = await projectService.confirmConstructionPreparation(
    ctx.app.db, project.id, ctx.state.user
  );
  await notificationService.dispatch(ctx.app, {
    roles: ['store_manager'], storeId: project.store_id,
    title: `施工准备已确认：${project.project_no}`,
    content: `施工队长 ${ctx.state.user.name} 已确认工期、里程碑、施工方法和技术交底，二期进度款到账后可开工。`,
    type: 'project', bizType: 'project', bizId: project.id,
  });
  ctx.body = result;
}

async function saveAssemblyTask(ctx) {
  ctx.body = await projectService.saveAssemblyTask(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
}

async function deleteAssemblyTask(ctx) {
  ctx.body = await projectService.deleteAssemblyTask(
    ctx.app.db, Number(ctx.params.id), Number(ctx.params.assemblyId), ctx.state.user
  );
}

async function saveCommissioningCheck(ctx) {
  ctx.body = await projectService.saveCommissioningCheck(
    ctx.app.db, Number(ctx.params.id), ctx.params.type, ctx.request.body || {}, ctx.state.user
  );
}

async function createTool(ctx) {
  ctx.body = await projectService.createTool(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
  ctx.status = 201;
}

async function borrowTool(ctx) {
  const project = await projectService.getProjectRaw(ctx.app.db, ctx.params.id);
  const result = await projectService.borrowTool(
    ctx.app.db, project.id, ctx.request.body || {}, ctx.state.user
  );
  if (project.captain_user_id) {
    await notificationService.dispatch(ctx.app, {
      userIds: [project.captain_user_id],
      title: `工具待送达：${project.project_no}`,
      content: `工具借用单 ${result.loan_no} 已登记，请送达现场后确认。`,
      type: 'project', bizType: 'tool_loan', bizId: result.id,
    });
  }
  ctx.body = result;
}

async function deliverTool(ctx) {
  ctx.body = await projectService.deliverTool(
    ctx.app.db, Number(ctx.params.id), Number(ctx.params.loanId), ctx.state.user
  );
}

async function returnTool(ctx) {
  ctx.body = await projectService.returnTool(
    ctx.app.db, Number(ctx.params.id), Number(ctx.params.loanId), ctx.request.body || {}, ctx.state.user
  );
}

async function saveCustomerTraining(ctx) {
  ctx.body = await projectService.saveCustomerTraining(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
}

async function confirmCustomerTraining(ctx) {
  ctx.body = await projectService.confirmCustomerTraining(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
}

async function createAcceptance(ctx) {
  const project = await projectService.getProjectRaw(ctx.app.db, ctx.params.id);
  const result = await projectService.createAcceptance(ctx.app.db, project.id, ctx.request.body || {}, ctx.state.user);
  await notificationService.dispatch(ctx.app, {
    roles: ['store_manager'], storeId: project.store_id,
    title: `验收完成：${project.project_no}`,
    content: `客户 ${project.customer_name} 已验收，并网状态：${result.grid_status}。`,
    type: 'project', bizType: 'project', bizId: project.id,
  });
  ctx.body = result;
}

async function dashboard(ctx) {
  // 各角色概览口径不同，统一在 dashboard 域内聚合，前端按协议通用渲染
  ctx.body = await dashboardService.overview(ctx.app.db, ctx.state.user);
}

function mount(router, app) {
  router.get('/pv/api/erp/project/customers', app.auth, storeTeam, listCustomers);
  router.get('/pv/api/erp/project/customers/check-duplicate', app.auth, storeTeam, checkCustomerDuplicates);
  router.get('/pv/api/erp/project/customers/:id/orders', app.auth, storeTeam, customerOrders);
  router.post('/pv/api/erp/project/customers', app.auth, storeTeam, createCustomer);
  router.patch('/pv/api/erp/project/customers/:id', app.auth, storeTeam, updateCustomer);
  router.delete('/pv/api/erp/project/customers/:id', app.auth, roles('admin'), deleteCustomer);

  // 客户退款：申请 → 店长审批 → 管理员终审
  router.get('/pv/api/erp/project/customer-refunds', app.auth, storeTeam, listRefunds);
  router.post('/pv/api/erp/project/customer-refunds', app.auth, storeTeam, createRefund);
  router.post('/pv/api/erp/project/customer-refunds/:id/approve', app.auth, managers, reviewRefund('approve'));
  router.post('/pv/api/erp/project/customer-refunds/:id/reject', app.auth, managers, reviewRefund('reject'));
  router.post('/pv/api/erp/project/customer-refunds/:id/complete', app.auth, roles('admin'), reviewRefund('approve'));

  // 客户删除申请与审批（店员/店长/管理员均可对全局客户发起；店员需店长+管理员，店长/管理员需管理员终审）
  router.post('/pv/api/erp/project/customers/:id/delete-request', app.auth, roles('store_clerk', 'store_manager', 'admin'), requestCustomerDelete);
  router.get('/pv/api/erp/project/customer-delete-requests', app.auth, managers, listCustomerDeleteRequests);
  router.post('/pv/api/erp/project/customer-delete-requests/:id/approve', app.auth, managers, approveCustomerDeleteRequest);
  router.post('/pv/api/erp/project/customer-delete-requests/:id/reject', app.auth, managers, rejectCustomerDeleteRequest);

  // 客户所属销售候选
  router.get('/pv/api/erp/project/customer-owners', app.auth, storeTeam, listCustomerOwners);

  // 客户分级变更审批（店员申请，店长审批；管理员可审批全部）
  router.get('/pv/api/erp/project/customer-level-change-requests', app.auth, managers, listCustomerLevelChangeRequests);
  router.post('/pv/api/erp/project/customer-level-change-requests/:id/approve', app.auth, managers, approveCustomerLevelChangeRequest);
  router.post('/pv/api/erp/project/customer-level-change-requests/:id/reject', app.auth, managers, rejectCustomerLevelChangeRequest);

  // 客户所属销售变更审批（店长申请，管理员审批）
  router.get('/pv/api/erp/project/customer-owner-change-requests', app.auth, roles('admin'), listCustomerOwnerChangeRequests);
  router.post('/pv/api/erp/project/customer-owner-change-requests/:id/approve', app.auth, roles('admin'), approveCustomerOwnerChangeRequest);
  router.post('/pv/api/erp/project/customer-owner-change-requests/:id/reject', app.auth, roles('admin'), rejectCustomerOwnerChangeRequest);

  // 商机等级：店员/店长只读，仅管理员可新增、修改、删除
  router.get('/pv/api/erp/project/prospect-levels', app.auth, storeTeam, listProspectLevels);
  router.get('/pv/api/erp/project/prospect-levels/options', app.auth, storeTeam, prospectLevelOptions);
  router.get('/pv/api/erp/project/prospect-levels/package-options', app.auth, storeTeam, prospectLevelPackageOptions);
  router.post('/pv/api/erp/project/prospect-levels', app.auth, roles('admin'), createProspectLevel);
  router.patch('/pv/api/erp/project/prospect-levels/:id', app.auth, roles('admin'), updateProspectLevel);
  router.delete('/pv/api/erp/project/prospect-levels/:id', app.auth, roles('admin'), deleteProspectLevel);

  // 线索：门店/负责人数据权限；跟进记录 + 转客户
  router.get('/pv/api/erp/project/leads', app.auth, storeTeam, listLeads);
  router.get('/pv/api/erp/project/leads/owners', app.auth, roles('store_manager', 'store_clerk', 'admin'), listLeadOwners);
  router.get('/pv/api/erp/project/leads/quiz-stats', app.auth, storeTeam, leadQuizStats);
  router.get('/pv/api/erp/project/leads/check-duplicate', app.auth, storeTeam, checkDuplicateLeads);
  router.post('/pv/api/erp/project/leads', app.auth, storeTeam, createLead);
  router.post('/pv/api/erp/project/leads/:id/claim', app.auth, roles('store_manager', 'store_clerk'), claimLead);
  router.post('/pv/api/erp/project/leads/:id/transfer', app.auth, transferManagers, transferLead);
  router.get('/pv/api/erp/project/leads/:id', app.auth, storeTeam, getLeadDetail);
  router.patch('/pv/api/erp/project/leads/:id', app.auth, storeTeam, updateLead);
  router.delete('/pv/api/erp/project/leads/:id', app.auth, storeTeam, deleteLead);
  router.post('/pv/api/erp/project/leads/:id/sync-customer', app.auth, storeTeam, syncLeadCustomer);
  router.post('/pv/api/erp/project/leads/:id/followups', app.auth, storeTeam, addLeadFollowup);
  // @deprecated 已停用，调用返回 410 lead_convert_deprecated_use_qualify；保留挂载仅为明确报错
  router.post('/pv/api/erp/project/leads/:id/convert', app.auth, storeTeam, convertLead);
  router.post('/pv/api/erp/project/leads/:id/qualify', app.auth, storeTeam, qualifyLead);

  // 提成规则按月配置；店长可仲裁贡献分配，所有调整保留前后快照
  router.get('/pv/api/erp/project/commission-rules', app.auth, storeTeam, getCommissionRule);
  router.put('/pv/api/erp/project/commission-rules', app.auth, roles('admin'), putCommissionRule);

  // 提成规则策略（长期/临时优先级、启停）：店长/店员仅查看本门店，维护仅管理员
  router.get('/pv/api/erp/project/commission-rule-policies', app.auth, storeTeam, listCommissionPolicies);
  router.post('/pv/api/erp/project/commission-rule-policies', app.auth, roles('admin'), createCommissionPolicy);
  router.patch('/pv/api/erp/project/commission-rule-policies/:id', app.auth, roles('admin'), updateCommissionPolicy);
  router.delete('/pv/api/erp/project/commission-rule-policies/:id', app.auth, roles('admin'), deleteCommissionPolicy);
  // 手动触发月度提成结算+账单通知（定时任务每月最后一天 23:59 自动执行；管理员可补跑）
  router.post('/pv/api/erp/project/commission-jobs/run-monthly', app.auth, roles('admin'), runMonthlyCommissionJob);
  router.get('/pv/api/erp/project/commissions', app.auth, storeTeam, listCommissionRecords);
  router.post('/pv/api/erp/project/commissions/:id/adjust', app.auth, managers, adjustCommission);
  router.get('/pv/api/erp/project/commissions/:id/adjustments', app.auth, storeTeam, listCommissionAdjustments);

  // 提成月度锁账（读：销售线；锁：店长/admin；解锁：仅 admin）
  router.get('/pv/api/erp/project/commission-month-locks', app.auth, storeTeam, listCommissionMonthLocks);
  router.post('/pv/api/erp/project/commission-month-locks', app.auth, managers, lockCommissionMonth);
  router.delete('/pv/api/erp/project/commission-month-locks/:id', app.auth, roles('admin'), unlockCommissionMonth);

  // 商机维度提成结算 v2：映射维护 / 试算 / 结算快照 / 月度批量 / 店长到账提成
  router.get('/pv/api/erp/project/prospects/:id/order-links', app.auth, storeTeam, listProspectOrderLinks);
  router.post('/pv/api/erp/project/prospect-order-links', app.auth, managers, createProspectOrderLink);
  router.delete('/pv/api/erp/project/prospect-order-links/:id', app.auth, managers, removeProspectOrderLink);
  router.post('/pv/api/erp/project/commission-settlements/preview', app.auth, storeTeam, previewCommissionSettlement);
  router.post('/pv/api/erp/project/commission-settlements/run-month', app.auth, managers, runCommissionMonth);
  router.post('/pv/api/erp/project/commission-settlements', app.auth, managers, createCommissionSettlement);
  router.get('/pv/api/erp/project/commission-settlements', app.auth, storeTeam, listCommissionSettlements);
  router.get('/pv/api/erp/project/commission-settlements/:id', app.auth, storeTeam, getCommissionSettlement);
  router.get('/pv/api/erp/project/manager-commissions', app.auth, storeTeam, listManagerCommissions);

  // 重复机会仲裁：同客户已有在途商机时由店长判定是否同一业务机会
  router.get('/pv/api/erp/project/lead-duplicate-arbitrations', app.auth, managers, listDuplicateArbitrations);
  router.post('/pv/api/erp/project/lead-duplicate-arbitrations/:id/close', app.auth, managers, closeDuplicateArbitration);
  router.post('/pv/api/erp/project/lead-duplicate-arbitrations/:id/allow', app.auth, managers, allowDuplicateArbitration);

  // 销售离职移交：未完成线索/商机与在服务客户批量转给同店接任销售
  router.get('/pv/api/erp/project/user-handover/:userId', app.auth, handoverManagers, getUserHandoverSummary);
  router.post('/pv/api/erp/project/user-handover', app.auth, handoverManagers, transferUserOwnership);

  // 商机：同门店可读，店员仅本人可写，成交自动转客户
  router.get('/pv/api/erp/project/prospects', app.auth, storeTeam, listProspects);
  router.post('/pv/api/erp/project/prospects', app.auth, storeTeam, createProspect);
  router.get('/pv/api/erp/project/prospects/:id', app.auth, storeTeam, getProspect);
  router.patch('/pv/api/erp/project/prospects/:id', app.auth, storeTeam, updateProspect);
  router.post('/pv/api/erp/project/prospects/:id/transfer', app.auth, transferManagers, transferProspect);
  router.patch('/pv/api/erp/project/prospects/:id/quiz', app.auth, storeTeam, updateProspectQuiz);
  router.post('/pv/api/erp/project/prospects/:id/win', app.auth, storeTeam, winProspect);
  router.post('/pv/api/erp/project/prospects/:id/lose', app.auth, storeTeam, requestProspectLoss);
  router.post('/pv/api/erp/project/prospects/:id/hold', app.auth, storeTeam, setProspectStatus('on_hold'));

  router.get('/pv/api/erp/project/projects', app.auth, listProjects);
  router.get('/pv/api/erp/project/dashboard', app.auth, dashboard);
  router.post('/pv/api/erp/project/opportunities', app.auth, storeTeam, createOpportunity);
  router.post('/pv/api/erp/project/project-create-requests', app.auth, storeTeam, createProjectCreateRequest);
  router.patch('/pv/api/erp/project/projects/:id', app.auth, storeTeam, updateProjectBasics);
  router.get('/pv/api/erp/project/projects/:id/operation-precheck', app.auth, roles('store_manager', 'store_clerk', 'admin'), projectOperationPrecheck);
  router.post('/pv/api/erp/project/projects/:id/cancel', app.auth, storeTeam, cancelProject);
  router.delete('/pv/api/erp/project/projects/:id', app.auth, roles('admin'), removeProject);
  router.get('/pv/api/erp/project/projects/:id', app.auth, getProjectDetail);

  router.post('/pv/api/erp/project/projects/:id/survey-appointment', app.auth, storeTeam, saveSurveyAppointment);
  router.post('/pv/api/erp/project/projects/:id/survey-appointment/confirm', app.auth, storeTeam, confirmSurveyAppointment);
  router.post('/pv/api/erp/project/projects/:id/survey-appointment/arrive', app.auth, surveyTeam, arriveSurveyAppointment);
  router.post('/pv/api/erp/project/projects/:id/survey', app.auth, surveyTeam, saveSurvey);
  router.post('/pv/api/erp/project/projects/:id/survey/submit', app.auth, surveyTeam, submitSurvey);
  router.post('/pv/api/erp/project/projects/:id/solution/confirm', app.auth, storeTeam, confirmSolution);
  router.post('/pv/api/erp/project/projects/:id/stages/:stage/open', app.auth, managers, openProjectStage);

  // 需求确认单、电话初筛与合规留档
  router.post('/pv/api/erp/project/projects/:id/requirement-sheet', app.auth, storeTeam, saveRequirementSheet);
  router.post('/pv/api/erp/project/projects/:id/requirement-sheet/prescreen', app.auth, storeTeam, prescreenRequirement);
  router.post('/pv/api/erp/project/projects/:id/requirement-sheet/confirm', app.auth, storeTeam, confirmRequirementSheet);
  router.post('/pv/api/erp/project/projects/:id/compliance',
    app.auth, roles('store_manager', 'store_clerk', 'structural_engineer'), saveComplianceCheck);

  router.get('/pv/api/erp/project/projects/:id/structural-quote', app.auth, roles('store_manager', 'store_clerk', 'electrical_engineer', 'structural_engineer'), getStructuralQuote);
  router.put('/pv/api/erp/project/projects/:id/structural-quote', app.auth, roles('store_manager', 'store_clerk', 'structural_engineer'), saveStructuralQuote);
  router.post('/pv/api/erp/project/projects/:id/structural-quote/submit', app.auth, roles('store_manager', 'store_clerk', 'structural_engineer'), submitStructuralQuote);
  router.post('/pv/api/erp/project/projects/:id/structural-quote/approve', app.auth, roles('store_manager'), approveStructuralQuote);
  router.post('/pv/api/erp/project/projects/:id/structural-quote/reject', app.auth, roles('store_manager'), rejectStructuralQuote);

  router.get('/pv/api/erp/project/projects/:id/electrical-quote', app.auth, roles('store_manager', 'store_clerk', 'electrical_engineer', 'structural_engineer'), getElectricalQuote);
  router.put('/pv/api/erp/project/projects/:id/electrical-quote', app.auth, roles('store_manager', 'store_clerk', 'electrical_engineer'), saveElectricalQuote);
  router.post('/pv/api/erp/project/projects/:id/electrical-quote/submit', app.auth, roles('store_manager', 'store_clerk', 'electrical_engineer'), submitElectricalQuote);
  router.post('/pv/api/erp/project/projects/:id/electrical-quote/approve', app.auth, managers, approveElectricalQuote);
  router.post('/pv/api/erp/project/projects/:id/electrical-quote/reject', app.auth, managers, rejectElectricalQuote);

  router.get('/pv/api/erp/project/projects/:id/packages', app.auth, listProjectPackages);
  router.post('/pv/api/erp/project/projects/:id/packages', app.auth, storeTeam, createProjectPackage);
  router.put('/pv/api/erp/project/projects/:id/packages/:packageId', app.auth, storeTeam, updateProjectPackage);
  router.delete('/pv/api/erp/project/projects/:id/packages/:packageId', app.auth, storeTeam, deleteProjectPackage);

  router.post('/pv/api/erp/project/projects/:id/quotes', app.auth, storeTeam, createQuote);
  router.post('/pv/api/erp/project/projects/:id/quotes/:quoteId/approve', app.auth, managers, approveQuote);

  router.post('/pv/api/erp/project/projects/:id/contract', app.auth, managers, signContract);
  router.post('/pv/api/erp/project/projects/:id/contract/customer-confirm', app.auth, storeTeam, confirmContract);
  router.post('/pv/api/erp/project/projects/:id/contract/stamp', app.auth, managers, stampContract);
  router.post('/pv/api/erp/project/projects/:id/payment-plans/:planId/confirm', app.auth, managers, confirmPaymentPlan);

  router.post('/pv/api/erp/project/projects/:id/construction/assign', app.auth, managers, assignConstruction);
  router.post('/pv/api/erp/project/projects/:id/construction', app.auth, managers, startConstruction);
  router.post('/pv/api/erp/project/projects/:id/construction/logs', app.auth, captains, addConstructionLog);
  router.post('/pv/api/erp/project/projects/:id/construction/complete', app.auth, captains, completeConstruction);
  router.put('/pv/api/erp/project/projects/:id/construction/preparation', app.auth, roles('structural_engineer', 'electrical_engineer'), saveConstructionPreparation);
  router.post('/pv/api/erp/project/projects/:id/construction/preparation/confirm', app.auth, captains, confirmConstructionPreparation);
  router.post('/pv/api/erp/project/projects/:id/construction/schedule/confirm', app.auth, captains, confirmConstructionSchedule);
  router.put('/pv/api/erp/project/projects/:id/safety-briefing',
    app.auth, roles('store_manager', 'construction_captain'), saveSafetyBriefing);
  router.post('/pv/api/erp/project/projects/:id/safety-briefing/confirm', app.auth, captains, confirmSafetyBriefing);
  router.post('/pv/api/erp/project/projects/:id/change-orders',
    app.auth, roles('store_manager', 'structural_engineer', 'electrical_engineer'), createChangeOrder);
  router.post('/pv/api/erp/project/projects/:id/change-orders/:changeId/confirm', app.auth, storeTeam, confirmChangeOrder);
  router.post('/pv/api/erp/project/projects/:id/change-orders/:changeId/reject', app.auth, managers, rejectChangeOrder);
  router.put('/pv/api/erp/project/projects/:id/assembly', app.auth, roles('store_manager', 'electrical_engineer'), saveAssemblyTask);
  router.delete('/pv/api/erp/project/projects/:id/assembly/:assemblyId', app.auth, roles('store_manager', 'electrical_engineer'), deleteAssemblyTask);
  router.put('/pv/api/erp/project/projects/:id/commissioning/:type', app.auth, roles('electrical_engineer'), saveCommissioningCheck);

  router.post('/pv/api/erp/project/projects/:id/tools', app.auth, managers, createTool);
  router.post('/pv/api/erp/project/projects/:id/tool-loans', app.auth, managers, borrowTool);
  router.post('/pv/api/erp/project/projects/:id/tool-loans/:loanId/deliver', app.auth, roles('store_manager', 'construction_captain'), deliverTool);
  router.post('/pv/api/erp/project/projects/:id/tool-loans/:loanId/return', app.auth, managers, returnTool);
  router.put('/pv/api/erp/project/projects/:id/training', app.auth, roles('electrical_engineer'), saveCustomerTraining);
  router.post('/pv/api/erp/project/projects/:id/training/confirm', app.auth, storeTeam, confirmCustomerTraining);

  router.post('/pv/api/erp/project/projects/:id/acceptance', app.auth, managers, createAcceptance);
  router.post('/pv/api/erp/project/projects/:id/settle', app.auth, managers, settleProject);
  router.post('/pv/api/erp/project/projects/:id/followups/:followupId/done', app.auth, storeTeam, completeFollowup);
}

module.exports = { mount };
