'use strict';

const { roles } = require('../common/auth');
const { withTransaction } = require('../common/db');
const { actorOf } = require('../common/http');
const projectService = require('./service');
const prospectService = require('./prospect-service');
const commissionService = require('./commission-service');
const refundService = require('./refund-service');
const financeService = require('../finance/service');
const inventoryService = require('../inventory/service');
const notificationService = require('../notification/service');

const storeTeam = roles('store_manager', 'store_clerk');
const managers = roles('store_manager');
const surveyTeam = roles('store_manager', 'store_clerk', 'electrical_engineer', 'structural_engineer');
const captains = roles('construction_captain');

async function listProjects(ctx) {
  ctx.body = await projectService.listProjects(ctx.app.db, ctx.query, ctx.state.user);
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
    ...bundle.quotes.map((quote) => quote.id),
    bundle.contract ? bundle.contract.id : null,
    bundle.acceptance ? bundle.acceptance.id : null,
    bundle.warranty ? bundle.warranty.id : null,
  ].filter(Boolean);
  const [audits] = await ctx.app.db.query(
    `SELECT id, module, entity, entity_id, action, actor_name, before_json, after_json, remark, created_at
     FROM audit_logs WHERE module = 'project' AND entity_id IN (${entityIds.map(() => '?').join(',')})
     ORDER BY id DESC LIMIT 100`,
    entityIds.map(String)
  );

  const fileConds = ["(biz_type = 'project' AND biz_id = ?)"];
  const fileParams = [id];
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

async function customerOrders(ctx) {
  ctx.body = await projectService.getCustomerOrders(ctx.app.db, Number(ctx.params.id), ctx.state.user);
}

async function listCustomers(ctx) {
  ctx.body = await projectService.listCustomers(ctx.app.db, ctx.query, ctx.state.user);
}

async function listProspectLevels(ctx) {
  ctx.body = await projectService.listProspectLevels(ctx.app.db, ctx.query);
}

async function prospectLevelOptions(ctx) {
  ctx.body = await projectService.prospectLevelOptions(ctx.app.db);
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
  // 店长把线索分配给店员时通知对应店员
  if (ctx.state.user.role === 'store_manager' && lead.owner_assigned_clerk_id) {
    await notificationService.dispatch(ctx.app, {
      userIds: [lead.owner_assigned_clerk_id],
      title: '线索已分配给你',
      content: `店长已将线索「${lead.contact_name}」（${lead.lead_no}）分配给你，请及时跟进。`,
      type: 'lead', bizType: 'lead', bizId: lead.id,
    });
  }
}

async function transferLead(ctx) {
  const lead = await projectService.transferLead(
    ctx.app.db, ctx.params.id, ctx.request.body || {}, ctx.state.user
  );
  ctx.body = lead;
  if (lead.owner_assigned_clerk_id) {
    await notificationService.dispatch(ctx.app, {
      userIds: [lead.owner_assigned_clerk_id],
      title: '线索已移交给你',
      content: `线索「${lead.contact_name}」（${lead.lead_no}）已移交给你跟进，请及时处理。`,
      type: 'lead', bizType: 'lead', bizId: lead.id,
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
    ctx.app.db, Number(ctx.params.id), ctx.state.user
  );
}

async function deleteLead(ctx) {
  ctx.body = await projectService.deleteLead(ctx.app.db, ctx.params.id, ctx.state.user);
}

async function addLeadFollowup(ctx) {
  ctx.body = await projectService.addLeadFollowup(
    ctx.app.db, ctx.params.id, ctx.request.body || {}, ctx.state.user
  );
  ctx.status = 201;
}

async function convertLead(ctx) {
  ctx.body = await projectService.convertLeadToCustomer(
    ctx.app.db, ctx.params.id, ctx.request.body || {}, ctx.state.user
  );
}

async function qualifyLead(ctx) {
  ctx.body = await prospectService.qualifyLead(
    ctx.app.db, ctx.params.id, ctx.request.body || {}, ctx.state.user
  );
  ctx.status = 201;
}

async function updateProspectQuiz(ctx) {
  ctx.body = await prospectService.updateProspectQuiz(
    ctx.app.db, ctx.params.id, ctx.request.body || {}, ctx.state.user
  );
}

async function listDuplicateArbitrations(ctx) {
  ctx.body = await projectService.listDuplicateArbitrations(ctx.app.db, ctx.query, ctx.state.user);
}

async function reviewDuplicateArbitration(decision) {
  return async function handler(ctx) {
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
  };
}

async function getUserHandoverSummary(ctx) {
  ctx.body = await projectService.getUserHandoverSummary(
    ctx.app.db, Number(ctx.params.userId), ctx.state.user
  );
}

async function transferUserOwnership(ctx) {
  ctx.body = await projectService.transferUserOwnership(
    ctx.app.db, ctx.request.body || {}, ctx.state.user
  );
}

async function listProspects(ctx) {
  ctx.body = await prospectService.listProspects(ctx.app.db, ctx.query, ctx.state.user);
}

async function createProspect(ctx) {
  const body = ctx.request.body || {};
  ctx.body = await prospectService.qualifyLead(
    ctx.app.db, body.lead_id, body, ctx.state.user
  );
  ctx.status = 201;
}

async function getProspect(ctx) {
  ctx.body = await prospectService.getProspect(ctx.app.db, ctx.params.id, ctx.state.user);
}

async function updateProspect(ctx) {
  ctx.body = await prospectService.updateProspect(
    ctx.app.db, ctx.params.id, ctx.request.body || {}, ctx.state.user
  );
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

async function updateCustomerStatus(ctx) {
  ctx.body = await projectService.updateCustomerStatus(
    ctx.app.db, ctx.params.id, ctx.request.body || {}, ctx.state.user
  );
}

async function listRefunds(ctx) {
  ctx.body = await refundService.listRefunds(ctx.app.db, ctx.query, ctx.state.user);
}

async function createRefund(ctx) {
  ctx.body = await refundService.createRefund(ctx.app.db, ctx.request.body || {}, ctx.state.user);
  ctx.status = 201;
}

async function reviewRefund(action) {
  return async function handler(ctx) {
    ctx.body = await refundService.reviewRefund(
      ctx.app.db, ctx.params.id, action, ctx.request.body || {}, ctx.state.user
    );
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
  await financeService.createReceivablesForPlans(ctx.app.db, project.id);
  await notificationService.dispatch(ctx.app, {
    roles: ['store_manager'], storeId: project.store_id,
    title: `合同已签订：${project.project_no}`,
    content: `合同金额 ${result.amount}，已生成定金/进度款/尾款收款计划，可安排领料施工。`,
    type: 'finance', bizType: 'project', bizId: project.id,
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
  const user = ctx.state.user;
  const [statuses, sales, receipts, lowStock, outstanding] = await Promise.all([
    projectService.statusSummary(ctx.app.db, user),
    require('../sales/service').todaySummary(ctx.app.db, user),
    financeService.todayReceiptsSummary(ctx.app.db, user),
    inventoryService.lowStock(ctx.app.db, user),
    financeService.outstandingSummary(ctx.app.db, user),
  ]);
  ctx.body = {
    statuses,
    sales_today: sales,
    receipts_today: receipts,
    low_stock: lowStock.length,
    low_stock_items: lowStock.slice(0, 5),
    outstanding: outstanding.total,
    outstanding_items: outstanding.items.slice(0, 5),
  };
}

function mount(router, app) {
  router.get('/pv/api/erp/project/customers', app.auth, storeTeam, listCustomers);
  router.get('/pv/api/erp/project/customers/:id/orders', app.auth, storeTeam, customerOrders);
  router.post('/pv/api/erp/project/customers', app.auth, storeTeam, createCustomer);
  router.patch('/pv/api/erp/project/customers/:id', app.auth, storeTeam, updateCustomer);
  router.patch('/pv/api/erp/project/customers/:id/status', app.auth, managers, updateCustomerStatus);
  router.delete('/pv/api/erp/project/customers/:id', app.auth, roles('admin'), deleteCustomer);

  // 客户退款：申请 → 店长审批 → 管理员终审
  router.get('/pv/api/erp/project/customer-refunds', app.auth, storeTeam, listRefunds);
  router.post('/pv/api/erp/project/customer-refunds', app.auth, storeTeam, createRefund);
  router.post('/pv/api/erp/project/customer-refunds/:id/approve', app.auth, managers, reviewRefund('approve'));
  router.post('/pv/api/erp/project/customer-refunds/:id/reject', app.auth, managers, reviewRefund('reject'));
  router.post('/pv/api/erp/project/customer-refunds/:id/complete', app.auth, roles('admin'), reviewRefund('approve'));

  // 客户删除申请与审批（店员/店长申请，店员需店长+管理员，店长需管理员）
  router.post('/pv/api/erp/project/customers/:id/delete-request', app.auth, roles('store_clerk', 'store_manager'), requestCustomerDelete);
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
  router.post('/pv/api/erp/project/prospect-levels', app.auth, roles('admin'), createProspectLevel);
  router.patch('/pv/api/erp/project/prospect-levels/:id', app.auth, roles('admin'), updateProspectLevel);
  router.delete('/pv/api/erp/project/prospect-levels/:id', app.auth, roles('admin'), deleteProspectLevel);

  // 线索：门店/负责人数据权限；跟进记录 + 转客户
  router.get('/pv/api/erp/project/leads', app.auth, storeTeam, listLeads);
  router.get('/pv/api/erp/project/leads/owners', app.auth, storeTeam, listLeadOwners);
  router.get('/pv/api/erp/project/leads/quiz-stats', app.auth, storeTeam, leadQuizStats);
  router.post('/pv/api/erp/project/leads', app.auth, storeTeam, createLead);
  router.post('/pv/api/erp/project/leads/:id/claim', app.auth, roles('store_manager', 'store_clerk'), claimLead);
  router.get('/pv/api/erp/project/leads/:id', app.auth, storeTeam, getLeadDetail);
  router.patch('/pv/api/erp/project/leads/:id', app.auth, storeTeam, updateLead);
  router.post('/pv/api/erp/project/leads/:id/transfer', app.auth, managers, transferLead);
  router.delete('/pv/api/erp/project/leads/:id', app.auth, storeTeam, deleteLead);
  router.post('/pv/api/erp/project/leads/:id/followups', app.auth, storeTeam, addLeadFollowup);
  router.post('/pv/api/erp/project/leads/:id/convert', app.auth, storeTeam, convertLead);
  router.post('/pv/api/erp/project/leads/:id/qualify', app.auth, storeTeam, qualifyLead);

  // 提成规则按月配置；店长可仲裁贡献分配，所有调整保留前后快照
  router.get('/pv/api/erp/project/commission-rules', app.auth, storeTeam, getCommissionRule);
  router.put('/pv/api/erp/project/commission-rules', app.auth, roles('admin'), putCommissionRule);
  router.get('/pv/api/erp/project/commissions', app.auth, storeTeam, listCommissionRecords);
  router.post('/pv/api/erp/project/commissions/:id/adjust', app.auth, managers, adjustCommission);
  router.get('/pv/api/erp/project/commissions/:id/adjustments', app.auth, storeTeam, listCommissionAdjustments);

  // 重复机会仲裁：同客户已有在途商机时由店长判定是否同一业务机会
  router.get('/pv/api/erp/project/lead-duplicate-arbitrations', app.auth, managers, listDuplicateArbitrations);
  router.post('/pv/api/erp/project/lead-duplicate-arbitrations/:id/close', app.auth, managers, reviewDuplicateArbitration('duplicate'));
  router.post('/pv/api/erp/project/lead-duplicate-arbitrations/:id/allow', app.auth, managers, reviewDuplicateArbitration('independent'));

  // 销售离职移交：未完成线索/商机与在服务客户批量转给同店接任销售
  router.get('/pv/api/erp/project/user-handover/:userId', app.auth, managers, getUserHandoverSummary);
  router.post('/pv/api/erp/project/user-handover', app.auth, managers, transferUserOwnership);

  // 商机：同门店可读，店员仅本人可写，成交自动转客户
  router.get('/pv/api/erp/project/prospects', app.auth, storeTeam, listProspects);
  router.post('/pv/api/erp/project/prospects', app.auth, storeTeam, createProspect);
  router.get('/pv/api/erp/project/prospects/:id', app.auth, storeTeam, getProspect);
  router.patch('/pv/api/erp/project/prospects/:id', app.auth, storeTeam, updateProspect);
  router.patch('/pv/api/erp/project/prospects/:id/quiz', app.auth, storeTeam, updateProspectQuiz);
  router.post('/pv/api/erp/project/prospects/:id/win', app.auth, storeTeam, winProspect);
  router.post('/pv/api/erp/project/prospects/:id/lose', app.auth, storeTeam, setProspectStatus('lost'));
  router.post('/pv/api/erp/project/prospects/:id/hold', app.auth, storeTeam, setProspectStatus('on_hold'));

  router.get('/pv/api/erp/project/projects', app.auth, listProjects);
  router.get('/pv/api/erp/project/dashboard', app.auth, dashboard);
  router.post('/pv/api/erp/project/opportunities', app.auth, storeTeam, createOpportunity);
  router.patch('/pv/api/erp/project/projects/:id', app.auth, storeTeam, updateProjectBasics);
  router.get('/pv/api/erp/project/projects/:id', app.auth, getProjectDetail);

  router.post('/pv/api/erp/project/projects/:id/survey', app.auth, surveyTeam, saveSurvey);
  router.post('/pv/api/erp/project/projects/:id/survey/submit', app.auth, surveyTeam, submitSurvey);

  router.get('/pv/api/erp/project/projects/:id/structural-quote', app.auth, roles('store_manager', 'electrical_engineer', 'structural_engineer'), getStructuralQuote);
  router.put('/pv/api/erp/project/projects/:id/structural-quote', app.auth, roles('structural_engineer'), saveStructuralQuote);
  router.post('/pv/api/erp/project/projects/:id/structural-quote/submit', app.auth, roles('structural_engineer'), submitStructuralQuote);
  router.post('/pv/api/erp/project/projects/:id/structural-quote/approve', app.auth, roles('store_manager'), approveStructuralQuote);
  router.post('/pv/api/erp/project/projects/:id/structural-quote/reject', app.auth, roles('store_manager'), rejectStructuralQuote);

  router.post('/pv/api/erp/project/projects/:id/quotes', app.auth, storeTeam, createQuote);
  router.post('/pv/api/erp/project/projects/:id/quotes/:quoteId/approve', app.auth, managers, approveQuote);

  router.post('/pv/api/erp/project/projects/:id/contract', app.auth, managers, signContract);

  router.post('/pv/api/erp/project/projects/:id/construction', app.auth, managers, startConstruction);
  router.post('/pv/api/erp/project/projects/:id/construction/logs', app.auth, captains, addConstructionLog);
  router.post('/pv/api/erp/project/projects/:id/construction/complete', app.auth, captains, completeConstruction);

  router.post('/pv/api/erp/project/projects/:id/acceptance', app.auth, managers, createAcceptance);
}

module.exports = { mount };
