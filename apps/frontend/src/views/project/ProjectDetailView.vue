<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { get, post, patch, put, fileUrl } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import FileUploader from '@/components/FileUploader.vue';
import ProductPicker from '@/components/ProductPicker.vue';
import {
  money, STAGE_LABEL, STAGE_TYPE, QUOTE_STATUS, ISSUE_STATUS, PAY_STATUS, paymentMethodLabel,
} from '@/utils/format';
import { t } from '@/i18n';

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
const structuralQuote = computed(() => detail.value?.structural_quote || null);
const quotes = computed(() => detail.value?.quotes || []);
const contract = computed(() => detail.value?.contract || null);
const plans = computed(() => detail.value?.payment_plans || []);
const construction = computed(() => detail.value?.construction || null);
const logs = computed(() => detail.value?.construction_logs || []);
const acceptance = computed(() => detail.value?.acceptance || null);
const warranty = computed(() => detail.value?.warranty || null);
const finance = computed(() => detail.value?.finance || { receivables: [], receipts: [], costs: [], totals: {} });
const issues = computed(() => detail.value?.issues || []);
const files = computed(() => detail.value?.files || []);
const audits = computed(() => detail.value?.audits || []);

const canSurvey = computed(() => ['admin', 'store_manager', 'store_clerk', 'electrical_engineer', 'structural_engineer'].includes(auth.role));
const materialProducts = computed(() => (options.value.products || []).filter((product) => product.product_type !== 'package'));
const canSell = computed(() => auth.canSell);
const canManage = computed(() => auth.isManager);
const canConstruct = computed(() => ['admin', 'construction_captain'].includes(auth.role));

async function load() {
  loading.value = true;
  try {
    detail.value = await get(`/project/projects/${id}`);
    resetOpportunityForm();
    syncStructuralForm();
  } catch (error) {
    ElMessage.error(error.code === 'project_forbidden' ? t('无权查看该项目') : (error.message || t('加载失败')));
    router.replace('/projects');
  } finally { loading.value = false; }
}
async function loadOptions() { options.value = await get('/master/options'); }

// ---------------- 商机信息 ----------------
const opportunityForm = reactive({ capacity_kw: 0, system_type: '', customer_address: '', requirements: '' });
function resetOpportunityForm() {
  Object.assign(opportunityForm, {
    capacity_kw: Number(project.value.capacity_kw || 0),
    system_type: project.value.system_type || '',
    customer_address: project.value.customer_address || '',
    requirements: project.value.requirements || '',
  });
}
async function saveOpportunity() {
  try {
    await patch(`/project/projects/${id}`, {
      capacity_kw: Number(opportunityForm.capacity_kw || 0),
      system_type: opportunityForm.system_type,
      customer_address: opportunityForm.customer_address,
      requirements: opportunityForm.requirements,
    });
    ElMessage.success(t('商机信息已保存'));
    await load();
  } catch (error) { ElMessage.error(error.message || t('操作失败')); }
}

async function act(path, payload, successText) {
  try {
    await post(path, payload);
    ElMessage.success(successText || t('操作成功'));
    await load();
  } catch (error) {
    ElMessage.error(error.code === 'engineer_store_forbidden'
      ? t('该工程师未开通本项目门店服务权限')
      : (error.message || t('操作失败')));
  }
}

// ---------------- 勘测 ----------------
const surveyForm = reactive({
  structural_engineer_id: null, electrical_engineer_id: null,
  survey_date: '', roof_type: '彩钢瓦', roof_area: 0, roof_condition: '',
  grid_phase: '三相', meter_no: '', remarks: '', photo_ids: [],
  dc_cable_product_id: null, dc_cable_length: 0,
  ac_cable_product_id: null, ac_cable_length: 0, electrical_remarks: '',
});
const canAssignSurvey = computed(() => ['admin', 'store_manager'].includes(auth.role));
const canEditElectrical = computed(() => canAssignSurvey.value || auth.role === 'electrical_engineer');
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
const cableProducts = computed(() => (options.value.products || []).filter((item) => item.category === 'cable'));
function assignedEngineerOptionId(roleType) {
  const assigned = assignedEngineers.value.find((item) => item.role_type === roleType);
  if (!assigned) return null;
  const engineer = (options.value.engineers || []).find((item) => Number(item.user_id) === Number(assigned.user_id));
  return engineer ? engineer.id : null;
}
function resetSurveyForm() {
  if (survey.value) {
    Object.assign(surveyForm, {
      structural_engineer_id: assignedEngineerOptionId('structural'),
      electrical_engineer_id: assignedEngineerOptionId('electrical'),
      survey_date: survey.value.survey_date || '',
      roof_type: survey.value.roof_type || '彩钢瓦', roof_area: Number(survey.value.roof_area || 0),
      roof_condition: survey.value.roof_condition || '', grid_phase: survey.value.grid_phase || '三相',
      meter_no: survey.value.meter_no || '', remarks: survey.value.remarks || '',
      photo_ids: survey.value.photo_ids ? JSON.parse(survey.value.photo_ids) : [],
      dc_cable_product_id: survey.value.dc_cable_product_id || null,
      dc_cable_length: Number(survey.value.dc_cable_length || 0),
      ac_cable_product_id: survey.value.ac_cable_product_id || null,
      ac_cable_length: Number(survey.value.ac_cable_length || 0),
      electrical_remarks: survey.value.electrical_remarks || '',
    });
  }
}
async function saveSurvey() {
  const payload = { ...surveyForm };
  if (!canAssignSurvey.value) {
    delete payload.structural_engineer_id;
    delete payload.electrical_engineer_id;
  }
  if (!canEditElectrical.value) {
    delete payload.dc_cable_product_id;
    delete payload.dc_cable_length;
    delete payload.ac_cable_product_id;
    delete payload.ac_cable_length;
    delete payload.electrical_remarks;
  }
  await act(`/project/projects/${id}/survey`, payload, t('勘测信息已保存'));
}
function onSurveyPhoto(file) { surveyForm.photo_ids.push(file.id); }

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

// ---------------- 报价 ----------------
const quoteDialog = ref(false);
const quoteForm = reactive({ items: [], discount_amount: 0, remark: '', down_ratio: 30, terms: 12 });
const precheckRows = ref([]);
const precheckOk = ref(true);
const precheckLoading = ref(false);
let precheckTimer = null;

function blankQuoteItem() {
  return { product_id: null, code: '', name: '', unit: '', sale_price: 0, qty: 1 };
}
function openQuote() {
  quoteForm.items = [blankQuoteItem()];
  quoteForm.discount_amount = 0;
  quoteForm.remark = '';
  quoteForm.down_ratio = 30;
  quoteForm.terms = 12;
  precheckRows.value = [];
  precheckOk.value = true;
  quoteDialog.value = true;
}
function lineAmount(item) {
  return Math.round(Number(item.qty || 0) * Number(item.sale_price || 0) * 100) / 100;
}
const quoteTotal = computed(() => quoteForm.items.reduce((sum, item) => sum + lineAmount(item), 0));
const quoteFinalAmount = computed(() => Math.round((quoteTotal.value - Number(quoteForm.discount_amount || 0)) * 100) / 100);
const quoteDownAmount = computed(() => Math.round(quoteFinalAmount.value * Number(quoteForm.down_ratio || 0)) / 100);
const quotePerPeriod = computed(() => {
  const terms = Number(quoteForm.terms || 0);
  if (!terms) return 0;
  return Math.round((quoteFinalAmount.value - quoteDownAmount.value) / terms * 100) / 100;
});

// 报价产品选择器：产品 + 服务 + 套餐 + 产品组合（共用 ProductPicker 组件）
const itemPickerVisible = ref(false);
const itemPickerIndex = ref(-1);
function quoteItemPrefix(item) {
  if (item.product_type === 'package') return t('【套餐】');
  if (item.product_type === 'combination') return t('【产品组合】');
  return '';
}
function quoteItemLabel(item) {
  if (!item || !item.product_id) return '';
  return `${quoteItemPrefix(item)}${item.code} ${item.name}（${item.unit}）`;
}
function openItemPicker(index) {
  itemPickerIndex.value = index;
  itemPickerVisible.value = true;
}
function chooseItemPicker(row) {
  const item = quoteForm.items[itemPickerIndex.value];
  if (item) {
    Object.assign(item, {
      product_id: row.id, code: row.code, name: row.name, unit: row.unit || '',
      sale_price: Number(row.sale_price || 0), product_type: row.product_type,
    });
  }
  itemPickerVisible.value = false;
}
async function runPrecheck() {
  const items = quoteForm.items
    .filter((item) => item.product_id && Number(item.qty) > 0)
    .map((item) => ({ product_id: item.product_id, qty: Number(item.qty) }));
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
  () => quoteForm.items.map((item) => `${item.product_id}:${item.qty}`).join('|'),
  () => {
    if (!quoteDialog.value) return;
    clearTimeout(precheckTimer);
    precheckTimer = setTimeout(runPrecheck, 300);
  }
);
async function submitQuote() {
  const items = quoteForm.items
    .filter((item) => item.product_id && Number(item.qty) > 0)
    .map((item) => ({ product_id: item.product_id, qty: Number(item.qty) }));
  if (!items.length) return ElMessage.warning(t('请选择报价产品'));
  try {
    const result = await post(`/project/projects/${id}/quotes`, {
      items,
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
const contractForm = reactive({ amount: 0, deposit_ratio: 30, signed_at: '', file_id: null });
async function signContract() {
  if (!contractForm.amount) return ElMessage.warning(t('请填写合同金额'));
  await act(`/project/projects/${id}/contract`, { ...contractForm, amount: Number(contractForm.amount) }, t('合同已签订，收款计划已生成'));
  contractForm.file_id = null;
}
function onContractFile(file) { contractForm.file_id = file.id; ElMessage.success(t('合同文件已上传，可签订')); }

// ---------------- 收款 ----------------
const receiveDialog = ref(false);
const receiveForm = reactive({ receivable_id: null, amount: 0, method: 'bank', received_at: '', remark: '' });
function openReceive(row) {
  receiveForm.receivable_id = row.id;
  receiveForm.amount = Number(row.amount) - Number(row.received_amount);
  receiveForm.method = 'bank';
  receiveForm.received_at = '';
  receiveForm.remark = '';
  receiveDialog.value = true;
}
async function submitReceive() {
  await act('/finance/receipts', { ...receiveForm, amount: Number(receiveForm.amount) }, t('收款已核销'));
  receiveDialog.value = false;
}

// ---------------- 领料 ----------------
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
async function startConstruction() {
  if (!constructionForm.crew_id && !constructionForm.captain_user_id) return ElMessage.warning(t('请选择施工班组或队长'));
  await act(`/project/projects/${id}/construction`, { ...constructionForm }, t('已指派施工'));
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
const acceptanceForm = reactive({ result: 'passed', grid_status: 'pending', grid_connection_no: '', remark: '', doc_ids: [] });
async function submitAcceptance() {
  await act(`/project/projects/${id}/acceptance`, { ...acceptanceForm }, t('验收信息已提交'));
}
function onAcceptanceDoc(file) { acceptanceForm.doc_ids.push(file.id); }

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
            <el-col :xs="24" :sm="12"><el-form-item :label="$t('系统类型')"><el-input v-model="opportunityForm.system_type" /></el-form-item></el-col>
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
            <el-descriptions-item :label="$t('系统类型')">{{ project.system_type }}</el-descriptions-item>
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
          <el-form label-width="120px" style="max-width:720px">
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
              <el-col :xs="24" :sm="12"><el-form-item :label="$t('勘测日期')"><el-input v-model="surveyForm.survey_date" placeholder="2026-11-26" /></el-form-item></el-col>
              <el-col :xs="24" :sm="12"><el-form-item :label="$t('屋顶类型')"><el-input v-model="surveyForm.roof_type" /></el-form-item></el-col>
              <el-col :xs="24" :sm="12"><el-form-item :label="$t('屋顶面积㎡')"><el-input-number v-model="surveyForm.roof_area" :min="0" :precision="2" style="width:100%" /></el-form-item></el-col>
              <el-col :xs="24" :sm="12"><el-form-item :label="$t('并网相数')"><el-input v-model="surveyForm.grid_phase" /></el-form-item></el-col>
              <el-col :xs="24" :sm="12"><el-form-item :label="$t('电表编号')"><el-input v-model="surveyForm.meter_no" /></el-form-item></el-col>
            </el-row>
            <el-form-item :label="$t('屋顶状况')"><el-input v-model="surveyForm.roof_condition" /></el-form-item>
            <el-form-item :label="$t('备注')"><el-input v-model="surveyForm.remarks" type="textarea" :rows="2" /></el-form-item>

            <el-divider content-position="left">{{ $t('电气勘测') }}</el-divider>
            <el-alert type="info" :closable="false" show-icon style="margin-bottom:12px"
              :title="$t('由电气工程师录入交/直流线缆长度，审批报价时按产品主数据单价自动生成线缆明细。')" />
            <el-row :gutter="12">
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
            <el-form-item :label="$t('电气备注')">
              <el-input v-model="surveyForm.electrical_remarks" type="textarea" :rows="2" :disabled="!canEditElectrical" />
            </el-form-item>

            <el-form-item :label="$t('现场照片')">
              <div>
                <FileUploader biz-type="survey" :biz-id="survey ? survey.id : 0" accept="image/*" :button-text="$t('上传现场照片')" @uploaded="onSurveyPhoto" />
                <span class="muted" style="margin-left:8px">{{ $t('已关联 {n} 张', { n: surveyForm.photo_ids.length }) }}</span>
              </div>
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

        <el-tab-pane v-if="['admin', 'store_manager', 'electrical_engineer', 'structural_engineer'].includes(auth.role)"
          :label="$t('结构工程报价')" name="structural">
          <el-alert type="info" :closable="false" show-icon style="margin-bottom:12px"
            :title="$t('结构工程师录入建造人工、外购材料与库存材料，提交店长审批；审批通过后自动并入方案报价。店长仅审批，不可修改。')" />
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
                  <el-input v-if="canEditStructural" v-model="row.name" size="small" />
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

        <el-tab-pane :label="$t('方案报价')" name="quote">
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
              :title="$t('报价审批通过后签订线上合同，系统自动生成定金 / 进度款 / 尾款收款计划。')" />
            <el-form label-width="110px" style="max-width:560px">
              <el-form-item :label="$t('合同金额')"><el-input-number v-model="contractForm.amount" :min="0" :precision="2" style="width:100%" /></el-form-item>
              <el-form-item :label="$t('定金比例%')"><el-input-number v-model="contractForm.deposit_ratio" :min="1" :max="99" style="width:100%" /></el-form-item>
              <el-form-item :label="$t('签订日期')"><el-input v-model="contractForm.signed_at" placeholder="2026-11-26" /></el-form-item>
              <el-form-item :label="$t('合同 PDF')">
                <FileUploader biz-type="contract" :biz-id="id" accept="application/pdf,image/*" :button-text="$t('上传合同文件')" @uploaded="onContractFile" />
              </el-form-item>
              <el-form-item>
                <el-button type="primary" :disabled="!canManage" @click="signContract">{{ $t('签订合同') }}</el-button>
              </el-form-item>
            </el-form>
          </template>
          <template v-else>
            <el-descriptions :column="3" border>
              <el-descriptions-item :label="$t('合同编号')">{{ contract.contract_no }}</el-descriptions-item>
              <el-descriptions-item :label="$t('金额')">{{ money(contract.amount) }}</el-descriptions-item>
              <el-descriptions-item :label="$t('定金比例')">{{ contract.deposit_ratio }}%</el-descriptions-item>
              <el-descriptions-item :label="$t('签订日期')">{{ contract.signed_at }}</el-descriptions-item>
              <el-descriptions-item :label="$t('状态')">{{ contract.status }}</el-descriptions-item>
              <el-descriptions-item :label="$t('合同文件')">
                <a v-if="contract.file_id" :href="fileUrl(contract.file_id)" target="_blank">{{ $t('查看') }}</a>
                <span v-else class="muted">{{ $t('未上传') }}</span>
              </el-descriptions-item>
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
            </el-table>

            <h4 class="mt12">{{ $t('应收与核销') }}</h4>
            <el-table :data="finance.receivables" border size="small">
              <el-table-column prop="name" :label="$t('应收项')" width="120" />
              <el-table-column :label="$t('金额')" width="130" align="right"><template #default="{ row }">{{ money(row.amount) }}</template></el-table-column>
              <el-table-column :label="$t('已收')" width="130" align="right"><template #default="{ row }">{{ money(row.received_amount) }}</template></el-table-column>
              <el-table-column prop="due_date" :label="$t('到期日')" width="120" />
              <el-table-column :label="$t('状态')" width="100">
                <template #default="{ row }"><el-tag size="small" :type="row.status === 'paid' ? 'success' : row.status === 'partial' ? 'warning' : 'info'">{{ $t(PAY_STATUS[row.status]) }}</el-tag></template>
              </el-table-column>
              <el-table-column :label="$t('操作')" width="110" fixed="right">
                <template #default="{ row }">
                  <el-button v-if="canManage && row.status !== 'paid'" size="small" text type="primary" @click="openReceive(row)">{{ $t('收款核销') }}</el-button>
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
          <el-table :data="issues" border size="small">
            <el-table-column prop="issue_no" :label="$t('领料单号')" width="170" />
            <el-table-column :label="$t('状态')" width="100">
              <template #default="{ row }"><el-tag size="small" :type="row.status === 'issued' ? 'success' : row.status === 'approved' ? 'primary' : 'info'">{{ $t(ISSUE_STATUS[row.status]) }}</el-tag></template>
            </el-table-column>
            <el-table-column :label="$t('成本')" width="120" align="right"><template #default="{ row }">{{ money(row.total_cost) }}</template></el-table-column>
            <el-table-column :label="$t('明细')" min-width="240">
              <template #default="{ row }">
                <div v-for="line in row.items" :key="line.id" class="muted">{{ line.product_name }} × {{ line.qty }}{{ line.unit }}</div>
              </template>
            </el-table-column>
            <el-table-column :label="$t('操作')" width="220" fixed="right">
              <template #default="{ row }">
                <div class="row-actions">
                  <el-button v-if="canManage && row.status === 'draft'" size="small" text type="primary" @click="act(`/inventory/issues/${row.id}/approve`, {}, $t('领料已审批'))">{{ $t('审批') }}</el-button>
                  <el-button v-if="canManage && row.status === 'approved'" size="small" text type="success" @click="act(`/inventory/issues/${row.id}/out`, {}, $t('已出库'))">{{ $t('出库') }}</el-button>
                  <el-button v-if="canManage && row.status === 'issued'" size="small" text type="warning" @click="openReturn(row)">{{ $t('余料退回') }}</el-button>
                </div>
              </template>
            </el-table-column>
          </el-table>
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
              <el-form-item><el-button type="primary" :disabled="!canManage" @click="startConstruction">{{ $t('指派并开工') }}</el-button></el-form-item>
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
            <el-card class="mt12" shadow="never">
              <template #header>{{ $t('施工日志') }}</template>
              <el-timeline>
                <el-timeline-item v-for="log in logs" :key="log.id" :timestamp="`${log.log_date} · ${log.created_by_name}`">
                  {{ log.content }}{{ $t('（进度 {progress}%）', { progress: log.progress }) }}
                </el-timeline-item>
              </el-timeline>
              <el-form v-if="canConstruct" label-width="90px">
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
              :title="$t('施工完成后上传验收与并网资料；尾款核销后系统自动登记质保。')" />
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
        <el-form-item :label="$t('报价明细')">
          <div style="width:100%">
            <div class="line-head" style="display:flex;gap:8px;margin-bottom:6px;font-size:12px;color:var(--el-text-color-secondary)">
              <span style="flex:1">{{ $t('产品') }}</span>
              <span style="width:130px">{{ $t('数量') }}</span>
              <span style="width:110px;text-align:right">{{ $t('单价') }}</span>
              <span style="width:120px;text-align:right">{{ $t('金额') }}</span>
              <span style="width:44px"></span>
            </div>
            <div v-for="(item, index) in quoteForm.items" :key="index" class="line-row" style="display:flex;gap:8px;margin-bottom:8px;align-items:center">
              <div style="flex:1;display:flex;gap:6px">
                <el-input :model-value="quoteItemLabel(item)" readonly :placeholder="$t('选择报价产品')" style="flex:1" />
                <el-button @click="openItemPicker(index)">{{ $t('选择') }}</el-button>
              </div>
              <el-input-number v-model="item.qty" :min="1" :precision="0" :step="1" style="width:130px" />
              <span style="width:110px;text-align:right">{{ money(item.sale_price) }}</span>
              <span style="width:120px;text-align:right">{{ money(lineAmount(item)) }}</span>
              <el-button text type="danger" style="width:44px" @click="quoteForm.items.splice(index, 1)">{{ $t('删除') }}</el-button>
            </div>
            <el-button text type="primary" @click="quoteForm.items.push(blankQuoteItem())">+ {{ $t('添加一行') }}</el-button>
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

    <ProductPicker v-model="itemPickerVisible" :title="$t('选择报价产品')"
      :types="['material', 'service', 'package', 'combination']" @select="chooseItemPicker" />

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
        <el-button type="primary" @click="submitReceive">{{ $t('确认核销') }}</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="issueDialog" :title="$t('新建领料单')" width="680px">
      <div v-for="(line, index) in issueForm.items" :key="index" class="line-row" style="display:flex;gap:8px;margin-bottom:8px;align-items:center">
        <el-select v-model="line.product_id" :placeholder="$t('选择产品')" style="flex:1">
          <el-option v-for="product in materialProducts" :key="product.id" :value="product.id" :label="`${product.code} ${product.name}（${product.unit}）`" />
        </el-select>
        <el-input-number v-model="line.qty" :min="1" :precision="0" :step="1" style="width:130px" />
        <el-button text type="danger" @click="issueForm.items.splice(index, 1)">{{ $t('删除') }}</el-button>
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
      <div v-for="line in returnForm.items" :key="line.product_id" class="line-row" style="display:flex;gap:10px;align-items:center;margin-bottom:8px">
        <span style="flex:1">{{ line.product_name }}</span>
        <span class="muted">{{ $t('已领') }} {{ line.max }}</span>
        <el-input-number v-model="line.qty" :min="0" :max="Math.floor(Number(line.max) || 0)" :precision="0" :step="1" style="width:130px" />
      </div>
      <el-form label-width="70px"><el-form-item :label="$t('备注')"><el-input v-model="returnForm.remark" /></el-form-item></el-form>
      <template #footer>
        <el-button @click="returnDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="submitReturn">{{ $t('确认退回') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>
