<script setup>
import { onMounted, reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { get, post, patch, del } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { t } from '@/i18n';

const props = defineProps({
  stores: { type: Array, default: () => [] },
});

const auth = useAuthStore();
const isAdmin = auth.isAdmin;
const now = new Date();
const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

const loading = ref(false);
const items = ref([]);
const total = ref(0);
const page = ref(1);
const pageSize = ref(20);

const filters = reactive({
  month: currentMonth,
  store_id: isAdmin ? null : (auth.user?.store_id || null),
  rule_type: '',
  enabled: '',
  keyword: '',
});

const TYPE_OPTIONS = [
  { value: 'long_term', label: '长期规则' },
  { value: 'temporary', label: '临时规则' },
];
const STATE_TAG = {
  active: { type: 'success', label: '生效中' },
  upcoming: { type: 'warning', label: '待生效' },
  expired: { type: 'info', label: '已过期' },
  disabled: { type: 'danger', label: '已停用' },
};

function storeName(id) {
  return props.stores.find((s) => Number(s.id) === Number(id))?.name || `#${id}`;
}
function stateOf(row) {
  return STATE_TAG[row.effective_state] || STATE_TAG.active;
}
function rangeText(row) {
  if (row.rule_type === 'long_term') return t('长期有效（兜底）');
  return `${row.effective_start || '?'} ~ ${row.effective_end || t('长期')}`;
}

async function load() {
  loading.value = true;
  try {
    const params = new URLSearchParams({ page: String(page.value), page_size: String(pageSize.value) });
    if (filters.month) params.set('month', filters.month);
    if (filters.store_id) params.set('store_id', filters.store_id);
    if (filters.rule_type) params.set('rule_type', filters.rule_type);
    if (filters.enabled !== '') params.set('enabled', filters.enabled);
    if (filters.keyword) params.set('keyword', filters.keyword);
    const data = await get(`/project/commission-rule-policies?${params.toString()}`);
    items.value = data.items || [];
    total.value = Number(data.total || 0);
  } catch (error) {
    ElMessage.error(error.message || t('加载失败'));
  } finally {
    loading.value = false;
  }
}

function search() { page.value = 1; load(); }
function reset() {
  filters.month = currentMonth;
  filters.store_id = isAdmin ? null : (auth.user?.store_id || null);
  filters.rule_type = '';
  filters.enabled = '';
  filters.keyword = '';
  page.value = 1;
  load();
}
function onPageChange(p) { page.value = p; load(); }

async function toggleEnabled(row, value) {
  const previous = row.enabled;
  row.enabled = value ? 1 : 0;
  try {
    await patch(`/project/commission-rule-policies/${row.id}`, { enabled: value ? 1 : 0 });
    ElMessage.success(value ? t('规则已启用') : t('规则已停用'));
    await load();
  } catch (error) {
    row.enabled = previous;
    ElMessage.error(error.message || t('操作失败'));
  }
}

const dialog = ref(false);
const saving = ref(false);
const form = reactive(emptyForm());
function emptyForm() {
  return {
    id: null,
    name: '',
    store_id: isAdmin ? null : (auth.user?.store_id || null),
    rule_type: 'long_term',
    dateRange: null,
    enabled: true,
    priority: 100,
    mode: 'split',
    commission_rate: 2.5,
    provider_share_pct: 16,
    fixed_reward: 0,
    team_commission_rate: 1,
    owner_commission_rate: 2.1,
    lead_commission_rate: 0.4,
    manager_receipt_rate: 2.5,
    remark: '',
  };
}
function openCreate() {
  Object.assign(form, emptyForm());
  dialog.value = true;
}
function openEdit(row) {
  Object.assign(form, emptyForm(), {
    id: row.id,
    name: row.name,
    store_id: row.store_id,
    rule_type: row.rule_type,
    dateRange: row.rule_type === 'temporary' && row.effective_start
      ? [row.effective_start, row.effective_end]
      : null,
    enabled: Number(row.enabled) === 1,
    priority: Number(row.priority ?? 100),
    mode: row.mode || 'split',
    commission_rate: Number(row.commission_rate ?? 2.5),
    provider_share_pct: Number(row.provider_share_pct ?? 16),
    fixed_reward: Number(row.fixed_reward ?? 0),
    team_commission_rate: Number(row.team_commission_rate ?? 1),
    owner_commission_rate: Number(row.owner_commission_rate ?? 2.1),
    lead_commission_rate: Number(row.lead_commission_rate ?? 0.4),
    manager_receipt_rate: Number(row.manager_receipt_rate ?? 2.5),
    remark: row.remark || '',
  });
  dialog.value = true;
}

async function save() {
  if (!String(form.name || '').trim()) return ElMessage.warning(t('请填写规则名称'));
  if (!form.store_id) return ElMessage.warning(t('请选择所属门店'));
  if (form.rule_type === 'temporary' && (!form.dateRange || !form.dateRange[0])) {
    return ElMessage.warning(t('临时规则必须配置生效起止日期'));
  }
  const payload = {
    name: form.name.trim(),
    store_id: form.store_id,
    rule_type: form.rule_type,
    enabled: form.enabled ? 1 : 0,
    priority: Number(form.priority) || 100,
    mode: form.mode,
    commission_rate: Number(form.commission_rate) || 0,
    provider_share_pct: Number(form.provider_share_pct) || 0,
    fixed_reward: Number(form.fixed_reward) || 0,
    team_commission_rate: Number(form.team_commission_rate) || 0,
    owner_commission_rate: Number(form.owner_commission_rate) || 0,
    lead_commission_rate: Number(form.lead_commission_rate) || 0,
    manager_receipt_rate: Number(form.manager_receipt_rate) || 0,
    remark: form.remark || null,
  };
  if (form.rule_type === 'temporary') {
    payload.effective_start = form.dateRange[0];
    payload.effective_end = form.dateRange[1] || null;
  } else {
    payload.effective_start = null;
    payload.effective_end = null;
  }
  saving.value = true;
  try {
    if (form.id) await patch(`/project/commission-rule-policies/${form.id}`, payload);
    else await post('/project/commission-rule-policies', payload);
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
      t('确认删除规则「{name}」？删除后不可恢复。', { name: row.name }),
      t('删除提成规则'), { confirmButtonText: t('删除'), cancelButtonText: t('取消'), type: 'warning' },
    );
  } catch { return; }
  try {
    await del(`/project/commission-rule-policies/${row.id}`);
    ElMessage.success(t('已删除'));
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('删除失败'));
  }
}

onMounted(load);
</script>

<template>
  <div class="policy-panel">
    <div class="filters policy-filters">
      <el-date-picker
        v-model="filters.month" type="month" value-format="YYYY-MM"
        :placeholder="$t('按月份筛选')" style="width: 140px" @change="search"
      />
      <el-select
        v-model="filters.store_id" :placeholder="$t('门店')"
        :disabled="!isAdmin" clearable style="width: 170px" @change="search"
      >
        <el-option v-for="s in stores" :key="s.id" :value="s.id" :label="s.name" />
      </el-select>
      <el-select v-model="filters.rule_type" clearable :placeholder="$t('规则类型')" style="width: 130px" @change="search">
        <el-option v-for="o in TYPE_OPTIONS" :key="o.value" :value="o.value" :label="$t(o.label)" />
      </el-select>
      <el-select v-model="filters.enabled" clearable :placeholder="$t('状态')" style="width: 110px" @change="search">
        <el-option :value="1" :label="$t('已启用')" />
        <el-option :value="0" :label="$t('已停用')" />
      </el-select>
      <el-input
        v-model="filters.keyword" clearable style="width: 200px"
        :placeholder="$t('规则名称 / 备注')" @keyup.enter="search" @clear="search"
      />
      <el-button type="primary" @click="search">{{ $t('查询') }}</el-button>
      <el-button @click="reset">{{ $t('重置') }}</el-button>
      <el-button v-if="isAdmin" type="success" class="create-btn" @click="openCreate">
        {{ $t('新增规则') }}
      </el-button>
    </div>

    <el-table :data="items" v-loading="loading" size="small" border class="policy-table">
      <el-table-column prop="name" :label="$t('规则名称')" min-width="170" show-overflow-tooltip />
      <el-table-column :label="$t('门店')" width="140" show-overflow-tooltip>
        <template #default="{ row }">{{ storeName(row.store_id) }}</template>
      </el-table-column>
      <el-table-column :label="$t('类型')" width="130">
        <template #default="{ row }">
          <el-tag size="small" :type="row.rule_type === 'temporary' ? 'warning' : ''">
            {{ row.rule_type === 'temporary' ? $t('临时规则') : $t('长期规则') }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column :label="$t('生效区间')" min-width="190">
        <template #default="{ row }">
          <div>{{ rangeText(row) }}</div>
          <el-tag size="small" :type="stateOf(row).type" class="state-tag">{{ $t(stateOf(row).label) }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column :label="$t('优先级')" width="76" align="center" prop="priority" />
      <el-table-column :label="$t('提成比例')" min-width="210">
        <template #default="{ row }">
          <div class="rate-line">{{ $t('订单总额') }} {{ Number(row.commission_rate ?? 0) }}% · {{ $t('提供人') }} {{ Number(row.provider_share_pct ?? 0) }}%</div>
          <div class="rate-line muted">
            {{ $t('商机') }} {{ Number(row.owner_commission_rate ?? 0) }}% ·
            {{ $t('线索') }} {{ Number(row.lead_commission_rate ?? 0) }}% ·
            {{ $t('店长到账') }} {{ Number(row.manager_receipt_rate ?? 0) }}%
          </div>
        </template>
      </el-table-column>
      <el-table-column :label="$t('启用')" width="70" align="center">
        <template #default="{ row }">
          <el-switch
            :model-value="Number(row.enabled) === 1"
            :disabled="!isAdmin"
            @change="(v) => toggleEnabled(row, v)"
          />
        </template>
      </el-table-column>
      <el-table-column :label="$t('更新人 / 时间')" min-width="150">
        <template #default="{ row }">
          <div>{{ row.updated_by_name || row.created_by_name || '-' }}</div>
          <div class="muted">{{ (row.updated_at || '').replace('T', ' ').slice(0, 16) }}</div>
        </template>
      </el-table-column>
      <el-table-column v-if="isAdmin" :label="$t('操作')" width="120" fixed="right">
        <template #default="{ row }">
          <el-button size="small" text type="primary" @click="openEdit(row)">{{ $t('编辑') }}</el-button>
          <el-button size="small" text type="danger" @click="remove(row)">{{ $t('删除') }}</el-button>
        </template>
      </el-table-column>
    </el-table>

    <div class="pager">
      <el-pagination
        background layout="total, prev, pager, next"
        :total="total" :page-size="pageSize" :current-page="page"
        @current-change="onPageChange"
      />
    </div>

    <el-dialog
      v-model="dialog" :title="form.id ? $t('编辑提成规则') : $t('新增提成规则')"
      width="min(640px, 94vw)" destroy-on-close
    >
      <el-form label-width="120px" class="policy-form">
        <el-form-item :label="$t('规则名称')" required>
          <el-input v-model="form.name" maxlength="120" :placeholder="$t('如：2026 旺季临时提成')" />
        </el-form-item>
        <el-form-item :label="$t('所属门店')" required>
          <el-select v-model="form.store_id" :disabled="!isAdmin" style="width: 100%">
            <el-option v-for="s in stores" :key="s.id" :value="s.id" :label="s.name" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('规则类型')">
          <el-radio-group v-model="form.rule_type">
            <el-radio value="long_term">{{ $t('长期规则（无时效，兜底）') }}</el-radio>
            <el-radio value="temporary">{{ $t('临时规则（高优先级）') }}</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item v-if="form.rule_type === 'temporary'" :label="$t('生效起止日期')" required>
          <el-date-picker
            v-model="form.dateRange" type="daterange" value-format="YYYY-MM-DD"
            :start-placeholder="$t('生效日')" :end-placeholder="$t('失效日（可空=长期）')"
            style="width: 100%"
          />
        </el-form-item>
        <el-form-item :label="$t('启用状态')">
          <el-switch v-model="form.enabled" />
        </el-form-item>
        <el-form-item :label="$t('优先级')">
          <el-input-number v-model="form.priority" :min="0" :max="9999" :step="10" />
          <span class="muted form-hint">{{ $t('同类型内数值越大越优先；临时规则整体优先于长期规则') }}</span>
        </el-form-item>

        <el-divider content-position="left">{{ $t('订单逐单提成（V1）') }}</el-divider>
        <el-form-item :label="$t('拆分模式')">
          <el-radio-group v-model="form.mode">
            <el-radio value="split">{{ $t('固定比例拆分') }}</el-radio>
            <el-radio value="fixed">{{ $t('固定线索奖励') }}</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item :label="$t('订单提成总额%')">
          <el-input-number v-model="form.commission_rate" :min="0" :max="100" :precision="2" />
        </el-form-item>
        <el-form-item :label="$t('线索提供人占比%')">
          <el-input-number v-model="form.provider_share_pct" :min="0" :max="100" :precision="2" />
        </el-form-item>
        <el-form-item v-if="form.mode === 'fixed'" :label="$t('固定线索奖励')">
          <el-input-number v-model="form.fixed_reward" :min="0" :precision="2" />
        </el-form-item>
        <el-form-item :label="$t('团队提成池%')">
          <el-input-number v-model="form.team_commission_rate" :min="0" :max="100" :precision="2" />
        </el-form-item>

        <el-divider content-position="left">{{ $t('商机聚合结算（V2）') }}</el-divider>
        <el-form-item :label="$t('商机归属人%')">
          <el-input-number v-model="form.owner_commission_rate" :min="0" :max="100" :precision="2" />
        </el-form-item>
        <el-form-item :label="$t('线索归属人%')">
          <el-input-number v-model="form.lead_commission_rate" :min="0" :max="100" :precision="2" />
        </el-form-item>
        <el-form-item :label="$t('店长到账提成%')">
          <el-input-number v-model="form.manager_receipt_rate" :min="0" :max="100" :precision="2" />
        </el-form-item>

        <el-form-item :label="$t('备注')">
          <el-input v-model="form.remark" type="textarea" :rows="2" maxlength="500" show-word-limit />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="saving" @click="save">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.policy-filters { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
.create-btn { margin-left: auto; }
.policy-table { width: 100%; }
.rate-line { line-height: 1.7; }
.state-tag { margin-top: 3px; }
.muted { color: #909399; font-size: 12px; }
.pager { display: flex; justify-content: flex-end; margin-top: 12px; }
.form-hint { margin-left: 12px; }
@media (max-width: 768px) {
  .policy-filters > * { width: calc(50% - 4px) !important; }
  .policy-filters .el-input,
  .policy-filters .el-select,
  .policy-filters .el-date-editor { width: 100% !important; }
  .create-btn { margin-left: 0; width: 100%; }
  .pager { justify-content: center; }
  .policy-form :deep(.el-form-item__label) { width: 104px !important; }
}
</style>
