'use strict';

/**
 * 项目阶段流转：
 *   - 六个阶段与《光伏项目交付流程管理办法 v2》一致；
 *   - 阶段是否完成由系统按数据判定，给出未完成原因；
 *   - 阶段完成不会自动进入下一阶段，必须由店长手动“开启下一阶段”。
 * 兼容历史项目：未写入 project_stage_controls 时，按项目状态推断已开启的阶段。
 */

const { withTransaction } = require('../common/db');
const { record } = require('../common/audit');
const { fail, badRequest, notFound } = require('../common/http');

const STAGES = [
  {
    key: 'requirement', label: '信息收集', owner: '销售', defaultOpen: true,
    statuses: [],
  },
  {
    key: 'survey', label: '现场勘测', owner: '结构/电气工程师',
    statuses: ['surveying', 'surveyed'],
  },
  {
    key: 'quote_contract', label: '报价与签约', owner: '工程师/店长',
    statuses: ['quoted', 'contracted'],
  },
  {
    key: 'construction', label: '施工交付', owner: '施工组长/电气工程师',
    statuses: ['material_issued', 'constructing', 'constructed'],
  },
  {
    key: 'acceptance', label: '验收结清', owner: '店长/施工组长',
    statuses: ['accepted', 'grid_connected', 'settled'],
  },
  {
    key: 'aftersales', label: '售后服务', owner: '售后',
    statuses: [],
  },
];

const STAGE_MAP = new Map(STAGES.map((stage) => [stage.key, stage]));

function jsonList(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string' && value) {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function planPaid(plan) {
  if (!plan) return false;
  return plan.status === 'paid'
    || Number(plan.received_amount || 0) + 0.001 >= Number(plan.amount || 0);
}

function paymentState(plans) {
  const pick = (seq, name) => plans.find((plan) => Number(plan.seq) === seq || plan.name === name) || null;
  const deposit = pick(1, '定金');
  const final = pick(3, '尾款');
  return {
    deposit: planPaid(deposit),
    all: plans.length > 0 && plans.every((plan) => planPaid(plan)),
    final,
  };
}

/** 各阶段完成判定：返回未完成原因（前端按 code 翻译展示）。 */
function stageBlockers(bundle) {
  const project = bundle.project || {};
  const status = project.status;
  const plans = bundle.payment_plans || [];
  const payments = paymentState(plans);
  const requirement = bundle.requirement_sheet;
  const compliance = bundle.compliance_check;
  const appointment = bundle.survey_appointment;
  const preparation = bundle.construction_preparation;
  const solution = bundle.solution_confirmation;
  const quotes = bundle.quotes || [];
  const contract = bundle.contract;
  const construction = bundle.construction;
  const briefing = bundle.safety_briefing;
  const assembly = bundle.assembly_task;
  const assemblyList = bundle.assembly_tasks || (assembly ? [assembly] : []);
  const checks = bundle.commissioning_checks || [];
  const changes = bundle.change_orders || [];
  const acceptance = bundle.acceptance;
  const training = bundle.customer_training;
  const loans = bundle.tool_loans || [];
  const followups = bundle.followups || [];

  const passedChecks = new Set(checks.filter((row) => row.result === 'passed').map((row) => row.check_type));
  const missingChecks = ['wiring', 'inverter', 'battery', 'anti_backflow'].filter((type) => !passedChecks.has(type));

  const result = {
    requirement: [
      !(requirement && requirement.status === 'confirmed') && 'requirement_sheet_not_confirmed',
      requirement && requirement.prescreen_status !== 'passed' && 'requirement_prescreen_not_passed',
    ].filter(Boolean),
    survey: [
      !(appointment && appointment.status === 'confirmed') && 'survey_appointment_not_confirmed',
      !bundle.survey && 'survey_not_submitted',
      !compliance && 'compliance_not_checked',
      compliance && compliance.needs_permission && compliance.permission_status !== 'approved' && 'compliance_permission_pending',
      solution && solution.status !== 'confirmed' && 'solution_not_confirmed',
      !(preparation && preparation.schedule_confirmed_at) && 'construction_schedule_not_confirmed',
    ].filter(Boolean),
    quote_contract: [
      !quotes.some((quote) => quote.status === 'approved') && 'quote_not_approved',
      !(contract && contract.status === 'signed') && 'contract_not_signed',
      !payments.deposit && 'deposit_not_confirmed',
    ].filter(Boolean),
    construction: [
      !construction && 'construction_not_started',
      !(briefing && briefing.status === 'confirmed') && 'safety_briefing_not_confirmed',
      assemblyList.some((item) => !item.factory_test_passed) && 'factory_test_not_passed',
      missingChecks.length > 0 && 'commissioning_not_passed',
      changes.some((row) => row.status === 'pending_customer') && 'change_order_pending',
      !['constructed', 'accepted', 'grid_connected', 'settled'].includes(status) && 'construction_not_completed',
    ].filter(Boolean),
    acceptance: [
      !(acceptance && acceptance.result === 'passed') && 'acceptance_not_passed',
      !(training && training.customer_confirmed_at) && 'customer_training_not_confirmed',
      !payments.all && 'full_payment_not_confirmed',
      status !== 'settled' && 'project_not_settled',
      loans.some((loan) => !loan.returned_at) && 'tools_not_returned',
    ].filter(Boolean),
    aftersales: [
      followups.length === 0 && 'followups_not_scheduled',
      followups.some((row) => row.status !== 'done') && 'followups_pending',
    ].filter(Boolean),
  };
  return result;
}

/**
 * 计算阶段状态：completed（系统判定）/ in_progress（已开启且未完成）/ locked（未开启）。
 * 历史项目没有开闸记录时，按项目当前状态推断已开启，避免老数据被全部锁死。
 */
function computeStages(bundle, openedRows = []) {
  const project = bundle.project || {};
  const blockers = stageBlockers(bundle);
  const opened = new Map(openedRows.map((row) => [row.stage, row]));
  const stages = STAGES.map((stage) => {
    const reasons = blockers[stage.key] || [];
    const completed = reasons.length === 0;
    const openedRow = opened.get(stage.key);
    const legacyOpened = stage.defaultOpen || stage.statuses.includes(project.status);
    const isOpen = Boolean(openedRow) || legacyOpened;
    let state = 'locked';
    if (completed) state = 'completed';
    else if (isOpen) state = 'in_progress';
    return {
      key: stage.key,
      label: stage.label,
      owner: stage.owner,
      state,
      completed,
      opened: isOpen,
      blockers: reasons,
      opened_by_name: openedRow ? openedRow.opened_by_name : null,
      opened_at: openedRow ? openedRow.opened_at : null,
    };
  });
  const current = stages.find((stage) => stage.state === 'in_progress')
    || stages.find((stage) => stage.state !== 'completed')
    || stages[stages.length - 1];
  return { stages, current_stage: current ? current.key : null };
}

async function loadOpenedRows(db, projectId) {
  const [rows] = await db.query(
    'SELECT * FROM project_stage_controls WHERE project_id = ? ORDER BY id', [projectId]
  );
  return rows;
}

/** 阶段门禁：未开启的阶段不允许执行该阶段的关键操作。 */
async function assertStageOpen(db, projectId, stageKey) {
  if (!STAGE_MAP.has(stageKey)) badRequest('invalid_stage');
  const [rows] = await db.query('SELECT id, status FROM projects WHERE id = ? LIMIT 1', [projectId]);
  if (!rows.length) notFound('project_not_found');
  const [openedRows] = await db.query(
    'SELECT stage FROM project_stage_controls WHERE project_id = ?', [projectId]
  );
  if (openedRows.some((row) => row.stage === stageKey)) return;
  const stage = STAGE_MAP.get(stageKey);
  if (stage.defaultOpen || stage.statuses.includes(rows[0].status)) return;
  fail('stage_locked', 409, { stage: stageKey, stage_label: stage.label });
}

/** 店长开启下一阶段：上一阶段必须先由系统判定完成。 */
async function openStage(db, projectId, stageKey, bundle, actor) {
  const stage = STAGE_MAP.get(stageKey);
  if (!stage) badRequest('invalid_stage');
  const index = STAGES.findIndex((item) => item.key === stageKey);
  const openedRows = await loadOpenedRows(db, projectId);
  const progress = computeStages(bundle, openedRows);
  const target = progress.stages.find((item) => item.key === stageKey);
  if (target.opened) return { ...target, already_opened: true };
  const previous = index > 0 ? progress.stages[index - 1] : null;
  if (previous && !previous.completed) {
    fail('previous_stage_incomplete', 409, {
      previous_stage: previous.key,
      previous_stage_label: previous.label,
      blockers: previous.blockers,
    });
  }
  return withTransaction(db, async (conn) => {
    await conn.query(
      `INSERT INTO project_stage_controls (project_id, stage, status, opened_by, opened_by_name, opened_at)
       VALUES (?,?,'open',?,?,NOW())
       ON DUPLICATE KEY UPDATE opened_by = VALUES(opened_by), opened_by_name = VALUES(opened_by_name),
         opened_at = NOW(), status = 'open'`,
      [projectId, stageKey, actor.id, actor.name]
    );
    await record(conn, {
      module: 'project', entity: 'stage_control', entityId: projectId, action: 'open_stage',
      actor: { id: actor.id, name: actor.name }, after: { stage: stageKey, stage_label: stage.label },
    });
    return {
      key: stageKey, label: stage.label, owner: stage.owner, state: 'in_progress', opened: true,
      blockers: target.blockers, opened_by_name: actor.name, opened_at: new Date(),
    };
  });
}

module.exports = {
  STAGES, STAGE_MAP, stageBlockers, computeStages, loadOpenedRows, assertStageOpen, openStage,
};
