<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { post, put, del } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import FileUploader from '@/components/FileUploader.vue';
import { money } from '@/utils/format';
import { t } from '@/i18n';
import { filterProductsByRole, filterProductsByTag, filterSellableProducts } from '@/utils/materialCategory';

const props = defineProps({ detail: { type: Object, required: true }, options: { type: Object, required: true } });
const emit = defineEmits(['reload']);
const auth = useAuthStore();
const project = computed(() => props.detail.project || {});
const engineers = computed(() => props.detail.engineers || []);
const electricalQuote = computed(() => props.detail.electrical_quote || null);
const preparation = computed(() => props.detail.construction_preparation || null);
const commissioning = computed(() => props.detail.commissioning_checks || []);
const tools = computed(() => props.detail.tools || []);
const toolLoans = computed(() => props.detail.tool_loans || []);
const training = computed(() => props.detail.customer_training || null);
const safety = computed(() => props.detail.safety_briefing || null);
const changeOrders = computed(() => props.detail.change_orders || []);
const isManager = computed(() => ['admin', 'store_manager'].includes(auth.role));
const canCustomerConfirm = computed(() => ['admin', 'store_manager', 'store_clerk'].includes(auth.role));

const ERROR_CODES = {
  electrical_quote_edit_forbidden: '仅项目电气工程师可编辑电气报价',
  construction_preparation_incomplete: '请先补齐工期、里程碑、施工方法和工程师技术交底',
  captain_forbidden: '仅本项目施工队长可执行此操作',
  commissioning_checklist_not_passed: '调试通过前所有检查项必须合格',
  commissioning_passed_required: '现场接线、逆变器、电池调试、防逆流测试全部合格后才能验收',
  ct_required_for_hybrid: '混网系统必须安装 CT 并完成防逆流测试，防止电流流向电网',
  factory_test_not_passed: '出厂通电测试需逐项合格后才能标记测试通过',
  factory_test_required: '仍有装配项未完成出厂通电测试，不能验收',
  assembly_material_source_required: '请选择装配物料来源（库存领料或外购）',
  purchase_supplier_required: '请填写外购供应商',
  invalid_project_material_issue: '领料单不属于本项目',
  assembly_tested_cannot_delete: '已通过出厂测试的装配项不能删除',
  assembly_not_found: '装配项不存在',
  tool_not_available: '该工具当前不可借出',
  progress_payment_required: '二期款到账后才能把工具运至现场',
  safety_briefing_required: '请先完成安全交底并确认',
  change_order_confirmation_required: '存在未确认的现场变更单，不能报完工',
  customer_training_required: '请先登记客户培训',
  training_signature_required: '请上传客户培训签字附件',
};
function showError(error) {
  ElMessage.error(ERROR_CODES[error.code] ? t(ERROR_CODES[error.code]) : (error.message || t('操作失败')));
}
async function act(path, payload, successText, method = 'post') {
  try {
    await (method === 'put' ? put(path, payload) : post(path, payload));
    ElMessage.success(successText || t('操作成功'));
    emit('reload');
  } catch (error) { showError(error); }
}
function listOf(value) {
  if (Array.isArray(value)) return value;
  if (!value) return [];
  try { return JSON.parse(value); } catch { return []; }
}
function lines(value) {
  return String(value || '').split('\n').map((item) => item.trim()).filter(Boolean);
}
function isAssigned(roleType) {
  return engineers.value.some((item) => item.role_type === roleType && Number(item.user_id) === Number(auth.user?.id));
}

// 电气 BOM 与人天报价
const GROUPS = [
  { key: 'labor', label: '人天', unit: '人天' },
  { key: 'purchased_material', label: '外购材料', unit: '' },
  { key: 'inventory_material', label: '库存材料', unit: '' },
];
const electricalForm = reactive({ labor: [], purchased_material: [], inventory_material: [], remark: '' });
const canEditElectrical = computed(() => {
  if (!['created', 'surveying', 'surveyed', 'quoted'].includes(project.value.status)) return false;
  if (auth.role === 'admin') return true;
  // 销售代录：同店店长/店员可代为录入与提交电气辅材报价（审批仍仅店长）
  if (['store_manager', 'store_clerk'].includes(auth.role)) return true;
  return auth.role === 'electrical_engineer' && isAssigned('electrical');
});
const electricalStatusType = computed(() => ({ draft: 'info', pending: 'warning', approved: 'success', rejected: 'danger' }[electricalQuote.value?.status] || 'info'));
function syncElectrical() {
  const items = electricalQuote.value?.items || [];
  for (const group of GROUPS) {
    electricalForm[group.key] = items.filter((item) => item.item_type === group.key).map((item) => ({
      item_type: group.key, name: item.name || '', spec: item.spec || '', unit: item.unit || '',
      qty: Number(item.qty || 1), unit_price: Number(item.unit_price || 0),
      product_id: item.product_id || null, remark: item.remark || '',
    }));
  }
  electricalForm.remark = electricalQuote.value?.remark || '';
}
function addElectricalRow(group) {
  electricalForm[group.key].push({ item_type: group.key, name: '', spec: '', unit: group.unit, qty: 1, unit_price: 0, product_id: null, remark: '' });
}
const electricalProducts = computed(() => filterSellableProducts(filterProductsByRole(props.options.products || [], auth.role), auth.role));
function selectElectricalProduct(row, productId) {
  const product = (props.options.products || []).find((item) => Number(item.id) === Number(productId));
  if (product) Object.assign(row, { name: product.name, spec: product.model || product.code, unit: product.unit, unit_price: Number(product.sale_price || 0) });
}
function amountOf(row) { return Math.round(Number(row.qty || 0) * Number(row.unit_price || 0) * 100) / 100; }
function electricalItems() {
  return GROUPS.flatMap((group) => electricalForm[group.key].filter((row) => String(row.name || '').trim()));
}
async function saveElectrical() {
  const items = electricalItems();
  if (!items.length) return ElMessage.warning(t('请先填写电气报价明细'));
  await act(`/project/projects/${project.value.id}/electrical-quote`, { items, remark: electricalForm.remark }, t('电气报价已保存'), 'put');
}
async function rejectElectrical() {
  try {
    const { value } = await ElMessageBox.prompt(t('请填写驳回原因'), t('驳回电气报价'), { confirmButtonText: t('确认驳回'), cancelButtonText: t('取消') });
    await act(`/project/projects/${project.value.id}/electrical-quote/reject`, { remark: value || '' }, t('已驳回'));
  } catch (error) { if (error !== 'cancel' && error !== 'close') showError(error); }
}

// 施工准备与技术交底
// 状态白名单与后端 saveConstructionPreparation 完全对齐：勘测完成/已报价阶段即可录入工期与交底，
// 避免签约前因 UI 禁用导致「无法填工期 → 队长不能排期确认 → 合同创建被 schedule 阻塞」的死锁（2026-12 P1）
const PREP_EDIT_STATUSES = ['surveyed', 'quoted', 'contracted', 'material_issued'];
const prepForm = reactive({ estimated_days: 1, milestones: [], method_statement: '', structural_briefing: '', electrical_briefing: '' });
const canStructuralPrep = computed(() => PREP_EDIT_STATUSES.includes(project.value.status)
  && (auth.role === 'admin' || (auth.role === 'structural_engineer' && isAssigned('structural'))));
const canElectricalPrep = computed(() => PREP_EDIT_STATUSES.includes(project.value.status)
  && (auth.role === 'admin' || (auth.role === 'electrical_engineer' && isAssigned('electrical'))));
const canCaptainConfirm = computed(() => auth.role === 'construction_captain'
  && Number(project.value.captain_user_id) === Number(auth.user?.id)
  && ['contracted', 'material_issued'].includes(project.value.status));
const canCommissioning = computed(() => ['constructing', 'constructed'].includes(project.value.status)
  && (auth.role === 'admin' || (auth.role === 'electrical_engineer' && isAssigned('electrical'))));
function syncPreparation() {
  Object.assign(prepForm, {
    estimated_days: Number(preparation.value?.estimated_days || 1),
    milestones: listOf(preparation.value?.milestones).map((item) => ({ name: item.name || '', planned_date: item.planned_date || '', remark: item.remark || '' })),
    method_statement: preparation.value?.method_statement || '',
    structural_briefing: preparation.value?.structural_briefing || '',
    electrical_briefing: preparation.value?.electrical_briefing || '',
  });
}
async function savePreparation() {
  const payload = {};
  if (canStructuralPrep.value) Object.assign(payload, {
    estimated_days: Number(prepForm.estimated_days), milestones: prepForm.milestones.filter((item) => item.name),
    method_statement: prepForm.method_statement, structural_briefing: prepForm.structural_briefing,
  });
  if (canElectricalPrep.value) payload.electrical_briefing = prepForm.electrical_briefing;
  await act(`/project/projects/${project.value.id}/construction/preparation`, payload, t('施工准备已保存'), 'put');
}

// 工期排期确认：队长确认班组可用后才可对外承诺
const scheduleForm = reactive({ committed_days: 1 });
const canScheduleConfirm = computed(() => auth.role === 'construction_captain'
  && Number(project.value.captain_user_id) === Number(auth.user?.id)
  && ['surveyed', 'quoted', 'contracted', 'material_issued'].includes(project.value.status));
function syncSchedule() {
  scheduleForm.committed_days = Number(preparation.value?.committed_days || preparation.value?.estimated_days || 1);
}
async function confirmSchedule() {
  await act(`/project/projects/${project.value.id}/construction/schedule/confirm`,
    { committed_days: Number(scheduleForm.committed_days) }, t('工期排期已确认'));
}

// 安全交底：高空作业、用电安全、脚手架或吊装要求
const safetyForm = reactive({ topicsText: '', attendeesText: '', briefing_at: '', remark: '' });
const canSafetySave = computed(() => ['contracted', 'material_issued'].includes(project.value.status)
  && (isManager.value || (auth.role === 'construction_captain'
    && Number(project.value.captain_user_id) === Number(auth.user?.id))));
const canSafetyConfirm = computed(() => auth.role === 'construction_captain'
  && Number(project.value.captain_user_id) === Number(auth.user?.id)
  && ['contracted', 'material_issued'].includes(project.value.status));
function syncSafety() {
  Object.assign(safetyForm, {
    topicsText: listOf(safety.value?.topics).join('\n'),
    attendeesText: listOf(safety.value?.attendees).join('\n'),
    briefing_at: safety.value?.briefing_at || '',
    remark: safety.value?.remark || '',
  });
}
async function saveSafety() {
  if (!lines(safetyForm.topicsText).length) return ElMessage.warning(t('请填写安全交底内容'));
  if (!lines(safetyForm.attendeesText).length) return ElMessage.warning(t('请填写参加交底人员'));
  if (!safetyForm.briefing_at) return ElMessage.warning(t('请选择交底时间'));
  await act(`/project/projects/${project.value.id}/safety-briefing`, {
    topics: lines(safetyForm.topicsText), attendees: lines(safetyForm.attendeesText),
    briefing_at: safetyForm.briefing_at, remark: safetyForm.remark,
  }, t('安全交底已保存'), 'put');
}
async function confirmSafety() {
  await act(`/project/projects/${project.value.id}/safety-briefing/confirm`, {}, t('安全交底已确认'));
}

// 现场变更单：书面确认后同步价格与工期
const changeForm = reactive({ scope: '', reason: '', price_delta: 0, days_delta: 0, customer_confirm_file_id: null });
const canChangeOrder = computed(() => project.value.status === 'constructing'
  && (isManager.value
    || (auth.role === 'structural_engineer' && isAssigned('structural'))
    || (auth.role === 'electrical_engineer' && isAssigned('electrical'))));
async function createChangeOrder() {
  if (!changeForm.scope) return ElMessage.warning(t('请填写变更内容'));
  await act(`/project/projects/${project.value.id}/change-orders`, {
    scope: changeForm.scope, reason: changeForm.reason,
    price_delta: Number(changeForm.price_delta || 0), days_delta: Number(changeForm.days_delta || 0),
  }, t('现场变更单已创建，待客户确认'));
  Object.assign(changeForm, { scope: '', reason: '', price_delta: 0, days_delta: 0, customer_confirm_file_id: null });
}
async function confirmChangeOrder(row) {
  await act(`/project/projects/${project.value.id}/change-orders/${row.id}/confirm`,
    { customer_confirm_file_id: changeForm.customer_confirm_file_id }, t('变更单已确认'));
}
async function rejectChangeOrder(row) {
  await act(`/project/projects/${project.value.id}/change-orders/${row.id}/reject`, {}, t('变更单已驳回'));
}

// 电气装配项：配电箱、汇流箱、控制柜等，由电气工程师自行填写
const boxProducts = computed(() => {
  const boxes = filterSellableProducts(
    (props.options.products || []).filter((item) => item.category === 'distribution_box'),
    auth.role
  );
  return auth.role === 'electrical_engineer'
    ? filterProductsByTag(boxes, 'electrical_auxiliary')
    : boxes;
});
const electricalEngineerOptions = computed(() => (props.options.engineers || []).filter((item) => item.type === 'electrical' && item.user_id));
const assemblies = computed(() => props.detail.assembly_tasks || []);
const assemblyIssues = computed(() => (props.detail.issues || []).filter((item) => ['approved', 'issued'].includes(item.status)));
const canAssembly = computed(() => isManager.value || canElectricalPrep.value
  || (auth.role === 'electrical_engineer' && isAssigned('electrical')));
const ASSEMBLY_TYPES = ['distribution_box', 'combiner_box', 'control_cabinet', 'other'];
const ASSEMBLY_STATUS = { pending: '待装配', in_progress: '装配中', completed: '已完成', tested: '出厂测试合格' };
const TYPE_LABEL = { distribution_box: '配电箱', combiner_box: '汇流箱', control_cabinet: '控制柜', other: '其他' };
const SOURCE_LABEL = { inventory: '库存领料', purchase: '外购' };
const assemblyDialog = ref(false);
function emptyAssembly() {
  return {
    id: null, assembly_name: '', assembly_type: 'distribution_box', purpose: '',
    material_source: 'inventory', issue_id: null, purchase_supplier: '', purchase_amount: null,
    box_product_id: null, assigned_to: null, status: 'pending', componentsText: '', results: [], remark: '',
  };
}
const assemblyForm = reactive(emptyAssembly());
function toTestRows(value) {
  return listOf(value).map((item) => {
    const row = typeof item === 'string' ? { name: item, passed: false } : item;
    return { name: row.name || '', passed: Boolean(row.passed) };
  });
}
function openAssemblyDialog(row) {
  Object.assign(assemblyForm, emptyAssembly());
  if (row) {
    Object.assign(assemblyForm, {
      id: row.id,
      assembly_name: row.assembly_name || '',
      assembly_type: row.assembly_type || 'distribution_box',
      purpose: row.purpose || '',
      material_source: row.material_source || 'inventory',
      issue_id: row.issue_id || null,
      purchase_supplier: row.purchase_supplier || '',
      purchase_amount: row.purchase_amount === null || row.purchase_amount === undefined ? null : Number(row.purchase_amount),
      box_product_id: row.box_product_id || null,
      assigned_to: row.assigned_to || null,
      status: row.status || 'pending',
      componentsText: listOf(row.components).join('\n'),
      results: toTestRows(row.test_results),
      remark: row.remark || '',
    });
  }
  assemblyDialog.value = true;
}
function addTestRow() { assemblyForm.results.push({ name: '', passed: false }); }
async function saveAssembly() {
  if (!assemblyForm.assembly_name.trim()) return ElMessage.warning(t('请填写装配名称'));
  if (assemblyForm.material_source === 'purchase' && !assemblyForm.purchase_supplier.trim()) {
    return ElMessage.warning(t('请填写外购供应商'));
  }
  try {
    await put(`/project/projects/${project.value.id}/assembly`, {
      id: assemblyForm.id,
      assembly_name: assemblyForm.assembly_name,
      assembly_type: assemblyForm.assembly_type,
      purpose: assemblyForm.purpose,
      material_source: assemblyForm.material_source,
      issue_id: assemblyForm.material_source === 'inventory' ? assemblyForm.issue_id : null,
      purchase_supplier: assemblyForm.material_source === 'purchase' ? assemblyForm.purchase_supplier : null,
      purchase_amount: assemblyForm.material_source === 'purchase' ? assemblyForm.purchase_amount : null,
      box_product_id: assemblyForm.box_product_id,
      assigned_to: assemblyForm.assigned_to,
      status: assemblyForm.status,
      components: lines(assemblyForm.componentsText),
      test_results: assemblyForm.results.filter((item) => item.name),
      remark: assemblyForm.remark,
    });
    ElMessage.success(t('装配记录已保存'));
    assemblyDialog.value = false;
    emit('reload');
  } catch (error) { showError(error); }
}
async function removeAssembly(row) {
  try { await ElMessageBox.confirm(t('确认删除该装配记录？'), t('提示'), { type: 'warning' }); } catch { return; }
  try {
    await del(`/project/projects/${project.value.id}/assembly/${row.id}`);
    ElMessage.success(t('装配记录已删除'));
    emit('reload');
  } catch (error) { showError(error); }
}
const CHECK_TYPES = [
  { key: 'wiring', label: '现场接线' },
  { key: 'inverter', label: '逆变器调试' },
  { key: 'battery', label: '电池调试' },
  { key: 'anti_backflow', label: '防逆流测试（CT）' },
];
const isHybrid = computed(() => /混网|并离网|hybrid/i.test(project.value.system_type || ''));
const checkForms = reactive({});
for (const type of CHECK_TYPES) checkForms[type.key] = reactive({ checklist: [], result: 'draft', remark: '', ct_installed: false });
function syncChecks() {
  for (const type of CHECK_TYPES) {
    const row = commissioning.value.find((item) => item.check_type === type.key);
    Object.assign(checkForms[type.key], {
      checklist: listOf(row?.checklist).map((item) => ({ name: item.name || '', passed: Boolean(item.passed), remark: item.remark || '' })),
      result: row?.result || 'draft', remark: row?.remark || '',
      ct_installed: Boolean(row?.ct_installed),
    });
  }
}
async function saveCheck(type) {
  const form = checkForms[type];
  await act(`/project/projects/${project.value.id}/commissioning/${type}`, {
    checklist: form.checklist.filter((item) => item.name), result: form.result, remark: form.remark,
    ct_installed: Boolean(form.ct_installed),
  }, t('调试检查表已保存'), 'put');
}

// 工具资产
const toolForm = reactive({ name: '', spec: '', serial_no: '' });
const borrowForm = reactive({ tool_id: null, remark: '' });
const availableTools = computed(() => tools.value.filter((item) => item.status === 'available'));
async function createTool() {
  if (!toolForm.name) return ElMessage.warning(t('请填写工具名称'));
  await act(`/project/projects/${project.value.id}/tools`, { ...toolForm }, t('工具已登记'));
  Object.assign(toolForm, { name: '', spec: '', serial_no: '' });
}
async function borrowTool() {
  if (!borrowForm.tool_id) return ElMessage.warning(t('请选择工具'));
  await act(`/project/projects/${project.value.id}/tool-loans`, { ...borrowForm }, t('工具借出已登记'));
  borrowForm.tool_id = null; borrowForm.remark = '';
}
function toolStatusLabel(status) { return t({ borrowed: '已借出', delivered: '已送达', returned: '已归还' }[status] || status); }

// 客户培训
const trainingForm = reactive({ trained_at: '', topicsText: '', remark: '', signature_file_id: null, customer_name: '' });
const canTraining = computed(() => (auth.role === 'admin' || (auth.role === 'electrical_engineer' && isAssigned('electrical')))
  && ['constructed', 'accepted', 'grid_connected'].includes(project.value.status));
function syncTraining() {
  Object.assign(trainingForm, {
    trained_at: training.value?.trained_at || '', topicsText: listOf(training.value?.topics).join('\n'),
    remark: training.value?.remark || '', signature_file_id: training.value?.signature_file_id || null,
    customer_name: training.value?.customer_name || project.value.customer_name || '',
  });
}
async function saveTraining() {
  await act(`/project/projects/${project.value.id}/training`, {
    trained_at: trainingForm.trained_at, topics: lines(trainingForm.topicsText), remark: trainingForm.remark,
  }, t('客户培训已保存'), 'put');
}
function onTrainingSignature(file) { trainingForm.signature_file_id = file.id; }

watch(() => props.detail, () => {
  syncElectrical(); syncPreparation(); syncSchedule(); syncSafety(); syncChecks(); syncTraining();
}, { immediate: true });
</script>

<template>
  <el-tabs type="card">
    <el-tab-pane :label="$t('电气辅材报价')" name="electrical">
      <el-alert type="info" :closable="false" show-icon class="mb12"
        :title="$t('电气工程师负责提交电气辅材类报价（完整 BOM 与人天）；工程师可委托项目销售人员代为录入。提交后由店长审批，通过后自动并入项目总报价。')" />
      <div class="page-header">
        <div>
          <el-tag :type="electricalStatusType">{{ $t({ draft: '草稿', pending: '待店长审批', approved: '已通过', rejected: '已驳回' }[electricalQuote?.status] || '草稿') }}</el-tag>
          <span v-if="electricalQuote" class="muted ml8">{{ $t('版本') }} v{{ electricalQuote.version }} · {{ money(electricalQuote.total_amount) }}</span>
        </div>
        <div>
          <template v-if="canEditElectrical">
            <el-button size="small" type="primary" @click="saveElectrical">{{ $t('保存电气报价') }}</el-button>
            <el-button v-if="['draft', 'rejected'].includes(electricalQuote?.status)" size="small" type="warning"
              @click="act(`/project/projects/${project.id}/electrical-quote/submit`, {}, $t('电气报价已提交'))">{{ $t('提交店长审批') }}</el-button>
          </template>
          <template v-if="isManager && electricalQuote?.status === 'pending'">
            <el-button size="small" type="success" @click="act(`/project/projects/${project.id}/electrical-quote/approve`, {}, $t('电气报价已审批'))">{{ $t('通过') }}</el-button>
            <el-button size="small" type="danger" @click="rejectElectrical">{{ $t('驳回') }}</el-button>
          </template>
        </div>
      </div>
      <template v-for="group in GROUPS" :key="group.key">
        <div class="page-header compact">
          <b>{{ $t(group.label) }}</b>
          <el-button v-if="canEditElectrical" text type="primary" size="small" @click="addElectricalRow(group)">+ {{ $t('添加') }}</el-button>
        </div>
        <el-table :data="electricalForm[group.key]" border size="small">
          <el-table-column :label="$t('名称')" min-width="190">
            <template #default="{ row }">
              <el-select v-if="canEditElectrical && group.key !== 'labor'" v-model="row.product_id" filterable size="small" style="width:100%" @change="selectElectricalProduct(row, $event)">
                <el-option v-for="product in electricalProducts" :key="product.id" :value="product.id" :label="`${product.code} ${product.name}`" />
              </el-select>
              <el-input v-else-if="canEditElectrical" v-model="row.name" size="small" />
              <span v-else>{{ row.name }}</span>
            </template>
          </el-table-column>
          <el-table-column :label="$t('规格')" min-width="120"><template #default="{ row }"><el-input v-if="canEditElectrical" v-model="row.spec" size="small" /><span v-else>{{ row.spec || '-' }}</span></template></el-table-column>
          <el-table-column :label="$t('单位')" width="85"><template #default="{ row }"><el-input v-if="canEditElectrical" v-model="row.unit" size="small" /><span v-else>{{ row.unit || '-' }}</span></template></el-table-column>
          <el-table-column :label="$t('数量/人天')" width="115"><template #default="{ row }"><el-input-number v-if="canEditElectrical" v-model="row.qty" :min="1" :precision="0" size="small" controls-position="right" style="width:100%" /><span v-else>{{ row.qty }}</span></template></el-table-column>
          <el-table-column :label="$t('单价')" width="120"><template #default="{ row }"><el-input-number v-if="canEditElectrical" v-model="row.unit_price" :min="0" :precision="2" size="small" controls-position="right" style="width:100%" /><span v-else>{{ money(row.unit_price) }}</span></template></el-table-column>
          <el-table-column :label="$t('金额')" width="115" align="right"><template #default="{ row }">{{ money(amountOf(row)) }}</template></el-table-column>
          <el-table-column v-if="canEditElectrical" :label="$t('操作')" width="70"><template #default="{ $index }"><el-button link type="danger" size="small" @click="electricalForm[group.key].splice($index, 1)">{{ $t('删除') }}</el-button></template></el-table-column>
        </el-table>
      </template>
      <el-input v-if="canEditElectrical" v-model="electricalForm.remark" class="mt12" type="textarea" :rows="2" :placeholder="$t('报价备注')" />
    </el-tab-pane>

    <el-tab-pane :label="$t('施工准备与交底')" name="preparation">
      <el-alert type="info" :closable="false" show-icon class="mb12"
        :title="$t('结构工程师制定工期、里程碑和施工方法，电气/结构工程师分别交底，队长确认后才可开工。')" />
      <el-tag :type="preparation?.status === 'confirmed' ? 'success' : preparation?.status === 'ready' ? 'warning' : 'info'">
        {{ $t({ draft: '准备中', ready: '待队长确认', confirmed: '队长已确认' }[preparation?.status] || '准备中') }}
      </el-tag>
      <el-form label-position="top" class="mt12">
        <el-row :gutter="12">
          <el-col :xs="24" :sm="8"><el-form-item :label="$t('预计施工工期（天）')"><el-input-number v-model="prepForm.estimated_days" :min="1" :max="3650" :disabled="!canStructuralPrep" style="width:100%" /></el-form-item></el-col>
          <el-col :xs="24" :sm="16"><el-form-item :label="$t('施工方法与标准')"><el-input v-model="prepForm.method_statement" type="textarea" :rows="2" :disabled="!canStructuralPrep" /></el-form-item></el-col>
        </el-row>
        <el-row :gutter="12">
          <el-col :xs="24" :sm="8"><el-form-item :label="$t('队长确认工期（天）')"><el-input-number v-model="scheduleForm.committed_days" :min="1" :max="3650" :disabled="!canScheduleConfirm" style="width:100%" /></el-form-item></el-col>
          <el-col :xs="24" :sm="16">
            <el-form-item :label="$t('班组排期确认')">
              <el-tag :type="preparation?.schedule_confirmed_at ? 'success' : 'info'">
                {{ preparation?.schedule_confirmed_at ? $t('施工组长已确认班组可用') : $t('待施工组长确认排期') }}
              </el-tag>
              <el-button v-if="canScheduleConfirm" size="small" type="success" style="margin-left:8px"
                @click="confirmSchedule">{{ $t('确认排期') }}</el-button>
            </el-form-item>
          </el-col>
        </el-row>
        <el-form-item :label="$t('施工里程碑')">
          <div v-for="(item, index) in prepForm.milestones" :key="index" class="line-row">
            <el-input v-model="item.name" :placeholder="$t('里程碑名称')" :disabled="!canStructuralPrep" />
            <el-input v-model="item.planned_date" placeholder="YYYY-MM-DD" :disabled="!canStructuralPrep" />
            <el-input v-model="item.remark" :placeholder="$t('备注')" :disabled="!canStructuralPrep" />
            <el-button v-if="canStructuralPrep" text type="danger" @click="prepForm.milestones.splice(index, 1)">{{ $t('删除') }}</el-button>
          </div>
          <el-button v-if="canStructuralPrep" text type="primary" @click="prepForm.milestones.push({ name: '', planned_date: '', remark: '' })">+ {{ $t('添加里程碑') }}</el-button>
        </el-form-item>
        <el-form-item :label="$t('结构工程师技术交底')"><el-input v-model="prepForm.structural_briefing" type="textarea" :rows="3" :disabled="!canStructuralPrep" /></el-form-item>
        <el-form-item :label="$t('电气工程师技术交底')"><el-input v-model="prepForm.electrical_briefing" type="textarea" :rows="3" :disabled="!canElectricalPrep" /></el-form-item>
        <el-button v-if="canStructuralPrep || canElectricalPrep" type="primary" @click="savePreparation">{{ $t('保存施工准备') }}</el-button>
        <el-button v-if="canCaptainConfirm" type="success" :disabled="preparation?.status !== 'ready'"
          @click="act(`/project/projects/${project.id}/construction/preparation/confirm`, {}, $t('技术交底已确认'))">{{ $t('队长确认技术交底') }}</el-button>
      </el-form>
    </el-tab-pane>

    <el-tab-pane :label="$t('装配与调试')" name="commissioning">
      <el-card shadow="never">
        <template #header>
          <div style="display:flex;align-items:center;justify-content:space-between">
            <span>{{ $t('电气装配项') }}</span>
            <el-button v-if="canAssembly" type="primary" size="small" @click="openAssemblyDialog(null)">{{ $t('新增装配项') }}</el-button>
          </div>
        </template>
        <el-table :data="assemblies" size="small">
          <el-table-column :label="$t('装配名称')">
            <template #default="{ row }">{{ row.assembly_name || $t('配电箱') }}</template>
          </el-table-column>
          <el-table-column :label="$t('类型')">
            <template #default="{ row }">{{ $t(TYPE_LABEL[row.assembly_type] || '其他') }}</template>
          </el-table-column>
          <el-table-column :label="$t('物料来源')">
            <template #default="{ row }">
              <el-tag size="small">{{ $t(SOURCE_LABEL[row.material_source] || '-') }}</el-tag>
              <span v-if="row.material_source === 'inventory'" class="muted"> {{ row.issue_no || '' }}</span>
              <span v-else class="muted"> {{ row.purchase_supplier || '' }} {{ row.purchase_amount ? money(row.purchase_amount) : '' }}</span>
            </template>
          </el-table-column>
          <el-table-column :label="$t('装配状态')">
            <template #default="{ row }">
              <el-tag size="small" :type="row.factory_test_passed ? 'success' : 'info'">{{ $t(ASSEMBLY_STATUS[row.status] || row.status) }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column :label="$t('操作')" width="150">
            <template #default="{ row }">
              <el-button v-if="canAssembly" text type="primary" @click="openAssemblyDialog(row)">{{ $t('编辑') }}</el-button>
              <el-button v-if="canAssembly && !row.factory_test_passed" text type="danger" @click="removeAssembly(row)">{{ $t('删除') }}</el-button>
            </template>
          </el-table-column>
        </el-table>
        <div class="muted mt8">{{ $t('配电箱以外的汇流箱、控制柜等也在此登记，物料可走库存领料或外购。') }}</div>
      </el-card>

      <el-dialog v-model="assemblyDialog" :title="assemblyForm.id ? $t('编辑装配项') : $t('新增装配项')" width="760px">
        <el-form label-position="top">
          <el-row :gutter="12">
            <el-col :xs="24" :sm="10"><el-form-item :label="$t('装配名称')"><el-input v-model="assemblyForm.assembly_name" :placeholder="$t('如：配电箱、汇流箱、控制柜')" /></el-form-item></el-col>
            <el-col :xs="24" :sm="7"><el-form-item :label="$t('类型')"><el-select v-model="assemblyForm.assembly_type" style="width:100%"><el-option v-for="type in ASSEMBLY_TYPES" :key="type" :value="type" :label="$t(TYPE_LABEL[type])" /></el-select></el-form-item></el-col>
            <el-col :xs="24" :sm="7"><el-form-item :label="$t('装配状态')"><el-select v-model="assemblyForm.status" style="width:100%"><el-option v-for="(label, value) in ASSEMBLY_STATUS" :key="value" :value="value" :label="$t(label)" /></el-select></el-form-item></el-col>
          </el-row>
          <el-row :gutter="12">
            <el-col :xs="24" :sm="10"><el-form-item :label="$t('物料来源')"><el-radio-group v-model="assemblyForm.material_source"><el-radio label="inventory">{{ $t('库存领料') }}</el-radio><el-radio label="purchase">{{ $t('外购') }}</el-radio></el-radio-group></el-form-item></el-col>
            <el-col v-if="assemblyForm.material_source === 'inventory'" :xs="24" :sm="14"><el-form-item :label="$t('关联领料单')"><el-select v-model="assemblyForm.issue_id" clearable style="width:100%"><el-option v-for="item in assemblyIssues" :key="item.id" :value="item.id" :label="`${item.issue_no}（${item.status === 'issued' ? $t('已出库') : $t('已审批')}）`" /></el-select></el-form-item></el-col>
            <template v-else>
              <el-col :xs="24" :sm="9"><el-form-item :label="$t('外购供应商')"><el-input v-model="assemblyForm.purchase_supplier" /></el-form-item></el-col>
              <el-col :xs="24" :sm="5"><el-form-item :label="$t('外购金额')"><el-input-number v-model="assemblyForm.purchase_amount" :min="0" :precision="2" style="width:100%" /></el-form-item></el-col>
            </template>
          </el-row>
          <el-row :gutter="12">
            <el-col :xs="24" :sm="8"><el-form-item :label="$t('装配工程师')"><el-select v-model="assemblyForm.assigned_to" clearable :disabled="!isManager" style="width:100%"><el-option v-for="item in electricalEngineerOptions" :key="item.id" :value="item.user_id" :label="item.name" /></el-select></el-form-item></el-col>
            <el-col :xs="24" :sm="8"><el-form-item :label="$t('配电箱产品')"><el-select v-model="assemblyForm.box_product_id" clearable style="width:100%"><el-option v-for="item in boxProducts" :key="item.id" :value="item.id" :label="`${item.code} ${item.name}`" /></el-select></el-form-item></el-col>
            <el-col :xs="24" :sm="8"><el-form-item :label="$t('用途')"><el-input v-model="assemblyForm.purpose" :placeholder="$t('如：逆变器汇流、储能控制')" /></el-form-item></el-col>
          </el-row>
          <el-form-item :label="$t('装配物料记录（每行一项）')"><el-input v-model="assemblyForm.componentsText" type="textarea" :rows="3" /></el-form-item>
          <el-form-item :label="$t('出厂通电测试（逐项合格）')">
            <div style="width:100%">
              <div v-for="(item, index) in assemblyForm.results" :key="index" class="check-row">
                <el-input v-model="item.name" :placeholder="$t('测试项')" />
                <el-switch v-model="item.passed" :active-text="$t('合格')" />
                <el-button text type="danger" @click="assemblyForm.results.splice(index, 1)">{{ $t('删除') }}</el-button>
              </div>
              <el-button text type="primary" @click="addTestRow">+ {{ $t('添加测试项') }}</el-button>
            </div>
          </el-form-item>
          <el-form-item :label="$t('备注')"><el-input v-model="assemblyForm.remark" /></el-form-item>
        </el-form>
        <template #footer>
          <el-button @click="assemblyDialog = false">{{ $t('取消') }}</el-button>
          <el-button type="primary" @click="saveAssembly">{{ $t('保存装配记录') }}</el-button>
        </template>
      </el-dialog>
      <el-alert type="info" :closable="false" show-icon class="mb12"
        :title="$t('系统默认不向电网售电，市电仅作备用；混网系统必须安装 CT 并逐项完成防逆流测试。')" />
      <el-card v-for="type in CHECK_TYPES" :key="type.key" shadow="never" class="mt12">
        <template #header>{{ $t(type.label) }}</template>
        <div v-if="type.key === 'anti_backflow'" class="mb8">
          <el-switch v-model="checkForms[type.key].ct_installed" :active-text="$t('已安装 CT（防逆流）')" :disabled="!canCommissioning" />
          <el-tag v-if="isHybrid" type="warning" style="margin-left:8px">{{ $t('混网系统必须安装 CT') }}</el-tag>
        </div>
        <div v-for="(item, index) in checkForms[type.key].checklist" :key="index" class="check-row">
          <el-input v-model="item.name" :placeholder="$t('检查项')" :disabled="!canCommissioning" />
          <el-switch v-model="item.passed" :active-text="$t('合格')" :disabled="!canCommissioning" />
          <el-input v-model="item.remark" :placeholder="$t('备注')" :disabled="!canCommissioning" />
          <el-button v-if="canCommissioning" text type="danger" @click="checkForms[type.key].checklist.splice(index, 1)">{{ $t('删除') }}</el-button>
        </div>
        <el-button v-if="canCommissioning" text type="primary" @click="checkForms[type.key].checklist.push({ name: '', passed: false, remark: '' })">+ {{ $t('添加检查项') }}</el-button>
        <div class="mt12">
          <el-select v-model="checkForms[type.key].result" :disabled="!canCommissioning" style="width:180px"><el-option :label="$t('草稿')" value="draft" /><el-option :label="$t('合格')" value="passed" /><el-option :label="$t('不合格')" value="failed" /></el-select>
          <el-input v-model="checkForms[type.key].remark" :placeholder="$t('备注')" :disabled="!canCommissioning" style="width:320px;margin:0 8px" />
          <el-button v-if="canCommissioning" type="primary" @click="saveCheck(type.key)">{{ $t('保存检查表') }}</el-button>
        </div>
      </el-card>
    </el-tab-pane>

    <el-tab-pane :label="$t('安全交底与变更')" name="safety">
      <el-alert type="warning" :closable="false" show-icon class="mb12"
        :title="$t('正式开工前必须完成安全交底并留档；现场变更必须经客户书面确认，未确认的变更单会阻止报完工。')" />
      <el-card shadow="never">
        <template #header>{{ $t('安全交底记录') }}</template>
        <el-form label-position="top">
          <el-form-item :label="$t('交底内容（每行一项）')">
            <el-input v-model="safetyForm.topicsText" type="textarea" :rows="3" :disabled="!canSafetySave"
              :placeholder="$t('高空作业防护、用电安全、脚手架或吊装要求')" />
          </el-form-item>
          <el-form-item :label="$t('参加人员（每行一位）')"><el-input v-model="safetyForm.attendeesText" type="textarea" :rows="2" :disabled="!canSafetySave" /></el-form-item>
          <el-row :gutter="12">
            <el-col :xs="24" :sm="8"><el-form-item :label="$t('交底时间')"><el-date-picker v-model="safetyForm.briefing_at" type="datetime" value-format="YYYY-MM-DD HH:mm:ss" :disabled="!canSafetySave" style="width:100%" /></el-form-item></el-col>
            <el-col :xs="24" :sm="16"><el-form-item :label="$t('备注')"><el-input v-model="safetyForm.remark" :disabled="!canSafetySave" /></el-form-item></el-col>
          </el-row>
          <el-button v-if="canSafetySave" type="primary" @click="saveSafety">{{ $t('保存安全交底') }}</el-button>
          <el-button v-if="canSafetyConfirm" type="success" :disabled="!safety || !safety.topics" @click="confirmSafety">{{ $t('队长确认安全交底') }}</el-button>
          <el-tag v-if="safety?.status === 'confirmed'" type="success" style="margin-left:8px">{{ $t('安全交底已确认') }}</el-tag>
        </el-form>
      </el-card>
      <el-card shadow="never" class="mt12">
        <template #header>{{ $t('现场变更单') }}</template>
        <el-form v-if="canChangeOrder" label-position="top">
          <el-form-item :label="$t('变更内容')"><el-input v-model="changeForm.scope" type="textarea" :rows="2" /></el-form-item>
          <el-row :gutter="12">
            <el-col :xs="24" :sm="8"><el-form-item :label="$t('价格变动')"><el-input-number v-model="changeForm.price_delta" :precision="2" style="width:100%" /></el-form-item></el-col>
            <el-col :xs="24" :sm="8"><el-form-item :label="$t('工期变动（天）')"><el-input-number v-model="changeForm.days_delta" :precision="0" style="width:100%" /></el-form-item></el-col>
            <el-col :xs="24" :sm="8"><el-form-item :label="$t('变更原因')"><el-input v-model="changeForm.reason" /></el-form-item></el-col>
          </el-row>
          <el-button type="primary" @click="createChangeOrder">{{ $t('创建变更单') }}</el-button>
        </el-form>
        <el-table :data="changeOrders" border size="small" class="mt12">
          <el-table-column prop="change_no" :label="$t('变更单号')" width="150" />
          <el-table-column prop="scope" :label="$t('变更内容')" min-width="200" />
          <el-table-column :label="$t('价格变动')" width="110" align="right"><template #default="{ row }">{{ money(row.price_delta) }}</template></el-table-column>
          <el-table-column prop="days_delta" :label="$t('工期变动天')" width="110" />
          <el-table-column :label="$t('状态')" width="110">
            <template #default="{ row }">
              <el-tag size="small" :type="row.status === 'confirmed' ? 'success' : row.status === 'rejected' ? 'danger' : 'warning'">
                {{ $t({ pending_customer: '待客户确认', confirmed: '已确认', rejected: '已驳回' }[row.status] || row.status) }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column :label="$t('操作')" width="170" fixed="right">
            <template #default="{ row }">
              <template v-if="row.status === 'pending_customer'">
                <el-button v-if="canCustomerConfirm" size="small" text type="success" @click="confirmChangeOrder(row)">{{ $t('客户确认') }}</el-button>
                <el-button v-if="isManager" size="small" text type="danger" @click="rejectChangeOrder(row)">{{ $t('驳回') }}</el-button>
              </template>
            </template>
          </el-table-column>
        </el-table>
      </el-card>
    </el-tab-pane>

    <el-tab-pane :label="$t('工具资产')" name="tools">
      <el-alert type="info" :closable="false" show-icon class="mb12" :title="$t('工具由门店登记和借出，队长送达现场后确认，用完由门店登记归还。')" />
      <el-form v-if="isManager" inline>
        <el-form-item :label="$t('工具名称')"><el-input v-model="toolForm.name" /></el-form-item>
        <el-form-item :label="$t('规格')"><el-input v-model="toolForm.spec" /></el-form-item>
        <el-form-item :label="$t('序列号')"><el-input v-model="toolForm.serial_no" /></el-form-item>
        <el-button type="primary" @click="createTool">{{ $t('登记工具') }}</el-button>
      </el-form>
      <el-form v-if="isManager" inline class="mt12">
        <el-form-item :label="$t('可借工具')"><el-select v-model="borrowForm.tool_id" filterable style="width:260px"><el-option v-for="item in availableTools" :key="item.id" :value="item.id" :label="`${item.code} ${item.name}`" /></el-select></el-form-item>
        <el-form-item :label="$t('备注')"><el-input v-model="borrowForm.remark" /></el-form-item>
        <el-button type="primary" @click="borrowTool">{{ $t('登记借出') }}</el-button>
      </el-form>
      <el-table :data="toolLoans" border size="small" class="mt12">
        <el-table-column prop="loan_no" :label="$t('借用单号')" min-width="150" />
        <el-table-column :label="$t('工具')" min-width="170"><template #default="{ row }">{{ row.tool_code }} {{ row.tool_name }}</template></el-table-column>
        <el-table-column prop="serial_no" :label="$t('序列号')" width="120" />
        <el-table-column :label="$t('状态')" width="100"><template #default="{ row }"><el-tag :type="row.status === 'returned' ? 'success' : 'warning'">{{ toolStatusLabel(row.status) }}</el-tag></template></el-table-column>
        <el-table-column prop="borrowed_by_name" :label="$t('借出人')" width="110" />
        <el-table-column prop="delivered_by_name" :label="$t('送达人')" width="110" />
        <el-table-column prop="returned_by_name" :label="$t('归还人')" width="110" />
        <el-table-column :label="$t('操作')" width="150" fixed="right"><template #default="{ row }">
          <el-button v-if="row.status === 'borrowed' && (isManager || auth.role === 'construction_captain')" text type="primary" @click="act(`/project/projects/${project.id}/tool-loans/${row.id}/deliver`, {}, $t('工具已送达'))">{{ $t('确认送达') }}</el-button>
          <el-button v-if="['borrowed', 'delivered'].includes(row.status) && isManager" text type="warning" @click="act(`/project/projects/${project.id}/tool-loans/${row.id}/return`, {}, $t('工具已归还'))">{{ $t('确认归还') }}</el-button>
        </template></el-table-column>
      </el-table>
    </el-tab-pane>

    <el-tab-pane :label="$t('客户培训')" name="training">
      <el-alert type="info" :closable="false" show-icon class="mb12" :title="$t('电气工程师登记操作、安全与维护培训，门店代客户确认并上传签字附件。')" />
      <el-form label-position="top" style="max-width:760px">
        <el-form-item :label="$t('培训时间')"><el-date-picker v-model="trainingForm.trained_at" type="datetime" value-format="YYYY-MM-DD HH:mm:ss" :disabled="!canTraining" style="width:100%" /></el-form-item>
        <el-form-item :label="$t('培训内容（每行一项）')"><el-input v-model="trainingForm.topicsText" type="textarea" :rows="4" :disabled="!canTraining" /></el-form-item>
        <el-form-item :label="$t('备注')"><el-input v-model="trainingForm.remark" type="textarea" :rows="2" :disabled="!canTraining" /></el-form-item>
        <el-button v-if="canTraining" type="primary" @click="saveTraining">{{ $t('保存培训记录') }}</el-button>
        <template v-if="training">
          <el-divider />
          <el-form-item :label="$t('客户姓名')"><el-input v-model="trainingForm.customer_name" :disabled="!canCustomerConfirm" /></el-form-item>
          <el-form-item :label="$t('客户培训签字')"><FileUploader biz-type="training" :biz-id="project.id" accept="image/*,application/pdf" :button-text="$t('上传签字附件')" @uploaded="onTrainingSignature" /></el-form-item>
          <el-button v-if="canCustomerConfirm && !training.customer_confirmed_at" type="success" :disabled="!trainingForm.signature_file_id"
            @click="act(`/project/projects/${project.id}/training/confirm`, { customer_name: trainingForm.customer_name, signature_file_id: trainingForm.signature_file_id }, $t('客户培训已确认'))">{{ $t('确认客户已培训') }}</el-button>
          <el-tag v-if="training.customer_confirmed_at" type="success">{{ $t('客户已签字确认') }}</el-tag>
        </template>
      </el-form>
    </el-tab-pane>
  </el-tabs>
</template>

<style scoped>
.mb12 { margin-bottom: 12px; }
.ml8 { margin-left: 8px; }
.compact { margin: 12px 0 6px; }
.line-row, .check-row { display: flex; gap: 8px; align-items: center; margin-bottom: 8px; }
.line-row > .el-input, .check-row > .el-input { flex: 1; }
</style>
