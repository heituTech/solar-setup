<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { get, post, patch, del } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { state, t } from '@/i18n';
import { LEAD_STATUS, LEAD_STATUS_TYPE } from '@/utils/format';
import ScrollTable from '@/components/ScrollTable.vue';
import PhoneInput from '@/components/PhoneInput.vue';

const auth = useAuthStore();
const tableRef = ref(null);
const filters = reactive({
  keyword: '', status: '', owner_user_id: '', claim_stage: '', source: '', unassigned: false,
  customer_level_id: '', quiz_min: null, quiz_max: null,
});
const owners = ref([]);
const levels = ref([]);
const stores = ref([]);

const CLAIM_STAGE_OPTIONS = [
  { value: 'manager', label: '待店长认领' },
  { value: 'clerk', label: '待店员认领' },
  { value: 'claimed', label: '已分配' },
];
const SOURCE_OPTIONS = [
  { value: 'store_visit', label: '门店到店' },
  { value: 'field', label: '地推' },
  { value: 'referral', label: '转介绍' },
  { value: 'online', label: '线上' },
  { value: 'other', label: '其他' },
  { value: 'public_pool', label: '公共线索池' },
];
// 客户意愿问卷：5 个维度单选计分，每项 0-20 分，总分 100，自动输出 A/B/C/D 等级
const QUIZ_ITEMS = [
  {
    key: 'quiz_willingness',
    label: '安装意愿',
    options: [
      { value: 20, label: '明确要装，已主动催促方案或报价' },
      { value: 10, label: '有安装打算，正在了解比较' },
      { value: 5, label: '仅感兴趣，暂未决定' },
      { value: 0, label: '随便问问，暂无意向' },
    ],
  },
  {
    key: 'quiz_requirement',
    label: '需求明确度',
    options: [
      { value: 20, label: '已明确设备清单或装机容量' },
      { value: 10, label: '大致清楚用电需求' },
      { value: 5, label: '只有模糊想法' },
      { value: 0, label: '完全不清楚需求' },
    ],
  },
  {
    key: 'quiz_budget',
    label: '预算准备度',
    options: [
      { value: 20, label: '预算已备好，可接受当前报价' },
      { value: 10, label: '有预算，仍在比价' },
      { value: 5, label: '预算不足，考虑分期' },
      { value: 0, label: '暂无预算' },
    ],
  },
  {
    key: 'quiz_timeline',
    label: '安装时间',
    options: [
      { value: 20, label: '2 周内安装' },
      { value: 10, label: '1-3 个月内安装' },
      { value: 5, label: '半年内安装' },
      { value: 0, label: '无明确时间' },
    ],
  },
  {
    key: 'quiz_authority',
    label: '决策权',
    options: [
      { value: 20, label: '本人可直接拍板' },
      { value: 10, label: '本人参与，需家人或合伙人同意' },
      { value: 5, label: '仅转述信息，决策人在他处' },
      { value: 0, label: '无决策影响力' },
    ],
  },
];
const sourceLabel = (value) => t((SOURCE_OPTIONS.find((item) => item.value === value) || {}).label || value || '-');
const claimStageOf = (row) => row?.claim_stage || (row?.owner_user_id ? 'claimed' : 'clerk');
const claimStageLabel = (row) => {
  const stage = claimStageOf(row);
  return t((CLAIM_STAGE_OPTIONS.find((item) => item.value === stage) || {}).label || stage);
};
const claimStageType = (row) => ({ manager: 'warning', clerk: 'info', claimed: 'success' }[claimStageOf(row)] || 'info');

function levelOptionLabel(level) {
  if (String(state.locale).startsWith('km')) return level.name_km || level.name;
  if (String(state.locale).startsWith('en')) return level.name_en || level.name;
  return level.name;
}

function leadLevelName(row) {
  const level = levels.value.find((item) => Number(item.id) === Number(row.customer_level_id));
  return level ? levelOptionLabel(level) : (row.customer_level_name || '-');
}

function statsLevelName(row) {
  if (!row.level_id) return t('未评级');
  const level = levels.value.find((item) => Number(item.id) === Number(row.level_id));
  return level ? levelOptionLabel(level) : (row.level_name || '-');
}

const dialog = ref(false);
const editingId = ref(null);
const saving = ref(false);
const form = ref({});
const matchedCustomer = ref(null);
const customerNoMatch = ref(false);
let customerSearchSeq = 0;

// 问卷总分与自动等级：5 题全部作答后才输出等级
const quizAnsweredCount = computed(() => QUIZ_ITEMS.filter((item) => form.value[item.key] !== null
  && form.value[item.key] !== undefined && form.value[item.key] !== '').length);
const quizTotal = computed(() => QUIZ_ITEMS.reduce(
  (sum, item) => sum + (Number(form.value[item.key]) || 0), 0,
));
const quizLevel = computed(() => {
  if (quizAnsweredCount.value !== QUIZ_ITEMS.length) return null;
  return levels.value.find((level) => level.min_score !== null && level.min_score !== undefined
    && level.max_score !== null && level.max_score !== undefined
    && quizTotal.value >= Number(level.min_score) && quizTotal.value <= Number(level.max_score)) || null;
});

const drawer = ref(false);
const detailLoading = ref(false);
const detail = ref(null);
const followup = reactive({ content: '', status: '', next_follow_at: '' });
const followupSaving = ref(false);

const convertDialog = ref(false);
const convertTarget = ref(null);
const converting = ref(false);
const convertForm = ref({});

const quizStatsDialog = ref(false);
const quizStatsLoading = ref(false);
const quizStats = ref(null);
const quizStatsFilters = reactive({ customer_level_id: '', quiz_dimension: '', quiz_dim_min: null });

function quizDimensionLabel(key) {
  const item = QUIZ_ITEMS.find((entry) => entry.key === key);
  return item ? t(item.label) : (key || '-');
}

async function loadQuizStats() {
  quizStatsLoading.value = true;
  try {
    const params = new URLSearchParams();
    if (quizStatsFilters.customer_level_id) {
      params.set('customer_level_id', quizStatsFilters.customer_level_id);
    }
    if (quizStatsFilters.quiz_dimension) params.set('quiz_dimension', quizStatsFilters.quiz_dimension);
    if (quizStatsFilters.quiz_dim_min !== null && quizStatsFilters.quiz_dim_min !== undefined
      && quizStatsFilters.quiz_dim_min !== '') {
      params.set('quiz_dim_min', quizStatsFilters.quiz_dim_min);
    }
    quizStats.value = await get(`/project/leads/quiz-stats?${params.toString()}`);
  } catch (error) {
    ElMessage.error(error.message || t('加载失败'));
  } finally {
    quizStatsLoading.value = false;
  }
}

function openQuizStats() {
  Object.assign(quizStatsFilters, { customer_level_id: '', quiz_dimension: '', quiz_dim_min: null });
  quizStats.value = null;
  quizStatsDialog.value = true;
  loadQuizStats();
}

const STATUS_OPTIONS = [
  { value: 'new', label: '新建' },
  { value: 'unassigned', label: '未分配' },
  { value: 'assigned', label: '已分配' },
  { value: 'contacted', label: '已联系' },
  { value: 'qualified', label: '已合格' },
  { value: 'disqualified', label: '不合格' },
  { value: 'lost_lead', label: '流失线索' },
];
const FOLLOWUP_STATUS_OPTIONS = STATUS_OPTIONS.filter(
  (item) => !['qualified', 'disqualified', 'lost_lead'].includes(item.value),
);

const statusLabel = (value) => t(LEAD_STATUS[value] || value || '-');
const statusType = (value) => LEAD_STATUS_TYPE[value] || 'info';
// 同店可读；店员仅本人名下可写
const canWriteRow = (row) => auth.isAdmin || auth.role === 'store_manager'
  || (auth.role === 'store_clerk' && Number(row.owner_user_id) === Number(auth.user?.id));

function fetchPage({ page, page_size, sort_by, sort_order }) {
  const params = new URLSearchParams({ page, page_size, keyword: filters.keyword });
  if (filters.status) params.set('status', filters.status);
  if (filters.owner_user_id) params.set('owner_user_id', filters.owner_user_id);
  if (filters.claim_stage) params.set('claim_stage', filters.claim_stage);
  if (filters.source) params.set('source', filters.source);
  if (filters.customer_level_id) params.set('customer_level_id', filters.customer_level_id);
  if (filters.quiz_min !== null && filters.quiz_min !== undefined && filters.quiz_min !== '') {
    params.set('quiz_min', filters.quiz_min);
  }
  if (filters.quiz_max !== null && filters.quiz_max !== undefined && filters.quiz_max !== '') {
    params.set('quiz_max', filters.quiz_max);
  }
  if (filters.unassigned) params.set('unassigned', '1');
  if (sort_by && sort_order) { params.set('sort_by', sort_by); params.set('sort_order', sort_order); }
  return get(`/project/leads?${params.toString()}`);
}

function load() { tableRef.value?.reload(); }

function resetForm(row) {
  form.value = {
    customer_id: row?.customer_id || null,
    create_customer: !row?.customer_id && !auth.isAdmin,
    contact_name: row?.contact_name || '',
    phone: row?.phone || '',
    telegram: row?.telegram || '',
    whatsapp: row?.whatsapp || '',
    wechat: row?.wechat || '',
    intent: row?.intent || '',
    status: row?.status || '',
    store_id: row?.store_id || (auth.isAdmin ? null : auth.user?.store_id || null),
    source: row?.source || 'store_visit',
    owner_user_id: row?.owner_user_id ?? null,
    remark: row?.remark || '',
    quiz_willingness: row?.quiz_willingness ?? null,
    quiz_requirement: row?.quiz_requirement ?? null,
    quiz_budget: row?.quiz_budget ?? null,
    quiz_timeline: row?.quiz_timeline ?? null,
    quiz_authority: row?.quiz_authority ?? null,
  };
  matchedCustomer.value = row?.customer_id
    ? { id: row.customer_id, code: row.customer_code, value: row.contact_name, phone: row.phone }
    : null;
  customerNoMatch.value = false;
}

/** 客户名称输入时实时检索客户主表（沿用现有数据权限：店员仅本人创建、店长本店、管理员全部）。 */
async function searchCustomers(queryString, cb) {
  const keyword = String(queryString || '').trim();
  const seq = ++customerSearchSeq;
  if (!keyword) {
    customerNoMatch.value = false;
    return cb([]);
  }
  try {
    const params = new URLSearchParams({ page: 1, page_size: 10, keyword });
    const data = await get(`/project/customers?${params.toString()}`);
    if (seq !== customerSearchSeq) return;
    const items = (data.items || []).map((item) => ({
      value: item.name,
      id: item.id,
      code: item.code,
      phone: item.phone,
      telegram: item.telegram,
      whatsapp: item.whatsapp,
      wechat: item.wechat,
      email: item.email,
      address: item.address,
    }));
    customerNoMatch.value = items.length === 0;
    cb(items);
    // 输入名称与客户主表完全一致时自动回填并关联
    const exact = items.find((item) => item.value === keyword);
    if (exact && !form.value.customer_id) onCustomerSelect(exact);
  } catch (error) {
    if (seq !== customerSearchSeq) return;
    customerNoMatch.value = false;
    cb([]);
  }
}

function onCustomerSelect(item) {
  matchedCustomer.value = item;
  customerNoMatch.value = false;
  form.value.customer_id = item.id;
  form.value.create_customer = false;
  // 选中已有客户后，用客户主档信息自动填充线索表单
  form.value.contact_name = item.value;
  form.value.phone = item.phone || '';
  form.value.telegram = item.telegram || '';
  form.value.whatsapp = item.whatsapp || '';
  form.value.wechat = item.wechat || '';
}

function onCustomerInput(value) {
  if (matchedCustomer.value && value !== matchedCustomer.value.value) {
    matchedCustomer.value = null;
    form.value.customer_id = null;
    form.value.create_customer = true;
  }
  if (!String(value || '').trim()) customerNoMatch.value = false;
}

function onStoreChange() {
  // 管理员更换门店后原负责人失效，线索回到新门店的店员认领池
  form.value.owner_user_id = null;
}

function openCreate() {
  editingId.value = null;
  resetForm(null);
  dialog.value = true;
}

function openEdit(row) {
  editingId.value = row.id;
  resetForm(row);
  dialog.value = true;
}

async function save() {
  if (!String(form.value.contact_name || '').trim()) return ElMessage.warning(t('请填写联系人'));
  if (auth.isAdmin && !form.value.store_id) return ElMessage.warning(t('请选择门店'));
  saving.value = true;
  try {
    const payload = { ...form.value };
    if (editingId.value) await patch(`/project/leads/${editingId.value}`, payload);
    else await post('/project/leads', payload);
    ElMessage.success(t('已保存'));
    dialog.value = false;
    await load();
  } catch (error) {
    ElMessage.error(
      error.code === 'lead_duplicate' ? t('该门店已存在相同电话的线索') : (error.message || t('保存失败')),
    );
  } finally {
    saving.value = false;
  }
}

async function claim(row) {
  const isManager = auth.role === 'store_manager';
  try {
    await ElMessageBox.confirm(
      isManager
        ? t('确认认领线索「{name}」？认领后将流转给本店店员认领。', { name: row.contact_name })
        : t('确认提交认领申请「{name}」？需店长审批通过后完成归属。', { name: row.contact_name }),
      isManager ? t('认领线索') : t('申请认领线索'),
      { confirmButtonText: isManager ? t('确认认领') : t('提交申请'), cancelButtonText: t('取消'), type: 'warning' },
    );
  } catch { return; }
  try {
    const result = await post(`/project/leads/${row.id}/claim`);
    ElMessage.success(result?.status === 'pending' ? t('认领申请已提交，等待店长审批') : t('认领成功'));
    await load();
  } catch (error) {
    if (error.code === 'lead_claim_pending') {
      ElMessage.error(t('该线索已有待审批的认领申请'));
    } else {
      ElMessage.error(
        error.code === 'lead_already_claimed' ? t('该线索已被其他销售认领') : (error.message || t('认领失败')),
      );
    }
  }
}

async function qualifyLead(row) {
  try {
    await ElMessageBox.confirm(
      t('确认将线索「{name}」转为商机？', { name: row.contact_name }),
      t('转为商机'),
      { confirmButtonText: t('确认转换'), cancelButtonText: t('取消'), type: 'warning' },
    );
  } catch { return; }
  try {
    const prospect = await post(`/project/leads/${row.id}/qualify`);
    ElMessage.success(t('已转为商机 {no}', { no: prospect.prospect_no }));
    await load();
  } catch (error) {
    ElMessage.error(
      error.code === 'prospect_exists' ? t('该线索已转为商机')
        : error.code === 'lead_not_qualified' ? t('仅已合格线索可转为商机')
          : (error.message || t('操作失败')),
    );
  }
}

async function removeLead(row) {
  try {
    await ElMessageBox.confirm(
      t('确认删除线索「{name}」？删除后不可恢复。', { name: row.contact_name }),
      t('删除线索'),
      { confirmButtonText: t('确认删除'), cancelButtonText: t('取消'), type: 'warning' },
    );
  } catch { return; }
  try {
    await del(`/project/leads/${row.id}`);
    ElMessage.success(t('已删除'));
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('删除失败'));
  }
}

async function openDetail(row) {
  drawer.value = true;
  detailLoading.value = true;
  detail.value = null;
  Object.assign(followup, { content: '', status: '', next_follow_at: '' });
  try {
    detail.value = await get(`/project/leads/${row.id}`);
  } catch (error) {
    drawer.value = false;
    ElMessage.error(error.message || t('加载失败'));
  } finally {
    detailLoading.value = false;
  }
}

async function refreshDetail() {
  if (!detail.value) return;
  detail.value = await get(`/project/leads/${detail.value.lead.id}`);
}

async function addFollowup() {
  if (!String(followup.content || '').trim()) return ElMessage.warning(t('请填写跟进内容'));
  followupSaving.value = true;
  try {
    await post(`/project/leads/${detail.value.lead.id}/followups`, {
      content: followup.content,
      status: followup.status || undefined,
      next_follow_at: followup.next_follow_at || undefined,
    });
    ElMessage.success(t('已添加跟进记录'));
    Object.assign(followup, { content: '', status: '', next_follow_at: '' });
    await refreshDetail();
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('操作失败'));
  } finally {
    followupSaving.value = false;
  }
}

function openConvert(lead) {
  convertTarget.value = lead;
  convertForm.value = {
    name: lead.contact_name || '',
    telegram: lead.telegram || '',
    whatsapp: lead.whatsapp || '',
    wechat: lead.wechat || '',
    email: '',
    address: '',
    // 默认沿用线索问卷自动输出的等级
    customer_level_id: lead.customer_level_id || null,
  };
  convertDialog.value = true;
}

async function submitConvert() {
  if (!String(convertForm.value.name || '').trim()) return ElMessage.warning(t('请填写客户姓名'));
  converting.value = true;
  try {
    const result = await post(`/project/leads/${convertTarget.value.id}/convert`, convertForm.value);
    ElMessage.success(t('线索已转为客户 {code}', { code: result.customer_code }));
    convertDialog.value = false;
    drawer.value = false;
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('操作失败'));
  } finally {
    converting.value = false;
  }
}

const arbitrationDialog = ref(false);
const arbitrationLoading = ref(false);
const arbitrationStatus = ref('pending');
const arbitrations = ref([]);

const ARBITRATION_STATUS_LABEL = {
  pending: '待仲裁',
  closed_duplicate: '已判定重复',
  independent: '已判定独立',
};
const arbitrationStatusLabel = (status) => t(ARBITRATION_STATUS_LABEL[status] || status || '-');

async function loadArbitrations() {
  arbitrationLoading.value = true;
  try {
    const data = await get(
      `/project/lead-duplicate-arbitrations?status=${encodeURIComponent(arbitrationStatus.value)}&page_size=100`
    );
    arbitrations.value = data.items || [];
  } catch (error) {
    ElMessage.error(error.message || t('加载失败'));
  } finally {
    arbitrationLoading.value = false;
  }
}

function openArbitrations() {
  arbitrationDialog.value = true;
  loadArbitrations();
}

async function reviewArbitration(row, decision) {
  const action = decision === 'duplicate' ? t('判定为重复机会并关闭线索') : t('判定为独立机会');
  try {
    await ElMessageBox.confirm(t('确认{action}？', { action }), t('重复机会仲裁'), { type: 'warning' });
  } catch {
    return;
  }
  try {
    await post(`/project/lead-duplicate-arbitrations/${row.id}/${decision === 'duplicate' ? 'close' : 'allow'}`, {});
    ElMessage.success(t('仲裁完成'));
    await loadArbitrations();
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('操作失败'));
  }
}

onMounted(async () => {
  const requests = [get('/project/leads/owners'), get('/project/customer-levels/options')];
  if (auth.isAdmin) requests.push(get('/master/options'));
  const [ownerData, levelData, master] = await Promise.all(requests);
  owners.value = ownerData.items || [];
  levels.value = levelData.items || [];
  stores.value = (master && master.stores) || [];
});
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div class="page-title">{{ $t('线索管理') }}</div>
      <div class="page-actions">
        <el-button v-if="auth.isAdmin || auth.role === 'store_manager'" @click="openArbitrations">
          {{ $t('重复机会仲裁') }}
        </el-button>
        <el-button v-if="auth.isAdmin || auth.role === 'store_manager'" @click="openQuizStats">
          {{ $t('问卷统计') }}
        </el-button>
        <el-button type="primary" @click="openCreate">+ {{ $t('新增线索') }}</el-button>
      </div>
    </div>

    <div class="filters">
      <el-input
        v-model="filters.keyword"
        :placeholder="$t('线索号 / 联系人 / 电话 / 意向')"
        clearable style="width:250px" @keyup.enter="load"
      />
      <el-select v-model="filters.status" clearable style="width:140px" :placeholder="$t('状态')" @change="load">
        <el-option v-for="item in STATUS_OPTIONS" :key="item.value" :value="item.value" :label="$t(item.label)" />
      </el-select>
      <el-select v-model="filters.claim_stage" clearable style="width:150px" :placeholder="$t('认领状态')" @change="load">
        <el-option v-for="item in CLAIM_STAGE_OPTIONS" :key="item.value" :value="item.value" :label="$t(item.label)" />
      </el-select>
      <el-select v-model="filters.source" clearable style="width:130px" :placeholder="$t('来源')" @change="load">
        <el-option v-for="item in SOURCE_OPTIONS" :key="item.value" :value="item.value" :label="$t(item.label)" />
      </el-select>
      <el-select v-model="filters.customer_level_id" clearable style="width:150px"
        :placeholder="$t('客户等级')" @change="load">
        <el-option v-for="level in levels" :key="level.id" :value="level.id" :label="levelOptionLabel(level)" />
      </el-select>
      <el-input-number
        v-model="filters.quiz_min" :min="0" :max="100" :controls="false"
        :placeholder="$t('问卷总分下限')" style="width:130px" @change="load"
      />
      <el-input-number
        v-model="filters.quiz_max" :min="0" :max="100" :controls="false"
        :placeholder="$t('问卷总分上限')" style="width:130px" @change="load"
      />
      <el-select v-model="filters.owner_user_id" clearable filterable style="width:170px"
        :placeholder="$t('负责人')" @change="load">
        <el-option v-for="owner in owners" :key="owner.id" :value="owner.id" :label="owner.name" />
      </el-select>
      <el-checkbox v-model="filters.unassigned" @change="load">{{ $t('仅看待认领') }}</el-checkbox>
      <el-button @click="load">{{ $t('查询') }}</el-button>
    </div>

    <ScrollTable ref="tableRef" :loader="fetchPage" height="calc(100vh - 300px)">
      <el-table-column prop="lead_no" :label="$t('线索号')" width="150" sortable="custom" />
      <el-table-column prop="contact_name" :label="$t('联系人')" width="120" sortable="custom">
        <template #default="{ row }">
          <el-button link type="primary" @click="openDetail(row)">{{ row.contact_name }}</el-button>
        </template>
      </el-table-column>
      <el-table-column prop="phone" :label="$t('电话')" width="150" sortable="custom" />
      <el-table-column prop="telegram" :label="$t('Telegram')" width="140" sortable="custom" />
      <el-table-column prop="whatsapp" :label="$t('WhatsApp')" width="140" sortable="custom" />
      <el-table-column prop="wechat" :label="$t('WeChat')" width="140" sortable="custom" />
      <el-table-column prop="intent" :label="$t('意向描述')" min-width="220" show-overflow-tooltip />
      <el-table-column prop="quiz_total" :label="$t('问卷总分')" width="100" align="right" sortable="custom">
        <template #default="{ row }">{{ row.quiz_total ?? '-' }}</template>
      </el-table-column>
      <el-table-column prop="customer_level_name" :label="$t('客户等级')" width="130" sortable="custom">
        <template #default="{ row }">
          <el-tag v-if="row.customer_level_id" size="small" type="success">{{ leadLevelName(row) }}</el-tag>
          <span v-else>-</span>
        </template>
      </el-table-column>
      <el-table-column prop="status" :label="$t('状态')" width="110" sortable="custom">
        <template #default="{ row }">
          <el-tag size="small" :type="statusType(row.status)">{{ statusLabel(row.status) }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column :label="$t('认领状态')" width="160">
        <template #default="{ row }">
          <el-tag size="small" :type="claimStageType(row)">{{ claimStageLabel(row) }}</el-tag>
          <el-tooltip v-if="row.pending_claim_request_id" :content="t('申请人：{name}', { name: row.pending_claim_by_name || '-' })">
            <el-tag size="small" type="warning" style="margin-left:4px">{{ $t('待店长审批') }}</el-tag>
          </el-tooltip>
        </template>
      </el-table-column>
      <el-table-column :label="$t('来源')" width="110">
        <template #default="{ row }">{{ sourceLabel(row.source) }}</template>
      </el-table-column>
      <el-table-column :label="$t('负责人')" width="150" sortable="custom" prop="owner_user_name">
        <template #default="{ row }">
          <el-tag v-if="!row.owner_user_id" size="small" type="danger">{{ $t('待认领') }}</el-tag>
          <span v-else>{{ row.owner_user_name || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column prop="claimed_by_name" :label="$t('认领人')" width="110">
        <template #default="{ row }">{{ row.claimed_by_name || '-' }}</template>
      </el-table-column>
      <el-table-column prop="store_name" :label="$t('门店')" min-width="120" />
      <el-table-column prop="customer_code" :label="$t('关联客户')" width="120">
        <template #default="{ row }">{{ row.customer_code || '-' }}</template>
      </el-table-column>
      <el-table-column prop="created_by_name" :label="$t('创建人')" width="110" />
      <el-table-column prop="created_at" :label="$t('创建时间')" min-width="160" sortable="custom" />
      <el-table-column :label="$t('操作')" width="300" class-name="col-actions" fixed="right">
        <template #default="{ row }">
          <el-button size="small" text type="primary" @click="openDetail(row)">{{ $t('详情') }}</el-button>
          <el-button
            v-if="!row.owner_user_id && !row.pending_claim_request_id
              && !['qualified', 'lost_lead', 'disqualified'].includes(row.status)
              && ((auth.role === 'store_manager' && claimStageOf(row) === 'manager')
                || (auth.role === 'store_clerk' && claimStageOf(row) === 'clerk'))"
            size="small" text type="warning" @click="claim(row)"
          >{{ $t('认领') }}</el-button>
          <el-button
            v-if="canWriteRow(row)"
            size="small" text type="primary" @click="openEdit(row)"
          >{{ !row.owner_user_id ? $t('分配') : $t('编辑') }}</el-button>
          <el-button
            v-if="row.status === 'qualified' && canWriteRow(row) && !row.customer_id && !row.prospect_id"
            size="small" text type="success" @click="qualifyLead(row)"
          >{{ $t('转为商机') }}</el-button>
          <el-button
            v-if="canWriteRow(row)"
            size="small" text type="danger" @click="removeLead(row)"
          >{{ $t('删除') }}</el-button>
        </template>
      </el-table-column>
    </ScrollTable>

    <el-dialog v-model="dialog" :title="$t(editingId ? '编辑线索' : '新增线索')" width="680px">
      <el-form label-position="top">
        <el-form-item v-if="auth.isAdmin" :label="$t('门店')" required>
          <el-select v-model="form.store_id" style="width:100%" @change="onStoreChange">
            <el-option v-for="store in stores" :key="store.id" :value="store.id" :label="store.name" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('客户名称')" required>
          <el-autocomplete
            v-model="form.contact_name"
            :fetch-suggestions="searchCustomers"
            :debounce="300"
            :trigger-on-focus="false"
            value-key="value"
            style="width:100%"
            :placeholder="$t('输入客户名称，实时匹配客户档案')"
            @select="onCustomerSelect"
            @input="onCustomerInput"
          >
            <template #default="{ item }">
              <div class="customer-option">
                <span>{{ item.value }}</span>
                <span class="customer-option-meta">
                  {{ item.code }}<template v-if="item.phone"> · {{ item.phone }}</template>
                </span>
              </div>
            </template>
          </el-autocomplete>
          <div v-if="matchedCustomer" class="customer-tip customer-tip-matched">
            {{ $t('已匹配客户') }}：{{ matchedCustomer.code }} {{ matchedCustomer.value }}
            <template v-if="matchedCustomer.phone"> · {{ matchedCustomer.phone }}</template>
            <template v-if="matchedCustomer.email"> · {{ matchedCustomer.email }}</template>
            <template v-if="matchedCustomer.address"> · {{ matchedCustomer.address }}</template>
          </div>
          <div v-else-if="customerNoMatch" class="customer-tip">
            <el-checkbox v-if="!auth.isAdmin" v-model="form.create_customer">{{ $t('同时创建客户档案') }}</el-checkbox>
            <span class="muted">{{ $t('未匹配到已有客户，将按新客户建档') }}</span>
          </div>
        </el-form-item>
        <el-form-item :label="$t('电话')">
          <PhoneInput v-model="form.phone" :placeholder="$t('请输入手机号')" />
        </el-form-item>
        <el-form-item :label="$t('Telegram')">
          <el-input v-model="form.telegram" maxlength="120" />
        </el-form-item>
        <el-form-item :label="$t('WhatsApp')">
          <el-input v-model="form.whatsapp" maxlength="120" />
        </el-form-item>
        <el-form-item :label="$t('WeChat')">
          <el-input v-model="form.wechat" maxlength="120" />
        </el-form-item>
        <el-form-item :label="$t('意向描述')">
          <el-input v-model="form.intent" type="textarea" :rows="3" maxlength="1000" show-word-limit />
        </el-form-item>
        <el-form-item :label="$t('客户意愿问卷')">
          <div class="quiz-list">
            <div v-for="(item, index) in QUIZ_ITEMS" :key="item.key" class="quiz-item">
              <div class="quiz-question">{{ index + 1 }}. {{ $t(item.label) }}</div>
              <el-radio-group
                v-model="form[item.key]"
                style="display:flex; flex-direction:column; align-items:flex-start; gap:2px"
              >
                <el-radio v-for="option in item.options" :key="option.value" :value="option.value">
                  {{ $t(option.label) }}
                </el-radio>
              </el-radio-group>
            </div>
            <div class="quiz-total">
              {{ $t('问卷总分') }}：<strong>{{ quizAnsweredCount ? quizTotal : '-' }}</strong> / 100
              <template v-if="quizLevel">
                · {{ $t('自动等级') }}：
                <el-tag size="small" type="success">{{ levelOptionLabel(quizLevel) }}</el-tag>
              </template>
              <span v-else class="muted">（{{ $t('完成 5 题后自动输出 A/B/C/D 等级') }}）</span>
            </div>
          </div>
        </el-form-item>
        <el-form-item :label="$t('来源')">
          <el-select v-model="form.source" style="width:100%">
            <el-option v-for="item in SOURCE_OPTIONS" :key="item.value" :value="item.value" :label="$t(item.label)" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('状态')">
          <el-select v-model="form.status" style="width:100%" :placeholder="$t('请选择状态')">
            <el-option
              v-for="item in STATUS_OPTIONS"
              :key="item.value"
              :value="item.value"
              :label="$t(item.label)"
            />
          </el-select>
        </el-form-item>
        <el-form-item v-if="editingId && auth.role !== 'store_clerk'" :label="$t('负责人')">
          <el-select
            v-model="form.owner_user_id"
            filterable clearable style="width:100%"
            :placeholder="$t('请选择负责人')"
          >
            <el-option
              v-for="owner in owners"
              :key="owner.id"
              :value="owner.id"
              :label="owner.store_name ? `${owner.name}（${owner.store_name}）` : owner.name"
            />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('备注')">
          <el-input v-model="form.remark" type="textarea" :rows="2" maxlength="500" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="saving" @click="save">
          {{ $t('保存') }}
        </el-button>
      </template>
    </el-dialog>

    <!-- 线索详情 + 跟进记录 -->
    <el-drawer v-model="drawer" :title="$t('线索详情')" size="640px">
      <div v-loading="detailLoading">
        <template v-if="detail">
          <el-descriptions :column="1" border size="small">
            <el-descriptions-item :label="$t('线索号')">{{ detail.lead.lead_no }}</el-descriptions-item>
            <el-descriptions-item :label="$t('联系人')">{{ detail.lead.contact_name }}</el-descriptions-item>
            <el-descriptions-item :label="$t('电话')">{{ detail.lead.phone || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('Telegram')">{{ detail.lead.telegram || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('WhatsApp')">{{ detail.lead.whatsapp || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('WeChat')">{{ detail.lead.wechat || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('意向描述')">{{ detail.lead.intent || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('问卷总分')">
              {{ detail.lead.quiz_total ?? '-' }}
            </el-descriptions-item>
            <el-descriptions-item :label="$t('客户等级')">
              <el-tag v-if="detail.lead.customer_level_id" size="small" type="success">
                {{ leadLevelName(detail.lead) }}
              </el-tag>
              <span v-else>-</span>
            </el-descriptions-item>
            <el-descriptions-item :label="$t('问卷分项得分')">
              <template v-if="detail.lead.quiz_total !== null && detail.lead.quiz_total !== undefined">
                <span v-for="(item, index) in QUIZ_ITEMS" :key="item.key">
                  {{ index > 0 ? ' · ' : '' }}{{ $t(item.label) }} {{ detail.lead[item.key] ?? 0 }}
                </span>
              </template>
              <span v-else>-</span>
            </el-descriptions-item>
            <el-descriptions-item :label="$t('状态')">
              <el-tag size="small" :type="statusType(detail.lead.status)">{{ statusLabel(detail.lead.status) }}</el-tag>
            </el-descriptions-item>
            <el-descriptions-item :label="$t('认领状态')">
              <el-tag size="small" :type="claimStageType(detail.lead)">{{ claimStageLabel(detail.lead) }}</el-tag>
            </el-descriptions-item>
            <el-descriptions-item :label="$t('来源')">{{ sourceLabel(detail.lead.source) }}</el-descriptions-item>
            <el-descriptions-item :label="$t('负责人')">{{ detail.lead.owner_user_name || $t('待认领') }}</el-descriptions-item>
            <el-descriptions-item :label="$t('认领人')">{{ detail.lead.claimed_by_name || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('认领时间')">{{ detail.lead.claimed_at || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('门店')">{{ detail.lead.store_name || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('关联客户')">
              {{ detail.customer ? `${detail.customer.code} ${detail.customer.name}` : '-' }}
            </el-descriptions-item>
            <el-descriptions-item :label="$t('创建人')">{{ detail.lead.created_by_name || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('备注')">{{ detail.lead.remark || '-' }}</el-descriptions-item>
          </el-descriptions>

          <div class="detail-title">{{ $t('添加跟进') }}</div>
          <el-form label-position="top" v-if="canWriteRow(detail.lead)">
            <el-form-item :label="$t('跟进内容')">
              <el-input v-model="followup.content" type="textarea" :rows="2" maxlength="1000" show-word-limit />
            </el-form-item>
            <div class="followup-row">
              <el-select v-model="followup.status" clearable :placeholder="$t('更新状态')" style="width:150px">
                <el-option v-for="item in FOLLOWUP_STATUS_OPTIONS" :key="item.value"
                  :value="item.value" :label="$t(item.label)" />
              </el-select>
              <el-date-picker v-model="followup.next_follow_at" type="date" value-format="YYYY-MM-DD"
                :placeholder="$t('下一次跟进')" style="width:170px" />
              <el-button type="primary" :loading="followupSaving" @click="addFollowup">{{ $t('提交') }}</el-button>
            </div>
          </el-form>
          <div v-else class="muted">{{ $t('仅负责人可添加跟进') }}</div>

          <div class="detail-title">
            {{ $t('跟进记录') }}<span class="muted">（{{ detail.followups.length }}）</span>
          </div>
          <el-table :data="detail.followups" size="small" border max-height="36vh">
            <el-table-column prop="created_at" :label="$t('时间')" width="160" />
            <el-table-column prop="content" :label="$t('跟进内容')" min-width="220" show-overflow-tooltip />
            <el-table-column :label="$t('状态')" width="100">
              <template #default="{ row }">{{ row.status ? statusLabel(row.status) : '-' }}</template>
            </el-table-column>
            <el-table-column prop="next_follow_at" :label="$t('下一次跟进')" width="130">
              <template #default="{ row }">{{ row.next_follow_at || '-' }}</template>
            </el-table-column>
            <el-table-column prop="created_by_name" :label="$t('跟进人')" width="110" />
          </el-table>
          <div v-if="!detail.followups.length" class="muted" style="margin-top:10px">{{ $t('暂无跟进记录') }}</div>

          <div v-if="detail.lead.status === 'qualified' && !detail.lead.customer_id
            && !detail.prospect && canWriteRow(detail.lead)" class="drawer-footer">
            <el-button type="success" @click="qualifyLead(detail.lead)">{{ $t('转为商机') }}</el-button>
          </div>
        </template>
      </div>
    </el-drawer>

    <!-- 线索转客户 -->
    <el-dialog v-model="convertDialog" :title="$t('转为客户')" width="520px">
      <div v-if="convertTarget && convertTarget.customer_id" class="customer-tip customer-tip-matched">
        {{ $t('该线索已关联客户 {code}，转化后沿用该客户档案', { code: convertTarget.customer_code }) }}
      </div>
      <el-form v-else label-position="top">
        <el-form-item :label="$t('客户姓名')" required>
          <el-input v-model="convertForm.name" maxlength="120" />
        </el-form-item>
        <el-form-item :label="$t('邮箱')">
          <el-input v-model="convertForm.email" />
        </el-form-item>
        <el-form-item :label="$t('Telegram')">
          <el-input v-model="convertForm.telegram" maxlength="120" />
        </el-form-item>
        <el-form-item :label="$t('WhatsApp')">
          <el-input v-model="convertForm.whatsapp" maxlength="120" />
        </el-form-item>
        <el-form-item :label="$t('WeChat')">
          <el-input v-model="convertForm.wechat" maxlength="120" />
        </el-form-item>
        <el-form-item :label="$t('地址')">
          <el-input v-model="convertForm.address" />
        </el-form-item>
        <el-form-item :label="$t('客户分级')">
          <el-select v-model="convertForm.customer_level_id" clearable style="width:100%"
            :placeholder="$t('请选择客户分级')">
            <el-option v-for="level in levels" :key="level.id" :value="level.id" :label="levelOptionLabel(level)" />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="convertDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="converting" @click="submitConvert">{{ $t('确认转化') }}</el-button>
      </template>
    </el-dialog>

    <!-- 重复机会仲裁：同一客户已有在途商机时，由店长判定是否同一业务机会 -->
    <el-dialog v-model="arbitrationDialog" :title="$t('重复机会仲裁')" width="920px">
      <div class="filters" style="margin-bottom:12px">
        <el-select v-model="arbitrationStatus" style="width:160px" @change="loadArbitrations">
          <el-option value="pending" :label="$t('待仲裁')" />
          <el-option value="closed_duplicate" :label="$t('已判定重复')" />
          <el-option value="independent" :label="$t('已判定独立')" />
          <el-option value="all" :label="$t('全部')" />
        </el-select>
      </div>
      <el-table v-loading="arbitrationLoading" :data="arbitrations" size="small" border>
        <el-table-column prop="lead_no" :label="$t('线索号')" width="140" />
        <el-table-column prop="customer_name" :label="$t('客户')" min-width="120" />
        <el-table-column prop="prospect_no" :label="$t('在途商机')" width="130" />
        <el-table-column prop="original_owner_user_name" :label="$t('原商机归属')" width="120" />
        <el-table-column prop="new_owner_user_name" :label="$t('新线索归属')" width="120" />
        <el-table-column prop="status" :label="$t('状态')" width="110">
          <template #default="{ row }">{{ arbitrationStatusLabel(row.status) }}</template>
        </el-table-column>
        <el-table-column :label="$t('操作')" width="190" fixed="right">
          <template #default="{ row }">
            <template v-if="row.status === 'pending'">
              <el-button size="small" text type="danger" @click="reviewArbitration(row, 'duplicate')">
                {{ $t('判定重复') }}
              </el-button>
              <el-button size="small" text type="success" @click="reviewArbitration(row, 'independent')">
                {{ $t('判定独立') }}
              </el-button>
            </template>
            <span v-else class="muted">{{ row.reviewed_by_name || '-' }}</span>
          </template>
        </el-table-column>
      </el-table>
    </el-dialog>

    <!-- 线索问卷统计 -->
    <el-dialog v-model="quizStatsDialog" :title="$t('线索问卷统计')" width="820px">
      <div class="filters" style="margin-bottom:12px">
        <el-select v-model="quizStatsFilters.customer_level_id" clearable style="width:160px"
          :placeholder="$t('客户等级')" @change="loadQuizStats">
          <el-option v-for="level in levels" :key="level.id" :value="level.id" :label="levelOptionLabel(level)" />
        </el-select>
        <el-select v-model="quizStatsFilters.quiz_dimension" clearable style="width:170px"
          :placeholder="$t('统计维度')" @change="loadQuizStats">
          <el-option v-for="item in QUIZ_ITEMS" :key="item.key" :value="item.key" :label="$t(item.label)" />
        </el-select>
        <el-input-number
          v-model="quizStatsFilters.quiz_dim_min" :min="0" :max="20" :controls="false"
          :placeholder="$t('维度最低分')" style="width:140px" @change="loadQuizStats"
        />
      </div>
      <div v-loading="quizStatsLoading">
        <template v-if="quizStats">
          <p class="muted">
            {{ $t('已评估线索') }}：{{ quizStats.total }}
            · {{ $t('平均总分') }}：{{ quizStats.avg_total ?? '-' }}
          </p>
          <div class="detail-title">{{ $t('等级分布') }}</div>
          <el-table :data="quizStats.levels" size="small" border>
            <el-table-column :label="$t('客户等级')" min-width="180">
              <template #default="{ row }">{{ statsLevelName(row) }}</template>
            </el-table-column>
            <el-table-column prop="total" :label="$t('线索数量')" width="120" align="right" />
            <el-table-column :label="$t('占比')" width="120" align="right">
              <template #default="{ row }">
                {{ quizStats.total ? `${Math.round((row.total / quizStats.total) * 100)}%` : '-' }}
              </template>
            </el-table-column>
          </el-table>
          <div class="detail-title">{{ $t('维度得分') }}</div>
          <el-table :data="quizStats.dimensions" size="small" border>
            <el-table-column :label="$t('维度')" min-width="180">
              <template #default="{ row }">{{ quizDimensionLabel(row.key) }}</template>
            </el-table-column>
            <el-table-column prop="avg" :label="$t('平均得分')" width="120" align="right" />
            <el-table-column prop="min" :label="$t('最低分')" width="110" align="right" />
            <el-table-column prop="max" :label="$t('最高分')" width="110" align="right" />
          </el-table>
        </template>
      </div>
      <template #footer>
        <el-button @click="quizStatsDialog = false">{{ $t('关闭') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.page-actions { display: flex; gap: 8px; }
.detail-title { margin: 16px 0 8px; font-weight: 600; }
.quiz-list { display: flex; flex-direction: column; gap: 10px; width: 100%; }
.quiz-item { border: 1px solid var(--el-border-color-lighter); border-radius: 6px; padding: 8px 12px; }
.quiz-question { font-size: 13px; font-weight: 600; margin-bottom: 4px; }
.quiz-item :deep(.el-radio) { margin-right: 0; }
.quiz-total { font-size: 13px; }
.quiz-total .muted { font-size: 12px; }
.followup-row { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; }
.drawer-footer { margin-top: 16px; display: flex; justify-content: flex-end; }
.customer-option { display: flex; justify-content: space-between; gap: 12px; min-width: 0; }
.customer-option-meta { color: #909399; font-size: 12px; white-space: nowrap; }
.customer-tip { margin-top: 6px; font-size: 12px; line-height: 1.6; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.customer-tip-matched { color: #67c23a; }

/* 手机端自适应：页头按钮两列、筛选区两列、表格与跟进区按视口收缩 */
@media (max-width: 768px) {
  .page-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
    width: 100%;
  }
  .page-actions .el-button {
    width: 100%;
    margin: 0 !important;
    min-height: 46px;
    height: auto;
    padding: 8px 10px;
    font-size: 14px;
    white-space: normal;
  }
  .page-actions .el-button:last-child { grid-column: 1 / -1; }
  .filters {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
  }
  .filters > .el-input { grid-column: 1 / -1; }
  .filters > .el-select,
  .filters > .el-input-number { width: 100% !important; }
  .filters > .el-checkbox { grid-column: 1 / -1; margin-right: 0; }
  .filters > .el-button {
    grid-column: 1 / -1;
    width: 100%;
    margin-left: 0;
    min-height: 44px;
  }
  .leads-table { height: calc(100vh - 420px) !important; min-height: 320px; }
  .followup-row > .el-select,
  .followup-row > .el-date-editor { width: 100% !important; }
  .followup-row > .el-button { width: 100%; }
  .customer-option-meta { max-width: 55%; overflow: hidden; text-overflow: ellipsis; }
  .quiz-total { line-height: 1.8; }
  .drawer-footer .el-button { width: 100%; min-height: 44px; }
}
</style>
