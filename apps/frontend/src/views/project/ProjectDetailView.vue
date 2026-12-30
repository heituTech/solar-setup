<script setup>
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { get, post, patch, put, fileUrl } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import FileUploader from '@/components/FileUploader.vue';
import PackageSimulator from '@/components/PackageSimulator.vue';
import ScrollTable from '@/components/ScrollTable.vue';
import ProductPicker from '@/components/ProductPicker.vue';
import ProjectExecutionPanel from './ProjectExecutionPanel.vue';
import {
  money, STAGE_LABEL, STAGE_TYPE, QUOTE_STATUS, ISSUE_STATUS, PAY_STATUS, paymentMethodLabel,
} from '@/utils/format';
import { t } from '@/i18n';
import { filterProductsByRole, filterProductsByTag, filterSellableProducts } from '@/utils/materialCategory';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const id = Number(route.params.id);
const detail = ref(null);
const options = ref({ engineers: [], crews: [], products: [], packages: [], payment_methods: [] });
const loading = ref(false);
const tab = ref('overview');

const project = computed(() => detail.value?.project || {});
const survey = computed(() => detail.value?.survey || null);
const surveyAppointment = computed(() => detail.value?.survey_appointment || null);
const solutionConfirmation = computed(() => detail.value?.solution_confirmation || null);
const structuralQuote = computed(() => detail.value?.structural_quote || null);
const electricalQuote = computed(() => detail.value?.electrical_quote || null);
// 三类报价实时汇总（销售主材+售后 / 结构与施工 / 电气辅材），由后端 quote_summary 聚合
const quoteSummary = computed(() => detail.value?.quote_summary || null);
const quotes = computed(() => detail.value?.quotes || []);
const contract = computed(() => detail.value?.contract || null);
const plans = computed(() => detail.value?.payment_plans || []);
const construction = computed(() => detail.value?.construction || null);
const logs = computed(() => detail.value?.construction_logs || []);
const acceptance = computed(() => detail.value?.acceptance || null);
const warranty = computed(() => detail.value?.warranty || null);
const requirementSheet = computed(() => detail.value?.requirement_sheet || null);
const complianceCheck = computed(() => detail.value?.compliance_check || null);
const changeOrders = computed(() => detail.value?.change_orders || []);
const followups = computed(() => detail.value?.followups || []);
const finance = computed(() => detail.value?.finance || { receivables: [], receipts: [], costs: [], totals: {} });
const files = computed(() => detail.value?.files || []);
const audits = computed(() => detail.value?.audits || []);

// 勘测权限矩阵：结构/电气字段分别授权；其他干系人只读
const canEditSurveyStructural = computed(() => {
  if (['admin', 'store_manager', 'store_clerk'].includes(auth.role)) return true;
  if (auth.role !== 'structural_engineer') return false;
  return assignedEngineers.value.some(
    (item) => item.role_type === 'structural' && Number(item.user_id) === Number(auth.user?.id)
  ) || Number(project.value.surveyor_id) === Number(auth.user?.id);
});
const canEditSurveyElectrical = computed(() => {
  if (['admin', 'store_manager', 'store_clerk'].includes(auth.role)) return true;
  if (auth.role !== 'electrical_engineer') return false;
  return assignedEngineers.value.some(
    (item) => item.role_type === 'electrical' && Number(item.user_id) === Number(auth.user?.id)
  ) || Number(project.value.surveyor_id) === Number(auth.user?.id);
});
const canSurvey = computed(() => canEditSurveyStructural.value || canEditSurveyElectrical.value);
const materialProducts = computed(() => filterSellableProducts(
  filterProductsByRole(
    (options.value.products || []).filter((product) => product.product_type !== 'package'),
    auth.role
  ),
  auth.role
));
const canSell = computed(() => auth.canSell);
const canManage = computed(() => auth.isManager);
const canConstruct = computed(() => ['admin', 'construction_captain'].includes(auth.role));

// ---------------- 阶段流转 ----------------
const STAGE_STATE_LABEL = { completed: '已完成', in_progress: '进行中', locked: '未开启' };
const STAGE_STATE_TYPE = { completed: 'success', in_progress: 'primary', locked: 'info' };
const STAGE_BLOCKER_LABEL = {
  requirement_sheet_not_confirmed: '需求确认单未确认',
  requirement_prescreen_not_passed: '电话初筛未通过',
  survey_appointment_not_confirmed: '勘测预约未确认',
  survey_not_submitted: '勘测未提交',
  compliance_not_checked: '合规核查未留档',
  compliance_permission_pending: '产权或物业许可未取得',
  solution_not_confirmed: '客户未确认勘测后方案',
  construction_schedule_not_confirmed: '施工组长未确认排期',
  quote_not_approved: '报价未审批通过',
  contract_not_signed: '合同未签章生效',
  deposit_not_confirmed: '预付款未到账确认',
  construction_not_started: '未正式开工',
  safety_briefing_not_confirmed: '安全交底未确认',
  factory_test_not_passed: '电气箱出厂测试未通过',
  commissioning_not_passed: '调试检查未全部通过',
  change_order_pending: '存在未确认的现场变更单',
  construction_not_completed: '施工未报完工',
  acceptance_not_passed: '客户验收未通过',
  customer_training_not_confirmed: '客户培训未签字确认',
  full_payment_not_confirmed: '尾款未到账',
  project_not_settled: '项目未结清归档',
  tools_not_returned: '工具或余料未归还',
  followups_not_scheduled: '未生成回访计划',
  followups_pending: '回访未完成',
};
const stageFlow = computed(() => detail.value?.stage_flow || []);
const formatTime = (value) => (value ? String(value).replace('T', ' ').slice(0, 16) : '-');
function canOpenStage(stage, index) {
  if (!canManage.value || stage.state !== 'locked') return false;
  return index === 0 || Boolean((stageFlow.value[index - 1] || {}).completed);
}
async function openStage(stage) {
  await act(`/project/projects/${id}/stages/${stage.key}/open`, {}, t('阶段已开启'));
}

async function load() {
  loading.value = true;
  try {
    detail.value = await get(`/project/projects/${id}`);
    resetOpportunityForm();
    resetSurveyForm();
    resetRequirementForm();
    resetSolutionForm();
    resetAcceptanceForm();
    syncStructuralForm();
  } catch (error) {
    ElMessage.error(error.code === 'project_forbidden' ? t('无权查看该项目') : (error.message || t('加载失败')));
    router.replace('/projects');
  } finally { loading.value = false; }
}
async function loadOptions() { options.value = await get('/master/options'); }

// ---------------- 商机信息 ----------------
const opportunityForm = reactive({ capacity_kw: 0, has_grid_connection: null, customer_address: '', requirements: '' });
const GRID_CONNECTION_OPTIONS = [{ value: 1, label: '是' }, { value: 0, label: '否' }];
function gridConnectionLabel(value) {
  if (value === null || value === undefined || value === '') return '-';
  return Number(value) ? t('是') : t('否');
}
function resetOpportunityForm() {
  Object.assign(opportunityForm, {
    capacity_kw: Number(project.value.capacity_kw || 0),
    has_grid_connection: project.value.has_grid_connection === null || project.value.has_grid_connection === undefined
      ? null : Number(project.value.has_grid_connection),
    customer_address: project.value.customer_address || '',
    requirements: project.value.requirements || '',
  });
}
async function saveOpportunity() {
  if (opportunityForm.has_grid_connection === null || opportunityForm.has_grid_connection === undefined || opportunityForm.has_grid_connection === '') {
    return ElMessage.warning(t('请选择是否有电网接通'));
  }
  try {
    await patch(`/project/projects/${id}`, {
      capacity_kw: Number(opportunityForm.capacity_kw || 0),
      has_grid_connection: opportunityForm.has_grid_connection,
      customer_address: opportunityForm.customer_address,
      requirements: opportunityForm.requirements,
    });
    ElMessage.success(t('商机信息已保存'));
    await load();
  } catch (error) { ElMessage.error(error.message || t('操作失败')); }
}

const WORKFLOW_ERRORS = {
  engineer_store_forbidden: '该工程师未开通本项目门店服务权限',
  survey_appointment_required: '请先创建勘测预约',
  solution_confirmation_required: '请先由客户确认勘测后推荐方案',
  customer_signature_required: '请上传客户签字附件',
  company_stamp_required: '请上传公司盖章附件',
  progress_payment_required: '二期进度款未到账，不能开工',
  progress_payment_plan_required: '缺少二期进度款收款计划，不能开工',
  construction_preparation_confirmation_required: '施工队长尚未确认技术交底，不能开工',
  construction_assignment_required: '请先指派施工班组和队长',
  acceptance_checklist_not_passed: '验收通过前所有检查项必须合格',
  acceptance_customer_signature_required: '请上传客户验收签字附件',
  customer_training_confirmation_required: '请先完成客户培训及签字确认',
  stage_locked: '该阶段尚未开启，请先由店长开启上一阶段',
  previous_stage_incomplete: '上一阶段尚未完成，不能开启该阶段',
  invalid_stage: '阶段不存在',
  receipt_not_found: '收款单不存在',
  receipt_already_confirmed: '该收款单已确认',
  receipt_manager_confirm_only: '仅销售经理可确认收款',
  over_receipt: '收款金额超过应收余额',
  receivable_already_paid: '该应收已结清',
  receivable_not_found: '应收单不存在',
  invalid_amount: '收款金额无效',
  receivable_required: '缺少应收单',
  receipt_finance_only: '仅公司财务或系统管理员可录入收款',
};
function workflowError(error) {
  return WORKFLOW_ERRORS[error.code] ? t(WORKFLOW_ERRORS[error.code]) : (error.message || t('操作失败'));
}
async function act(path, payload, successText) {
  try {
    await post(path, payload);
    ElMessage.success(successText || t('操作成功'));
    await load();
    if (tab.value === 'issue') issuesTableRef.value?.reload();
  } catch (error) {
    ElMessage.error(workflowError(error));
  }
}

// ---------------- 勘测 ----------------
const appointmentForm = reactive({ scheduled_at: '', remark: '', customer_name: '' });
const arrivalRoles = computed(() => {
  if (auth.role === 'admin') return ['structural', 'electrical'];
  return assignedEngineers.value
    .filter((item) => Number(item.user_id) === Number(auth.user?.id))
    .map((item) => item.role_type);
});
function resetAppointmentForm() {
  Object.assign(appointmentForm, {
    scheduled_at: surveyAppointment.value?.scheduled_at || '',
    remark: surveyAppointment.value?.remark || '',
    customer_name: surveyAppointment.value?.customer_name || project.value.customer_name || '',
  });
}
async function saveAppointment() {
  if (!appointmentForm.scheduled_at) return ElMessage.warning(t('请选择勘测预约时间'));
  await act(`/project/projects/${id}/survey-appointment`, {
    scheduled_at: appointmentForm.scheduled_at, remark: appointmentForm.remark,
  }, t('勘测预约已保存'));
}
async function confirmAppointment() {
  await act(`/project/projects/${id}/survey-appointment/confirm`, {
    customer_name: appointmentForm.customer_name,
  }, t('客户已确认勘测时间'));
}
async function arriveAppointment(roleType) {
  await act(`/project/projects/${id}/survey-appointment/arrive`, { role_type: roleType }, t('工程师到场已登记'));
}

// ---------------- 需求确认单与电话初筛 ----------------
const requirementForm = reactive({
  appliancesText: '', daily_usage_kwh: 0, night_usage_kwh: 0, site_type: 'roof',
  has_main_power: false, meter_verified: false, meter_reference: '', capacity_kw: 0, summary: '',
  prescreen_note: '', confirm_channel: 'wechat', customer_name: '', signature_file_id: null,
});
const complianceForm = reactive({
  ownership_type: 'owner', needs_permission: false, permission_status: 'none',
  permission_file_id: null, note: '',
});
function applianceLines(value) {
  return String(value || '').split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
    const [name, qty, powerW, hours] = line.split(',').map((part) => part.trim());
    return { name, qty: Number(qty) || 1, power_w: Number(powerW) || 0, hours: Number(hours) || 0 };
  }).filter((item) => item.name);
}
function resetRequirementForm() {
  Object.assign(requirementForm, {
    appliancesText: (() => {
      const list = requirementSheet.value?.appliances;
      let rows = [];
      if (Array.isArray(list)) rows = list;
      else if (typeof list === 'string') { try { rows = JSON.parse(list); } catch { rows = []; } }
      return rows.map((item) => [item.name, item.qty, item.power_w, item.hours].join(',')).join('\n');
    })(),
    daily_usage_kwh: Number(requirementSheet.value?.daily_usage_kwh || 0),
    night_usage_kwh: Number(requirementSheet.value?.night_usage_kwh || 0),
    site_type: requirementSheet.value?.site_type || 'roof',
    has_main_power: Boolean(requirementSheet.value?.has_main_power),
    meter_verified: Boolean(requirementSheet.value?.meter_verified),
    meter_reference: requirementSheet.value?.meter_reference || '',
    capacity_kw: Number(requirementSheet.value?.capacity_kw || project.value.capacity_kw || 0),
    summary: requirementSheet.value?.summary || '',
    prescreen_note: requirementSheet.value?.prescreen_note || '',
    confirm_channel: requirementSheet.value?.confirm_channel || 'wechat',
    customer_name: requirementSheet.value?.customer_name || project.value.customer_name || '',
    signature_file_id: requirementSheet.value?.signature_file_id || null,
  });
  Object.assign(complianceForm, {
    ownership_type: complianceCheck.value?.ownership_type || 'owner',
    needs_permission: Boolean(complianceCheck.value?.needs_permission),
    permission_status: complianceCheck.value?.permission_status || 'none',
    permission_file_id: complianceCheck.value?.permission_file_id || null,
    note: complianceCheck.value?.note || '',
  });
}
async function saveRequirement() {
  await act(`/project/projects/${id}/requirement-sheet`, {
    appliances: applianceLines(requirementForm.appliancesText),
    daily_usage_kwh: Number(requirementForm.daily_usage_kwh),
    night_usage_kwh: Number(requirementForm.night_usage_kwh),
    site_type: requirementForm.site_type,
    has_main_power: requirementForm.has_main_power,
    meter_verified: requirementForm.meter_verified,
    meter_reference: requirementForm.meter_reference,
    capacity_kw: Number(requirementForm.capacity_kw),
    summary: requirementForm.summary,
  }, t('需求确认单已保存'));
}
async function prescreenRequirement(passed) {
  await act(`/project/projects/${id}/requirement-sheet/prescreen`, {
    passed, note: requirementForm.prescreen_note,
  }, passed ? t('电话初筛通过，可安排勘测') : t('已标记暂不具备勘测条件'));
}
async function confirmRequirement() {
  await act(`/project/projects/${id}/requirement-sheet/confirm`, {
    confirm_channel: requirementForm.confirm_channel,
    signature_file_id: requirementForm.signature_file_id,
    customer_name: requirementForm.customer_name || project.value.customer_name,
  }, t('客户已确认需求，需求版本已锁定'));
}
function onRequirementSignature(file) { requirementForm.signature_file_id = file.id; }
async function saveCompliance() {
  await act(`/project/projects/${id}/compliance`, { ...complianceForm }, t('合规核查已留档'));
}
function onComplianceFile(file) { complianceForm.permission_file_id = file.id; ElMessage.success(t('许可文件已上传')); }

const surveyForm = reactive({
  structural_engineer_id: null, electrical_engineer_id: null,
  survey_date: '', roof_types: ['color_steel'], roof_area: 0, roof_condition: '',
  construction_condition: 'unknown', structural_remarks: '',
  land_type: '', foundation_type: '', grid_distance: null,
  grid_phase: '三相', meter_no: '', remarks: '', photo_ids: [],
  dc_cable_product_id: null, dc_cable_length: 0,
  ac_cable_product_id: null, ac_cable_length: 0, electrical_remarks: '',
  site_types: ['roof'],
  // 结构材料 / 电气辅材明细：勘测工程师通过 ProductPicker 多选添加的物料清单
  structural_materials: [], electrical_materials: [],
  // 电气工程师必填：总开关位置照片、逆变器/电池摆放位置照片、是否需地下埋线
  main_switch_photo_ids: [], inverter_battery_photo_ids: [], underground_cabling: 'unknown',
});
// 勘测产品选择器：结构材料（固定 structural_material）与电气辅材（固定 electrical_auxiliary）
const structuralPickerVisible = ref(false);
const electricalPickerVisible = ref(false);
function onPickStructuralMaterial(row) {
  if (!row) return;
  if (surveyForm.structural_materials.some((item) => Number(item.product_id) === Number(row.id))) return;
  surveyForm.structural_materials.push({
    product_id: row.id,
    product_code: row.code || row.combo_code || row.product_code || '',
    product_name: row.name || row.combo_name || row.product_name || '',
    unit: row.unit || '', qty: 1,
  });
}
function onPickElectricalMaterial(row) {
  if (!row) return;
  if (surveyForm.electrical_materials.some((item) => Number(item.product_id) === Number(row.id))) return;
  surveyForm.electrical_materials.push({
    product_id: row.id,
    product_code: row.code || row.combo_code || row.product_code || '',
    product_name: row.name || row.combo_name || row.product_name || '',
    unit: row.unit || '', qty: 1,
  });
}
// 场地类型多选：屋顶/地面/水面可混合，用于控制场地与结构勘测字段显示
const surveySiteTypes = computed(() => {
  const raw = surveyForm.site_types;
  if (Array.isArray(raw) && raw.length) return raw;
  // 兼容旧单值字符串回显
  const legacy = surveyForm.site_type || detail.value?.requirement_sheet?.site_type || 'roof';
  return [legacy].flatMap((s) => String(s || 'roof').split(',').filter(Boolean));
});
const surveySiteType = computed(() => surveySiteTypes.value[0] || 'roof');
const canAssignSurvey = computed(() => ['admin', 'store_manager'].includes(auth.role));
const canEditElectrical = canEditSurveyElectrical;
const assignedEngineers = computed(() => detail.value?.engineers || []);
// 仅展示归属该项目门店的工程师（跨门店资源池按服务门店过滤）
const projectEngineers = computed(() => {
  const storeId = Number(project.value.store_id);
  return (options.value.engineers || []).filter((engineer) => {
    if (!storeId) return true;
    const storeIds = Array.isArray(engineer.store_ids) ? engineer.store_ids.map(Number) : [];
    return storeIds.includes(storeId);
  });
});
const structuralEngineers = computed(() => projectEngineers.value.filter((item) => item.type === 'structural'));
const electricalEngineers = computed(() => projectEngineers.value.filter((item) => item.type === 'electrical'));
const cableProducts = computed(() => {
  const cables = (options.value.products || []).filter((item) => item.category === 'cable');
  const sellable = filterSellableProducts(cables, auth.role);
  return auth.role === 'electrical_engineer'
    ? filterProductsByTag(sellable, 'electrical_auxiliary')
    : sellable;
});
function assignedEngineerOptionId(roleType) {
  const assigned = assignedEngineers.value.find((item) => item.role_type === roleType);
  if (!assigned) return null;
  const engineer = (options.value.engineers || []).find((item) => Number(item.user_id) === Number(assigned.user_id));
  return engineer ? engineer.id : null;
}
// photo_ids 是 MySQL JSON 列，驱动已返回数组；仅历史/字符串数据才需要再解析
function photoIdList(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string' || !value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}
function resetSurveyForm() {
  resetAppointmentForm();
  if (survey.value) {
    Object.assign(surveyForm, {
      structural_engineer_id: assignedEngineerOptionId('structural'),
      electrical_engineer_id: assignedEngineerOptionId('electrical'),
      survey_date: survey.value.survey_date || '',
      roof_types: String(survey.value.roof_type || 'color_steel')
        .split(',').filter((s) => ['concrete_flat', 'color_steel', 'tile', 'glazed_tile',
          'asphalt_shingle', 'metal_panel', 'other'].includes(s)),
      roof_area: Number(survey.value.roof_area || 0),
      roof_condition: survey.value.roof_condition || '',
      construction_condition: ['ready', 'need_reinforce', 'need_engineering', 'unknown']
        .includes(survey.value.construction_condition) ? survey.value.construction_condition : 'unknown',
      structural_remarks: survey.value.structural_remarks || '',
      grid_phase: survey.value.grid_phase === '单相' ? '单相' : '三相',
      land_type: survey.value.land_type || '', foundation_type: survey.value.foundation_type || '',
      grid_distance: survey.value.grid_distance === null || survey.value.grid_distance === undefined
        ? null : Number(survey.value.grid_distance),
      meter_no: survey.value.meter_no || '', remarks: survey.value.remarks || '',
      photo_ids: photoIdList(survey.value.photo_ids),
      dc_cable_product_id: survey.value.dc_cable_product_id || null,
      dc_cable_length: Number(survey.value.dc_cable_length || 0),
      ac_cable_product_id: survey.value.ac_cable_product_id || null,
      ac_cable_length: Number(survey.value.ac_cable_length || 0),
      electrical_remarks: survey.value.electrical_remarks || '',
      site_types: String(survey.value.site_type || detail.value?.requirement_sheet?.site_type || 'roof')
        .split(',').filter((s) => ['roof', 'ground', 'water', 'other'].includes(s)),
      structural_materials: photoIdList(survey.value.structural_materials),
      electrical_materials: photoIdList(survey.value.electrical_materials),
      main_switch_photo_ids: photoIdList(survey.value.main_switch_photo_ids),
      inverter_battery_photo_ids: photoIdList(survey.value.inverter_battery_photo_ids),
      underground_cabling: ['yes', 'no', 'unknown'].includes(survey.value.underground_cabling)
        ? survey.value.underground_cabling : 'unknown',
    });
    if (!surveyForm.site_types.length) surveyForm.site_types = ['roof'];
  }
}
// 独立保存指派：店长/管理员只提交工程师字段，后端发送邮件+系统消息
async function saveSurveyAssignment() {
  await act(`/project/projects/${id}/survey`, {
    structural_engineer_id: surveyForm.structural_engineer_id,
    electrical_engineer_id: surveyForm.electrical_engineer_id,
  }, t('指派已保存，工程师将收到通知'));
}
async function saveSurvey() {
  if (canEditSurveyStructural.value && !String(surveyForm.structural_remarks || '').trim()) {
    ElMessage.warning(t('请填写结构工程师备注（≤1000字）'));
    return;
  }
  if (canEditSurveyElectrical.value && !String(surveyForm.electrical_remarks || '').trim()) {
    ElMessage.warning(t('请填写电气勘测备注（≤1000字）'));
    return;
  }
  // 电气权限下必填：总开关照片、逆变器/电池位置照片、是否需地下埋线
  if (canEditSurveyElectrical.value) {
    if (!surveyForm.main_switch_photo_ids.length) {
      ElMessage.warning(t('请上传屋内电气总开关位置照片'));
      return;
    }
    if (!surveyForm.inverter_battery_photo_ids.length) {
      ElMessage.warning(t('请上传逆变器和电池摆放位置照片'));
      return;
    }
    if (!['yes', 'no'].includes(surveyForm.underground_cabling)) {
      ElMessage.warning(t('请选择是否需要地下埋线'));
      return;
    }
  }
  const payload = {
    ...surveyForm,
    site_type: (surveyForm.site_types || []).join(','),
    roof_type: (surveyForm.roof_types || []).join(','),
  };
  delete payload.site_types;
  delete payload.roof_types;
  if (!canAssignSurvey.value) {
    delete payload.structural_engineer_id;
    delete payload.electrical_engineer_id;
  }
  if (!canEditSurveyStructural.value) {
    // 非结构权限：丢弃结构字段，避免后端被覆盖
    for (const key of ['survey_date', 'site_type', 'roof_type', 'roof_area', 'roof_condition',
      'land_type', 'foundation_type', 'grid_distance', 'construction_condition',
      'structural_remarks', 'structural_materials', 'remarks', 'photo_ids']) {
      delete payload[key];
    }
  }
  if (!canEditSurveyElectrical.value) {
    for (const key of ['grid_phase', 'meter_no', 'dc_cable_product_id', 'dc_cable_length',
      'ac_cable_product_id', 'ac_cable_length', 'electrical_materials',
      'main_switch_photo_ids', 'inverter_battery_photo_ids',
      'underground_cabling', 'electrical_remarks']) {
      delete payload[key];
    }
  }
  await act(`/project/projects/${id}/survey`, payload, t('勘测信息已保存'));
}
function onSurveyPhoto(file) { surveyForm.photo_ids.push(file.id); }
function onMainSwitchPhoto(file) { surveyForm.main_switch_photo_ids.push(file.id); }
function onInverterBatteryPhoto(file) { surveyForm.inverter_battery_photo_ids.push(file.id); }

// ---------------- 勘测后方案推荐 ----------------
const solutionForm = reactive({ product_id: null, customer_name: '', remark: '' });
function resetSolutionForm() {
  Object.assign(solutionForm, {
    product_id: solutionConfirmation.value?.product_id || null,
    customer_name: solutionConfirmation.value?.customer_name || project.value.customer_name || '',
    remark: solutionConfirmation.value?.remark || '',
  });
}
async function confirmSolution(decision = 'confirmed') {
  if (!solutionForm.product_id) return ElMessage.warning(t('请选择推荐套餐'));
  await act(`/project/projects/${id}/solution/confirm`, { ...solutionForm, decision },
    decision === 'confirmed' ? t('客户已确认推荐方案') : t('推荐方案已驳回'));
}
function quoteRecommendedPackage() {
  const product = (options.value.packages || []).find((item) => Number(item.id) === Number(solutionForm.product_id));
  if (!product) return ElMessage.warning(t('请选择推荐套餐'));
  openQuote();
  openProjectPackageFromMaster(product.id);
}

// ---------------- 结构工程报价 ----------------
const STRUCTURAL_GROUPS = ['labor', 'purchased_material', 'inventory_material'];
const STRUCTURAL_GROUP_META = [
  { key: 'labor', label: '人天', qtyLabel: '人天数量' },
  { key: 'purchased_material', label: '外购材料', qtyLabel: '用量' },
  { key: 'inventory_material', label: '库存材料', qtyLabel: '用量' },
];
const STRUCTURAL_EDIT_STATUS = ['created', 'surveying', 'surveyed', 'quoted'];
const structuralForm = reactive({ labor: [], purchased_material: [], inventory_material: [], remark: '' });

const canEditStructural = computed(() => {
  if (!STRUCTURAL_EDIT_STATUS.includes(project.value.status)) return false;
  if (auth.role === 'admin') return true;
  // 销售代录：同店店长/店员可代为录入与提交（审批仍仅店长）
  if (['store_manager', 'store_clerk'].includes(auth.role)) return true;
  if (auth.role !== 'structural_engineer') return false;
  const assigned = assignedEngineers.value.some(
    (item) => item.role_type === 'structural' && Number(item.user_id) === Number(auth.user?.id)
  );
  const legacy = !assignedEngineers.value.length
    && Number(project.value.surveyor_id) === Number(auth.user?.id);
  return assigned || legacy;
});
const canApproveStructural = computed(() => ['admin', 'store_manager'].includes(auth.role));
const structuralSubmittable = computed(() => ['draft', 'rejected'].includes(structuralQuote.value?.status));
const structuralStatusLabel = computed(() => {
  const status = structuralQuote.value?.status;
  return t({ draft: '草稿', pending: '待店长审批', approved: '已通过', rejected: '已驳回' }[status] || '草稿');
});
const structuralStatusType = computed(() => ({
  draft: 'info', pending: 'warning', approved: 'success', rejected: 'danger',
}[structuralQuote.value?.status] || 'info'));

// 汇总面板使用的纯状态文案函数（支持任意来源报价行，不依赖当前已加载报价对象）
function quoteStatusLabelText(status) {
  return t({ draft: '草稿', pending: '待审批', approved: '已通过', rejected: '已驳回' }[status] || '草稿');
}
function structuralStatusLabelText(status) {
  return t({ draft: '草稿', pending: '待店长审批', submitted: '待店长审批', approved: '已通过', rejected: '已驳回' }[status] || '草稿');
}
function electricalStatusLabelText(status) {
  return t({ draft: '草稿', pending: '待店长审批', submitted: '待店长审批', approved: '已通过', rejected: '已驳回' }[status] || '草稿');
}

function syncStructuralForm() {
  const items = structuralQuote.value?.items || [];
  for (const group of STRUCTURAL_GROUPS) {
    structuralForm[group] = items.filter((item) => item.item_type === group).map((item) => ({
      item_type: group,
      name: item.name || '',
      spec: item.spec || '',
      unit: item.unit || '',
      qty: Number(item.qty || 0),
      unit_price: Number(item.unit_price || 0),
      product_id: item.product_id || null,
      remark: item.remark || '',
    }));
  }
  structuralForm.remark = structuralQuote.value?.remark || '';
}

function addStructuralRow(group) {
  structuralForm[group].push({
    item_type: group, name: '', spec: '', unit: group === 'labor' ? t('人天') : '',
    qty: 1, unit_price: 0, product_id: null, remark: '',
  });
}
function removeStructuralRow(group, index) { structuralForm[group].splice(index, 1); }
function selectStructuralProduct(row, productId) {
  const product = (options.value.products || []).find((item) => Number(item.id) === Number(productId));
  if (product) {
    Object.assign(row, {
      name: product.name,
      spec: product.model || product.code,
      unit: product.unit,
      unit_price: Number(product.sale_price || 0),
    });
  }
}
function structuralAmount(row) {
  return Math.round(Number(row.qty || 0) * Number(row.unit_price || 0) * 100) / 100;
}
function collectStructuralItems() {
  return STRUCTURAL_GROUPS.flatMap((group) => structuralForm[group]
    .filter((row) => String(row.name || '').trim())
    .map((row) => ({ ...row, item_type: group })));
}
async function saveStructuralDraft() {
  const items = collectStructuralItems();
  if (!items.length) return ElMessage.warning(t('请先填写结构报价明细'));
  try {
    await put(`/project/projects/${id}/structural-quote`, { items, remark: structuralForm.remark });
    ElMessage.success(t('结构报价已保存'));
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('操作失败'));
  }
}
async function submitStructural() {
  try {
    await post(`/project/projects/${id}/structural-quote/submit`, {});
    ElMessage.success(t('结构报价已提交店长审批'));
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('操作失败'));
  }
}
async function approveStructural() {
  try {
    await post(`/project/projects/${id}/structural-quote/approve`, {});
    ElMessage.success(t('结构报价已通过，已并入方案报价'));
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('操作失败'));
  }
}
async function rejectStructural() {
  try {
    const { value } = await ElMessageBox.prompt(t('请填写驳回原因'), t('驳回结构报价'), {
      inputPlaceholder: t('驳回原因'), confirmButtonText: t('确认驳回'), cancelButtonText: t('取消'),
    });
    await post(`/project/projects/${id}/structural-quote/reject`, { remark: value || '' });
    ElMessage.success(t('已驳回'));
    await load();
  } catch (error) {
    if (error !== 'cancel' && error !== 'close') ElMessage.error(error.message || t('操作失败'));
  }
}

// ---------------- 报价（项目订单：仅通过项目套餐订制，不写入产品主数据） ----------------
const quoteDialog = ref(false);
const quoteForm = reactive({ packages: [], discount_amount: 0, remark: '', down_ratio: 30, terms: 12 });
const precheckRows = ref([]);
const precheckOk = ref(true);
const precheckLoading = ref(false);
let precheckTimer = null;
const projectPackages = computed(() => detail.value?.project_packages || []);
const savedPackageOptions = computed(() => projectPackages.value
  .filter((pkg) => !quoteForm.packages.some((item) => Number(item.project_package_id) === Number(pkg.id))));

function packageAmount(item) {
  return Math.round(Number(item.qty || 0) * Number(item.unit_price || 0) * 100) / 100;
}
function openQuote() {
  quoteForm.packages = [];
  quoteForm.discount_amount = 0;
  quoteForm.remark = '';
  quoteForm.down_ratio = 30;
  quoteForm.terms = 12;
  precheckRows.value = [];
  precheckOk.value = true;
  quoteDialog.value = true;
}
const quoteTotal = computed(() => quoteForm.packages.reduce((sum, item) => sum + packageAmount(item), 0));
const quoteFinalAmount = computed(() => Math.round((quoteTotal.value - Number(quoteForm.discount_amount || 0)) * 100) / 100);
const quoteDownAmount = computed(() => Math.round(quoteFinalAmount.value * Number(quoteForm.down_ratio || 0)) / 100);
const quotePerPeriod = computed(() => {
  const terms = Number(quoteForm.terms || 0);
  if (!terms) return 0;
  return Math.round((quoteFinalAmount.value - quoteDownAmount.value) / terms * 100) / 100;
});

function addProjectPackageToQuote(pkg) {
  if (!pkg) return;
  const existing = quoteForm.packages.find((item) => Number(item.project_package_id) === Number(pkg.id));
  if (existing) {
    existing.qty = Number(existing.qty || 0) + 1;
    return;
  }
  quoteForm.packages.push({
    project_package_id: Number(pkg.id),
    package_no: pkg.package_no || '',
    name: pkg.name,
    spec: pkg.spec || pkg.name,
    unit_price: Number(pkg.total_amount || 0),
    qty: 1,
    items: pkg.items || [],
  });
}
const savedPackagePick = ref(null);
function chooseSavedPackage(id) {
  const pkg = projectPackages.value.find((item) => Number(item.id) === Number(id));
  if (pkg) addProjectPackageToQuote(pkg);
  savedPackagePick.value = null;
}

// 项目自定义套餐（复用产品主数据的套餐模拟器组件）
const projectPackageDialog = ref(false);
const projectPackageSaving = ref(false);
const projectPackageSimulatorRef = ref(null);
const projectPackageForm = ref({ name: '', name_en: '', name_km: '', spec: '' });
const projectPackageLines = ref([]);
const projectPackageExtraProducts = ref([]);

function resetProjectPackageForm() {
  projectPackageForm.value = { name: '', name_en: '', name_km: '', spec: '' };
  projectPackageLines.value = [];
  projectPackageExtraProducts.value = [];
}
function openProjectPackageCreate() {
  resetProjectPackageForm();
  projectPackageDialog.value = true;
}
async function openProjectPackageFromMaster(masterPackageId) {
  resetProjectPackageForm();
  projectPackageDialog.value = true;
  await nextTick();
  await projectPackageSimulatorRef.value?.applyTemplate(masterPackageId);
}
async function saveProjectPackage() {
  if (!projectPackageForm.value.name) return ElMessage.warning(t('请填写套餐名称'));
  if (!projectPackageLines.value.length) return ElMessage.warning(t('至少添加一个组件'));
  projectPackageSaving.value = true;
  try {
    const pkg = await post(`/project/projects/${id}/packages`, {
      ...projectPackageForm.value,
      lines: projectPackageLines.value.map((line, index) => ({
        component_product_id: line.component_product_id,
        qty: Number(line.qty),
        sort_order: index,
      })),
    });
    if (detail.value) {
      detail.value.project_packages = [pkg, ...(detail.value.project_packages || [])];
    }
    addProjectPackageToQuote(pkg);
    ElMessage.success(t('项目套餐已保存并加入报价'));
    projectPackageDialog.value = false;
  } catch (error) {
    ElMessage.error(error.code === 'combination_required'
      ? t('套餐至少包含一个产品组合')
      : (error.message || t('保存失败')));
  } finally {
    projectPackageSaving.value = false;
  }
}

function packageStockItems(pkg, multiplier = 1) {
  const stock = [];
  const items = Array.isArray(pkg.items) ? pkg.items : [];
  for (const line of items) {
    const lineQty = Number(line.qty || 0) * multiplier;
    const type = line.component_product_type;
    if (type === 'combination') {
      for (const member of line.component_members || []) {
        if (['service', 'service_package'].includes(member.product_type)) continue;
        stock.push({ product_id: Number(member.product_id), qty: Number(member.qty || 0) * lineQty });
      }
    } else if (['service', 'service_package'].includes(type)) {
      // 服务与服务组合不占库存
    } else if (line.component_product_id) {
      stock.push({ product_id: Number(line.component_product_id), qty: lineQty });
    }
  }
  return stock;
}

async function runPrecheck() {
  const items = [];
  for (const pkg of quoteForm.packages) {
    const qtyValue = Number(pkg.qty || 0);
    if (qtyValue <= 0) continue;
    const saved = projectPackages.value.find((row) => Number(row.id) === Number(pkg.project_package_id));
    const itemsSnapshot = (saved && Array.isArray(saved.items) && saved.items.length) ? saved.items : pkg.items;
    items.push(...packageStockItems({ items: itemsSnapshot }, qtyValue));
  }
  if (!items.length) { precheckRows.value = []; precheckOk.value = true; return; }
  precheckLoading.value = true;
  try {
    const result = await post('/inventory/precheck', { store_id: project.value.store_id, items });
    precheckRows.value = result.rows || [];
    precheckOk.value = Boolean(result.ok);
  } catch (error) {
    precheckRows.value = [];
  } finally { precheckLoading.value = false; }
}
watch(
  () => quoteForm.packages.map((item) => `${item.project_package_id}:${item.qty}`).join('|'),
  () => {
    if (!quoteDialog.value) return;
    clearTimeout(precheckTimer);
    precheckTimer = setTimeout(runPrecheck, 300);
  }
);
async function submitQuote() {
  const packages = quoteForm.packages
    .filter((item) => item.project_package_id && Number(item.qty) > 0)
    .map((item) => ({ project_package_id: item.project_package_id, qty: Number(item.qty) }));
  if (!packages.length) return ElMessage.warning(t('请至少添加一个套餐'));
  try {
    const result = await post(`/project/projects/${id}/quotes`, {
      packages,
      discount_amount: Number(quoteForm.discount_amount || 0),
      remark: quoteForm.remark,
      payment_terms: { down_ratio: Number(quoteForm.down_ratio), terms: Number(quoteForm.terms) },
    });
    ElMessage.success(t('报价已提交，版本 v{version}', { version: result.version }));
    quoteDialog.value = false;
    precheckRows.value = [];
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('操作失败'));
  }
}

// 报价单展示辅助
function quoteItemsOf(row) {
  if (Array.isArray(row.items)) return row.items;
  if (!row.items) return [];
  try { return JSON.parse(row.items); } catch { return []; }
}
function quoteItemAmount(item) {
  if (item.amount != null) return Number(item.amount);
  return Math.round(Number(item.qty || 0) * Number(item.unit_price || 0) * 100) / 100;
}
function paymentTermsOf(row) {
  const value = row.payment_terms;
  if (!value) return null;
  if (typeof value === 'string') {
    try { return JSON.parse(value); } catch { return null; }
  }
  return value;
}
const termsMap = computed(() => new Map(quotes.value.map((row) => [row.id, paymentTermsOf(row)])));
function termsOf(row) { return termsMap.value.get(row.id) || null; }
async function createSalesOrder(row) {
  try {
    const result = await post('/sales/orders/from-quote', { project_id: id, quote_id: row.id });
    ElMessage.success(t('销售订单已生成：{order_no}', { order_no: result.order_no }));
    await load();
  } catch (error) {
    if (error.code === 'insufficient_stock') {
      const shortages = (error.details?.rows || []).filter((line) => Number(line.shortage) > 0);
      const text = shortages.length
        ? shortages.map((line) => `${line.code} ${line.name}：${t('需求')} ${line.required} / ${t('可用')} ${line.available} / ${t('缺口')} ${line.shortage}`).join('\n')
        : t('库存不足');
      ElMessageBox.alert(text, t('存在库存缺口'), { type: 'warning', confirmButtonText: t('知道了') });
    } else {
      ElMessage.error(error.message || t('操作失败'));
    }
  }
}

// ---------------- 合同 ----------------
const contractForm = reactive({ amount: 0, deposit_ratio: 30, file_id: null, change_clause: '' });
const customerContractForm = reactive({ customer_name: '', customer_signature_file_id: null });
const stampForm = reactive({ signed_at: '', company_stamp_file_id: null });
async function signContract() {
  if (!contractForm.amount) return ElMessage.warning(t('请填写合同金额'));
  if (!contractForm.change_clause) return ElMessage.warning(t('请填写合同变更条款'));
  await act(`/project/projects/${id}/contract`, {
    ...contractForm, amount: Number(contractForm.amount),
  }, t('合同草稿已创建，待客户签字'));
  contractForm.file_id = null;
}
function onContractFile(file) { contractForm.file_id = file.id; ElMessage.success(t('合同文件已上传')); }
function onCustomerSignature(file) { customerContractForm.customer_signature_file_id = file.id; }
function onCompanyStamp(file) { stampForm.company_stamp_file_id = file.id; }
async function confirmContract() {
  await act(`/project/projects/${id}/contract/customer-confirm`, {
    customer_name: customerContractForm.customer_name || project.value.customer_name,
    customer_signature_file_id: customerContractForm.customer_signature_file_id,
  }, t('客户合同签字已确认'));
}
async function stampContract() {
  await act(`/project/projects/${id}/contract/stamp`, { ...stampForm }, t('合同已盖章生效，收款计划已生成'));
}
async function confirmPlan(row) {
  // 直接在确认环节录入实收金额（后端 confirmPaymentPlan 原生支持 received_amount），
  // 不再强制先走「财务录入收款 → 经理确认收据」前置核销（2026-12 P4）
  const remaining = Math.round(
    (Number(row.amount || 0) - Number(row.received_amount || 0)) * 100
  ) / 100;
  let value;
  try {
    const result = await ElMessageBox.prompt(
      t('请输入该期款项的实际到账金额'),
      t('确认到账：{name}', { name: row.name || '' }),
      {
        confirmButtonText: t('确认到账'),
        cancelButtonText: t('取消'),
        inputValue: String(remaining > 0 ? remaining : Number(row.amount || 0)),
        inputPattern: /^\d+(\.\d{1,2})?$/,
        inputErrorMessage: t('请输入正确的金额（最多两位小数）'),
      },
    );
    value = result.value;
  } catch {
    return; // 取消
  }
  const receivedAmount = Number(value);
  if (!Number.isFinite(receivedAmount) || receivedAmount <= 0) {
    return ElMessage.warning(t('实收金额必须大于 0'));
  }
  await act(
    `/project/projects/${id}/payment-plans/${row.id}/confirm`,
    { received_amount: receivedAmount },
    t('款项到账已确认'),
  );
}
async function settleProject() {
  try {
    await ElMessageBox.confirm(t('确认全款已到账并结清项目？结清后自动登记质保并生成回访计划。'), t('确认结清'), {
      confirmButtonText: t('确认'), cancelButtonText: t('取消'), type: 'warning',
    });
    await act(`/project/projects/${id}/settle`, {}, t('项目已结清，质保与回访已启动'));
  } catch (error) {
    if (error !== 'cancel' && error !== 'close') ElMessage.error(workflowError(error));
  }
}
const followupInputs = reactive({});
function followupInput(row) {
  if (!followupInputs[row.id]) followupInputs[row.id] = { generation_kwh: 0, feedback: '' };
  return followupInputs[row.id];
}
async function completeFollowup(row) {
  const input = followupInput(row);
  await act(`/project/projects/${id}/followups/${row.id}/done`, {
    generation_kwh: Number(input.generation_kwh || 0), feedback: input.feedback,
  }, t('回访记录已登记'));
}

// ---------------- 收款 ----------------
const receiveDialog = ref(false);
const receiveForm = reactive({ receivable_id: null, amount: 0, method: 'bank', received_at: '', remark: '' });
function receiptAvailable(row) {
  return Math.round((Number(row.amount) - Number(row.received_amount) - Number(row.pending_amount || 0)) * 100) / 100;
}
function openReceive(row) {
  const available = receiptAvailable(row);
  if (available <= 0.001) return ElMessage.warning(t('该应收已有待确认收款'));
  receiveForm.receivable_id = row.id;
  receiveForm.amount = available;
  receiveForm.method = 'bank';
  receiveForm.received_at = '';
  receiveForm.remark = '';
  receiveDialog.value = true;
}
async function submitReceive() {
  await act('/finance/receipts', { ...receiveForm, amount: Number(receiveForm.amount) }, t('收款已录入，待销售经理确认'));
  receiveDialog.value = false;
}
async function confirmReceipt(row) {
  await act(`/finance/receipts/${row.id}/confirm`, {}, t('收款已确认'));
}

// ---------------- 领料 ----------------
const issuesTableRef = ref(null);
function fetchIssues({ page, page_size, sort_by, sort_order }) {
  const params = new URLSearchParams({ page, page_size, project_id: id });
  if (sort_by && sort_order) { params.set('sort_by', sort_by); params.set('sort_order', sort_order); }
  return get(`/inventory/issues?${params.toString()}`);
}
const issueDialog = ref(false);
const issueForm = reactive({ items: [], remark: '' });
function openIssue() { issueForm.items = [{ product_id: null, qty: 1 }]; issueForm.remark = ''; issueDialog.value = true; }
async function submitIssue() {
  const items = issueForm.items.filter((item) => item.product_id && Number(item.qty) > 0);
  if (!items.length) return ElMessage.warning(t('请选择领料产品'));
  await act('/inventory/issues', { project_id: id, items, remark: issueForm.remark }, t('领料申请已提交'));
  issueDialog.value = false;
}
const returnDialog = ref(false);
const returnForm = reactive({ issue: null, items: [], remark: '' });
function openReturn(issue) {
  returnForm.issue = issue;
  returnForm.items = (issue.items || []).map((line) => ({ product_id: line.product_id, product_name: line.product_name, qty: 0, max: Number(line.qty) }));
  returnForm.remark = '';
  returnDialog.value = true;
}
async function submitReturn() {
  const items = returnForm.items.filter((item) => Number(item.qty) > 0);
  if (!items.length) return ElMessage.warning(t('请填写退回数量'));
  await act(`/inventory/issues/${returnForm.issue.id}/return`, { items, remark: returnForm.remark }, t('余料已退回'));
  returnDialog.value = false;
}

// ---------------- 施工 ----------------
const constructionForm = reactive({ crew_id: null, captain_user_id: null, start_date: '' });
async function assignConstruction() {
  if (!constructionForm.crew_id && !constructionForm.captain_user_id) return ElMessage.warning(t('请选择施工班组或队长'));
  await act(`/project/projects/${id}/construction/assign`, { ...constructionForm }, t('施工队长已指派，待技术交底'));
}
async function startConstruction() {
  await act(`/project/projects/${id}/construction`, { start_date: constructionForm.start_date }, t('项目已开工'));
}
const logForm = reactive({ content: '', progress: 0, log_date: '' });
async function addLog() {
  if (!logForm.content) return ElMessage.warning(t('请填写施工日志'));
  await act(`/project/projects/${id}/construction/logs`, { ...logForm, progress: Number(logForm.progress) }, t('施工日志已提交'));
  logForm.content = ''; logForm.progress = 0;
}
async function completeConstruction() {
  try {
    await ElMessageBox.confirm(t('确认施工已完成？'), t('提示'), {
      confirmButtonText: t('确认'), cancelButtonText: t('取消'), type: 'warning',
    });
    await act(`/project/projects/${id}/construction/complete`, {}, t('施工已完成'));
  } catch (error) { if (error !== 'cancel') ElMessage.error(error.message); }
}

// ---------------- 验收 ----------------
const acceptanceForm = reactive({
  result: 'passed', grid_status: 'pending', grid_connection_no: '', remark: '', doc_ids: [],
  checklist: [], customer_name: '', customer_signature_file_id: null,
});
function resetAcceptanceForm() {
  let checklist = acceptance.value?.checklist || [];
  if (!Array.isArray(checklist)) {
    try { checklist = JSON.parse(checklist || '[]'); } catch { checklist = []; }
  }
  Object.assign(acceptanceForm, {
    result: acceptance.value?.result || 'passed', grid_status: acceptance.value?.grid_status || 'pending',
    grid_connection_no: acceptance.value?.grid_connection_no || '', remark: acceptance.value?.remark || '',
    doc_ids: [], checklist: checklist.length ? checklist : [
      { name: t('设备与安装质量'), passed: false, remark: '' },
      { name: t('系统运行与安全'), passed: false, remark: '' },
      { name: t('客户资料与培训'), passed: false, remark: '' },
    ],
    customer_name: acceptance.value?.customer_name || project.value.customer_name || '',
    customer_signature_file_id: acceptance.value?.customer_signature_file_id || null,
  });
}
async function submitAcceptance() {
  await act(`/project/projects/${id}/acceptance`, { ...acceptanceForm }, t('验收信息已提交'));
}
function onAcceptanceDoc(file) { acceptanceForm.doc_ids.push(file.id); }
function onAcceptanceSignature(file) { acceptanceForm.customer_signature_file_id = file.id; }

function onIssueCreated() { load(); }

onMounted(async () => { await loadOptions(); await load(); resetSurveyForm(); });
</script>

<template>
  <div class="page" v-loading="loading">
    <div class="page-header">
      <el-button text @click="router.push('/projects')">← {{ $t('返回列表') }}</el-button>
      <div style="flex:1"></div>
      <el-tag v-if="detail" :type="STAGE_TYPE[project.status]" size="large">{{ $t(STAGE_LABEL[project.status]) }}</el-tag>
    </div>

    <template v-if="detail">
      <div class="detail-head">
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
          <div style="font-size:18px;font-weight:600">{{ project.project_no }}</div>
          <div>{{ project.customer_name }}</div>
          <div class="muted">{{ project.customer_phone }}</div>
          <div class="muted">{{ project.customer_address }}</div>
        </div>
        <div class="muted mt8">
          {{ $t('门店：{store}｜销售：{sales}｜勘测：{surveyor}｜队长：{captain}｜合同金额：{amount}', { store: project.store_name, sales: project.sales_user_name || '-', surveyor: project.surveyor_name || '-', captain: project.captain_name || '-', amount: money(project.contract_amount) }) }}
        </div>
      </div>

      <el-card class="mt12" shadow="never">
        <template #header>
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
            <span>{{ $t('项目阶段流转') }}</span>
            <span class="muted">{{ $t('系统判定阶段完成后，由店长手动开启下一阶段') }}</span>
          </div>
        </template>
        <div class="stage-track">
          <div v-for="(stage, index) in stageFlow" :key="stage.key" class="stage-block">
            <div class="stage-item" :class="stage.state">
              <div class="stage-index">{{ index + 1 }}</div>
              <div class="stage-body">
                <div class="stage-name">{{ $t(stage.label) }}</div>
                <div class="muted stage-owner">{{ $t(stage.owner) }}</div>
                <el-tag size="small" :type="STAGE_STATE_TYPE[stage.state]">{{ $t(STAGE_STATE_LABEL[stage.state]) }}</el-tag>
                <div v-if="stage.state !== 'completed' && stage.blockers.length" class="stage-blockers muted">
                  {{ $t('未完成：{items}', { items: stage.blockers.map((key) => $t(STAGE_BLOCKER_LABEL[key] || key)).join('、') }) }}
                </div>
                <el-button v-if="canOpenStage(stage, index)" size="small" type="primary" plain class="mt6" @click="openStage(stage)">
                  {{ $t('开启此阶段') }}
                </el-button>
                <div v-if="stage.opened_at" class="muted stage-meta">
                  {{ $t('{name} 于 {time} 开启', { name: stage.opened_by_name || '-', time: formatTime(stage.opened_at) }) }}
                </div>
              </div>
            </div>
            <div v-if="index < stageFlow.length - 1" class="stage-arrow">→</div>
          </div>
        </div>
      </el-card>

      <el-card class="mt12" shadow="never">
        <template #header>{{ $t('商机信息') }}</template>
        <el-form label-position="top">
          <el-row :gutter="12">
            <el-col :xs="24" :sm="12" :lg="6"><el-form-item :label="$t('项目号')"><el-input :model-value="project.project_no" readonly /></el-form-item></el-col>
            <el-col :xs="24" :sm="12" :lg="6"><el-form-item :label="$t('客户')"><el-input :model-value="project.customer_name" readonly /></el-form-item></el-col>
            <el-col :xs="24" :sm="12" :lg="6"><el-form-item :label="$t('电话')"><el-input :model-value="project.customer_phone" readonly /></el-form-item></el-col>
            <el-col :xs="24" :sm="12" :lg="6"><el-form-item :label="$t('装机容量')"><el-input-number v-model="opportunityForm.capacity_kw" :min="0" :precision="2" style="width:100%" /></el-form-item></el-col>
          </el-row>
          <el-row :gutter="12">
            <el-col :xs="24" :sm="12"><el-form-item :label="$t('安装地址')"><el-input v-model="opportunityForm.customer_address" /></el-form-item></el-col>
            <el-col :xs="24" :sm="12"><el-form-item :label="$t('是否有电网接通')" required><el-select v-model="opportunityForm.has_grid_connection" style="width:100%" :placeholder="$t('请选择是否有电网接通')"><el-option v-for="item in GRID_CONNECTION_OPTIONS" :key="item.value" :value="item.value" :label="$t(item.label)" /></el-select></el-form-item></el-col>
          </el-row>
          <el-form-item :label="$t('客户需求')"><el-input v-model="opportunityForm.requirements" type="textarea" :rows="3" /></el-form-item>
          <el-form-item><el-button type="primary" @click="saveOpportunity">{{ $t('保存') }}</el-button></el-form-item>
        </el-form>
      </el-card>

      <el-tabs v-model="tab" type="border-card">
        <el-tab-pane :label="$t('概览')" name="overview">
          <div class="cards">
            <el-card shadow="never"><div class="muted">{{ $t('应收') }}</div><div class="card-value">{{ money(finance.totals.receivable) }}</div></el-card>
            <el-card shadow="never"><div class="muted">{{ $t('已收') }}</div><div class="card-value" style="color:#67c23a">{{ money(finance.totals.received) }}</div></el-card>
            <el-card shadow="never"><div class="muted">{{ $t('待收') }}</div><div class="card-value" style="color:#e6a23c">{{ money(finance.totals.outstanding) }}</div></el-card>
            <el-card shadow="never"><div class="muted">{{ $t('项目成本') }}</div><div class="card-value">{{ money(finance.totals.cost) }}</div></el-card>
            <el-card shadow="never"><div class="muted">{{ $t('毛利') }}</div><div class="card-value" :style="{ color: finance.totals.profit >= 0 ? '#67c23a' : '#f56c6c' }">{{ money(finance.totals.profit) }}</div></el-card>
          </div>
          <el-descriptions :column="2" border>
            <el-descriptions-item :label="$t('项目编号')">{{ project.project_no }}</el-descriptions-item>
            <el-descriptions-item :label="$t('是否有电网接通')">{{ gridConnectionLabel(project.has_grid_connection) }}</el-descriptions-item>
            <el-descriptions-item :label="$t('客户')">{{ project.customer_name }}</el-descriptions-item>
            <el-descriptions-item :label="$t('联系电话')">{{ project.customer_phone }}</el-descriptions-item>
            <el-descriptions-item :label="$t('安装地址')" :span="2">{{ project.customer_address }}</el-descriptions-item>
            <el-descriptions-item :label="$t('装机容量')">{{ project.capacity_kw }} kW</el-descriptions-item>
            <el-descriptions-item :label="$t('创建时间')">{{ project.created_at }}</el-descriptions-item>
          </el-descriptions>

          <el-card class="mt12" shadow="never">
            <template #header>{{ $t('项目文件') }}</template>
            <div v-if="!files.length" class="muted">{{ $t('暂无文件') }}</div>
            <div v-for="file in files" :key="file.id" style="padding:4px 0">
              <a :href="fileUrl(file.id)" target="_blank">{{ file.filename }}</a>
              <span class="muted"> · {{ file.biz_type }} · {{ file.uploaded_by_name }}</span>
            </div>
          </el-card>
        </el-tab-pane>

        <el-tab-pane :label="$t('勘测')" name="survey">
          <el-alert type="info" :closable="false" show-icon style="margin-bottom:12px"
            :title="$t('工程师录入现场勘测信息并上传照片，提交后进入方案报价环节。')" />
          <el-alert type="warning" :closable="false" show-icon style="margin-bottom:12px"
            :title="$t('合规性（含是否存在土地硬卡、场地/屋顶产权、物业或业主书面许可等）由销售人员在线下自行与客户确认；系统不再做合规校验、录入或审批拦截，请确认无硬性障碍后再推进。')" />
          <el-card shadow="never" style="margin-bottom:16px">
            <template #header>{{ $t('需求确认单与电话初筛') }}</template>
            <el-alert type="warning" :closable="false" show-icon style="margin-bottom:12px"
              :title="$t('没有《需求确认单》的线索不进入勘测排期；场地明显不具备安装条件的不安排上门勘测。')" />
            <el-form label-position="top">
              <el-form-item :label="$t('电器清单（每行：名称,数量,功率W,每日小时）')">
                <el-input v-model="requirementForm.appliancesText" type="textarea" :rows="3" :disabled="!canSell" />
              </el-form-item>
              <el-row :gutter="12">
                <el-col :xs="24" :sm="6"><el-form-item :label="$t('日用耗电量 kWh')"><el-input-number v-model="requirementForm.daily_usage_kwh" :min="0" :precision="2" style="width:100%" :disabled="!canSell" /></el-form-item></el-col>
                <el-col :xs="24" :sm="6"><el-form-item :label="$t('无光照耗电量 kWh')"><el-input-number v-model="requirementForm.night_usage_kwh" :min="0" :precision="2" style="width:100%" :disabled="!canSell" /></el-form-item></el-col>
                <el-col :xs="24" :sm="6"><el-form-item :label="$t('安装场地')"><el-select v-model="requirementForm.site_type" style="width:100%" :disabled="!canSell"><el-option :label="$t('屋顶')" value="roof" /><el-option :label="$t('地面')" value="ground" /><el-option :label="$t('其他')" value="other" /></el-select></el-form-item></el-col>
                <el-col :xs="24" :sm="6"><el-form-item :label="$t('初步系统规模 kW')"><el-input-number v-model="requirementForm.capacity_kw" :min="0" :precision="3" style="width:100%" :disabled="!canSell" /></el-form-item></el-col>
                <el-col :xs="24" :sm="6"><el-form-item :label="$t('是否有主电源')"><el-switch v-model="requirementForm.has_main_power" :disabled="!canSell" /></el-form-item></el-col>
                <el-col :xs="24" :sm="6"><el-form-item :label="$t('已按电表/账单核实')"><el-switch v-model="requirementForm.meter_verified" :disabled="!canSell" /></el-form-item></el-col>
                <el-col :xs="24" :sm="12"><el-form-item :label="$t('电表读数或账单编号')"><el-input v-model="requirementForm.meter_reference" :disabled="!canSell" /></el-form-item></el-col>
              </el-row>
              <el-form-item :label="$t('需求摘要')"><el-input v-model="requirementForm.summary" type="textarea" :rows="2" :disabled="!canSell" /></el-form-item>
              <el-button v-if="canSell" type="primary" size="small" @click="saveRequirement">{{ $t('保存需求确认单') }}</el-button>
              <el-divider />
              <el-form-item :label="$t('电话初筛结论')">
                <el-input v-model="requirementForm.prescreen_note" :disabled="!canSell" :placeholder="$t('如屋顶结构、遮挡、产权明显不可行的原因')" />
              </el-form-item>
              <template v-if="canSell">
                <el-button size="small" type="success" @click="prescreenRequirement(true)">{{ $t('初筛通过') }}</el-button>
                <el-button size="small" type="danger" @click="prescreenRequirement(false)">{{ $t('暂不具备勘测条件') }}</el-button>
              </template>
              <el-tag v-if="requirementSheet?.prescreen_status === 'passed'" type="success" style="margin-left:8px">{{ $t('初筛已通过') }}</el-tag>
              <el-tag v-else-if="requirementSheet?.prescreen_status === 'rejected'" type="danger" style="margin-left:8px">{{ $t('初筛未通过') }}</el-tag>
              <el-divider />
              <el-row :gutter="12">
                <el-col :xs="24" :sm="10">
                  <el-form-item :label="$t('客户确认方式')">
                    <el-select v-model="requirementForm.confirm_channel" style="width:100%" :disabled="!canSell">
                      <el-option :label="$t('签字确认')" value="signature" />
                      <el-option :label="$t('微信文字确认')" value="wechat" />
                      <el-option :label="$t('短信确认')" value="sms" />
                      <el-option :label="$t('纸质确认')" value="paper" />
                    </el-select>
                  </el-form-item>
                </el-col>
                <el-col :xs="24" :sm="14">
                  <el-form-item v-if="requirementForm.confirm_channel === 'signature'" :label="$t('客户签字附件')">
                    <FileUploader biz-type="project" :biz-id="id" accept="image/*,application/pdf" :button-text="$t('上传签字附件')" @uploaded="onRequirementSignature" />
                  </el-form-item>
                </el-col>
              </el-row>
              <el-button v-if="canSell" type="success" size="small" @click="confirmRequirement">{{ $t('客户确认并锁定需求') }}</el-button>
              <el-tag v-if="requirementSheet?.status === 'confirmed'" type="success" style="margin-left:8px">
                {{ $t('已锁定需求版本 v{v}', { v: requirementSheet.revision }) }}
              </el-tag>
            </el-form>
          </el-card>
          <el-card shadow="never" style="margin-bottom:16px">
            <template #header>{{ $t('合规事项线下确认（系统提醒）') }}</template>
            <el-alert type="warning" :closable="false" show-icon
              :title="$t('合规性事项由销售人员自行与客户线下确认，系统不再做合规录入、留档或审批拦截。')"
              :description="$t('请在勘测/签约前完成线下核实，包括但不限于：是否存在土地硬卡（如建设用地/农用地/租赁地性质、耕地或生态红线等限制）、屋顶/场地产权归属、物业或业主书面许可、并网与用电合规要求等；确认无硬性障碍后再推进开单与施工。')" />
            <div class="muted" style="margin-top:8px">{{ $t('如项目此前已填写过合规记录，可在「审计日志」中查看历史留档。') }}</div>
          </el-card>
          <el-card shadow="never" style="margin-bottom:16px">
            <template #header>{{ $t('勘测预约与到场') }}</template>
            <el-form label-position="top">
              <el-row :gutter="12">
                <el-col :xs="24" :sm="10">
                  <el-form-item :label="$t('预约时间')">
                    <el-date-picker v-model="appointmentForm.scheduled_at" type="datetime" value-format="YYYY-MM-DD HH:mm:ss" :disabled="!canSell" style="width:100%" />
                  </el-form-item>
                </el-col>
                <el-col :xs="24" :sm="14"><el-form-item :label="$t('预约备注')"><el-input v-model="appointmentForm.remark" :disabled="!canSell" /></el-form-item></el-col>
              </el-row>
              <el-button v-if="canSell" type="primary" size="small" @click="saveAppointment">{{ $t('保存预约') }}</el-button>
              <template v-if="surveyAppointment">
                <el-divider />
                <el-form-item :label="$t('客户确认人')"><el-input v-model="appointmentForm.customer_name" :disabled="!canSell" /></el-form-item>
                <el-button v-if="canSell && !surveyAppointment.customer_confirmed_at" size="small" type="success" @click="confirmAppointment">{{ $t('客户确认预约') }}</el-button>
                <el-tag v-else-if="surveyAppointment.customer_confirmed_at" type="success">{{ $t('客户已确认') }}</el-tag>
                <el-button v-for="role in arrivalRoles" :key="role" size="small" style="margin-left:8px"
                  :disabled="role === 'structural' ? Boolean(surveyAppointment.structural_arrived_at) : Boolean(surveyAppointment.electrical_arrived_at)"
                  @click="arriveAppointment(role)">{{ $t(role === 'structural' ? '结构工程师到场' : '电气工程师到场') }}</el-button>
                <div class="muted mt8">
                  {{ $t('结构到场') }}：{{ surveyAppointment.structural_arrived_at || '-' }} ·
                  {{ $t('电气到场') }}：{{ surveyAppointment.electrical_arrived_at || '-' }}
                </div>
              </template>
            </el-form>
          </el-card>
          <el-form label-width="120px" style="max-width:720px">
            <el-divider content-position="left">{{ $t('勘测指派') }}</el-divider>
            <el-row :gutter="12">
              <el-col :xs="24" :sm="12">
                <el-form-item :label="$t('结构工程师')">
                  <el-select v-model="surveyForm.structural_engineer_id" clearable style="width:100%" :disabled="!canAssignSurvey">
                    <el-option v-for="engineer in structuralEngineers" :key="engineer.id" :value="engineer.id"
                      :label="`${engineer.name}（${$t('结构')}）`" />
                  </el-select>
                </el-form-item>
              </el-col>
              <el-col :xs="24" :sm="12">
                <el-form-item :label="$t('电气工程师')">
                  <el-select v-model="surveyForm.electrical_engineer_id" clearable style="width:100%" :disabled="!canAssignSurvey">
                    <el-option v-for="engineer in electricalEngineers" :key="engineer.id" :value="engineer.id"
                      :label="`${engineer.name}（${$t('电气')}）`" />
                  </el-select>
                </el-form-item>
              </el-col>
              <el-col :xs="24" :sm="12"><el-form-item :label="$t('勘测日期')"><el-date-picker v-model="surveyForm.survey_date" type="date" value-format="YYYY-MM-DD" placeholder="2026-11-26" style="width:100%" :disabled="!canEditSurveyStructural" /></el-form-item></el-col>
            </el-row>
            <el-button v-if="canAssignSurvey" size="small" type="success" plain @click="saveSurveyAssignment">
              {{ $t('保存指派') }}
            </el-button>

            <el-divider content-position="left">{{ $t('场地与结构勘测') }}</el-divider>
            <el-form-item :label="$t('场地类型')">
              <el-select v-model="surveyForm.site_types" multiple collapse-tags collapse-tags-tooltip style="width:100%" :placeholder="$t('可多选：混合场地请同时勾选')" :disabled="!canEditSurveyStructural">
                <el-option :label="$t('屋顶')" value="roof" />
                <el-option :label="$t('地面')" value="ground" />
                <el-option :label="$t('水面')" value="water" />
              </el-select>
            </el-form-item>
            <el-row :gutter="12">
              <template v-if="surveySiteTypes.includes('ground')">
                <el-col :xs="24" :sm="12"><el-form-item :label="$t('土地性质')"><el-input v-model="surveyForm.land_type" :placeholder="$t('如：建设用地、农用地、租赁地')" :disabled="!canEditSurveyStructural" /></el-form-item></el-col>
                <el-col :xs="24" :sm="12"><el-form-item :label="$t('占地面积㎡')"><el-input-number v-model="surveyForm.roof_area" :min="0" :precision="2" style="width:100%" :disabled="!canEditSurveyStructural" /></el-form-item></el-col>
                <el-col :xs="24" :sm="12"><el-form-item :label="$t('基础形式')"><el-input v-model="surveyForm.foundation_type" :placeholder="$t('如：混凝土基础、地桩、螺旋桩')" :disabled="!canEditSurveyStructural" /></el-form-item></el-col>
                <el-col :xs="24" :sm="12"><el-form-item :label="$t('并网点距离（m）')"><el-input-number v-model="surveyForm.grid_distance" :min="0" :precision="2" style="width:100%" :disabled="!canEditSurveyStructural" /></el-form-item></el-col>
              </template>
              <template v-if="surveySiteTypes.includes('roof')">
                <el-col :xs="24" :sm="12">
                  <el-form-item :label="$t('屋顶类型')">
                    <el-select v-model="surveyForm.roof_types" multiple collapse-tags collapse-tags-tooltip style="width:100%" :disabled="!canEditSurveyStructural">
                      <el-option :label="$t('钢筋混凝土平顶')" value="concrete_flat" />
                      <el-option :label="$t('彩钢瓦')" value="color_steel" />
                      <el-option :label="$t('瓦片')" value="tile" />
                      <el-option :label="$t('琉璃瓦')" value="glazed_tile" />
                      <el-option :label="$t('沥青瓦')" value="asphalt_shingle" />
                      <el-option :label="$t('金属板')" value="metal_panel" />
                      <el-option :label="$t('其他')" value="other" />
                    </el-select>
                  </el-form-item>
                </el-col>
                <el-col :xs="24" :sm="12"><el-form-item :label="$t('屋顶面积㎡')"><el-input-number v-model="surveyForm.roof_area" :min="0" :precision="2" style="width:100%" :disabled="!canEditSurveyStructural" /></el-form-item></el-col>
              </template>
            </el-row>
            <el-form-item :label="surveySiteTypes.includes('ground') && !surveySiteTypes.includes('roof') ? $t('场地状况') : $t('屋顶状况')"><el-input v-model="surveyForm.roof_condition" :disabled="!canEditSurveyStructural" /></el-form-item>
            <el-form-item :label="$t('施工条件评估')">
              <el-radio-group v-model="surveyForm.construction_condition" :disabled="!canEditSurveyStructural">
                <el-radio value="ready">{{ $t('符合施工条件') }}</el-radio>
                <el-radio value="need_reinforce">{{ $t('需加固') }}</el-radio>
                <el-radio value="need_engineering">{{ $t('需其他工程处理') }}</el-radio>
                <el-radio value="unknown">{{ $t('待评估') }}</el-radio>
              </el-radio-group>
            </el-form-item>
            <el-form-item :label="$t('结构材料')">
              <div style="width:100%">
                <el-button v-if="canEditSurveyStructural" size="small" type="primary" plain
                  @click="structuralPickerVisible = true">{{ $t('添加结构材料') }}</el-button>
                <el-table v-if="surveyForm.structural_materials.length" :data="surveyForm.structural_materials"
                  size="small" border style="margin-top:8px" :empty-text="$t('暂未选择')">
                  <el-table-column :label="$t('编码')" prop="product_code" width="110" />
                  <el-table-column :label="$t('名称')" prop="product_name" min-width="200" show-overflow-tooltip />
                  <el-table-column :label="$t('数量')" width="100">
                    <template #default="{ row }">
                      <el-input-number v-model="row.qty" :min="0" :precision="2" size="small"
                        style="width:90px" :disabled="!canEditSurveyStructural" />
                    </template>
                  </el-table-column>
                  <el-table-column :label="$t('单位')" prop="unit" width="70" />
                  <el-table-column v-if="canEditSurveyStructural" :label="$t('操作')" width="70" fixed="right">
                    <template #default="{ $index }">
                      <el-button size="small" text type="danger" @click="surveyForm.structural_materials.splice($index, 1)">
                        {{ $t('移除') }}
                      </el-button>
                    </template>
                  </el-table-column>
                </el-table>
              </div>
            </el-form-item>
            <el-form-item :label="$t('结构工程师备注')">
              <el-input v-model="surveyForm.structural_remarks" type="textarea" :rows="3" maxlength="1000" show-word-limit
                :placeholder="$t('必填，≤1000字：结构现状、风险点、加固方案、注意事项等')" :disabled="!canEditSurveyStructural" />
            </el-form-item>
            <el-form-item :label="$t('备注')"><el-input v-model="surveyForm.remarks" type="textarea" :rows="2" :disabled="!canEditSurveyStructural" /></el-form-item>
            <el-form-item :label="$t('现场照片')">
              <div>
                <FileUploader v-if="canEditSurveyStructural" biz-type="survey" :biz-id="survey ? survey.id : 0" accept="image/*" :button-text="$t('上传现场照片')" @uploaded="onSurveyPhoto" />
                <span class="muted" style="margin-left:8px">{{ $t('已关联 {n} 张', { n: surveyForm.photo_ids.length }) }}</span>
              </div>
            </el-form-item>

            <el-divider content-position="left">{{ $t('电气勘测') }}</el-divider>
            <el-alert type="info" :closable="false" show-icon style="margin-bottom:12px"
              :title="$t('由电气工程师录入交/直流线缆长度，审批报价时按产品主数据单价自动生成线缆明细。')" />
            <el-row :gutter="12">
              <el-col :xs="24" :sm="12">
                <el-form-item :label="$t('并网相数')">
                  <el-select v-model="surveyForm.grid_phase" style="width:100%" :disabled="!canEditSurveyElectrical">
                    <el-option :label="$t('单相')" value="单相" />
                    <el-option :label="$t('三相')" value="三相" />
                  </el-select>
                </el-form-item>
              </el-col>
              <el-col :xs="24" :sm="12"><el-form-item :label="$t('电表编号')"><el-input v-model="surveyForm.meter_no" :disabled="!canEditSurveyElectrical" /></el-form-item></el-col>
              <el-col :xs="24" :sm="12">
                <el-form-item :label="$t('直流线缆产品')">
                  <el-select v-model="surveyForm.dc_cable_product_id" clearable filterable style="width:100%" :disabled="!canEditElectrical">
                    <el-option v-for="product in cableProducts" :key="product.id" :value="product.id"
                      :label="`${product.code} ${product.name}（${product.unit}）`" />
                  </el-select>
                </el-form-item>
              </el-col>
              <el-col :xs="24" :sm="12">
                <el-form-item :label="$t('直流线长（米）')">
                  <el-input-number v-model="surveyForm.dc_cable_length" :min="0" :precision="2" style="width:100%" :disabled="!canEditElectrical" />
                </el-form-item>
              </el-col>
              <el-col :xs="24" :sm="12">
                <el-form-item :label="$t('交流线缆产品')">
                  <el-select v-model="surveyForm.ac_cable_product_id" clearable filterable style="width:100%" :disabled="!canEditElectrical">
                    <el-option v-for="product in cableProducts" :key="product.id" :value="product.id"
                      :label="`${product.code} ${product.name}（${product.unit}）`" />
                  </el-select>
                </el-form-item>
              </el-col>
              <el-col :xs="24" :sm="12">
                <el-form-item :label="$t('交流线长（米）')">
                  <el-input-number v-model="surveyForm.ac_cable_length" :min="0" :precision="2" style="width:100%" :disabled="!canEditElectrical" />
                </el-form-item>
              </el-col>
            </el-row>
            <el-form-item :label="$t('电气辅材')">
              <div style="width:100%">
                <el-button v-if="canEditSurveyElectrical" size="small" type="primary" plain
                  @click="electricalPickerVisible = true">{{ $t('添加电气辅材') }}</el-button>
                <el-table v-if="surveyForm.electrical_materials.length" :data="surveyForm.electrical_materials"
                  size="small" border style="margin-top:8px" :empty-text="$t('暂未选择')">
                  <el-table-column :label="$t('编码')" prop="product_code" width="110" />
                  <el-table-column :label="$t('名称')" prop="product_name" min-width="200" show-overflow-tooltip />
                  <el-table-column :label="$t('数量')" width="100">
                    <template #default="{ row }">
                      <el-input-number v-model="row.qty" :min="0" :precision="2" size="small"
                        style="width:90px" :disabled="!canEditSurveyElectrical" />
                    </template>
                  </el-table-column>
                  <el-table-column :label="$t('单位')" prop="unit" width="70" />
                  <el-table-column v-if="canEditSurveyElectrical" :label="$t('操作')" width="70" fixed="right">
                    <template #default="{ $index }">
                      <el-button size="small" text type="danger" @click="surveyForm.electrical_materials.splice($index, 1)">
                        {{ $t('移除') }}
                      </el-button>
                    </template>
                  </el-table-column>
                </el-table>
              </div>
            </el-form-item>
            <el-form-item :label="$t('总开关照片')">
              <div>
                <FileUploader v-if="canEditSurveyElectrical" biz-type="survey" :biz-id="survey ? survey.id : 0"
                  accept="image/*" :button-text="$t('上传屋内电气总开关位置照片')" @uploaded="onMainSwitchPhoto" />
                <span class="muted" style="margin-left:8px">{{ $t('已关联 {n} 张', { n: surveyForm.main_switch_photo_ids.length }) }}</span>
              </div>
            </el-form-item>
            <el-form-item :label="$t('逆变器电池位置照片')">
              <div>
                <FileUploader v-if="canEditSurveyElectrical" biz-type="survey" :biz-id="survey ? survey.id : 0"
                  accept="image/*" :button-text="$t('上传逆变器和电池摆放位置照片')" @uploaded="onInverterBatteryPhoto" />
                <span class="muted" style="margin-left:8px">{{ $t('已关联 {n} 张', { n: surveyForm.inverter_battery_photo_ids.length }) }}</span>
              </div>
            </el-form-item>
            <el-form-item :label="$t('是否需地下埋线')">
              <el-radio-group v-model="surveyForm.underground_cabling" :disabled="!canEditSurveyElectrical">
                <el-radio value="yes">{{ $t('需要') }}</el-radio>
                <el-radio value="no">{{ $t('不需要') }}</el-radio>
              </el-radio-group>
            </el-form-item>
            <el-form-item :label="$t('电气备注')">
              <el-input v-model="surveyForm.electrical_remarks" type="textarea" :rows="3" maxlength="1000" show-word-limit
                :placeholder="$t('必填，≤1000字：电气现状、并网距离、线缆路由、风险点等')" :disabled="!canEditElectrical" />
            </el-form-item>

            <el-form-item>
              <el-button type="primary" :disabled="!canSurvey" @click="saveSurvey">{{ $t('保存勘测') }}</el-button>
              <el-button v-if="survey && survey.status === 'draft'" :disabled="!canSurvey" @click="act(`/project/projects/${id}/survey/submit`, {}, $t('勘测已提交'))">{{ $t('提交勘测') }}</el-button>
              <el-tag v-if="survey" style="margin-left:8px" :type="survey.status === 'submitted' ? 'success' : 'info'">
                {{ survey.status === 'submitted' ? $t('已提交') : $t('草稿') }}
              </el-tag>
            </el-form-item>
          </el-form>
        </el-tab-pane>

        <el-tab-pane v-if="['admin', 'store_manager', 'store_clerk', 'electrical_engineer', 'structural_engineer'].includes(auth.role)"
          :label="$t('结构与施工报价')" name="structural">
          <el-alert type="info" :closable="false" show-icon style="margin-bottom:12px"
            :title="$t('结构工程师负责提交施工及结构材料类报价（建造人工、外购结构材料、库存材料）；工程师可委托项目销售人员代为录入。提交后由店长审批，通过后自动并入项目总报价。')" />
          <div class="page-header" style="margin:0 0 10px">
            <div>
              <template v-if="structuralQuote">
                <el-tag :type="structuralStatusType">{{ structuralStatusLabel }}</el-tag>
                <span class="muted" style="margin-left:8px">
                  {{ $t('版本') }} v{{ structuralQuote.version }} · {{ $t('合计') }} {{ money(structuralQuote.total_amount) }}
                </span>
              </template>
              <span v-else class="muted">{{ $t('尚未录入结构报价') }}</span>
            </div>
            <div style="display:flex;gap:8px">
              <template v-if="canEditStructural">
                <el-button size="small" type="primary" @click="saveStructuralDraft">{{ $t('保存结构报价') }}</el-button>
                <el-button v-if="structuralSubmittable" size="small" type="warning" @click="submitStructural">{{ $t('提交店长审批') }}</el-button>
              </template>
              <template v-if="canApproveStructural && structuralQuote && structuralQuote.status === 'pending'
                && ['surveyed', 'quoted'].includes(project.status)">
                <el-button size="small" type="success" @click="approveStructural">{{ $t('通过') }}</el-button>
                <el-button size="small" type="danger" @click="rejectStructural">{{ $t('驳回') }}</el-button>
              </template>
            </div>
          </div>
          <div v-if="structuralQuote && structuralQuote.review_remark" class="muted" style="margin-bottom:8px">
            {{ $t('审批意见：{text}', { text: structuralQuote.review_remark }) }}
          </div>

          <template v-for="group in STRUCTURAL_GROUP_META" :key="group.key">
            <div class="page-header" style="margin:10px 0 6px">
              <div style="font-weight:600">{{ $t(group.label) }}</div>
              <el-button v-if="canEditStructural" size="small" text type="primary" @click="addStructuralRow(group.key)">
                + {{ $t('添加') }}
              </el-button>
            </div>
            <el-table :data="structuralForm[group.key]" border size="small">
              <el-table-column :label="$t('名称')" min-width="150">
                <template #default="{ row }">
                  <el-select v-if="canEditStructural && group.key !== 'labor'" v-model="row.product_id"
                    filterable size="small" style="width:100%" @change="selectStructuralProduct(row, $event)">
                    <el-option v-for="product in materialProducts" :key="product.id" :value="product.id"
                      :label="`${product.code} ${product.name}`" />
                  </el-select>
                  <el-input v-else-if="canEditStructural" v-model="row.name" size="small" />
                  <span v-else>{{ row.name || '-' }}</span>
                </template>
              </el-table-column>
              <el-table-column :label="$t('规格')" min-width="120">
                <template #default="{ row }">
                  <el-input v-if="canEditStructural" v-model="row.spec" size="small" />
                  <span v-else>{{ row.spec || '-' }}</span>
                </template>
              </el-table-column>
              <el-table-column :label="$t('单位')" width="90">
                <template #default="{ row }">
                  <el-input v-if="canEditStructural" v-model="row.unit" size="small" />
                  <span v-else>{{ row.unit || '-' }}</span>
                </template>
              </el-table-column>
              <el-table-column :label="$t(group.qtyLabel)" width="110" align="right">
                <template #default="{ row }">
                  <el-input-number v-if="canEditStructural" v-model="row.qty" :min="0" :precision="3" size="small" controls-position="right" style="width:100%" />
                  <span v-else>{{ row.qty }}</span>
                </template>
              </el-table-column>
              <el-table-column :label="$t('单价')" width="120" align="right">
                <template #default="{ row }">
                  <el-input-number v-if="canEditStructural" v-model="row.unit_price" :min="0" :precision="2" size="small" controls-position="right" style="width:100%" />
                  <span v-else>{{ money(row.unit_price) }}</span>
                </template>
              </el-table-column>
              <el-table-column :label="$t('金额')" width="120" align="right">
                <template #default="{ row }">{{ money(structuralAmount(row)) }}</template>
              </el-table-column>
              <el-table-column v-if="canEditStructural" :label="$t('操作')" width="80">
                <template #default="{ $index }">
                  <el-button link type="danger" size="small" @click="removeStructuralRow(group.key, $index)">{{ $t('删除') }}</el-button>
                </template>
              </el-table-column>
            </el-table>
          </template>
          <el-form v-if="canEditStructural" label-width="80px" style="margin-top:10px;max-width:720px">
            <el-form-item :label="$t('备注')">
              <el-input v-model="structuralForm.remark" type="textarea" :rows="2" />
            </el-form-item>
          </el-form>
        </el-tab-pane>

        <el-tab-pane :label="$t('项目总报价')" name="quote">
          <el-card shadow="never" class="quote-summary-card">
            <template #header>
              <div class="quote-summary-head">
                <span>{{ $t('项目总报价汇总（三类报价自动整合）') }}</span>
                <strong class="quote-summary-total">{{ money(quoteSummary?.combined_amount || 0) }}</strong>
              </div>
            </template>
            <el-row :gutter="12">
              <el-col :xs="24" :sm="8">
                <div class="quote-summary-item">
                  <div class="qs-title">{{ $t('销售报价：三大主材 + 售后服务') }}</div>
                  <div class="qs-amount">{{ money(quoteSummary?.sales_main?.amount || 0) }}</div>
                  <el-tag size="small" :type="quoteSummary?.sales_main?.status === 'approved' ? 'success' : 'info'">
                    {{ quoteSummary?.sales_main ? quoteStatusLabelText(quoteSummary.sales_main.status) : $t('未提交') }}
                  </el-tag>
                  <div class="muted qs-hint">{{ $t('销售人员负责录入（光伏组件/逆变器/电池等主材及售后服务）') }}</div>
                </div>
              </el-col>
              <el-col :xs="24" :sm="8">
                <div class="quote-summary-item">
                  <div class="qs-title">{{ $t('结构与施工报价') }}</div>
                  <div class="qs-amount">{{ money(quoteSummary?.structural?.amount || 0) }}</div>
                  <el-tag size="small" :type="quoteSummary?.structural?.status === 'approved' ? 'success' : 'info'">
                    {{ quoteSummary?.structural ? structuralStatusLabelText(quoteSummary.structural.status) : $t('未提交') }}
                  </el-tag>
                  <div class="muted qs-hint">{{ $t('结构工程师负责，可委托销售代录') }}</div>
                </div>
              </el-col>
              <el-col :xs="24" :sm="8">
                <div class="quote-summary-item">
                  <div class="qs-title">{{ $t('电气辅材报价') }}</div>
                  <div class="qs-amount">{{ money(quoteSummary?.electrical?.amount || 0) }}</div>
                  <el-tag size="small" :type="quoteSummary?.electrical?.status === 'approved' ? 'success' : 'info'">
                    {{ quoteSummary?.electrical ? electricalStatusLabelText(quoteSummary.electrical.status) : $t('未提交') }}
                  </el-tag>
                  <div class="muted qs-hint">{{ $t('电气工程师负责，可委托销售代录') }}</div>
                </div>
              </el-col>
            </el-row>
            <el-alert type="info" :closable="false" show-icon style="margin-top:10px"
              :title="$t('三类报价分别提交、店长审批通过后自动并入统一项目总报价单；此处实时汇总各来源报价金额，最终以审批通过的方案报价与合同为准。')" />
          </el-card>
          <el-card v-if="solutionConfirmation" shadow="never" style="margin-bottom:14px">
            <template #header>{{ $t('勘测后方案推荐与客户确认') }}</template>
            <el-alert type="info" :closable="false" show-icon style="margin-bottom:10px"
              :title="$t('系统已按装机容量重新推荐套餐，客户确认后可据此创建报价。')" />
            <el-form inline>
              <el-form-item :label="$t('推荐套餐')">
                <el-select v-model="solutionForm.product_id" filterable :disabled="!canSell || solutionConfirmation.status === 'confirmed'" style="width:280px">
                  <el-option v-for="item in options.packages" :key="item.id" :value="item.id" :label="`${item.code} ${item.name}`" />
                </el-select>
              </el-form-item>
              <el-form-item :label="$t('客户姓名')"><el-input v-model="solutionForm.customer_name" :disabled="!canSell || solutionConfirmation.status === 'confirmed'" /></el-form-item>
              <el-form-item :label="$t('备注')"><el-input v-model="solutionForm.remark" :disabled="!canSell || solutionConfirmation.status === 'confirmed'" /></el-form-item>
            </el-form>
            <el-tag :type="solutionConfirmation.status === 'confirmed' ? 'success' : solutionConfirmation.status === 'rejected' ? 'danger' : 'warning'">
              {{ $t({ pending: '待客户确认', confirmed: '客户已确认', rejected: '客户已驳回' }[solutionConfirmation.status] || solutionConfirmation.status) }}
            </el-tag>
            <template v-if="canSell && solutionConfirmation.status !== 'confirmed'">
              <el-button size="small" type="success" style="margin-left:8px" @click="confirmSolution('confirmed')">{{ $t('客户确认方案') }}</el-button>
              <el-button size="small" type="danger" @click="confirmSolution('rejected')">{{ $t('驳回方案') }}</el-button>
            </template>
            <el-button v-if="canSell && solutionConfirmation.status === 'confirmed'" size="small" type="primary" style="margin-left:8px" @click="quoteRecommendedPackage">{{ $t('按推荐套餐报价') }}</el-button>
          </el-card>
          <div class="page-header">
            <div class="muted">{{ $t('报价提交后由店长审批，审批通过后才能签订合同。') }}</div>
            <el-button type="primary" size="small" :disabled="!canSell" @click="openQuote">+ {{ $t('新建报价') }}</el-button>
          </div>
          <el-table :data="quotes" border size="small">
            <el-table-column prop="quote_no" :label="$t('报价单号')" min-width="160" sortable />
            <el-table-column prop="version" :label="$t('版本')" width="80" sortable />
            <el-table-column prop="total_amount" :label="$t('总价')" min-width="120" align="right" sortable><template #default="{ row }">{{ money(row.total_amount) }}</template></el-table-column>
            <el-table-column prop="discount_amount" :label="$t('优惠')" min-width="110" align="right" sortable><template #default="{ row }">{{ money(row.discount_amount) }}</template></el-table-column>
            <el-table-column prop="final_amount" :label="$t('最终价')" min-width="130" align="right" sortable><template #default="{ row }">{{ money(row.final_amount) }}</template></el-table-column>
            <el-table-column :label="$t('首付比例/期数')" width="130" align="center">
              <template #default="{ row }">
                <template v-if="termsOf(row)">
                  {{ termsOf(row).down_ratio }}% / {{ termsOf(row).terms }}{{ $t('期') }}
                </template>
                <span v-else class="muted">-</span>
              </template>
            </el-table-column>
            <el-table-column :label="$t('首付金额/每期金额')" width="180" align="right">
              <template #default="{ row }">
                <template v-if="termsOf(row)">
                  {{ money(termsOf(row).down_amount) }} / {{ money(termsOf(row).per_period_amount) }}
                </template>
                <span v-else class="muted">-</span>
              </template>
            </el-table-column>
            <el-table-column prop="status" :label="$t('状态')" width="100" sortable>
              <template #default="{ row }">
                <el-tag size="small" :type="row.status === 'approved' ? 'success' : row.status === 'rejected' ? 'danger' : 'warning'">
                  {{ $t(QUOTE_STATUS[row.status] || row.status) }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column :label="$t('明细')" min-width="220">
              <template #default="{ row }">
                <div v-for="(item, index) in quoteItemsOf(row)" :key="index" class="muted">
                  {{ item.product_name || item.name }} × {{ item.qty }} = {{ money(quoteItemAmount(item)) }}
                </div>
              </template>
            </el-table-column>
            <el-table-column :label="$t('操作')" width="190" fixed="right">
              <template #default="{ row }">
                <el-button v-if="canManage && row.status === 'pending'" size="small" text type="success"
                  @click="act(`/project/projects/${id}/quotes/${row.id}/approve`, {}, $t('报价已审批'))">{{ $t('审批') }}</el-button>
                <el-button v-if="row.status === 'approved' && !project.sales_order_id" size="small" text type="primary"
                  @click="createSalesOrder(row)">{{ $t('生成销售订单') }}</el-button>
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>

        <el-tab-pane :label="$t('合同与收款')" name="contract">
          <template v-if="!contract">
            <el-alert type="warning" :closable="false" show-icon style="margin-bottom:12px"
              :title="$t('报价审批后创建合同草稿，客户签字并由公司盖章后才生效，同时生成三期收款计划。')" />
            <el-form label-width="110px" style="max-width:560px">
              <el-form-item :label="$t('合同金额')"><el-input-number v-model="contractForm.amount" :min="0" :precision="2" style="width:100%" /></el-form-item>
              <el-form-item :label="$t('定金比例%')"><el-input-number v-model="contractForm.deposit_ratio" :min="1" :max="99" style="width:100%" /></el-form-item>
              <el-form-item :label="$t('变更条款')">
                <el-input v-model="contractForm.change_clause" type="textarea" :rows="3"
                  :placeholder="$t('明确客户中途改方案的加价规则与工期顺延规则')" />
              </el-form-item>
              <el-form-item :label="$t('合同 PDF')">
                <FileUploader biz-type="contract" :biz-id="id" accept="application/pdf,image/*" :button-text="$t('上传合同文件')" @uploaded="onContractFile" />
              </el-form-item>
              <el-form-item>
                <el-button type="primary" :disabled="!canManage" @click="signContract">{{ $t('创建合同草稿') }}</el-button>
              </el-form-item>
            </el-form>
          </template>
          <template v-else>
            <el-card v-if="contract.status === 'pending_customer'" shadow="never" style="margin-bottom:12px">
              <template #header>{{ $t('客户合同确认与签字') }}</template>
              <el-form inline>
                <el-form-item :label="$t('客户姓名')"><el-input v-model="customerContractForm.customer_name" :placeholder="project.customer_name" /></el-form-item>
                <el-form-item :label="$t('客户签字附件')"><FileUploader biz-type="contract" :biz-id="id" accept="image/*,application/pdf" :button-text="$t('上传签字附件')" @uploaded="onCustomerSignature" /></el-form-item>
                <el-button type="success" :disabled="!canSell || !customerContractForm.customer_signature_file_id" @click="confirmContract">{{ $t('确认客户签字') }}</el-button>
              </el-form>
            </el-card>
            <el-card v-if="contract.status === 'pending_stamp'" shadow="never" style="margin-bottom:12px">
              <template #header>{{ $t('公司盖章') }}</template>
              <el-form inline>
                <el-form-item :label="$t('生效日期')"><el-input v-model="stampForm.signed_at" placeholder="YYYY-MM-DD" /></el-form-item>
                <el-form-item :label="$t('公司盖章附件')"><FileUploader biz-type="contract" :biz-id="id" accept="image/*,application/pdf" :button-text="$t('上传盖章附件')" @uploaded="onCompanyStamp" /></el-form-item>
                <el-button type="success" :disabled="!canManage || !stampForm.company_stamp_file_id" @click="stampContract">{{ $t('确认盖章并生效') }}</el-button>
              </el-form>
            </el-card>
            <el-descriptions :column="3" border>
              <el-descriptions-item :label="$t('合同编号')">{{ contract.contract_no }}</el-descriptions-item>
              <el-descriptions-item :label="$t('金额')">{{ money(contract.amount) }}</el-descriptions-item>
              <el-descriptions-item :label="$t('定金比例')">{{ contract.deposit_ratio }}%</el-descriptions-item>
              <el-descriptions-item :label="$t('签订日期')">{{ contract.signed_at }}</el-descriptions-item>
              <el-descriptions-item :label="$t('状态')">{{ $t({ pending_customer: '待客户签字', pending_stamp: '待公司盖章', signed: '已生效' }[contract.status] || contract.status) }}</el-descriptions-item>
              <el-descriptions-item :label="$t('合同文件')">
                <a v-if="contract.file_id" :href="fileUrl(contract.file_id)" target="_blank">{{ $t('查看') }}</a>
                <span v-else class="muted">{{ $t('未上传') }}</span>
              </el-descriptions-item>
              <el-descriptions-item :label="$t('客户签字')">
                <a v-if="contract.customer_signature_file_id" :href="fileUrl(contract.customer_signature_file_id)" target="_blank">{{ $t('查看') }}</a><span v-else>-</span>
              </el-descriptions-item>
              <el-descriptions-item :label="$t('公司盖章')">
                <a v-if="contract.company_stamp_file_id" :href="fileUrl(contract.company_stamp_file_id)" target="_blank">{{ $t('查看') }}</a><span v-else>-</span>
              </el-descriptions-item>
              <el-descriptions-item :label="$t('客户确认时间')">{{ contract.customer_confirmed_at || '-' }}</el-descriptions-item>
            </el-descriptions>

            <h4 class="mt12">{{ $t('收款计划') }}</h4>
            <el-table :data="plans" border size="small">
              <el-table-column prop="seq" label="#" width="50" />
              <el-table-column prop="name" :label="$t('款项')" width="100" />
              <el-table-column prop="ratio" :label="$t('比例%')" width="90" />
              <el-table-column :label="$t('金额')" width="130" align="right"><template #default="{ row }">{{ money(row.amount) }}</template></el-table-column>
              <el-table-column prop="due_date" :label="$t('到期日')" width="120" />
              <el-table-column prop="received_amount" :label="$t('已收')" width="120" />
              <el-table-column :label="$t('状态')" width="100">
                <template #default="{ row }"><el-tag size="small" :type="row.status === 'paid' ? 'success' : 'warning'">{{ $t(PAY_STATUS[row.status]) }}</el-tag></template>
              </el-table-column>
              <el-table-column :label="$t('操作')" width="130" fixed="right">
                <template #default="{ row }">
                  <el-button v-if="canManage && row.status !== 'paid'" size="small" text type="primary" @click="confirmPlan(row)">{{ $t('确认到账') }}</el-button>
                  <span v-else-if="row.status === 'paid'" class="muted">{{ row.confirmed_by_name || '-' }}</span>
                </template>
              </el-table-column>
            </el-table>
            <el-alert class="mt12" type="warning" :closable="false" show-icon
              :title="$t('预付款确认到账后才可申领物料；二期款到账后才安排物料与工具运至现场。')" />

            <h4 class="mt12">{{ $t('应收与核销') }}</h4>
            <el-table :data="finance.receivables" border size="small">
              <el-table-column prop="name" :label="$t('应收项')" width="120" />
              <el-table-column :label="$t('金额')" width="130" align="right"><template #default="{ row }">{{ money(row.amount) }}</template></el-table-column>
              <el-table-column :label="$t('已收')" width="130" align="right"><template #default="{ row }">{{ money(row.received_amount) }}</template></el-table-column>
              <el-table-column prop="due_date" :label="$t('到期日')" width="120" />
              <el-table-column :label="$t('状态')" width="100">
                <template #default="{ row }"><el-tag size="small" :type="row.status === 'paid' ? 'success' : row.status === 'partial' ? 'warning' : 'info'">{{ $t(PAY_STATUS[row.status]) }}</el-tag></template>
              </el-table-column>
              <el-table-column :label="$t('操作')" width="150" fixed="right">
                <template #default="{ row }">
                  <el-button v-if="auth.canReceive && row.status !== 'paid' && receiptAvailable(row) > 0.001" size="small" text type="primary" @click="openReceive(row)">{{ $t('收款核销') }}</el-button>
                  <span v-else-if="auth.canReceive && row.status !== 'paid'" class="muted">{{ $t('待销售经理确认') }}</span>
                </template>
              </el-table-column>
            </el-table>

            <h4 class="mt12">{{ $t('收款流水') }}</h4>
            <el-table :data="finance.receipts" border size="small">
              <el-table-column prop="receipt_no" :label="$t('收款单号')" width="160" />
              <el-table-column :label="$t('金额')" width="120" align="right"><template #default="{ row }">{{ money(row.amount) }}</template></el-table-column>
              <el-table-column :label="$t('方式')" width="100"><template #default="{ row }">{{ paymentMethodLabel(row.method) }}</template></el-table-column>
              <el-table-column prop="received_at" :label="$t('收款日期')" width="120" />
              <el-table-column prop="operator_name" :label="$t('经办人')" width="100" />
              <el-table-column :label="$t('状态')" width="100">
                <template #default="{ row }">
                  <el-tag size="small" :type="row.status === 'confirmed' ? 'success' : 'warning'">{{ row.status === 'confirmed' ? $t('已确认') : $t('待确认') }}</el-tag>
                </template>
              </el-table-column>
              <el-table-column prop="confirmed_by_name" :label="$t('确认人')" width="100" />
              <el-table-column v-if="auth.canConfirmReceipt" :label="$t('操作')" width="110" fixed="right">
                <template #default="{ row }">
                  <el-button v-if="row.status === 'pending'" size="small" text type="primary" @click="confirmReceipt(row)">{{ $t('确认收款') }}</el-button>
                </template>
              </el-table-column>
            </el-table>
          </template>
        </el-tab-pane>

        <el-tab-pane :label="$t('领料')" name="issue">
          <div class="page-header">
            <div class="muted">{{ $t('领料单审批后出库扣减门店库存，并自动归集到项目成本。') }}</div>
            <el-button type="primary" size="small" :disabled="!canSell" @click="openIssue">+ {{ $t('新建领料单') }}</el-button>
          </div>
          <ScrollTable ref="issuesTableRef" :loader="fetchIssues" height="calc(100vh - 420px)">
            <el-table-column prop="issue_no" :label="$t('领料单号')" min-width="170" sortable="custom" />
            <el-table-column prop="status" :label="$t('状态')" width="100" sortable="custom">
              <template #default="{ row }"><el-tag size="small" :type="row.status === 'issued' ? 'success' : row.status === 'approved' ? 'primary' : 'info'">{{ $t(ISSUE_STATUS[row.status]) }}</el-tag></template>
            </el-table-column>
            <el-table-column prop="total_cost" :label="$t('成本')" width="120" align="right" sortable="custom"><template #default="{ row }">{{ money(row.total_cost) }}</template></el-table-column>
            <el-table-column :label="$t('明细')" min-width="240">
              <template #default="{ row }">
                <div v-for="line in row.items" :key="line.id" class="muted">{{ line.product_name }} × {{ line.qty }}{{ line.unit }}</div>
              </template>
            </el-table-column>
            <el-table-column :label="$t('操作')" width="220" class-name="col-actions" fixed="right">
              <template #default="{ row }">
                <div class="row-actions">
                  <el-button v-if="canManage && row.status === 'draft'" size="small" text type="primary" @click="act(`/inventory/issues/${row.id}/approve`, {}, $t('领料已审批'))">{{ $t('审批') }}</el-button>
                  <el-button v-if="canManage && row.status === 'approved'" size="small" text type="success" @click="act(`/inventory/issues/${row.id}/out`, {}, $t('已出库'))">{{ $t('出库') }}</el-button>
                  <el-button v-if="canManage && row.status === 'issued'" size="small" text type="warning" @click="openReturn(row)">{{ $t('余料退回') }}</el-button>
                </div>
              </template>
            </el-table-column>
          </ScrollTable>
        </el-tab-pane>

        <el-tab-pane :label="$t('工程执行')" name="execution">
          <ProjectExecutionPanel :detail="detail" :options="options" @reload="load" />
        </el-tab-pane>

        <el-tab-pane :label="$t('施工')" name="construction">
          <template v-if="!construction">
            <el-form label-width="110px" style="max-width:560px">
              <el-form-item :label="$t('施工班组')">
                <el-select v-model="constructionForm.crew_id" style="width:100%" clearable>
                  <el-option v-for="crew in options.crews" :key="crew.id" :value="crew.id" :label="`${crew.name}（${crew.leader_name || ''}）`" />
                </el-select>
              </el-form-item>
              <el-form-item :label="$t('施工队长')">
                <el-select v-model="constructionForm.captain_user_id" style="width:100%" clearable :placeholder="$t('不选则沿用班组队长')">
                  <el-option v-for="captain in options.captains" :key="captain.id" :value="captain.id" :label="captain.name" />
                </el-select>
              </el-form-item>
              <el-form-item :label="$t('开工日期')"><el-input v-model="constructionForm.start_date" placeholder="2026-11-26" /></el-form-item>
              <el-form-item><el-button type="primary" :disabled="!canManage" @click="assignConstruction">{{ $t('指派施工队长') }}</el-button></el-form-item>
            </el-form>
          </template>
          <template v-else>
            <el-descriptions :column="3" border>
              <el-descriptions-item :label="$t('施工队长')">{{ construction.captain_name }}</el-descriptions-item>
              <el-descriptions-item :label="$t('开工日期')">{{ construction.start_date }}</el-descriptions-item>
              <el-descriptions-item :label="$t('进度')">{{ construction.progress }}%</el-descriptions-item>
              <el-descriptions-item :label="$t('状态')">{{ construction.status }}</el-descriptions-item>
              <el-descriptions-item :label="$t('完工日期')">{{ construction.end_date || '-' }}</el-descriptions-item>
            </el-descriptions>
            <el-alert v-if="construction.status === 'pending'" type="warning" :closable="false" show-icon class="mt12"
              :title="$t('开工前必须完成施工准备和队长技术交底确认，且二期进度款已全额到账。')" />
            <el-form v-if="construction.status === 'pending' && canManage" inline class="mt12">
              <el-form-item :label="$t('开工日期')"><el-input v-model="constructionForm.start_date" placeholder="YYYY-MM-DD" /></el-form-item>
              <el-button type="success" @click="startConstruction">{{ $t('确认开工') }}</el-button>
            </el-form>
            <el-card class="mt12" shadow="never">
              <template #header>{{ $t('施工日志') }}</template>
              <el-timeline>
                <el-timeline-item v-for="log in logs" :key="log.id" :timestamp="`${log.log_date} · ${log.created_by_name}`">
                  {{ log.content }}{{ $t('（进度 {progress}%）', { progress: log.progress }) }}
                </el-timeline-item>
              </el-timeline>
              <el-form v-if="canConstruct && construction.status === 'in_progress'" label-width="90px">
                <el-form-item :label="$t('施工日志')"><el-input v-model="logForm.content" type="textarea" :rows="2" /></el-form-item>
                <el-row :gutter="12">
                  <el-col :xs="24" :sm="10"><el-form-item :label="$t('进度%')"><el-input-number v-model="logForm.progress" :min="0" :max="100" style="width:100%" /></el-form-item></el-col>
                  <el-col :xs="24" :sm="14"><el-form-item :label="$t('日期')"><el-input v-model="logForm.log_date" placeholder="2026-11-26" /></el-form-item></el-col>
                </el-row>
                <el-form-item>
                  <el-button type="primary" @click="addLog">{{ $t('提交日志') }}</el-button>
                  <el-button @click="completeConstruction">{{ $t('施工完成') }}</el-button>
                </el-form-item>
              </el-form>
            </el-card>
          </template>
        </el-tab-pane>

        <el-tab-pane :label="$t('验收与质保')" name="acceptance">
          <template v-if="!acceptance">
            <el-alert type="info" :closable="false" show-icon style="margin-bottom:12px"
              :title="$t('验收顺序：先完成调试检测，再由客户签署验收单，最后进行使用培训。验收签字即触发付款义务。')" />
            <el-form label-width="110px" style="max-width:600px">
              <el-form-item :label="$t('验收结果')">
                <el-select v-model="acceptanceForm.result" style="width:100%">
                  <el-option :label="$t('验收通过')" value="passed" /><el-option :label="$t('验收不通过')" value="failed" />
                </el-select>
              </el-form-item>
              <el-form-item :label="$t('并网状态')">
                <el-select v-model="acceptanceForm.grid_status" style="width:100%">
                  <el-option :label="$t('待申请')" value="pending" /><el-option :label="$t('已提交资料')" value="submitted" /><el-option :label="$t('已并网')" value="connected" />
                </el-select>
              </el-form-item>
              <el-form-item :label="$t('并网回执号')"><el-input v-model="acceptanceForm.grid_connection_no" /></el-form-item>
              <el-form-item :label="$t('备注')"><el-input v-model="acceptanceForm.remark" type="textarea" :rows="2" /></el-form-item>
              <el-form-item :label="$t('并网资料')">
                <div>
                  <FileUploader biz-type="acceptance" :biz-id="id" :button-text="$t('上传并网回执/验收单')" @uploaded="onAcceptanceDoc" />
                  <span class="muted" style="margin-left:8px">{{ $t('已关联 {n} 份', { n: acceptanceForm.doc_ids.length }) }}</span>
                </div>
              </el-form-item>
              <el-form-item :label="$t('验收检查表')">
                <div style="width:100%">
                  <div v-for="(item, index) in acceptanceForm.checklist" :key="index" style="display:flex;gap:8px;align-items:center;margin-bottom:8px">
                    <el-input v-model="item.name" :placeholder="$t('检查项')" />
                    <el-switch v-model="item.passed" :active-text="$t('合格')" />
                    <el-input v-model="item.remark" :placeholder="$t('备注')" />
                  </div>
                </div>
              </el-form-item>
              <el-form-item :label="$t('客户姓名')"><el-input v-model="acceptanceForm.customer_name" /></el-form-item>
              <el-form-item :label="$t('客户验收签字')">
                <FileUploader biz-type="acceptance" :biz-id="id" accept="image/*,application/pdf" :button-text="$t('上传验收签字附件')" @uploaded="onAcceptanceSignature" />
              </el-form-item>
              <el-form-item><el-button type="primary" :disabled="!canManage" @click="submitAcceptance">{{ $t('提交验收') }}</el-button></el-form-item>
            </el-form>
          </template>
          <template v-else>
            <el-descriptions :column="2" border>
              <el-descriptions-item :label="$t('验收单号')">{{ acceptance.acceptance_no }}</el-descriptions-item>
              <el-descriptions-item :label="$t('验收结果')">{{ acceptance.result === 'passed' ? $t('验收通过') : $t('验收不通过') }}</el-descriptions-item>
              <el-descriptions-item :label="$t('验收日期')">{{ acceptance.accepted_at }}</el-descriptions-item>
              <el-descriptions-item :label="$t('并网状态')">{{ acceptance.grid_status }}</el-descriptions-item>
              <el-descriptions-item :label="$t('并网回执号')">{{ acceptance.grid_connection_no || '-' }}</el-descriptions-item>
              <el-descriptions-item :label="$t('备注')">{{ acceptance.remark }}</el-descriptions-item>
              <el-descriptions-item :label="$t('客户姓名')">{{ acceptance.customer_name || '-' }}</el-descriptions-item>
              <el-descriptions-item :label="$t('客户验收签字')">
                <a v-if="acceptance.customer_signature_file_id" :href="fileUrl(acceptance.customer_signature_file_id)" target="_blank">{{ $t('查看') }}</a><span v-else>-</span>
              </el-descriptions-item>
            </el-descriptions>
            <el-card v-if="warranty" class="mt12" shadow="never">
              <template #header>{{ $t('质保登记（尾款结清自动生成）') }}</template>
              <el-descriptions :column="2" border>
                <el-descriptions-item :label="$t('质保编号')">{{ warranty.warranty_no }}</el-descriptions-item>
                <el-descriptions-item :label="$t('状态')">{{ warranty.status }}</el-descriptions-item>
                <el-descriptions-item :label="$t('起止')">{{ $t('{start} 至 {end}', { start: warranty.start_date, end: warranty.end_date }) }}</el-descriptions-item>
                <el-descriptions-item :label="$t('范围')">{{ warranty.scope }}</el-descriptions-item>
              </el-descriptions>
            </el-card>
            <el-alert v-else class="mt12" type="warning" :closable="false" show-icon :title="$t('尾款结清后自动登记质保。')" />
            <div class="mt12">
              <el-button v-if="canManage && !warranty" type="success" @click="settleProject">{{ $t('确认全款到账并结清') }}</el-button>
              <span class="muted" style="margin-left:8px">{{ $t('结清前需完成客户培训签字并确认全款到账。') }}</span>
            </div>
            <template v-if="followups.length">
              <h4 class="mt12">{{ $t('装机回访计划（1 周 / 1 个月 / 半年）') }}</h4>
              <el-table :data="followups" border size="small">
                <el-table-column :label="$t('回访节点')" width="110">
                  <template #default="{ row }">{{ $t({ week1: '装机 1 周', month1: '装机 1 个月', month6: '装机半年' }[row.follow_type] || row.follow_type) }}</template>
                </el-table-column>
                <el-table-column prop="due_date" :label="$t('计划日期')" width="120" />
                <el-table-column :label="$t('状态')" width="90">
                  <template #default="{ row }"><el-tag size="small" :type="row.status === 'done' ? 'success' : 'warning'">{{ $t(row.status === 'done' ? '已回访' : '待回访') }}</el-tag></template>
                </el-table-column>
                <el-table-column :label="$t('发电量 kWh')" width="130">
                  <template #default="{ row }"><el-input-number v-model="followupInput(row).generation_kwh" :min="0" :precision="2" size="small" :disabled="row.status === 'done'" /></template>
                </el-table-column>
                <el-table-column :label="$t('客户反馈')" min-width="200">
                  <template #default="{ row }"><el-input v-model="followupInput(row).feedback" size="small" :disabled="row.status === 'done'" /></template>
                </el-table-column>
                <el-table-column :label="$t('操作')" width="110" fixed="right">
                  <template #default="{ row }">
                    <el-button v-if="row.status !== 'done'" size="small" text type="primary" @click="completeFollowup(row)">{{ $t('登记回访') }}</el-button>
                    <span v-else class="muted">{{ row.done_at || '-' }}</span>
                  </template>
                </el-table-column>
              </el-table>
            </template>
          </template>
        </el-tab-pane>

        <el-tab-pane :label="$t('审计日志')" name="audit">
          <el-timeline>
            <el-timeline-item v-for="log in audits" :key="log.id" :timestamp="`${log.created_at} · ${log.actor_name || $t('系统')}`">
              <b>{{ log.entity }} / {{ log.action }}</b>
              <div class="muted">{{ log.remark || '' }}</div>
            </el-timeline-item>
          </el-timeline>
          <div v-if="!audits.length" class="muted">{{ $t('暂无审计记录') }}</div>
        </el-tab-pane>
      </el-tabs>
    </template>

    <el-dialog v-model="quoteDialog" :title="$t('新建报价')" width="900px">
      <el-form label-position="top">
        <el-form-item :label="$t('项目套餐')">
          <div style="width:100%">
            <div class="line-head" style="display:flex;gap:8px;margin-bottom:6px;font-size:12px;color:var(--el-text-color-secondary)">
              <span style="flex:1">{{ $t('套餐') }}</span>
              <span style="width:130px">{{ $t('数量') }}</span>
              <span style="width:110px;text-align:right">{{ $t('单价') }}</span>
              <span style="width:120px;text-align:right">{{ $t('金额') }}</span>
              <span style="width:44px"></span>
            </div>
            <div v-for="(pkg, index) in quoteForm.packages" :key="pkg.project_package_id" class="line-row quote-line-row">
              <div class="quote-line-info">
                <div>{{ pkg.package_no ? `${pkg.package_no} ` : '' }}{{ pkg.name }}</div>
                <div class="muted">{{ pkg.spec || '-' }}</div>
              </div>
              <el-input-number class="quote-line-qty" v-model="pkg.qty" :min="1" :precision="0" :step="1" />
              <span class="quote-line-unit-price">{{ money(pkg.unit_price) }}</span>
              <span class="quote-line-amount">{{ money(packageAmount(pkg)) }}</span>
              <el-button class="quote-line-delete" text type="danger" @click="quoteForm.packages.splice(index, 1)">{{ $t('删除') }}</el-button>
            </div>
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
              <el-button text type="primary" @click="openProjectPackageCreate">+ {{ $t('增加套餐') }}</el-button>
              <el-select v-if="savedPackageOptions.length" v-model="savedPackagePick" clearable
                :placeholder="$t('从已保存的项目套餐添加')" style="width:280px" @change="chooseSavedPackage">
                <el-option v-for="pkg in savedPackageOptions" :key="pkg.id" :value="pkg.id"
                  :label="`${pkg.package_no || ''} ${pkg.name}`" />
              </el-select>
            </div>
            <div v-if="!quoteForm.packages.length" class="muted" style="margin-top:6px">
              {{ $t('项目订单通过增加套餐订制，项目套餐仅保存在当前项目下，不进入产品主数据') }}
            </div>
          </div>
        </el-form-item>

        <el-form-item :label="$t('库存预检查')">
          <div style="width:100%">
            <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px">
              <el-button :loading="precheckLoading" @click="runPrecheck">{{ $t('库存预检查') }}</el-button>
              <el-alert v-if="precheckRows.length" :type="precheckOk ? 'success' : 'error'" :closable="false" show-icon
                :title="precheckOk ? $t('库存充足') : $t('存在库存缺口')" style="flex:1" />
            </div>
            <el-table v-if="precheckRows.length" :data="precheckRows" border size="small">
              <el-table-column prop="code" :label="$t('编码')" width="110" />
              <el-table-column prop="name" :label="$t('名称')" min-width="160" />
              <el-table-column prop="required" :label="$t('需求')" width="90" align="right" />
              <el-table-column prop="available" :label="$t('可用')" width="90" align="right" />
              <el-table-column :label="$t('缺口')" width="90" align="right">
                <template #default="{ row }">
                  <span :style="{ color: Number(row.shortage) > 0 ? '#f56c6c' : '' }">{{ row.shortage }}</span>
                </template>
              </el-table-column>
            </el-table>
          </div>
        </el-form-item>

        <el-row :gutter="12">
          <el-col :xs="24" :sm="12" :lg="6"><el-form-item :label="$t('首付比例%')"><el-input-number v-model="quoteForm.down_ratio" :min="0" :max="100" style="width:100%" /></el-form-item></el-col>
          <el-col :xs="24" :sm="12" :lg="6"><el-form-item :label="$t('分期期数')"><el-input-number v-model="quoteForm.terms" :min="1" :max="60" style="width:100%" /></el-form-item></el-col>
          <el-col :xs="24" :sm="12" :lg="6"><el-form-item :label="$t('首付金额')"><div style="line-height:32px"><b>{{ money(quoteDownAmount) }}</b></div></el-form-item></el-col>
          <el-col :xs="24" :sm="12" :lg="6"><el-form-item :label="$t('每期金额')"><div style="line-height:32px"><b>{{ money(quotePerPeriod) }}</b></div></el-form-item></el-col>
        </el-row>
        <el-row :gutter="12">
          <el-col :xs="24" :sm="12" :lg="8"><el-form-item :label="$t('优惠金额')"><el-input-number v-model="quoteForm.discount_amount" :min="0" :precision="2" style="width:100%" /></el-form-item></el-col>
          <el-col :xs="24" :sm="16"><el-form-item :label="$t('报价备注')"><el-input v-model="quoteForm.remark" /></el-form-item></el-col>
        </el-row>
        <el-form-item :label="$t('报价合计')"><b>{{ money(quoteFinalAmount) }}</b></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="quoteDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="submitQuote">{{ $t('提交审批') }}</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="projectPackageDialog" :title="$t('项目套餐订制')" width="860px" append-to-body>
      <PackageSimulator ref="projectPackageSimulatorRef" v-model:form="projectPackageForm"
        v-model:lines="projectPackageLines" :options="options"
        :extra-products="projectPackageExtraProducts" :show-cost="false" show-template />
      <template #footer>
        <el-button @click="projectPackageDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="projectPackageSaving" @click="saveProjectPackage">{{ $t('保存并加入报价') }}</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="receiveDialog" :title="$t('收款核销')" width="480px">
      <el-form label-width="90px">
        <el-form-item :label="$t('收款金额')"><el-input-number v-model="receiveForm.amount" :min="0.01" :precision="2" style="width:100%" /></el-form-item>
        <el-form-item :label="$t('收款方式')">
          <el-select v-model="receiveForm.method" style="width:100%">
            <el-option v-for="item in options.payment_methods" :key="item.value" :label="$t(item.label)" :value="item.value" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('收款日期')"><el-input v-model="receiveForm.received_at" placeholder="2026-11-26" /></el-form-item>
        <el-form-item :label="$t('备注')"><el-input v-model="receiveForm.remark" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="receiveDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="submitReceive">{{ $t('提交收款') }}</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="issueDialog" :title="$t('新建领料单')" width="680px">
      <div v-for="(line, index) in issueForm.items" :key="index" class="line-row issue-line-row">
        <el-select class="issue-line-product" v-model="line.product_id" :placeholder="$t('选择产品')">
          <el-option v-for="product in materialProducts" :key="product.id" :value="product.id" :label="`${product.code} ${product.name}（${product.unit}）`" />
        </el-select>
        <el-input-number class="issue-line-qty" v-model="line.qty" :min="1" :precision="0" :step="1" />
        <el-button class="issue-line-delete" text type="danger" @click="issueForm.items.splice(index, 1)">{{ $t('删除') }}</el-button>
      </div>
      <el-button text type="primary" @click="issueForm.items.push({ product_id: null, qty: 1 })">+ {{ $t('添加产品') }}</el-button>
      <el-form label-width="70px" class="mt12">
        <el-form-item :label="$t('备注')"><el-input v-model="issueForm.remark" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="issueDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="submitIssue">{{ $t('提交领料') }}</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="returnDialog" :title="$t('余料退回')" width="560px">
      <div v-for="line in returnForm.items" :key="line.product_id" class="line-row return-line-row">
        <span class="return-line-name">{{ line.product_name }}</span>
        <span class="muted return-line-issued">{{ $t('已领') }} {{ line.max }}</span>
        <el-input-number class="return-line-qty" v-model="line.qty" :min="0" :max="Math.floor(Number(line.max) || 0)" :precision="0" :step="1" />
      </div>
      <el-form label-width="70px"><el-form-item :label="$t('备注')"><el-input v-model="returnForm.remark" /></el-form-item></el-form>
      <template #footer>
        <el-button @click="returnDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="submitReturn">{{ $t('确认退回') }}</el-button>
      </template>
    </el-dialog>

    <!-- 勘测：结构材料选择器（固定 structural_material，仅产品/产品组合 tab） -->
    <ProductPicker v-model="structuralPickerVisible" :title="$t('选择结构材料')"
      :types="['material', 'combination']" fixed-material-tag="structural_material"
      @select="onPickStructuralMaterial" />
    <!-- 勘测：电气辅材选择器（固定 electrical_auxiliary，仅产品/产品组合 tab） -->
    <ProductPicker v-model="electricalPickerVisible" :title="$t('选择电气辅材')"
      :types="['material', 'combination']" fixed-material-tag="electrical_auxiliary"
      @select="onPickElectricalMaterial" />
  </div>
</template>

<style scoped>
.quote-summary-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.quote-summary-total { font-size: 22px; color: var(--el-color-primary); }
.quote-summary-item { height: 100%; padding: 12px; border: 1px solid var(--el-border-color-lighter); border-radius: 8px; background: var(--el-fill-color-lighter); display: flex; flex-direction: column; gap: 6px; }
.qs-title { font-size: 13px; font-weight: 600; color: #303133; }
.qs-amount { font-size: 18px; font-weight: 700; color: #303133; }
.qs-hint { font-size: 12px; line-height: 1.5; }
.stage-track { display: flex; align-items: stretch; overflow-x: auto; padding-bottom: 4px; }
.stage-block { display: flex; align-items: center; }
.stage-item { display: flex; gap: 8px; min-width: 168px; max-width: 240px; padding: 10px 12px; border: 1px solid var(--el-border-color-light); border-radius: 8px; background: var(--el-fill-color-lighter); }
.stage-item.in_progress { border-color: var(--el-color-primary); background: var(--el-color-primary-light-9); }
.stage-item.completed { border-color: var(--el-color-success-light-5); background: var(--el-color-success-light-9); }
.stage-item.locked { opacity: .72; }
.stage-index { width: 22px; height: 22px; border-radius: 50%; background: var(--el-border-color); color: #fff; font-size: 12px; display: flex; align-items: center; justify-content: center; flex: none; }
.stage-item.in_progress .stage-index { background: var(--el-color-primary); }
.stage-item.completed .stage-index { background: var(--el-color-success); }
.stage-body { display: flex; flex-direction: column; gap: 4px; align-items: flex-start; }
.stage-name { font-weight: 600; font-size: 13px; }
.stage-owner { font-size: 12px; }
.stage-blockers { font-size: 12px; line-height: 1.4; }
.stage-meta { font-size: 11px; }
.stage-arrow { padding: 0 8px; color: var(--el-text-color-placeholder); }

/* 报价套餐行与领料/退料行：PC 单行展示，手机端重排为两行避免挤压 */
.quote-line-row { display: flex; gap: 8px; margin-bottom: 8px; align-items: center; }
.quote-line-info { flex: 1; min-width: 0; }
.quote-line-qty { width: 130px; flex: none; }
.quote-line-unit-price { width: 110px; text-align: right; flex: none; white-space: nowrap; }
.quote-line-amount { width: 120px; text-align: right; flex: none; white-space: nowrap; }
.quote-line-delete { width: 44px; flex: none; margin-left: 0; padding: 0; }
.issue-line-row { display: flex; gap: 8px; margin-bottom: 8px; align-items: center; }
.issue-line-product { flex: 1; min-width: 0; }
.issue-line-qty { width: 130px; flex: none; }
.issue-line-delete { flex: none; margin-left: 0; }
.return-line-row { display: flex; gap: 10px; align-items: center; margin-bottom: 8px; }
.return-line-name { flex: 1; min-width: 0; }
.return-line-qty { width: 130px; flex: none; }

@media (max-width: 768px) {
  .quote-line-row { flex-wrap: wrap; }
  .quote-line-info { flex: 0 0 100%; order: 1; }
  .quote-line-qty { order: 2; width: 96px !important; }
  .quote-line-unit-price { display: none; }
  .quote-line-amount { order: 3; flex: 1; min-width: 0; width: auto; text-align: right !important; }
  .quote-line-delete { order: 4; width: auto; }
  .issue-line-row { flex-wrap: wrap; }
  .issue-line-product { flex: 0 0 100%; order: 1; width: 100%; }
  .issue-line-qty { order: 2; width: 96px !important; }
  .issue-line-delete { order: 3; margin-left: auto; }
  .return-line-row { flex-wrap: wrap; }
  .return-line-name { flex: 0 0 100%; order: 1; }
  .return-line-issued { order: 2; }
  .return-line-qty { order: 3; width: 96px !important; margin-left: auto; }
}
</style>
