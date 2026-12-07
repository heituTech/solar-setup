<template>
  <div class="page">
    <div class="page-header">
      <div class="page-title">{{ $t('门店月度目标') }}</div>
      <div v-if="!isClerk" class="header-actions">
        <MarqueeButton @click="exportCsv">{{ $t('导出报表') }}</MarqueeButton>
        <MarqueeButton type="primary" @click="openCreate">+ {{ $t('新增月度目标') }}</MarqueeButton>
      </div>
    </div>

    <el-tabs v-model="activeTab" type="border-card" @tab-change="onTabChange">
      <el-tab-pane :label="$t('月度目标')" name="targets">
        <div class="filters">
          <el-date-picker
            v-model="filters.year_month" type="month" value-format="YYYY-MM"
            :placeholder="$t('年月')" style="width:150px" @change="load"
          />
          <el-select
            v-if="auth.isAdmin" v-model="filters.store_id" clearable
            :placeholder="$t('门店')" style="width:180px" @change="load"
          >
            <el-option v-for="store in stores" :key="store.id" :value="store.id" :label="store.name" />
          </el-select>
          <el-button @click="load">{{ $t('查询') }}</el-button>
        </div>

        <!-- 目标完成情况：店员仅看本人，店长/管理员看门店整体与店员明细 -->
        <div v-if="summary" class="summary-panel">
          <div class="summary-title">
            {{ isClerk ? $t('我的销售目标') : $t('本店整体目标') }}
            <span class="muted">{{ summary.store_name }} · {{ summary.year_month }}</span>
          </div>
          <el-alert
            v-if="!summary.has_target"
            :title="$t('本月尚未设置目标')"
            type="info" :closable="false" show-icon
          />
          <div class="summary-grid">
            <div v-for="card in SUMMARY_METRICS" :key="card.key" class="summary-card">
              <div class="summary-label">{{ $t(card.label) }}</div>
              <div class="summary-line"><span class="muted">{{ $t('目标') }}</span> {{ fmtMetric(summary.effective_target[card.key], card.key) }}</div>
              <div class="summary-line"><span class="muted">{{ $t('实际') }}</span> {{ fmtMetric(summary.actual[card.key], card.key) }}</div>
              <el-tag size="small" :type="rateType(summary.achievement[card.key])">
                {{ fmt(summary.achievement[card.key]) }}%
              </el-tag>
            </div>
          </div>

          <div v-if="!isClerk" class="members-block">
            <div class="block-title">{{ $t('店员目标') }}</div>
            <el-table :data="summary.members || []" size="small" border>
              <el-table-column prop="user_name" :label="$t('店员')" min-width="110" />
              <el-table-column
                v-for="card in SUMMARY_METRICS" :key="card.key"
                :label="$t(card.label)" min-width="170"
              >
                <template #default="{ row }">
                  <div class="metric">
                    <span>{{ fmtMetric(row.effective_target[card.key], card.key) }}</span>
                    <span class="muted">/ {{ fmtMetric(row.actual[card.key], card.key) }}</span>
                    <el-tag size="small" :type="rateType(row.achievement[card.key])">{{ fmt(row.achievement[card.key]) }}%</el-tag>
                  </div>
                </template>
              </el-table-column>
              <el-table-column :label="$t('操作')" width="110" fixed="right" class-name="col-actions">
                <template #default="{ row }">
                  <el-button size="small" text type="primary" @click="openStaff(row)">{{ $t('设置目标') }}</el-button>
                </template>
              </el-table-column>
            </el-table>
          </div>
        </div>

        <ScrollTable v-if="!isClerk" ref="tableRef" :loader="fetchPage" height="calc(100vh - 390px)">
          <el-table-column prop="store_name" :label="$t('门店')" min-width="130" sortable="custom" />
          <el-table-column prop="year_month" :label="$t('年月')" width="100" sortable="custom" />
          <el-table-column :label="$t('季节')" width="90">
            <template #default="{ row }">
              <el-tag size="small" :type="row.season_type === 'off' ? 'info' : 'success'">
                {{ $t(row.season_type === 'off' ? '淡季' : '旺季') }} ×{{ row.season_coefficient }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column :label="$t('目标档位')" width="100">
            <template #default="{ row }">{{ tierLabel(row.target_tier) }}</template>
          </el-table-column>
          <el-table-column :label="$t('折算成交（目标/实际/达成）')" min-width="190">
            <template #default="{ row }">
              <div class="metric">
                <span>{{ fmt(row.effective_converted_deal_target) }}</span>
                <span class="muted">/ {{ fmt(row.actual_deal_weighted) }}</span>
                <el-tag size="small" :type="rateType(row.achievement_deal)">{{ fmt(row.achievement_deal) }}%</el-tag>
              </div>
            </template>
          </el-table-column>
          <el-table-column :label="$t('新增客户（目标/实际/达成）')" min-width="190">
            <template #default="{ row }">
              <div class="metric">
                <span>{{ fmt(row.effective_new_customer_target) }}</span>
                <span class="muted">/ {{ fmt(row.actual_new_customer_weighted) }}</span>
                <el-tag size="small" :type="rateType(row.achievement_new_customer)">{{ fmt(row.achievement_new_customer) }}%</el-tag>
              </div>
            </template>
          </el-table-column>
          <el-table-column :label="$t('有效线索（目标/实际/达成）')" min-width="190">
            <template #default="{ row }">
              <div class="metric">
                <span>{{ row.effective_valid_lead_target }}</span>
                <span class="muted">/ {{ row.actual_valid_lead_count }}</span>
                <el-tag size="small" :type="rateType(row.achievement_valid_lead)">{{ fmt(row.achievement_valid_lead) }}%</el-tag>
              </div>
            </template>
          </el-table-column>
          <el-table-column :label="$t('转化率（基准/实际）')" width="150">
            <template #default="{ row }">
              {{ fmt(row.baseline_conversion_rate) }}% / <strong>{{ fmt(row.actual_conversion_rate) }}%</strong>
            </template>
          </el-table-column>
          <el-table-column prop="adjust_remark" :label="$t('调整说明')" min-width="150" show-overflow-tooltip />
          <el-table-column prop="updated_by_name" :label="$t('最后调整人')" width="110" />
          <el-table-column prop="updated_at" :label="$t('调整时间')" min-width="155" sortable="custom" />
          <el-table-column :label="$t('操作')" width="140" class-name="col-actions" fixed="right">
            <template #default="{ row }">
              <el-button size="small" text type="primary" @click="openEdit(row)">{{ $t('调整') }}</el-button>
              <el-button v-if="auth.isAdmin" size="small" text type="danger" @click="remove(row)">{{ $t('删除') }}</el-button>
            </template>
          </el-table-column>
        </ScrollTable>
      </el-tab-pane>

      <el-tab-pane v-if="auth.isAdmin" :label="$t('客户折算配置')" name="conversion">
        <div class="tab-hint muted">
          {{ $t('折算数量 = 业务数量 × 对应权重；A级工商业意向新增与成交权重默认 3，户用默认 1。') }}
        </div>
        <el-table :data="settings.conversion_rules" size="small" border max-height="calc(100vh - 390px)">
          <el-table-column prop="level_code" :label="$t('分级编码')" width="110" />
          <el-table-column prop="level_name" :label="$t('分级名称')" min-width="160" />
          <el-table-column :label="$t('客户类型')" width="120">
            <template #default="{ row }">{{ $t(row.customer_type === 'commercial' ? '工商业' : '户用') }}</template>
          </el-table-column>
          <el-table-column prop="intent_weight" :label="$t('意向新增权重')" width="130" align="right" />
          <el-table-column prop="deal_weight" :label="$t('成交权重')" width="110" align="right" />
          <el-table-column :label="$t('状态')" width="90">
            <template #default="{ row }">
              <el-tag size="small" :type="row.status === 'active' ? 'success' : 'info'">
                {{ $t(row.status === 'active' ? '启用' : '停用') }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column :label="$t('操作')" width="90">
            <template #default="{ row }">
              <el-button size="small" text type="primary" @click="openConversion(row)">{{ $t('编辑') }}</el-button>
            </template>
          </el-table-column>
        </el-table>
      </el-tab-pane>

      <el-tab-pane v-if="auth.isAdmin" :label="$t('业务状态字典')" name="status">
        <div class="filters">
          <el-button type="primary" size="small" @click="openStatusRule()">+ {{ $t('新增状态规则') }}</el-button>
        </div>
        <el-table :data="settings.status_rules" size="small" border max-height="calc(100vh - 430px)">
          <el-table-column :label="$t('业务域')" width="110">
            <template #default="{ row }">{{ domainLabel(row.domain) }}</template>
          </el-table-column>
          <el-table-column prop="status" :label="$t('业务状态')" width="130" />
          <el-table-column :label="$t('识别口径')" width="130">
            <template #default="{ row }">{{ categoryLabel(row.category) }}</template>
          </el-table-column>
          <el-table-column prop="name" :label="$t('状态名称')" min-width="130" />
          <el-table-column :label="$t('启用')" width="80">
            <template #default="{ row }">{{ row.enabled ? $t('是') : $t('否') }}</template>
          </el-table-column>
          <el-table-column prop="remark" :label="$t('备注')" min-width="150" />
          <el-table-column :label="$t('操作')" width="140">
            <template #default="{ row }">
              <el-button size="small" text type="primary" @click="openStatusRule(row)">{{ $t('编辑') }}</el-button>
              <el-button size="small" text type="danger" @click="removeStatusRule(row)">{{ $t('删除') }}</el-button>
            </template>
          </el-table-column>
        </el-table>
      </el-tab-pane>
    </el-tabs>

    <!-- 月度目标新增 / 调整 -->
    <el-dialog v-model="dialog" :title="$t(editingId ? '调整月度目标' : '新增月度目标')" width="640px">
      <el-form label-position="top">
        <div class="form-row">
          <el-form-item :label="$t('门店')" required>
            <el-select v-model="form.store_id" style="width:100%" :disabled="!auth.isAdmin || Boolean(editingId)">
              <el-option v-for="store in stores" :key="store.id" :value="store.id" :label="store.name" />
            </el-select>
          </el-form-item>
          <el-form-item :label="$t('年月')" required>
            <el-date-picker
              v-model="form.year_month" type="month" value-format="YYYY-MM"
              style="width:100%" :disabled="Boolean(editingId)"
            />
          </el-form-item>
        </div>
        <div class="form-row">
          <el-form-item :label="$t('季节类型')">
            <el-select v-model="form.season_type" style="width:100%">
              <el-option :label="$t('旺季（系数 1.0）')" value="peak" />
              <el-option :label="$t('淡季（系数 0.8）')" value="off" />
            </el-select>
          </el-form-item>
          <el-form-item :label="$t('目标档位')">
            <el-select v-model="form.target_tier" style="width:100%">
              <el-option v-for="tier in TIERS" :key="tier.value" :value="tier.value" :label="$t(tier.label)" />
            </el-select>
          </el-form-item>
        </div>
        <div class="form-row">
          <el-form-item :label="$t('折算成交目标')">
            <el-input-number v-model="form.converted_deal_target" :min="0" :precision="2" style="width:100%" />
          </el-form-item>
          <el-form-item :label="$t('新增客户目标')">
            <el-input-number v-model="form.new_customer_target" :min="0" :precision="2" style="width:100%" />
          </el-form-item>
          <el-form-item :label="$t('有效线索目标')">
            <el-input-number v-model="form.valid_lead_target" :min="0" :precision="0" style="width:100%" />
          </el-form-item>
        </div>
        <el-form-item :label="$t('基准转化率（%）')">
          <el-input-number v-model="form.baseline_conversion_rate" :min="0" :max="100" :precision="2" style="width:220px" />
        </el-form-item>
        <el-form-item :label="$t('调整说明')">
          <el-input v-model="form.adjust_remark" maxlength="255" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="saving" @click="save">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>

    <!-- 客户折算配置编辑 -->
    <el-dialog v-model="conversionDialog" :title="$t('编辑客户折算配置')" width="440px">
      <el-form label-position="top">
        <el-form-item :label="$t('分级 / 客户类型')">
          <el-input :model-value="`${conversionForm.level_name || ''} / ${$t(conversionForm.customer_type === 'commercial' ? '工商业' : '户用')}`" disabled />
        </el-form-item>
        <el-form-item :label="$t('意向新增权重')">
          <el-input-number v-model="conversionForm.intent_weight" :min="0" :precision="2" style="width:100%" />
        </el-form-item>
        <el-form-item :label="$t('成交权重')">
          <el-input-number v-model="conversionForm.deal_weight" :min="0" :precision="2" style="width:100%" />
        </el-form-item>
        <el-form-item :label="$t('状态')">
          <el-switch v-model="conversionForm.active" :active-text="$t('启用')" :inactive-text="$t('停用')" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="conversionDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="saving" @click="saveConversion">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>

    <!-- 业务状态规则编辑 -->
    <el-dialog v-model="statusDialog" :title="$t(statusForm.id ? '编辑状态规则' : '新增状态规则')" width="480px">
      <el-form label-position="top">
        <el-form-item :label="$t('业务域')" required>
          <el-select v-model="statusForm.domain" style="width:100%">
            <el-option v-for="domain in DOMAINS" :key="domain.value" :value="domain.value" :label="$t(domain.label)" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('业务状态')" required>
          <el-input v-model="statusForm.status" maxlength="40" />
        </el-form-item>
        <el-form-item :label="$t('识别口径')" required>
          <el-select v-model="statusForm.category" style="width:100%">
            <el-option v-for="category in CATEGORIES" :key="category.value" :value="category.value" :label="$t(category.label)" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('状态名称')">
          <el-input v-model="statusForm.name" maxlength="80" />
        </el-form-item>
        <el-form-item :label="$t('启用')">
          <el-switch v-model="statusForm.enabled" />
        </el-form-item>
        <el-form-item :label="$t('备注')">
          <el-input v-model="statusForm.remark" maxlength="255" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="statusDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="saving" @click="saveStatusRule">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>

    <!-- 店员个人目标设置 -->
    <el-dialog v-model="staffDialog" :title="$t('设置店员目标')" width="480px">
      <el-form label-position="top">
        <el-form-item :label="$t('店员')">
          <el-input :model-value="staffForm.user_name" disabled />
        </el-form-item>
        <el-form-item :label="$t('年月')">
          <el-input :model-value="staffForm.year_month" disabled />
        </el-form-item>
        <el-form-item :label="$t('折算成交目标')">
          <el-input-number v-model="staffForm.converted_deal_target" :min="0" :precision="2" style="width:100%" />
        </el-form-item>
        <el-form-item :label="$t('新增客户目标')">
          <el-input-number v-model="staffForm.new_customer_target" :min="0" :precision="2" style="width:100%" />
        </el-form-item>
        <el-form-item :label="$t('有效线索目标')">
          <el-input-number v-model="staffForm.valid_lead_target" :min="0" :precision="0" style="width:100%" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="staffDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="saving" @click="saveStaffTarget">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { get, post, patch, del, getToken } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { t } from '@/i18n';
import ScrollTable from '@/components/ScrollTable.vue';
import MarqueeButton from '@/components/MarqueeButton.vue';

const auth = useAuthStore();
const currentMonth = new Date().toISOString().slice(0, 7);
const isClerk = computed(() => auth.role === 'store_clerk');
const activeTab = ref('targets');
const stores = ref([]);
const tableRef = ref(null);
const summary = ref(null);
const staffDialog = ref(false);
const staffForm = ref({});
const filters = reactive({
  year_month: currentMonth,
  store_id: auth.isAdmin ? null : auth.user?.store_id || null,
});
const dialog = ref(false);
const editingId = ref(null);
const saving = ref(false);
const form = ref({});

const settings = ref({ conversion_rules: [], status_rules: [] });
const conversionDialog = ref(false);
const conversionForm = ref({});
const statusDialog = ref(false);
const statusForm = ref({});

const TIERS = [
  { value: 'conservative', label: '保底' },
  { value: 'standard', label: '标准' },
  { value: 'challenge', label: '冲刺' },
];
const DOMAINS = [
  { value: 'lead', label: '线索' },
  { value: 'customer', label: '客户' },
  { value: 'order', label: '订单' },
];
const CATEGORIES = [
  { value: 'valid_lead', label: '有效线索' },
  { value: 'new_customer', label: '新增客户' },
  { value: 'deal', label: '成交' },
  { value: 'exclude', label: '不计入' },
];
const SUMMARY_METRICS = [
  { key: 'converted_deal', label: '折算成交' },
  { key: 'new_customer', label: '新增客户（折算）' },
  { key: 'valid_lead', label: '有效线索' },
];

const fmt = (value) => (value === null || value === undefined ? '-' : Number(value).toFixed(2));
const fmtMetric = (value, key) => {
  if (value === null || value === undefined) return '-';
  return key === 'valid_lead' ? String(Math.round(Number(value))) : Number(value).toFixed(2);
};
const rateType = (value) => (Number(value) >= 100 ? 'success' : Number(value) >= 60 ? 'warning' : 'danger');
const tierLabel = (value) => t((TIERS.find((item) => item.value === value) || {}).label || value || '-');
const domainLabel = (value) => t((DOMAINS.find((item) => item.value === value) || {}).label || value || '-');
const categoryLabel = (value) => t((CATEGORIES.find((item) => item.value === value) || {}).label || value || '-');

function fetchPage({ page, page_size, sort_by, sort_order }) {
  const params = new URLSearchParams({ page, page_size });
  if (filters.year_month) params.set('year_month', filters.year_month);
  if (filters.store_id) params.set('store_id', filters.store_id);
  if (sort_by && sort_order) { params.set('sort_by', sort_by); params.set('sort_order', sort_order); }
  return get(`/project/monthly-targets?${params.toString()}`);
}
function load() {
  if (!isClerk.value) tableRef.value?.reload();
  loadSummary();
}

async function loadSummary() {
  if (auth.isAdmin && !filters.store_id) { summary.value = null; return; }
  const params = new URLSearchParams();
  if (filters.year_month) params.set('year_month', filters.year_month);
  if (filters.store_id) params.set('store_id', filters.store_id);
  summary.value = await get(`/project/monthly-targets/summary?${params.toString()}`);
}

function openStaff(member) {
  staffForm.value = {
    store_id: summary.value?.store_id || filters.store_id || undefined,
    user_id: member.user_id,
    user_name: member.user_name,
    year_month: summary.value?.year_month || filters.year_month,
    converted_deal_target: Number(member.target?.converted_deal) || 0,
    new_customer_target: Number(member.target?.new_customer) || 0,
    valid_lead_target: Number(member.target?.valid_lead) || 0,
  };
  staffDialog.value = true;
}

async function saveStaffTarget() {
  saving.value = true;
  try {
    await post('/project/monthly-targets/staff', staffForm.value);
    ElMessage.success(t('已保存'));
    staffDialog.value = false;
    await loadSummary();
  } catch (error) {
    ElMessage.error(error.message || t('保存失败'));
  } finally {
    saving.value = false;
  }
}

function openCreate() {
  editingId.value = null;
  form.value = {
    store_id: auth.isAdmin ? filters.store_id : auth.user?.store_id,
    year_month: filters.year_month || currentMonth,
    season_type: 'peak',
    target_tier: 'standard',
    converted_deal_target: 0,
    new_customer_target: 0,
    valid_lead_target: 0,
    baseline_conversion_rate: 0,
    adjust_remark: '',
  };
  dialog.value = true;
}

function openEdit(row) {
  editingId.value = row.id;
  form.value = {
    store_id: row.store_id,
    year_month: row.year_month,
    season_type: row.season_type,
    target_tier: row.target_tier,
    converted_deal_target: Number(row.converted_deal_target),
    new_customer_target: Number(row.new_customer_target),
    valid_lead_target: Number(row.valid_lead_target),
    baseline_conversion_rate: Number(row.baseline_conversion_rate),
    adjust_remark: row.adjust_remark || '',
  };
  dialog.value = true;
}

async function save() {
  if (!form.value.store_id) return ElMessage.warning(t('请选择门店'));
  if (!form.value.year_month) return ElMessage.warning(t('请选择年月'));
  saving.value = true;
  try {
    if (editingId.value) await patch(`/project/monthly-targets/${editingId.value}`, form.value);
    else await post('/project/monthly-targets', form.value);
    ElMessage.success(t('已保存'));
    dialog.value = false;
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('保存失败'));
  } finally {
    saving.value = false;
  }
}

async function remove(row) {
  try {
    await ElMessageBox.confirm(
      t('确认删除「{store}」{month} 的月度目标？', { store: row.store_name, month: row.year_month }),
      t('删除月度目标'),
      { confirmButtonText: t('确认删除'), cancelButtonText: t('取消'), type: 'warning' },
    );
  } catch { return; }
  try {
    await del(`/project/monthly-targets/${row.id}`);
    ElMessage.success(t('已删除'));
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('删除失败'));
  }
}

async function exportCsv() {
  const params = new URLSearchParams();
  if (filters.year_month) params.set('year_month', filters.year_month);
  if (filters.store_id) params.set('store_id', filters.store_id);
  const response = await fetch(`/pv/api/erp/project/monthly-targets/export?${params.toString()}`, {
    headers: { Authorization: `Bearer ${getToken()}` },
  });
  if (!response.ok) return ElMessage.error(t('导出失败'));
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `store-monthly-targets-${filters.year_month || currentMonth}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

async function loadSettings(force = false) {
  if (!force && settings.value.conversion_rules.length) return;
  settings.value = await get('/project/target-settings');
}

function onTabChange(name) {
  if (name !== 'targets' && auth.isAdmin) loadSettings();
}

function openConversion(row) {
  conversionForm.value = {
    id: row.id,
    level_name: row.level_name,
    customer_type: row.customer_type,
    intent_weight: Number(row.intent_weight),
    deal_weight: Number(row.deal_weight),
    active: row.status === 'active',
  };
  conversionDialog.value = true;
}

async function saveConversion() {
  saving.value = true;
  try {
    await patch(`/project/target-settings/conversion-rules/${conversionForm.value.id}`, {
      intent_weight: conversionForm.value.intent_weight,
      deal_weight: conversionForm.value.deal_weight,
      status: conversionForm.value.active ? 'active' : 'inactive',
    });
    ElMessage.success(t('已保存'));
    conversionDialog.value = false;
    await loadSettings(true);
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('保存失败'));
  } finally {
    saving.value = false;
  }
}

function openStatusRule(row = null) {
  statusForm.value = row ? {
    id: row.id, domain: row.domain, status: row.status, category: row.category,
    name: row.name || '', enabled: Boolean(row.enabled), remark: row.remark || '',
  } : {
    id: null, domain: 'lead', status: '', category: 'valid_lead', name: '', enabled: true, remark: '',
  };
  statusDialog.value = true;
}

async function saveStatusRule() {
  if (!statusForm.value.status) return ElMessage.warning(t('请填写业务状态'));
  saving.value = true;
  try {
    const payload = { ...statusForm.value, enabled: statusForm.value.enabled ? 1 : 0 };
    if (statusForm.value.id) await patch(`/project/target-settings/status-rules/${statusForm.value.id}`, payload);
    else await post('/project/target-settings/status-rules', payload);
    ElMessage.success(t('已保存'));
    statusDialog.value = false;
    await loadSettings(true);
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('保存失败'));
  } finally {
    saving.value = false;
  }
}

async function removeStatusRule(row) {
  try {
    await ElMessageBox.confirm(
      t('确认删除状态规则「{status}」？', { status: row.status }),
      t('删除状态规则'),
      { confirmButtonText: t('确认删除'), cancelButtonText: t('取消'), type: 'warning' },
    );
  } catch { return; }
  try {
    await del(`/project/target-settings/status-rules/${row.id}`);
    ElMessage.success(t('已删除'));
    await loadSettings(true);
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('删除失败'));
  }
}

onMounted(async () => {
  const master = await get('/master/options');
  stores.value = master.stores || [];
  if (!filters.store_id && stores.value.length) filters.store_id = stores.value[0].id;
  if (auth.isAdmin) await loadSettings();
  await loadSummary();
});
</script>

<style scoped>
.metric { display: flex; align-items: center; gap: 8px; }
.form-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 12px; }
.form-row:nth-child(3) { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.tab-hint { margin-bottom: 12px; font-size: 12px; }
.summary-panel { margin-bottom: 14px; }
.summary-title { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; margin-bottom: 8px; font-weight: 600; }
.summary-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin: 10px 0; }
.summary-card {
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
  padding: 10px 12px;
  background: var(--el-fill-color-lighter);
  min-width: 0;
}
.summary-label { font-weight: 600; margin-bottom: 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.summary-line { font-size: 13px; line-height: 22px; }
.block-title { font-weight: 600; margin: 10px 0 8px; }
@media (max-width: 768px) {
  .summary-grid { grid-template-columns: 1fr; }
  .form-row, .form-row:nth-child(3) { grid-template-columns: 1fr; }
}
</style>
