<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { get, post, put, del } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { t } from '@/i18n';
import ScrollTable from '@/components/ScrollTable.vue';
import CommissionRulePoliciesPanel from './CommissionRulePoliciesPanel.vue';

const auth = useAuthStore();
const now = new Date();
const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
const tableRef = ref(null);
const stores = ref([]);
const summary = ref([]);
const filters = reactive({
  rule_month: currentMonth,
  store_id: auth.isAdmin ? null : auth.user?.store_id || null,
  status: '',
  keyword: '',
});
const canAdjust = computed(() => auth.isAdmin || auth.role === 'store_manager');
const sortedSummary = computed(() => [...summary.value].sort((a, b) => Number(b.amount) - Number(a.amount)));
const fmt = (value) => Number(value || 0).toFixed(2);
const fmtCredit = (value) => Number(value || 0).toFixed(3);
const modeLabel = (mode) => t(mode === 'fixed' ? '固定线索奖励' : '固定比例拆分');

function fetchPage({ page, page_size, sort_by, sort_order }) {
  const params = new URLSearchParams({ page, page_size });
  if (filters.rule_month) params.set('rule_month', filters.rule_month);
  if (filters.store_id) params.set('store_id', filters.store_id);
  if (filters.status) params.set('status', filters.status);
  if (filters.keyword) params.set('keyword', filters.keyword);
  if (sort_by && sort_order) {
    params.set('sort_by', sort_by);
    params.set('sort_order', sort_order);
  }
  return get(`/project/commissions?${params.toString()}`).then((data) => {
    summary.value = data.summary || [];
    return data;
  });
}

function load() {
  tableRef.value?.reload();
}

// ---- 月度锁账：锁账后跨月退款冻结原月记录，在退款发生月生成负向提成调整 ----
const monthLocks = ref([]);
const lockSaving = ref(false);
const currentLock = computed(() => monthLocks.value.find(
  (item) => Number(item.store_id) === Number(filters.store_id) && item.rule_month === filters.rule_month
) || null);

async function loadLocks() {
  if (!filters.rule_month) { monthLocks.value = []; return; }
  try {
    const data = await get(`/project/commission-month-locks?rule_month=${encodeURIComponent(filters.rule_month)}`);
    monthLocks.value = data.items || [];
  } catch {
    monthLocks.value = [];
  }
}

async function lockCurrentMonth() {
  if (!filters.store_id) return ElMessage.warning(t('请先选择需要锁账的门店'));
  try {
    await ElMessageBox.confirm(
      t('确认锁定 {month} 该门店的提成账单？锁定后该月提成记录冻结；之后发生的退款将在退款当月生成负向调整，不再回改本月记录。', { month: filters.rule_month }),
      t('确认月度账单并锁账'),
      { confirmButtonText: t('确认锁账'), cancelButtonText: t('取消'), type: 'warning' }
    );
  } catch { return; }
  lockSaving.value = true;
  try {
    await post('/project/commission-month-locks', { store_id: filters.store_id, rule_month: filters.rule_month });
    ElMessage.success(t('已锁账'));
    await loadLocks();
  } catch (error) {
    ElMessage.error(error.message || t('操作失败'));
  } finally {
    lockSaving.value = false;
  }
}

async function unlockCurrentMonth() {
  if (!currentLock.value) return;
  try {
    await ElMessageBox.confirm(
      t('解锁后该月提成记录可再次被退款实时冲正，确认解锁？'),
      t('解锁月度账单'),
      { confirmButtonText: t('确认解锁'), cancelButtonText: t('取消'), type: 'warning' }
    );
  } catch { return; }
  try {
    await del(`/project/commission-month-locks/${currentLock.value.id}`);
    ElMessage.success(t('已解锁'));
    await loadLocks();
    load();
  } catch (error) {
    ElMessage.error(error.message || t('操作失败'));
  }
}

const ruleDialog = ref(false);
const ruleLoading = ref(false);
const ruleSaving = ref(false);
const rule = ref(null);
const ruleForm = reactive({
  store_id: null,
  rule_month: currentMonth,
  mode: 'split',
  commission_rate: 2.5,
  provider_share_pct: 16,
  fixed_reward: 0,
  team_commission_rate: 1,
  owner_commission_rate: 2.1,
  lead_commission_rate: 0.4,
  manager_receipt_rate: 2.5,
  can_edit: false,
});

// 拆分预览：个人提成总额按提供人占比拆分，跟进人拿剩余；同一人时全额领取
const rulePreview = computed(() => {
  const total = Number(ruleForm.commission_rate) || 0;
  const pct = Math.min(100, Math.max(0, Number(ruleForm.provider_share_pct) || 0));
  const provider = Math.round(total * pct) / 100;
  const owner = Math.round((total - provider) * 100) / 100;
  return { provider, owner, team: Number(ruleForm.team_commission_rate) || 0 };
});

async function loadRule() {
  if (!ruleForm.store_id || !ruleForm.rule_month) return;
  ruleLoading.value = true;
  try {
    const params = new URLSearchParams({
      store_id: ruleForm.store_id,
      rule_month: ruleForm.rule_month,
    });
    const data = await get(`/project/commission-rules?${params.toString()}`);
    rule.value = data;
    Object.assign(ruleForm, {
      mode: data.mode || 'split',
      commission_rate: Number(data.commission_rate ?? 2.5),
      provider_share_pct: Number(data.provider_share_pct ?? 16),
      fixed_reward: Number(data.fixed_reward ?? 0),
      team_commission_rate: Number(data.team_commission_rate ?? 1),
      owner_commission_rate: Number(data.owner_commission_rate ?? 2.1),
      lead_commission_rate: Number(data.lead_commission_rate ?? 0.4),
      manager_receipt_rate: Number(data.manager_receipt_rate ?? 2.5),
      can_edit: Boolean(data.can_edit),
    });
  } catch (error) {
    ElMessage.error(error.message || t('加载失败'));
  } finally {
    ruleLoading.value = false;
  }
}

function openRule() {
  ruleForm.store_id = filters.store_id || auth.user?.store_id || stores.value[0]?.id || null;
  ruleForm.rule_month = filters.rule_month || currentMonth;
  ruleDialog.value = true;
  loadRule();
}

async function saveRule() {
  if (!ruleForm.store_id) return ElMessage.warning(t('请选择规则门店'));
  if (!ruleForm.rule_month) return ElMessage.warning(t('请选择规则月份'));
  ruleSaving.value = true;
  try {
    await put('/project/commission-rules', {
      store_id: ruleForm.store_id,
      rule_month: ruleForm.rule_month,
      mode: ruleForm.mode,
      commission_rate: ruleForm.commission_rate,
      provider_share_pct: ruleForm.provider_share_pct,
      fixed_reward: ruleForm.fixed_reward,
      team_commission_rate: ruleForm.team_commission_rate,
      owner_commission_rate: ruleForm.owner_commission_rate,
      lead_commission_rate: ruleForm.lead_commission_rate,
      manager_receipt_rate: ruleForm.manager_receipt_rate,
    });
    ElMessage.success(t('已保存'));
    ruleDialog.value = false;
  } catch (error) {
    ElMessage.error(error.message || t('保存失败'));
  } finally {
    ruleSaving.value = false;
  }
}

const adjustDialog = ref(false);
const adjustSaving = ref(false);
const adjustTarget = ref(null);
const adjustForm = reactive({
  provider_amount: 0,
  owner_amount: 0,
  provider_credit: 0,
  owner_credit: 0,
  reason: '',
});

function openAdjust(row) {
  adjustTarget.value = row;
  Object.assign(adjustForm, {
    provider_amount: Number(row.provider_amount || 0),
    owner_amount: Number(row.owner_amount || 0),
    provider_credit: Number(row.provider_credit || 0),
    owner_credit: Number(row.owner_credit || 0),
    reason: '',
  });
  adjustDialog.value = true;
}

async function saveAdjustment() {
  if (!String(adjustForm.reason || '').trim()) return ElMessage.warning(t('请填写仲裁原因'));
  adjustSaving.value = true;
  try {
    await post(`/project/commissions/${adjustTarget.value.id}/adjust`, { ...adjustForm });
    ElMessage.success(t('仲裁已保存'));
    adjustDialog.value = false;
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('保存失败'));
  } finally {
    adjustSaving.value = false;
  }
}

const historyDialog = ref(false);
const historyTableRef = ref(null);
const historyTarget = ref(null);

function snapshot(value) {
  if (!value) return {};
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return {}; }
}

function fetchHistory({ page, page_size, sort_by, sort_order }) {
  const params = new URLSearchParams({ page, page_size });
  if (sort_by && sort_order) { params.set('sort_by', sort_by); params.set('sort_order', sort_order); }
  return get(`/project/commissions/${historyTarget.value?.id}/adjustments?${params.toString()}`).then((data) => ({
    ...data,
    items: (data.items || []).map((item) => ({
      ...item,
      before: snapshot(item.before_json),
      after: snapshot(item.after_json),
    })),
  }));
}

function openHistory(row) {
  const mounted = Boolean(historyTableRef.value);
  historyTarget.value = row;
  historyDialog.value = true;
  // 首次打开由 ScrollTable 挂载时自动加载；已挂载则重新查询
  if (mounted) historyTableRef.value.reload();
}

onMounted(async () => {
  try {
    const master = await get('/master/options');
    stores.value = master.stores || [];
  } catch (error) {
    ElMessage.error(error.message || t('加载失败'));
  }
  await loadLocks();
});

// ---- 商机维度提成结算 v2 ----
const activeTab = ref('orders');
const settlementTableRef = ref(null);
const managerTableRef = ref(null);
const runLoading = ref(false);
const settleFilters = reactive({
  rule_month: currentMonth,
  store_id: auth.isAdmin ? null : auth.user?.store_id || null,
});
const canRun = computed(() => auth.isAdmin || auth.role === 'store_manager');
const storeName = (id) => stores.value.find((s) => Number(s.id) === Number(id))?.name || (id || '-');

function settleQuery(params) {
  if (settleFilters.rule_month) params.set('rule_month', settleFilters.rule_month);
  if (settleFilters.store_id) params.set('store_id', settleFilters.store_id);
}
function fetchSettlements({ page, page_size, sort_by, sort_order }) {
  const params = new URLSearchParams({ page, page_size });
  settleQuery(params);
  if (sort_by && sort_order) { params.set('sort_by', sort_by); params.set('sort_order', sort_order); }
  return get(`/project/commission-settlements?${params.toString()}`);
}
function fetchManagerCommissions({ page, page_size }) {
  const params = new URLSearchParams({ page, page_size });
  settleQuery(params);
  return get(`/project/manager-commissions?${params.toString()}`);
}
function reloadSettlement() {
  settlementTableRef.value?.reload();
  managerTableRef.value?.reload();
}
async function runMonthSettlement() {
  if (!settleFilters.rule_month) return ElMessage.warning(t('请选择提成月份'));
  try {
    await ElMessageBox.confirm(
      t('将按所选月份与门店重新生成「商机提成结算」和「店长到账提成」快照；历史版本保留，确认执行？'),
      t('月度提成结算'), { confirmButtonText: t('执行结算'), cancelButtonText: t('取消'), type: 'warning' }
    );
  } catch { return; }
  runLoading.value = true;
  try {
    const result = await post('/project/commission-settlements/run-month', {
      rule_month: settleFilters.rule_month,
      store_id: settleFilters.store_id || undefined,
    });
    const totals = result.totals || {};
    ElMessage.success(t('结算完成：商机 {p} 笔，商机提成 owner {o} / lead {l}，店长提成 {m}', {
      p: totals.prospects || 0, o: fmt(totals.owner_amount), l: fmt(totals.lead_amount), m: fmt(totals.manager_amount),
    }));
    reloadSettlement();
  } catch (error) {
    ElMessage.error(error.message || t('结算失败'));
  } finally {
    runLoading.value = false;
  }
}

const detailDialog = ref(false);
const detailLoading = ref(false);
const detail = ref(null);
function parseJson(value, fallback) {
  if (!value) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}
async function openDetail(row) {
  detailDialog.value = true;
  detailLoading.value = true;
  detail.value = null;
  try {
    const data = await get(`/project/commission-settlements/${row.id}`);
    detail.value = {
      ...data,
      order_snapshot: parseJson(data.order_snapshot_json, []),
      rule_snapshot: parseJson(data.rule_snapshot_json, {}),
      calc_log: parseJson(data.calc_log_json, { steps: [] }),
    };
  } catch (error) {
    ElMessage.error(error.message || t('加载失败'));
  } finally {
    detailLoading.value = false;
  }
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div class="page-title">{{ $t('提成与成交量') }}</div>
      <el-button type="primary" @click="openRule">{{ $t('月度规则') }}</el-button>
    </div>

    <el-tabs v-model="activeTab" class="commission-tabs">
      <el-tab-pane :label="$t('订单提成（逐单计提）')" name="orders">
    <div class="filters">
      <el-date-picker
        v-model="filters.rule_month" type="month" value-format="YYYY-MM"
        :placeholder="$t('提成月份')" style="width:140px"
        @change="() => { load(); loadLocks(); }"
      />
      <el-select
        v-if="auth.isAdmin" v-model="filters.store_id" clearable
        :placeholder="$t('门店')" style="width:170px"
        @change="() => { load(); loadLocks(); }"
      >
        <el-option v-for="store in stores" :key="store.id" :value="store.id" :label="store.name" />
      </el-select>
      <el-select v-model="filters.status" clearable :placeholder="$t('全部状态')" style="width:130px" @change="load">
        <el-option :label="$t('有效')" value="active" />
        <el-option :label="$t('已冲正')" value="reversed" />
      </el-select>
      <el-input
        v-model="filters.keyword" clearable :placeholder="$t('订单号 / 提供人 / 跟进人')"
        style="width:240px" @keyup.enter="load" @clear="load"
      />
      <el-button @click="load">{{ $t('查询') }}</el-button>
      <el-tag v-if="currentLock" type="success" effect="dark">{{ $t('已锁账') }}</el-tag>
      <el-button
        v-if="canAdjust && filters.store_id && !currentLock"
        type="warning" plain :loading="lockSaving" @click="lockCurrentMonth"
      >{{ $t('确认月度账单并锁账') }}</el-button>
      <el-button
        v-if="auth.isAdmin && currentLock"
        type="danger" plain @click="unlockCurrentMonth"
      >{{ $t('解锁') }}</el-button>
    </div>

    <div class="summary-panel">
      <div class="section-title">{{ $t('人员汇总') }} <span class="muted">{{ $t('仅统计有效提成') }}</span></div>
      <el-table :data="sortedSummary" size="small" border max-height="180">
        <el-table-column prop="name" :label="$t('人员')" min-width="140" />
        <el-table-column :label="$t('提成金额')" min-width="130" align="right">
          <template #default="{ row }">{{ fmt(row.amount) }}</template>
        </el-table-column>
        <el-table-column :label="$t('成交当量')" min-width="130" align="right">
          <template #default="{ row }">{{ fmtCredit(row.credit) }}</template>
        </el-table-column>
      </el-table>
    </div>

    <div class="section-title records-title">{{ $t('提成记录') }}</div>
    <ScrollTable ref="tableRef" :loader="fetchPage" height="calc(100vh - 440px)">
      <el-table-column prop="order_no" :label="$t('订单号')" min-width="155" sortable="custom" />
      <el-table-column prop="rule_month" :label="$t('提成月份')" width="105" sortable="custom" />
      <el-table-column prop="amount_basis" :label="$t('成交金额')" width="120" align="right" sortable="custom">
        <template #default="{ row }">{{ fmt(row.amount_basis) }}</template>
      </el-table-column>
      <el-table-column prop="commission_total" :label="$t('提成总额')" width="115" align="right" sortable="custom">
        <template #default="{ row }">{{ fmt(row.commission_total) }}</template>
      </el-table-column>
      <el-table-column :label="$t('分配模式')" width="130">
        <template #default="{ row }"><el-tag size="small">{{ modeLabel(row.mode) }}</el-tag></template>
      </el-table-column>
      <el-table-column :label="$t('线索提供人')" min-width="130">
        <template #default="{ row }">{{ row.provider_user_name || '-' }}</template>
      </el-table-column>
      <el-table-column prop="provider_amount" :label="$t('提供人提成')" width="125" align="right" sortable="custom">
        <template #default="{ row }">{{ row.provider_user_id ? fmt(row.provider_amount) : '-' }}</template>
      </el-table-column>
      <el-table-column :label="$t('提供人当量')" width="115" align="right">
        <template #default="{ row }">{{ row.provider_user_id ? fmtCredit(row.provider_credit) : '-' }}</template>
      </el-table-column>
      <el-table-column :label="$t('跟进负责人')" min-width="130">
        <template #default="{ row }">{{ row.owner_user_name || '-' }}</template>
      </el-table-column>
      <el-table-column prop="owner_amount" :label="$t('跟进人提成')" width="125" align="right" sortable="custom">
        <template #default="{ row }">{{ fmt(row.owner_amount) }}</template>
      </el-table-column>
      <el-table-column :label="$t('跟进人当量')" width="115" align="right">
        <template #default="{ row }">{{ fmtCredit(row.owner_credit) }}</template>
      </el-table-column>
      <el-table-column prop="status" :label="$t('状态')" width="95" sortable="custom">
        <template #default="{ row }">
          <el-tag size="small" :type="row.status === 'active' ? 'success' : 'info'">
            {{ $t(row.status === 'active' ? '有效' : '已冲正') }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="created_at" :label="$t('计提时间')" width="160" sortable="custom" />
      <el-table-column :label="$t('操作')" min-width="150" fixed="right" class-name="col-actions">
        <template #default="{ row }">
          <div class="row-actions">
            <el-button v-if="canAdjust && row.status === 'active'" size="small" text type="warning" @click="openAdjust(row)">
              {{ $t('仲裁') }}
            </el-button>
            <el-button size="small" text type="primary" @click="openHistory(row)">{{ $t('仲裁记录') }}</el-button>
          </div>
        </template>
      </el-table-column>
    </ScrollTable>
      </el-tab-pane>

      <el-tab-pane :label="$t('商机结算（聚合提成）')" name="prospect">
        <el-alert
          class="settle-trial-alert"
          style="margin-bottom:12px"
          type="warning"
          show-icon
          :closable="false"
          :title="$t('试算分析口径，暂不参与工资发放')"
          :description="$t('本 Tab 的商机聚合结算是 V2 试算台账，按商机全量累计生成快照（可重算并保留历史版本），不是当月应发金额。月度佣金账单目前只包含「订单提成（逐单计提）」与「店长到账提成」，请勿将本 Tab 金额与订单提成相加——同一业绩存在重复计算。待增量结算明细与双跑对账完成后，才会切换为正式发放口径。')"
        />
        <div class="filters">
          <el-date-picker
            v-model="settleFilters.rule_month" type="month" value-format="YYYY-MM"
            :placeholder="$t('结算月份')" style="width:150px"
          />
          <el-select
            v-if="auth.isAdmin" v-model="settleFilters.store_id" clearable
            :placeholder="$t('全部门店')" style="width:180px"
          >
            <el-option v-for="store in stores" :key="store.id" :value="store.id" :label="store.name" />
          </el-select>
          <el-button type="primary" :loading="runLoading" :disabled="!canRun" @click="runMonthSettlement">
            {{ $t('生成 / 重算当月结算') }}
          </el-button>
          <el-button @click="reloadSettlement">{{ $t('查询') }}</el-button>
          <span class="muted settle-hint">
            {{ $t('按商机聚合 1 个项目订单 + 多个零售订单的有效金额（自动排除作废/草稿/退款），分别计算商机归属人与线索归属人提成；历史版本永久保留。') }}
          </span>
        </div>

        <div class="section-title">{{ $t('商机提成结算快照') }}</div>
        <ScrollTable ref="settlementTableRef" :loader="fetchSettlements" height="calc(100vh - 430px)">
          <el-table-column prop="prospect_no" :label="$t('商机编号')" min-width="120" />
          <el-table-column prop="rule_month" :label="$t('结算月份')" width="100" sortable="custom" />
          <el-table-column prop="version" :label="$t('版本')" width="70" sortable="custom" />
          <el-table-column :label="$t('门店')" min-width="110">
            <template #default="{ row }">{{ storeName(row.store_id) }}</template>
          </el-table-column>
          <el-table-column prop="order_count" :label="$t('订单数')" width="80" align="right" sortable="custom" />
          <el-table-column prop="gross_amount" :label="$t('有效合计')" width="115" align="right" sortable="custom">
            <template #default="{ row }">{{ fmt(row.gross_amount) }}</template>
          </el-table-column>
          <el-table-column :label="$t('商机归属人')" min-width="120">
            <template #default="{ row }">
              <div>{{ row.owner_user_name || '-' }}</div>
              <div class="muted">{{ fmt(row.owner_amount) }}（{{ fmt(row.owner_rate) }}%）</div>
            </template>
          </el-table-column>
          <el-table-column :label="$t('线索归属人')" min-width="120">
            <template #default="{ row }">
              <div>{{ row.lead_user_name || '-' }}</div>
              <div class="muted">{{ fmt(row.lead_amount) }}（{{ fmt(row.lead_rate) }}%）</div>
            </template>
          </el-table-column>
          <el-table-column prop="status" :label="$t('状态')" width="90">
            <template #default="{ row }">
              <el-tag size="small" :type="row.status === 'active' ? 'success' : 'info'">
                {{ row.status === 'active' ? $t('当前') : $t('历史版本') }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="created_at" :label="$t('生成时间')" width="160" sortable="custom" />
          <el-table-column :label="$t('操作')" width="90" fixed="right" class-name="col-actions">
            <template #default="{ row }">
              <el-button size="small" text type="primary" @click="openDetail(row)">{{ $t('明细') }}</el-button>
            </template>
          </el-table-column>
        </ScrollTable>

        <div class="section-title records-title">{{ $t('店长到账提成（当月已确认收款 × 比例）') }}</div>
        <ScrollTable ref="managerTableRef" :loader="fetchManagerCommissions" height="260px">
          <el-table-column :label="$t('门店')" min-width="130">
            <template #default="{ row }">{{ storeName(row.store_id) }}</template>
          </el-table-column>
          <el-table-column prop="rule_month" :label="$t('月份')" width="100" />
          <el-table-column prop="manager_user_name" :label="$t('店长')" min-width="120">
            <template #default="{ row }">{{ row.manager_user_name || '-' }}</template>
          </el-table-column>
          <el-table-column prop="receipt_count" :label="$t('收款笔数')" width="90" align="right" />
          <el-table-column prop="receipt_total" :label="$t('实际到账合计')" min-width="130" align="right">
            <template #default="{ row }">{{ fmt(row.receipt_total) }}</template>
          </el-table-column>
          <el-table-column prop="refund_total" :label="$t('当月退款（审计）')" min-width="130" align="right">
            <template #default="{ row }">{{ fmt(row.refund_total) }}</template>
          </el-table-column>
          <el-table-column prop="rate" :label="$t('比例%')" width="80" align="right" />
          <el-table-column prop="commission_amount" :label="$t('店长提成')" min-width="120" align="right">
            <template #default="{ row }"><strong>{{ fmt(row.commission_amount) }}</strong></template>
          </el-table-column>
          <el-table-column prop="version" :label="$t('版本')" width="70" />
          <el-table-column prop="status" :label="$t('状态')" width="90">
            <template #default="{ row }">
              <el-tag size="small" :type="row.status === 'active' ? 'success' : 'info'">
                {{ row.status === 'active' ? $t('当前') : $t('历史') }}
              </el-tag>
            </template>
          </el-table-column>
        </ScrollTable>
      </el-tab-pane>

      <el-tab-pane :label="$t('历史提成规则')" name="policies" lazy>
        <CommissionRulePoliciesPanel :stores="stores" />
      </el-tab-pane>
    </el-tabs>

    <el-dialog v-model="ruleDialog" :title="$t('月度提成规则')" width="640px">
      <div v-loading="ruleLoading">
        <el-alert
          :title="$t('仅管理员可修改当前及未来月份规则；历史月份只读。')"
          type="info" :closable="false" show-icon
        />
        <el-form label-position="top" style="margin-top:16px">
          <div class="form-row">
            <el-form-item :label="$t('规则门店')" required>
              <el-select
                v-model="ruleForm.store_id" style="width:100%" :disabled="!auth.isAdmin"
                @change="loadRule"
              >
                <el-option v-for="store in stores" :key="store.id" :value="store.id" :label="store.name" />
              </el-select>
            </el-form-item>
            <el-form-item :label="$t('规则月份')" required>
              <el-date-picker
                v-model="ruleForm.rule_month" type="month" value-format="YYYY-MM" style="width:100%"
                @change="loadRule"
              />
            </el-form-item>
          </div>
          <el-form-item :label="$t('分配模式')">
            <el-radio-group v-model="ruleForm.mode" :disabled="!ruleForm.can_edit">
              <el-radio-button value="split">{{ $t('固定比例拆分') }}</el-radio-button>
              <el-radio-button value="fixed">{{ $t('固定线索奖励') }}</el-radio-button>
            </el-radio-group>
          </el-form-item>
          <div class="form-row">
            <el-form-item :label="$t('个人提成总额（%）')">
              <el-input-number v-model="ruleForm.commission_rate" :min="0" :max="100" :precision="2" :disabled="!ruleForm.can_edit" style="width:100%" />
            </el-form-item>
            <el-form-item v-if="ruleForm.mode === 'split'" :label="$t('线索提供人占比（%）')">
              <el-input-number v-model="ruleForm.provider_share_pct" :min="0" :max="100" :precision="2" :disabled="!ruleForm.can_edit" style="width:100%" />
            </el-form-item>
            <el-form-item v-else :label="$t('固定线索奖励（USD）')">
              <el-input-number v-model="ruleForm.fixed_reward" :min="0" :precision="2" :disabled="!ruleForm.can_edit" style="width:100%" />
            </el-form-item>
            <el-form-item :label="$t('门店团队提成比例（%）')">
              <el-input-number v-model="ruleForm.team_commission_rate" :min="0" :max="100" :precision="2" :disabled="!ruleForm.can_edit" style="width:100%" />
            </el-form-item>
          </div>
          <div class="form-row">
            <el-form-item :label="$t('商机归属人提成比例（%，聚合有效金额）')">
              <el-input-number v-model="ruleForm.owner_commission_rate" :min="0" :max="100" :precision="2" :disabled="!ruleForm.can_edit" style="width:100%" />
            </el-form-item>
            <el-form-item :label="$t('线索归属人提成比例（%，转化商机后生效）')">
              <el-input-number v-model="ruleForm.lead_commission_rate" :min="0" :max="100" :precision="2" :disabled="!ruleForm.can_edit" style="width:100%" />
            </el-form-item>
            <el-form-item :label="$t('店长到账提成比例（%，当月已确认收款）')">
              <el-input-number v-model="ruleForm.manager_receipt_rate" :min="0" :max="100" :precision="2" :disabled="!ruleForm.can_edit" style="width:100%" />
            </el-form-item>
          </div>
          <el-alert
            v-if="ruleForm.mode === 'split'"
            type="success" :closable="false"
            :title="$t('拆分预览：线索提供人 {provider}%，跟进成交人 {owner}%；线索提供人与跟进人为同一人时全额领取 {total}%。团队提成 {team}% 需门店月度达成目标后由在职销售店员平分，店长成交不额外增加管理提成。', { provider: rulePreview.provider, owner: rulePreview.owner, total: Number(ruleForm.commission_rate).toFixed(2), team: rulePreview.team })"
          />
          <el-alert
            v-else
            type="success" :closable="false"
            :title="$t('固定线索奖励：提供人获得额外固定奖励，跟进人获得全部个人提成；团队提成需门店月度达成目标后由在职销售店员平分。')"
          />
          <div class="muted rule-hint">
            {{ $t('个人提成在下单确认时按订单营收计提，线索移交、分润、退单扣减与抢单仲裁规则统一适用；历史月份规则只读。') }}
          </div>
        </el-form>
      </div>
      <template #footer>
        <el-button @click="ruleDialog = false">{{ $t('关闭') }}</el-button>
        <el-button v-if="ruleForm.can_edit" type="primary" :loading="ruleSaving" @click="saveRule">{{ $t('保存规则') }}</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="adjustDialog" :title="$t('仲裁贡献分配')" width="620px">
      <el-alert :title="$t('贡献分配调整会保留前后快照及仲裁原因。')" type="warning" :closable="false" show-icon />
      <el-descriptions v-if="adjustTarget" :column="2" border size="small" style="margin:16px 0">
        <el-descriptions-item :label="$t('订单')">{{ adjustTarget.order_no }}</el-descriptions-item>
        <el-descriptions-item :label="$t('提成月份')">{{ adjustTarget.rule_month }}</el-descriptions-item>
        <el-descriptions-item :label="$t('线索提供人')">{{ adjustTarget.provider_user_name || '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('跟进负责人')">{{ adjustTarget.owner_user_name || '-' }}</el-descriptions-item>
      </el-descriptions>
      <el-form label-position="top">
        <div class="form-row">
          <el-form-item :label="$t('提供人提成')">
            <el-input-number v-model="adjustForm.provider_amount" :min="0" :precision="2" style="width:100%" />
          </el-form-item>
          <el-form-item :label="$t('跟进人提成')">
            <el-input-number v-model="adjustForm.owner_amount" :min="0" :precision="2" style="width:100%" />
          </el-form-item>
          <el-form-item :label="$t('提供人当量')">
            <el-input-number v-model="adjustForm.provider_credit" :min="0" :precision="3" :step="0.1" style="width:100%" />
          </el-form-item>
          <el-form-item :label="$t('跟进人当量')">
            <el-input-number v-model="adjustForm.owner_credit" :min="0" :precision="3" :step="0.1" style="width:100%" />
          </el-form-item>
        </div>
        <el-form-item :label="$t('仲裁原因')" required>
          <el-input v-model="adjustForm.reason" type="textarea" :rows="3" maxlength="500" show-word-limit />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="adjustDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="adjustSaving" @click="saveAdjustment">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="historyDialog" :title="$t('仲裁记录')" width="900px">
      <div v-if="historyTarget" class="muted history-order">{{ historyTarget.order_no }}</div>
      <ScrollTable ref="historyTableRef" :loader="fetchHistory" height="55vh" size="small">
        <el-table-column prop="created_by_name" :label="$t('操作人')" width="110" />
        <el-table-column prop="reason" :label="$t('仲裁原因')" min-width="170" show-overflow-tooltip />
        <el-table-column :label="$t('提供人提成')" width="140" align="right">
          <template #default="{ row }">{{ fmt(row.before.provider_amount) }} → {{ fmt(row.after.provider_amount) }}</template>
        </el-table-column>
        <el-table-column :label="$t('跟进人提成')" width="140" align="right">
          <template #default="{ row }">{{ fmt(row.before.owner_amount) }} → {{ fmt(row.after.owner_amount) }}</template>
        </el-table-column>
        <el-table-column :label="$t('提供人当量')" width="135" align="right">
          <template #default="{ row }">{{ fmtCredit(row.before.provider_credit) }} → {{ fmtCredit(row.after.provider_credit) }}</template>
        </el-table-column>
        <el-table-column :label="$t('跟进人当量')" width="135" align="right">
          <template #default="{ row }">{{ fmtCredit(row.before.owner_credit) }} → {{ fmtCredit(row.after.owner_credit) }}</template>
        </el-table-column>
        <el-table-column prop="created_at" :label="$t('时间')" width="160" />
      </ScrollTable>
    </el-dialog>

    <el-dialog v-model="detailDialog" :title="$t('商机提成结算明细')" width="860px">
      <div v-loading="detailLoading">
        <template v-if="detail">
          <el-descriptions :column="3" border size="small">
            <el-descriptions-item :label="$t('商机')">{{ detail.prospect_no }}（#{{ detail.prospect_id }}）</el-descriptions-item>
            <el-descriptions-item :label="$t('结算月份')">{{ detail.rule_month }} · v{{ detail.version }}</el-descriptions-item>
            <el-descriptions-item :label="$t('有效合计')">{{ fmt(detail.gross_amount) }}</el-descriptions-item>
            <el-descriptions-item :label="$t('商机归属人')">
              {{ detail.owner_user_name || '-' }} · {{ fmt(detail.owner_amount) }}（{{ fmt(detail.owner_rate) }}%）
            </el-descriptions-item>
            <el-descriptions-item :label="$t('线索归属人')">
              {{ detail.lead_user_name || '-' }} · {{ fmt(detail.lead_amount) }}（{{ fmt(detail.lead_rate) }}%）
            </el-descriptions-item>
            <el-descriptions-item :label="$t('订单构成')">
              {{ $t('项目 {p} / 零售 {r} / 共 {n} 单', { p: detail.project_order_count, r: detail.retail_order_count, n: detail.order_count }) }}
            </el-descriptions-item>
          </el-descriptions>

          <div class="section-title records-title">{{ $t('关联订单与计入金额') }}</div>
          <el-table :data="detail.order_snapshot" size="small" border max-height="260">
            <el-table-column prop="order_no" :label="$t('订单号')" min-width="140" />
            <el-table-column prop="order_kind" :label="$t('类型')" width="90">
              <template #default="{ row }">
                <el-tag size="small" :type="row.order_kind === 'project' ? 'warning' : 'primary'">
                  {{ row.order_kind === 'project' ? $t('项目订单') : $t('零售订单') }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column prop="status" :label="$t('状态')" width="100" />
            <el-table-column prop="total_amount" :label="$t('订单总额')" width="100" align="right">
              <template #default="{ row }">{{ fmt(row.total_amount) }}</template>
            </el-table-column>
            <el-table-column prop="refunded_amount" :label="$t('已退款')" width="90" align="right">
              <template #default="{ row }">{{ fmt(row.refunded_amount) }}</template>
            </el-table-column>
            <el-table-column prop="effective_amount" :label="$t('计入金额')" width="100" align="right">
              <template #default="{ row }"><strong>{{ fmt(row.effective_amount) }}</strong></template>
            </el-table-column>
            <el-table-column prop="exclude_reason" :label="$t('说明')" min-width="120">
              <template #default="{ row }">{{ row.exclude_reason ? $t(row.exclude_reason) : '-' }}</template>
            </el-table-column>
          </el-table>

          <div class="section-title records-title">{{ $t('计算过程日志') }}</div>
          <el-timeline class="calc-log">
            <el-timeline-item
              v-for="(step, index) in (detail.calc_log.steps || [])" :key="index"
              :timestamp="step.step" placement="top"
            >
              <pre class="calc-json">{{ JSON.stringify(step, null, 2) }}</pre>
            </el-timeline-item>
          </el-timeline>

          <el-collapse class="records-title">
            <el-collapse-item :title="$t('规则快照（历史版本永久保留）')">
              <pre class="calc-json">{{ JSON.stringify(detail.rule_snapshot, null, 2) }}</pre>
            </el-collapse-item>
          </el-collapse>
        </template>
      </div>
    </el-dialog>
  </div>
</template>

<style scoped>
.summary-panel { margin-bottom: 14px; }
.section-title { margin-bottom: 8px; font-weight: 600; }
.section-title .muted { margin-left: 8px; font-size: 12px; font-weight: 400; }
.records-title { margin-top: 12px; }
.form-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 12px; }
.row-actions { display: flex; align-items: center; gap: 8px; }
.rule-hint { margin-top: 10px; font-size: 12px; line-height: 1.6; }
.history-order { margin-bottom: 10px; }
.settle-hint { flex: 1 1 260px; font-size: 12px; line-height: 1.6; }
.calc-log { max-height: 300px; overflow: auto; padding-right: 8px; }
.calc-json {
  margin: 0; padding: 8px; background: #f7f8fa; border-radius: 6px;
  font-size: 11px; line-height: 1.5; white-space: pre-wrap; word-break: break-all;
}
@media (max-width: 768px) {
  .form-row { grid-template-columns: 1fr; }
}
</style>
