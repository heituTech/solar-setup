<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { del, get, patch, post, getToken } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import ScrollTable from '@/components/ScrollTable.vue';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();

const TABS = [
  { key: 'quotes', label: '经销商报价', path: '/procurement/quotes' },
  { key: 'compare', label: '报价对比', path: '/procurement/compare' },
  { key: 'approvals', label: '报价审批', path: '/procurement/approvals' },
];
const activeTab = ref(route.meta.tab || 'quotes');

const STATUS_LABEL = {
  draft: '草稿', pending: '待审批', approved: '已通过', rejected: '已驳回', withdrawn: '已撤回', invalid: '无效',
};
const STATUS_TYPE = {
  draft: 'info', pending: 'warning', approved: 'success', rejected: 'danger', withdrawn: 'info', invalid: 'danger',
};
const APPROVAL_STATUS_LABEL = {
  waiting: '待上一级', pending: '待处理', approved: '已通过', rejected: '已驳回', withdrawn: '已撤回', transferred: '已转办', skipped: '已跳过',
};
const APPROVAL_STATUS_TYPE = {
  waiting: 'info', pending: 'warning', approved: 'success', rejected: 'danger', withdrawn: 'info', transferred: 'primary', skipped: 'info',
};
const ROLE_LABEL = { admin: '管理员', procurement_specialist: '采购专员' };
const INVALID_LABEL = {
  status_inactive: '状态无效', invalid_price: '报价非法', supplier_missing: '供应商缺失', supplier_inactive: '供应商已停用',
  product_missing: '产品缺失', product_inactive: '产品已停用', not_effective: '尚未生效', quote_expired: '已过有效期',
};
const MARGIN_SOURCE_LABEL = { product_margin: '单品毛利率', quote_margin: '报价毛利率', default_margin: '默认毛利率' };
const ERROR_LABEL = {
  version_conflict: '数据已被他人修改，请刷新后重试',
  version_required: '缺少版本号，请刷新后重试',
  quote_not_editable: '当前状态不允许编辑',
  quote_not_deletable: '当前状态不允许删除',
  quote_not_submittable: '当前状态不允许提交审批',
  quote_not_pending: '报价单不在待审批状态',
  quote_not_withdrawable: '当前状态不允许撤回',
  approval_forbidden: '无权限处理该审批节点',
  withdraw_forbidden: '仅创建人或管理员可撤回',
  no_pending_approval: '没有待处理的审批节点',
  idempotency_key_conflict: '重复提交的请求内容不一致',
  idempotency_in_progress: '相同请求正在处理中，请稍后再试',
  supplier_inactive: '供应商已停用，不能新增报价',
  product_inactive: '产品已停用，不能新增报价',
  transfer_to_self: '不能转办给自己',
  transfer_role_mismatch: '只能转办给同角色审批人',
  invalid_transfer_target: '转办目标用户无效',
};

const options = reactive({ suppliers: [], products: [], approvers: [] });
const currentUserId = computed(() => Number(auth.user?.id || 0));

function errorText(error) {
  return ERROR_LABEL[error?.message] || error?.message || '操作失败';
}
function newKey(prefix = 'proc') {
  const random = (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `${prefix}-${random}`.slice(0, 80);
}
function money(value, currency = 'USD') {
  const num = Number(value || 0);
  return `${num.toFixed(2)} ${currency || 'USD'}`;
}
function productLabel(item) {
  return [item.code, item.name, item.brand, item.model].filter(Boolean).join(' / ');
}
function supplierLabel(item) {
  return [item.code, item.name].filter(Boolean).join(' / ');
}
function invalidReasonText(reasons) {
  return (reasons || []).map((code) => INVALID_LABEL[code] || code).join('、');
}

async function loadOptions() {
  try {
    const data = await get('/procurement/options');
    options.suppliers = data.suppliers || [];
    options.products = data.products || [];
    options.approvers = data.approvers || [];
  } catch (error) {
    ElMessage.error(errorText(error));
  }
}

// ---------------- 报价列表 ----------------
const tableRef = ref(null);
const quoteFilters = reactive({
  keyword: '', supplier_id: '', category: '', status: '', currency: '', include_invalid: false,
  min_price: '', max_price: '', effective_date: '',
});
const summary = ref(null);
const querySignature = ref('');

function buildQuoteParams(extra = {}) {
  const params = new URLSearchParams();
  if (quoteFilters.keyword.trim()) params.set('keyword', quoteFilters.keyword.trim());
  if (quoteFilters.supplier_id) params.set('supplier_id', quoteFilters.supplier_id);
  if (quoteFilters.category) params.set('category', quoteFilters.category);
  if (quoteFilters.status) params.set('status', quoteFilters.status);
  if (quoteFilters.currency) params.set('currency', quoteFilters.currency);
  if (quoteFilters.include_invalid) params.set('include_invalid', '1');
  if (quoteFilters.min_price !== '' && quoteFilters.min_price !== null) params.set('min_price', quoteFilters.min_price);
  if (quoteFilters.max_price !== '' && quoteFilters.max_price !== null) params.set('max_price', quoteFilters.max_price);
  if (quoteFilters.effective_date) params.set('effective_date', quoteFilters.effective_date);
  for (const [key, value] of Object.entries(extra)) {
    if (value !== undefined && value !== null && value !== '') params.set(key, value);
  }
  return params;
}

async function fetchQuotePage({ page, page_size, sort_by, sort_order }) {
  const params = buildQuoteParams({ page, page_size });
  if (sort_by && sort_order) {
    params.set('sort_by', sort_by);
    params.set('sort_order', sort_order === 'ascending' ? 'asc' : 'desc');
  }
  const data = await get(`/procurement/quotes?${params.toString()}`);
  const sig = params.toString();
  if (!querySignature.value || page === 1 || sort_by) {
    summary.value = data.summary || null;
    querySignature.value = sig;
  }
  return data;
}
function reloadQuotes() {
  tableRef.value?.reload();
}
function resetQuoteFilters() {
  Object.assign(quoteFilters, {
    keyword: '', supplier_id: '', category: '', status: '', currency: '', include_invalid: false,
    min_price: '', max_price: '', effective_date: '',
  });
  reloadQuotes();
}

const quoteDialog = ref(false);
const editingQuote = ref(null);
const quoteSaving = ref(false);
const quoteForm = reactive({
  supplier_id: null, product_id: null, title: '', currency: 'USD', quoted_price: null,
  gross_margin_rate: null, moq: 1, lead_time_days: 15, warranty_months: 12,
  payment_terms: '', delivery_place: '', valid_from: '', valid_until: '', remark: '',
});
const selectedProduct = computed(() => options.products.find((item) => Number(item.id) === Number(quoteForm.product_id)));
const previewPricing = computed(() => {
  const price = Number(quoteForm.quoted_price || 0);
  const productMargin = Number(selectedProduct.value?.gross_margin);
  const quoteMargin = Number(quoteForm.gross_margin_rate);
  let rate = 30;
  let source = 'default_margin';
  if (Number.isFinite(productMargin) && productMargin > 0 && productMargin < 100) {
    rate = productMargin;
    source = 'product_margin';
  } else if (Number.isFinite(quoteMargin) && quoteMargin > 0 && quoteMargin < 100) {
    rate = quoteMargin;
    source = 'quote_margin';
  }
  const sale = price > 0 ? price / (1 - rate / 100) : 0;
  return { rate, source, sale_price: Math.round(sale * 100) / 100 };
});
const activeSuppliers = computed(() => options.suppliers.filter((item) => item.status === 'active'));
const activeProducts = computed(() => options.products.filter((item) => item.status === 'active'));

function defaultQuoteForm() {
  const today = new Date();
  const fmt = (date) => {
    const p = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
  };
  const until = new Date(today);
  until.setDate(until.getDate() + 30);
  return {
    supplier_id: activeSuppliers.value[0]?.id || null,
    product_id: activeProducts.value[0]?.id || null,
    title: '', currency: 'USD', quoted_price: null, gross_margin_rate: null,
    moq: 1, lead_time_days: 15, warranty_months: 12,
    payment_terms: 'T/T 30%', delivery_place: '', valid_from: fmt(today), valid_until: fmt(until), remark: '',
  };
}

function openCreateQuote() {
  editingQuote.value = null;
  Object.assign(quoteForm, defaultQuoteForm());
  quoteDialog.value = true;
}

async function openEditQuote(row) {
  try {
    const detail = await get(`/procurement/quotes/${row.id}`);
    editingQuote.value = detail;
    Object.assign(quoteForm, {
      supplier_id: detail.supplier_id,
      product_id: detail.product_id,
      title: detail.title || '',
      currency: detail.currency || 'USD',
      quoted_price: detail.quoted_price,
      gross_margin_rate: detail.margin_source === 'quote_margin' ? detail.gross_margin_rate : null,
      moq: detail.moq,
      lead_time_days: detail.lead_time_days,
      warranty_months: detail.warranty_months,
      payment_terms: detail.payment_terms || '',
      delivery_place: detail.delivery_place || '',
      valid_from: detail.valid_from ? String(detail.valid_from).slice(0, 10) : '',
      valid_until: detail.valid_until ? String(detail.valid_until).slice(0, 10) : '',
      remark: detail.remark || '',
    });
    quoteDialog.value = true;
  } catch (error) {
    ElMessage.error(errorText(error));
  }
}

async function saveQuote() {
  if (!quoteForm.supplier_id || !quoteForm.product_id) return ElMessage.warning('请选择供应商和产品');
  if (!(Number(quoteForm.quoted_price) > 0)) return ElMessage.warning('请填写大于 0 的经销商报价');
  quoteSaving.value = true;
  try {
    const payload = { ...quoteForm, idempotency_key: newKey('quote-save') };
    if (editingQuote.value) {
      payload.version = editingQuote.value.version;
      await patch(`/procurement/quotes/${editingQuote.value.id}`, payload);
      ElMessage.success('报价已更新');
    } else {
      await post('/procurement/quotes', payload);
      ElMessage.success('报价已创建');
    }
    quoteDialog.value = false;
    reloadQuotes();
  } catch (error) {
    ElMessage.error(errorText(error));
  } finally {
    quoteSaving.value = false;
  }
}

async function submitQuote(row) {
  try {
    await ElMessageBox.confirm(`确认提交报价单「${row.quote_no}」进入审批流程？`, '提交审批', { type: 'warning' });
    await post(`/procurement/quotes/${row.id}/submit`, { version: row.version, idempotency_key: newKey('submit') });
    ElMessage.success('已提交审批');
    reloadQuotes();
    if (activeTab.value === 'approvals') loadApprovals();
  } catch (error) {
    if (error !== 'cancel' && error !== 'close') ElMessage.error(errorText(error));
  }
}
async function withdrawQuote(row) {
  try {
    const { value } = await ElMessageBox.prompt('请输入撤回原因（可选）', '撤回报价', {
      inputPlaceholder: '撤回原因', confirmButtonText: '确认撤回', cancelButtonText: '取消',
    });
    await post(`/procurement/quotes/${row.id}/withdraw`, { version: row.version, comment: value || '', idempotency_key: newKey('withdraw') });
    ElMessage.success('已撤回');
    reloadQuotes();
  } catch (error) {
    if (error !== 'cancel' && error !== 'close') ElMessage.error(errorText(error));
  }
}
async function removeQuote(row) {
  try {
    await ElMessageBox.confirm(`确认删除报价单「${row.quote_no}」？`, '删除报价', { type: 'warning' });
    await del(`/procurement/quotes/${row.id}`, { version: row.version, idempotency_key: newKey('delete') });
    ElMessage.success('已删除');
    reloadQuotes();
  } catch (error) {
    if (error !== 'cancel' && error !== 'close') ElMessage.error(errorText(error));
  }
}

const detailDialog = ref(false);
const detailData = ref(null);
async function openDetail(row) {
  try {
    detailData.value = await get(`/procurement/quotes/${row.id}`);
    detailDialog.value = true;
  } catch (error) {
    ElMessage.error(errorText(error));
  }
}

// ---------------- 报价对比 ----------------
const compareFilters = reactive({ keyword: '', supplier_id: '', category: '' });
const compareCandidates = ref([]);
const compareCandidateLoading = ref(false);
const selectedCompareIds = ref([]);
const compareResult = ref(null);
const compareLoading = ref(false);
const compareExporting = ref(false);

async function loadCompareCandidates() {
  compareCandidateLoading.value = true;
  try {
    const params = new URLSearchParams({ page: 1, page_size: 200 });
    if (compareFilters.keyword.trim()) params.set('keyword', compareFilters.keyword.trim());
    if (compareFilters.supplier_id) params.set('supplier_id', compareFilters.supplier_id);
    if (compareFilters.category) params.set('category', compareFilters.category);
    const data = await get(`/procurement/quotes?${params.toString()}`);
    compareCandidates.value = data.items || [];
    selectedCompareIds.value = [];
  } catch (error) {
    ElMessage.error(errorText(error));
  } finally {
    compareCandidateLoading.value = false;
  }
}
function compareFiltersObject() {
  const filters = {};
  if (compareFilters.keyword.trim()) filters.keyword = compareFilters.keyword.trim();
  if (compareFilters.supplier_id) filters.supplier_id = compareFilters.supplier_id;
  if (compareFilters.category) filters.category = compareFilters.category;
  return filters;
}
async function runCompare(scope) {
  const quoteIds = scope === 'selected' ? selectedCompareIds.value : [];
  if (scope === 'selected' && !quoteIds.length) return ElMessage.warning('请先勾选要对比的报价');
  compareLoading.value = true;
  try {
    const body = scope === 'selected'
      ? { scope: 'selected', quote_ids: quoteIds }
      : { scope: 'all', filters: compareFiltersObject() };
    compareResult.value = await post('/procurement/quotes/compare', body);
  } catch (error) {
    ElMessage.error(errorText(error));
  } finally {
    compareLoading.value = false;
  }
}
async function exportCompare(scope) {
  const quoteIds = scope === 'selected' ? selectedCompareIds.value : [];
  if (scope === 'selected' && !quoteIds.length) return ElMessage.warning('请先勾选要导出的报价');
  compareExporting.value = true;
  try {
    const body = scope === 'selected'
      ? { scope: 'selected', quote_ids: quoteIds }
      : { scope: 'all', filters: compareFiltersObject() };
    const response = await fetch('/pv/api/erp/procurement/quotes/compare/export', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${getToken()}`,
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      let message = '导出失败';
      try {
        const data = await response.json();
        message = errorText({ message: data.error });
      } catch { /* ignore */ }
      throw new Error(message);
    }
    const blob = await response.blob();
    const disposition = response.headers.get('content-disposition') || '';
    const match = disposition.match(/filename="?([^"]+)"?/i);
    const filename = match ? match[1] : `quote-compare-${scope}.csv`;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    ElMessage.success('导出成功');
  } catch (error) {
    ElMessage.error(errorText(error));
  } finally {
    compareExporting.value = false;
  }
}
function onCompareSelectionChange(rows) {
  selectedCompareIds.value = rows.map((row) => row.id);
}
function compareCellClass({ row, column }) {
  if (!compareResult.value) return '';
  if (!(compareResult.value.diff_fields || []).includes(column.property)) return '';
  return 'diff-cell';
}
function compareCellValue(row, key) {
  const value = row[key];
  if (key === 'margin_source') return MARGIN_SOURCE_LABEL[value] || value || '-';
  if (key === 'status') return STATUS_LABEL[value] || value;
  if (key === 'quoted_price' || key === 'sale_price') return Number(value || 0).toFixed(2);
  if (key === 'gross_margin_rate') return `${Number(value || 0).toFixed(2)}%`;
  return value === null || value === undefined || value === '' ? '-' : value;
}
const compareSummary = computed(() => compareResult.value?.summary || {});

// ---------------- 审批列表 ----------------
const approvalLoading = ref(false);
const approvalList = ref([]);
const approvalFilters = reactive({ status: 'pending', mine: false, keyword: '' });
const transferDialog = ref(false);
const transferSaving = ref(false);
const transferRow = ref(null);
const transferForm = reactive({ to_user_id: null, comment: '' });
const transferCandidates = computed(() => {
  if (!transferRow.value) return [];
  return options.approvers.filter((item) => item.role === transferRow.value.approver_role && Number(item.id) !== currentUserId.value);
});

async function loadApprovals() {
  approvalLoading.value = true;
  try {
    const params = new URLSearchParams({ page: 1, page_size: 100 });
    if (approvalFilters.status) params.set('status', approvalFilters.status);
    if (approvalFilters.mine) params.set('mine', '1');
    if (approvalFilters.keyword.trim()) params.set('keyword', approvalFilters.keyword.trim());
    const data = await get(`/procurement/approvals?${params.toString()}`);
    approvalList.value = data.items || [];
  } catch (error) {
    ElMessage.error(errorText(error));
  } finally {
    approvalLoading.value = false;
  }
}
async function approveRow(row) {
  try {
    const { value } = await ElMessageBox.prompt('审批意见（可选）', '通过审批', {
      inputPlaceholder: '审批意见', confirmButtonText: '确认通过', cancelButtonText: '取消',
    });
    await post(`/procurement/quotes/${row.quote_id}/approve`, {
      version: row.quote_version, approval_id: row.id, comment: value || '', idempotency_key: newKey('approve'),
    });
    ElMessage.success('审批已通过');
    loadApprovals();
  } catch (error) {
    if (error !== 'cancel' && error !== 'close') ElMessage.error(errorText(error));
  }
}
async function rejectRow(row) {
  try {
    const { value } = await ElMessageBox.prompt('请输入驳回原因', '驳回报价', {
      inputPlaceholder: '驳回原因', confirmButtonText: '确认驳回', cancelButtonText: '取消',
      inputValidator: (input) => (input && input.trim() ? true : '请填写驳回原因'),
    });
    await post(`/procurement/quotes/${row.quote_id}/reject`, {
      version: row.quote_version, approval_id: row.id, comment: value, idempotency_key: newKey('reject'),
    });
    ElMessage.success('已驳回');
    loadApprovals();
  } catch (error) {
    if (error !== 'cancel' && error !== 'close') ElMessage.error(errorText(error));
  }
}
function openTransfer(row) {
  transferRow.value = row;
  transferForm.to_user_id = null;
  transferForm.comment = '';
  transferDialog.value = true;
}
async function submitTransfer() {
  if (!transferForm.to_user_id) return ElMessage.warning('请选择转办对象');
  transferSaving.value = true;
  try {
    await post(`/procurement/quotes/${transferRow.value.quote_id}/transfer`, {
      version: transferRow.value.quote_version,
      approval_id: transferRow.value.id,
      to_user_id: transferForm.to_user_id,
      comment: transferForm.comment,
      idempotency_key: newKey('transfer'),
    });
    ElMessage.success('已转办');
    transferDialog.value = false;
    loadApprovals();
  } catch (error) {
    ElMessage.error(errorText(error));
  } finally {
    transferSaving.value = false;
  }
}

watch(() => route.meta.tab, (tab) => {
  activeTab.value = tab || 'quotes';
});
watch(activeTab, (tab) => {
  const target = TABS.find((item) => item.key === tab);
  if (target && route.path !== target.path) router.push(target.path);
  if (tab === 'quotes') tableRef.value?.reload();
  if (tab === 'compare') loadCompareCandidates();
  if (tab === 'approvals') loadApprovals();
});

onMounted(async () => {
  await loadOptions();
  if (activeTab.value === 'compare') loadCompareCandidates();
  if (activeTab.value === 'approvals') loadApprovals();
});
</script>

<template>
  <div class="procurement-page">
    <div class="page-head">
      <div>
        <h2>{{ $t('采购管理') }}</h2>
        <p class="hint">{{ $t('经销商报价、报价对比与多级审批统一管理；供应商与产品完全复用主数据') }}</p>
      </div>
      <el-button v-if="activeTab === 'quotes'" type="primary" @click="openCreateQuote">{{ $t('新增报价') }}</el-button>
    </div>

    <el-tabs v-model="activeTab" class="procurement-tabs">
      <el-tab-pane v-for="tab in TABS" :key="tab.key" :name="tab.key" :label="$t(tab.label)" />
    </el-tabs>

    <!-- 经销商报价列表 -->
    <div v-show="activeTab === 'quotes'" class="tab-body">
      <div class="filter-card">
        <div class="filter-row">
          <el-input v-model="quoteFilters.keyword" :placeholder="$t('报价单号 / 供应商 / 产品 / 型号')" clearable style="width:230px" @keyup.enter="reloadQuotes" />
          <el-select v-model="quoteFilters.supplier_id" :placeholder="$t('供应商')" clearable filterable style="width:200px" @change="reloadQuotes">
            <el-option v-for="item in options.suppliers" :key="item.id" :value="item.id" :label="supplierLabel(item)" />
          </el-select>
          <el-select v-model="quoteFilters.category" :placeholder="$t('产品品类')" clearable style="width:150px" @change="reloadQuotes">
            <el-option :label="$t('逆变器')" value="inverter" />
            <el-option :label="$t('光伏组件')" value="module" />
            <el-option :label="$t('电池')" value="battery" />
            <el-option :label="$t('支架')" value="bracket" />
            <el-option :label="$t('线缆')" value="cable" />
            <el-option :label="$t('配电箱')" value="distribution_box" />
          </el-select>
          <el-select v-model="quoteFilters.status" :placeholder="$t('状态')" clearable style="width:120px" @change="reloadQuotes">
            <el-option v-for="(label, value) in STATUS_LABEL" :key="value" :value="value" :label="$t(label)" />
          </el-select>
          <el-select v-model="quoteFilters.currency" :placeholder="$t('币种')" clearable style="width:100px" @change="reloadQuotes">
            <el-option label="USD" value="USD" />
            <el-option label="EUR" value="EUR" />
            <el-option label="CNY" value="CNY" />
          </el-select>
          <el-date-picker v-model="quoteFilters.effective_date" type="date" value-format="YYYY-MM-DD" :placeholder="$t('生效日期')" style="width:140px" @change="reloadQuotes" />
          <el-input v-model="quoteFilters.min_price" :placeholder="$t('最低报价')" style="width:110px" @keyup.enter="reloadQuotes" />
          <el-input v-model="quoteFilters.max_price" :placeholder="$t('最高报价')" style="width:110px" @keyup.enter="reloadQuotes" />
          <el-checkbox v-model="quoteFilters.include_invalid" @change="reloadQuotes">{{ $t('包含无效报价') }}</el-checkbox>
          <el-button type="primary" @click="reloadQuotes">{{ $t('查询') }}</el-button>
          <el-button @click="resetQuoteFilters">{{ $t('重置') }}</el-button>
        </div>
        <div v-if="summary" class="summary-row">
          <div class="summary-card"><span>{{ $t('有效报价数') }}</span><strong>{{ summary.total }}</strong></div>
          <div class="summary-card"><span>{{ $t('最低报价') }}</span><strong>{{ summary.min_quoted_price ?? '-' }}</strong></div>
          <div class="summary-card"><span>{{ $t('平均报价') }}</span><strong>{{ summary.avg_quoted_price ?? '-' }}</strong></div>
          <div class="summary-card"><span>{{ $t('最低建议售价') }}</span><strong>{{ summary.min_sale_price ?? '-' }}</strong></div>
          <div class="summary-detail">
            <el-tag v-for="item in summary.by_supplier" :key="item.id" size="small" effect="plain" class="summary-tag">
              {{ item.name || '-' }}：{{ item.count }}（{{ $t('最低') }} {{ item.min_price }}）
            </el-tag>
          </div>
        </div>
      </div>
      <ScrollTable ref="tableRef" :loader="fetchQuotePage" height="calc(100vh - 430px)">
        <el-table-column prop="quote_no" :label="$t('报价单号')" width="130" sortable="custom" />
        <el-table-column prop="supplier_name" :label="$t('供应商')" min-width="170" sortable="custom" />
        <el-table-column prop="product_name" :label="$t('产品')" min-width="180" sortable="custom">
          <template #default="{ row }">
            <div>{{ row.product_name }}</div>
            <small class="muted">{{ [row.product_brand, row.product_model].filter(Boolean).join(' / ') }}</small>
          </template>
        </el-table-column>
        <el-table-column prop="quoted_price" :label="$t('经销商报价金额')" width="130" align="right" sortable="custom">
          <template #default="{ row }">{{ money(row.quoted_price, row.currency) }}</template>
        </el-table-column>
        <el-table-column prop="sale_price" :label="$t('建议售价')" width="130" align="right" sortable="custom">
          <template #default="{ row }">{{ money(row.sale_price, row.currency) }}</template>
        </el-table-column>
        <el-table-column prop="gross_margin_rate" :label="$t('毛利率')" width="120" align="right" sortable="custom">
          <template #default="{ row }">
            {{ Number(row.gross_margin_rate || 0).toFixed(2) }}%
            <small class="muted">{{ MARGIN_SOURCE_LABEL[row.margin_source] || row.margin_source }}</small>
          </template>
        </el-table-column>
        <el-table-column prop="moq" :label="$t('最小起订量')" width="100" align="right" sortable="custom" />
        <el-table-column prop="lead_time_days" :label="$t('交期天数')" width="100" align="right" sortable="custom" />
        <el-table-column prop="valid_until" :label="$t('失效日期')" width="120" sortable="custom" />
        <el-table-column prop="status" :label="$t('状态')" width="100" align="center" sortable="custom">
          <template #default="{ row }">
            <el-tag size="small" :type="STATUS_TYPE[row.status] || 'info'">{{ $t(STATUS_LABEL[row.status] || row.status) }}</el-tag>
            <el-tag v-if="!row.is_valid" size="small" type="danger" effect="plain" class="invalid-tag" :title="invalidReasonText(row.invalid_reasons)">
              {{ $t('无效') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="$t('操作')" width="250" fixed="right" class-name="col-actions">
          <template #default="{ row }">
            <div class="row-actions">
              <el-button size="small" text type="primary" @click="openDetail(row)">{{ $t('详情') }}</el-button>
              <template v-if="['draft', 'rejected'].includes(row.status)">
                <el-button size="small" text type="primary" @click="openEditQuote(row)">{{ $t('编辑') }}</el-button>
                <el-button size="small" text type="success" @click="submitQuote(row)">{{ $t('提交审批') }}</el-button>
                <el-button size="small" text type="danger" @click="removeQuote(row)">{{ $t('删除') }}</el-button>
              </template>
              <el-button v-if="row.status === 'pending'" size="small" text type="warning" @click="withdrawQuote(row)">{{ $t('撤回') }}</el-button>
            </div>
          </template>
        </el-table-column>
      </ScrollTable>
    </div>

    <!-- 报价对比 -->
    <div v-show="activeTab === 'compare'" class="tab-body">
      <div class="filter-card">
        <div class="filter-row">
          <el-input v-model="compareFilters.keyword" :placeholder="$t('报价单号 / 供应商 / 产品 / 型号')" clearable style="width:230px" @keyup.enter="loadCompareCandidates" />
          <el-select v-model="compareFilters.supplier_id" :placeholder="$t('供应商')" clearable filterable style="width:200px" @change="loadCompareCandidates">
            <el-option v-for="item in options.suppliers" :key="item.id" :value="item.id" :label="supplierLabel(item)" />
          </el-select>
          <el-select v-model="compareFilters.category" :placeholder="$t('产品品类')" clearable style="width:150px" @change="loadCompareCandidates">
            <el-option :label="$t('逆变器')" value="inverter" />
            <el-option :label="$t('光伏组件')" value="module" />
            <el-option :label="$t('电池')" value="battery" />
            <el-option :label="$t('支架')" value="bracket" />
            <el-option :label="$t('线缆')" value="cable" />
            <el-option :label="$t('配电箱')" value="distribution_box" />
          </el-select>
          <el-button @click="loadCompareCandidates">{{ $t('查询') }}</el-button>
          <el-button type="primary" :loading="compareLoading" @click="runCompare('selected')">{{ $t('对比选中') }}</el-button>
          <el-button type="primary" plain :loading="compareLoading" @click="runCompare('all')">{{ $t('全量对比') }}</el-button>
          <el-button :loading="compareExporting" @click="exportCompare('selected')">{{ $t('导出选中') }}</el-button>
          <el-button :loading="compareExporting" @click="exportCompare('all')">{{ $t('导出全量') }}</el-button>
        </div>
      </div>

      <div class="compare-grid">
        <div class="panel">
          <div class="panel-title">{{ $t('有效报价列表') }}（{{ compareCandidates.length }}）</div>
          <el-table
            v-loading="compareCandidateLoading"
            :data="compareCandidates"
            height="300"
            border
            @selection-change="onCompareSelectionChange"
          >
            <el-table-column type="selection" width="46" />
            <el-table-column prop="quote_no" :label="$t('报价单号')" width="120" />
            <el-table-column prop="supplier_name" :label="$t('供应商')" min-width="150" />
            <el-table-column prop="product_name" :label="$t('产品')" min-width="150" />
            <el-table-column prop="quoted_price" :label="$t('经销商报价金额')" width="120" align="right">
              <template #default="{ row }">{{ money(row.quoted_price, row.currency) }}</template>
            </el-table-column>
            <el-table-column prop="sale_price" :label="$t('建议售价')" width="120" align="right">
              <template #default="{ row }">{{ money(row.sale_price, row.currency) }}</template>
            </el-table-column>
            <el-table-column prop="lead_time_days" :label="$t('交期天数')" width="90" align="right" />
          </el-table>
        </div>

        <div v-if="compareResult" class="panel">
          <div class="panel-title">
            {{ $t('报价对比结果') }}
            <span class="muted">
              {{ $t('共') }} {{ compareSummary.count }} {{ $t('条') }}，
              {{ $t('最低报价') }}：{{ compareSummary.lowest_quoted_price ?? '-' }}，
              {{ $t('最低建议售价') }}：{{ compareSummary.lowest_sale_price ?? '-' }}，
              {{ $t('最高毛利率') }}：{{ compareSummary.highest_margin_rate ?? '-' }}%
            </span>
          </div>
          <el-alert
            v-if="compareResult.excluded?.length"
            :title="`${$t('无效报价已自动剔除')} ${compareResult.excluded.length} ${$t('条')}`"
            :description="compareResult.excluded.map((row) => `${row.quote_no}（${invalidReasonText(row.invalid_reasons)}）`).join('；')"
            type="warning"
            show-icon
            :closable="false"
            class="excluded-alert"
          />
          <el-table :data="compareResult.rows" border :cell-class-name="compareCellClass" max-height="460">
            <el-table-column
              v-for="col in compareResult.columns"
              :key="col.key"
              :prop="col.key"
              :label="$t(col.label)"
              min-width="120"
            >
              <template #default="{ row }">{{ compareCellValue(row, col.key) }}</template>
            </el-table-column>
          </el-table>
          <div class="muted legend">
            <span class="legend-swatch" /> {{ $t('高亮单元格表示各报价之间存在差异') }}
          </div>
        </div>
      </div>
    </div>

    <!-- 报价审批 -->
    <div v-show="activeTab === 'approvals'" class="tab-body">
      <div class="filter-card">
        <div class="filter-row">
          <el-input v-model="approvalFilters.keyword" :placeholder="$t('报价单号 / 供应商 / 产品')" clearable style="width:230px" @keyup.enter="loadApprovals" />
          <el-select v-model="approvalFilters.status" :placeholder="$t('审批状态')" clearable style="width:140px" @change="loadApprovals">
            <el-option v-for="(label, value) in APPROVAL_STATUS_LABEL" :key="value" :value="value" :label="$t(label)" />
          </el-select>
          <el-checkbox v-model="approvalFilters.mine" @change="loadApprovals">{{ $t('只看待我处理') }}</el-checkbox>
          <el-button type="primary" @click="loadApprovals">{{ $t('查询') }}</el-button>
        </div>
      </div>
      <el-table v-loading="approvalLoading" :data="approvalList" border height="calc(100vh - 370px)">
        <el-table-column prop="quote_no" :label="$t('报价单号')" width="130" />
        <el-table-column prop="supplier_name" :label="$t('供应商')" min-width="160" />
        <el-table-column prop="product_name" :label="$t('产品')" min-width="160" />
        <el-table-column prop="quoted_price" :label="$t('经销商报价金额')" width="120" align="right">
          <template #default="{ row }">{{ money(row.quoted_price, row.currency) }}</template>
        </el-table-column>
        <el-table-column prop="step_name" :label="$t('审批节点')" width="140" />
        <el-table-column prop="approver_role" :label="$t('审批角色')" width="110">
          <template #default="{ row }">{{ $t(ROLE_LABEL[row.approver_role] || row.approver_role) }}</template>
        </el-table-column>
        <el-table-column prop="assignee_name" :label="$t('处理人')" width="110">
          <template #default="{ row }">{{ row.assignee_name || '-' }}</template>
        </el-table-column>
        <el-table-column prop="status" :label="$t('状态')" width="100" align="center">
          <template #default="{ row }">
            <el-tag size="small" :type="APPROVAL_STATUS_TYPE[row.status] || 'info'">{{ $t(APPROVAL_STATUS_LABEL[row.status] || row.status) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="comment" :label="$t('审批意见')" min-width="160">
          <template #default="{ row }">{{ row.comment || '-' }}</template>
        </el-table-column>
        <el-table-column :label="$t('操作')" width="210" fixed="right" class-name="col-actions">
          <template #default="{ row }">
            <div class="row-actions">
              <template v-if="row.can_act">
                <el-button size="small" text type="success" @click="approveRow(row)">{{ $t('通过') }}</el-button>
                <el-button size="small" text type="danger" @click="rejectRow(row)">{{ $t('驳回') }}</el-button>
                <el-button size="small" text type="warning" @click="openTransfer(row)">{{ $t('转办') }}</el-button>
              </template>
              <el-button size="small" text type="primary" @click="openDetail({ id: row.quote_id })">{{ $t('详情') }}</el-button>
            </div>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <!-- 新增/编辑报价 -->
    <el-dialog v-model="quoteDialog" :title="editingQuote ? $t('编辑报价') : $t('新增报价')" width="760px" destroy-on-close>
      <el-form label-width="120px">
        <div class="form-grid">
          <el-form-item :label="$t('供应商')" required>
            <el-select v-model="quoteForm.supplier_id" filterable style="width:100%">
              <el-option v-for="item in activeSuppliers" :key="item.id" :value="item.id" :label="supplierLabel(item)" />
            </el-select>
          </el-form-item>
          <el-form-item :label="$t('产品')" required>
            <el-select v-model="quoteForm.product_id" filterable style="width:100%">
              <el-option v-for="item in activeProducts" :key="item.id" :value="item.id" :label="productLabel(item)" />
            </el-select>
          </el-form-item>
          <el-form-item :label="$t('标题')">
            <el-input v-model="quoteForm.title" maxlength="160" />
          </el-form-item>
          <el-form-item :label="$t('经销商报价金额')" required>
            <el-input-number v-model="quoteForm.quoted_price" :min="0" :precision="2" :step="1" controls-position="right" style="width:100%" />
          </el-form-item>
          <el-form-item :label="$t('币种')">
            <el-select v-model="quoteForm.currency" style="width:100%">
              <el-option label="USD" value="USD" />
              <el-option label="EUR" value="EUR" />
              <el-option label="CNY" value="CNY" />
            </el-select>
          </el-form-item>
          <el-form-item :label="$t('报价毛利率(%)')">
            <el-input-number v-model="quoteForm.gross_margin_rate" :min="0" :max="99.99" :precision="2" controls-position="right" style="width:100%" :placeholder="$t('默认 30')" />
          </el-form-item>
          <el-form-item :label="$t('最小起订量')">
            <el-input-number v-model="quoteForm.moq" :min="1" :precision="0" controls-position="right" style="width:100%" />
          </el-form-item>
          <el-form-item :label="$t('交期天数')">
            <el-input-number v-model="quoteForm.lead_time_days" :min="0" :precision="0" controls-position="right" style="width:100%" />
          </el-form-item>
          <el-form-item :label="$t('质保月数')">
            <el-input-number v-model="quoteForm.warranty_months" :min="0" :precision="0" controls-position="right" style="width:100%" />
          </el-form-item>
          <el-form-item :label="$t('生效日期')">
            <el-date-picker v-model="quoteForm.valid_from" type="date" value-format="YYYY-MM-DD" style="width:100%" />
          </el-form-item>
          <el-form-item :label="$t('失效日期')">
            <el-date-picker v-model="quoteForm.valid_until" type="date" value-format="YYYY-MM-DD" style="width:100%" />
          </el-form-item>
          <el-form-item :label="$t('付款条件')">
            <el-input v-model="quoteForm.payment_terms" maxlength="160" />
          </el-form-item>
          <el-form-item :label="$t('交货地点')">
            <el-input v-model="quoteForm.delivery_place" maxlength="160" />
          </el-form-item>
          <el-form-item :label="$t('备注')">
            <el-input v-model="quoteForm.remark" maxlength="500" />
          </el-form-item>
        </div>
        <el-alert :closable="false" type="info" show-icon>
          <template #title>
            {{ $t('自动售价预览') }}：{{ money(previewPricing.sale_price, quoteForm.currency) }}，
            {{ $t('毛利率') }} {{ previewPricing.rate }}%（{{ MARGIN_SOURCE_LABEL[previewPricing.source] }}）
          </template>
        </el-alert>
      </el-form>
      <template #footer>
        <el-button @click="quoteDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="quoteSaving" @click="saveQuote">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>

    <!-- 报价详情 -->
    <el-dialog v-model="detailDialog" :title="$t('报价详情')" width="820px">
      <template v-if="detailData">
        <el-descriptions :column="3" border size="small">
          <el-descriptions-item :label="$t('报价单号')">{{ detailData.quote_no }}</el-descriptions-item>
          <el-descriptions-item :label="$t('状态')">{{ $t(STATUS_LABEL[detailData.status] || detailData.status) }}</el-descriptions-item>
          <el-descriptions-item :label="$t('版本')">{{ detailData.version }}</el-descriptions-item>
          <el-descriptions-item :label="$t('供应商')">{{ detailData.supplier_name }}</el-descriptions-item>
          <el-descriptions-item :label="$t('产品')">{{ detailData.product_name }}</el-descriptions-item>
          <el-descriptions-item :label="$t('经销商报价金额')">{{ money(detailData.quoted_price, detailData.currency) }}</el-descriptions-item>
          <el-descriptions-item :label="$t('建议售价')">{{ money(detailData.sale_price, detailData.currency) }}</el-descriptions-item>
          <el-descriptions-item :label="$t('毛利率')">{{ Number(detailData.gross_margin_rate || 0).toFixed(2) }}%（{{ MARGIN_SOURCE_LABEL[detailData.margin_source] }}）</el-descriptions-item>
          <el-descriptions-item :label="$t('有效期')">{{ detailData.valid_from || '-' }} ~ {{ detailData.valid_until || '-' }}</el-descriptions-item>
          <el-descriptions-item :label="$t('付款条件')">{{ detailData.payment_terms || '-' }}</el-descriptions-item>
          <el-descriptions-item :label="$t('交货地点')">{{ detailData.delivery_place || '-' }}</el-descriptions-item>
          <el-descriptions-item :label="$t('创建人')">{{ detailData.created_by_name || '-' }}</el-descriptions-item>
        </el-descriptions>
        <div v-if="!detailData.is_valid" class="detail-invalid">
          {{ $t('无效原因') }}：{{ invalidReasonText(detailData.invalid_reasons) }}
        </div>
        <h4 class="section-title">{{ $t('审批记录') }}</h4>
        <el-table :data="detailData.approvals || []" border size="small">
          <el-table-column prop="round" :label="$t('轮次')" width="60" />
          <el-table-column prop="step_no" :label="$t('层级')" width="60" />
          <el-table-column prop="step_name" :label="$t('审批节点')" width="130" />
          <el-table-column prop="approver_role" :label="$t('审批角色')" width="100">
            <template #default="{ row }">{{ $t(ROLE_LABEL[row.approver_role] || row.approver_role) }}</template>
          </el-table-column>
          <el-table-column prop="assignee_name" :label="$t('处理人')" width="90">
            <template #default="{ row }">{{ row.assignee_name || '-' }}</template>
          </el-table-column>
          <el-table-column prop="status" :label="$t('状态')" width="90">
            <template #default="{ row }">{{ $t(APPROVAL_STATUS_LABEL[row.status] || row.status) }}</template>
          </el-table-column>
          <el-table-column prop="comment" :label="$t('审批意见')" min-width="120" />
          <el-table-column prop="acted_at" :label="$t('处理时间')" width="150" />
        </el-table>
        <h4 class="section-title">{{ $t('变更快照日志') }}</h4>
        <el-table :data="detailData.change_logs || []" border size="small" max-height="220">
          <el-table-column prop="action" :label="$t('操作')" width="100" />
          <el-table-column prop="operator_name" :label="$t('操作人')" width="110" />
          <el-table-column :label="$t('变更字段')" min-width="180">
            <template #default="{ row }">{{ (row.diff_snapshot?.changed_fields || []).join(', ') || '-' }}</template>
          </el-table-column>
          <el-table-column :label="$t('通知渠道')" width="140">
            <template #default="{ row }">{{ (row.notify_channels || []).join(', ') || '-' }}</template>
          </el-table-column>
          <el-table-column prop="created_at" :label="$t('时间')" width="150" />
        </el-table>
      </template>
    </el-dialog>

    <!-- 转办 -->
    <el-dialog v-model="transferDialog" :title="$t('转办审批')" width="460px">
      <el-form label-width="90px">
        <el-form-item :label="$t('当前节点')">
          <span>{{ transferRow?.step_name }}（{{ $t(ROLE_LABEL[transferRow?.approver_role] || '') }}）</span>
        </el-form-item>
        <el-form-item :label="$t('转办给')" required>
          <el-select v-model="transferForm.to_user_id" filterable style="width:100%">
            <el-option v-for="item in transferCandidates" :key="item.id" :value="item.id" :label="`${item.name}（${item.username}）`" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('备注')">
          <el-input v-model="transferForm.comment" maxlength="500" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="transferDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="transferSaving" @click="submitTransfer">{{ $t('确认转办') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.procurement-page { padding: 16px; }
.page-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
.page-head h2 { margin: 0 0 4px; font-size: 20px; }
.hint { margin: 0; color: #909399; font-size: 13px; }
.procurement-tabs { margin-bottom: 4px; }
.filter-card { background: #fff; border: 1px solid #ebeef5; border-radius: 6px; padding: 12px; margin-bottom: 12px; }
.filter-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.summary-row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-top: 12px; }
.summary-card { background: #f5f7fa; border-radius: 6px; padding: 8px 14px; min-width: 100px; display: flex; flex-direction: column; }
.summary-card span { font-size: 12px; color: #909399; }
.summary-card strong { font-size: 18px; color: #303133; }
.summary-detail { display: flex; flex-wrap: wrap; gap: 6px; flex: 1; }
.summary-tag { margin: 2px 0; }
.muted { color: #909399; font-size: 12px; margin-left: 6px; }
.invalid-tag { margin-left: 4px; }
.row-actions { display: flex; flex-wrap: wrap; gap: 2px; align-items: center; }
.compare-grid { display: flex; flex-direction: column; gap: 12px; }
.panel { background: #fff; border: 1px solid #ebeef5; border-radius: 6px; padding: 12px; }
.panel-title { font-weight: 600; margin-bottom: 8px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; }
.excluded-alert { margin-bottom: 8px; }
.legend { margin-top: 8px; display: flex; align-items: center; gap: 6px; }
.legend-swatch { display: inline-block; width: 16px; height: 12px; background: #fdf6ec; border: 1px solid #f0c78a; }
:deep(.diff-cell) { background: #fdf6ec !important; color: #b88230; font-weight: 600; }
.form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 16px; }
.detail-invalid { margin-top: 10px; color: #f56c6c; }
.section-title { margin: 16px 0 8px; font-size: 14px; }
@media (max-width: 768px) {
  .procurement-page { padding: 8px; }
  .form-grid { grid-template-columns: 1fr; }
  .page-head { align-items: flex-start; gap: 8px; }
}
</style>
