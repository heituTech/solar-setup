<script setup>
import { onMounted, reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { get, post, patch } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { state, t } from '@/i18n';
import { LEAD_STATUS, LEAD_STATUS_TYPE } from '@/utils/format';
import ScrollTable from '@/components/ScrollTable.vue';
import PhoneInput from '@/components/PhoneInput.vue';

const auth = useAuthStore();
const tableRef = ref(null);
const filters = reactive({ keyword: '', status: '', owner_user_id: '', lead_mode: '', source: '', unassigned: false });
const owners = ref([]);
const levels = ref([]);

const MODE_OPTIONS = [
  { value: 'public', label: '公共线索池' },
  { value: 'self', label: '自主获取' },
];
const SOURCE_OPTIONS = [
  { value: 'store_visit', label: '门店到店' },
  { value: 'field', label: '地推' },
  { value: 'referral', label: '转介绍' },
  { value: 'online', label: '线上' },
  { value: 'other', label: '其他' },
  { value: 'public_pool', label: '公共线索池' },
];
const modeLabel = (value) => t((MODE_OPTIONS.find((item) => item.value === value) || {}).label || value || '-');
const sourceLabel = (value) => t((SOURCE_OPTIONS.find((item) => item.value === value) || {}).label || value || '-');

function levelOptionLabel(level) {
  if (String(state.locale).startsWith('km')) return level.name_km || level.name;
  if (String(state.locale).startsWith('en')) return level.name_en || level.name;
  return level.name;
}

const dialog = ref(false);
const editingId = ref(null);
const saving = ref(false);
const form = ref({});
const matchedCustomer = ref(null);
const customerNoMatch = ref(false);
let customerSearchSeq = 0;

const drawer = ref(false);
const detailLoading = ref(false);
const detail = ref(null);
const followup = reactive({ content: '', status: '', next_follow_at: '' });
const followupSaving = ref(false);

const convertDialog = ref(false);
const convertTarget = ref(null);
const converting = ref(false);
const convertForm = ref({});

const STATUS_OPTIONS = [
  { value: 'new', label: '待跟进' },
  { value: 'following', label: '跟进中' },
  { value: 'converted', label: '已转客户' },
  { value: 'lost', label: '已流失' },
];
const FOLLOWUP_STATUS_OPTIONS = STATUS_OPTIONS.filter((item) => item.value !== 'converted');

const statusLabel = (value) => t(LEAD_STATUS[value] || value || '-');
const statusType = (value) => LEAD_STATUS_TYPE[value] || 'info';

function fetchPage({ page, page_size, sort_by, sort_order }) {
  const params = new URLSearchParams({ page, page_size, keyword: filters.keyword });
  if (filters.status) params.set('status', filters.status);
  if (filters.owner_user_id) params.set('owner_user_id', filters.owner_user_id);
  if (filters.lead_mode) params.set('lead_mode', filters.lead_mode);
  if (filters.source) params.set('source', filters.source);
  if (filters.unassigned) params.set('unassigned', '1');
  if (sort_by && sort_order) { params.set('sort_by', sort_by); params.set('sort_order', sort_order); }
  return get(`/project/leads?${params.toString()}`);
}

function load() { tableRef.value?.reload(); }

function defaultOwner() {
  if (['store_manager', 'store_clerk'].includes(auth.role)) return auth.user?.id || null;
  return owners.value[0]?.id || null;
}

function resetForm(row) {
  const mode = row?.lead_mode || (auth.role === 'store_clerk' ? 'self' : 'self');
  form.value = {
    customer_id: row?.customer_id || null,
    create_customer: !row?.customer_id,
    contact_name: row?.contact_name || '',
    phone: row?.phone || '',
    intent: row?.intent || '',
    status: row?.status || 'new',
    lead_mode: mode,
    source: row?.source || (mode === 'public' ? 'public_pool' : 'store_visit'),
    owner_user_id: row?.owner_user_id ?? (mode === 'self' ? defaultOwner() : null),
    remark: row?.remark || '',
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
  if (item.phone) form.value.phone = item.phone;
}

function onCustomerInput(value) {
  if (matchedCustomer.value && value !== matchedCustomer.value.value) {
    matchedCustomer.value = null;
    form.value.customer_id = null;
    form.value.create_customer = true;
  }
  if (!String(value || '').trim()) customerNoMatch.value = false;
}

function onModeChange(mode) {
  if (mode === 'public') {
    form.value.source = 'public_pool';
    form.value.owner_user_id = null;
  } else {
    form.value.source = form.value.source === 'public_pool' ? 'store_visit' : form.value.source;
    if (!form.value.owner_user_id) form.value.owner_user_id = defaultOwner();
  }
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
  try {
    await ElMessageBox.confirm(
      t('确认认领线索「{name}」？认领后将归属本人。', { name: row.contact_name }),
      t('认领线索'),
      { confirmButtonText: t('确认认领'), cancelButtonText: t('取消'), type: 'warning' },
    );
  } catch { return; }
  try {
    await post(`/project/leads/${row.id}/claim`);
    ElMessage.success(t('认领成功'));
    await load();
  } catch (error) {
    ElMessage.error(
      error.code === 'lead_already_claimed' ? t('该线索已被其他销售认领') : (error.message || t('认领失败')),
    );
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
    email: '',
    address: '',
    customer_level_id: null,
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

onMounted(async () => {
  const [ownerData, levelData] = await Promise.all([
    get('/project/leads/owners'),
    get('/project/customer-levels/options'),
  ]);
  owners.value = ownerData.items || [];
  levels.value = levelData.items || [];
});
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div class="page-title">{{ $t('线索管理') }}</div>
      <el-button type="primary" @click="openCreate">+ {{ $t('新增线索') }}</el-button>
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
      <el-select v-model="filters.lead_mode" clearable style="width:140px" :placeholder="$t('线索模式')" @change="load">
        <el-option v-for="item in MODE_OPTIONS" :key="item.value" :value="item.value" :label="$t(item.label)" />
      </el-select>
      <el-select v-model="filters.source" clearable style="width:130px" :placeholder="$t('来源')" @change="load">
        <el-option v-for="item in SOURCE_OPTIONS" :key="item.value" :value="item.value" :label="$t(item.label)" />
      </el-select>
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
      <el-table-column prop="intent" :label="$t('意向描述')" min-width="220" show-overflow-tooltip />
      <el-table-column prop="status" :label="$t('状态')" width="110" sortable="custom">
        <template #default="{ row }">
          <el-tag size="small" :type="statusType(row.status)">{{ statusLabel(row.status) }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column :label="$t('线索模式')" width="110">
        <template #default="{ row }">
          <el-tag size="small" :type="row.lead_mode === 'public' ? 'warning' : 'info'">
            {{ modeLabel(row.lead_mode) }}
          </el-tag>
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
      <el-table-column :label="$t('操作')" width="240" class-name="col-actions" fixed="right">
        <template #default="{ row }">
          <el-button size="small" text type="primary" @click="openDetail(row)">{{ $t('详情') }}</el-button>
          <el-button
            v-if="!row.owner_user_id && row.status !== 'converted' && auth.role === 'store_clerk'"
            size="small" text type="warning" @click="claim(row)"
          >{{ $t('认领') }}</el-button>
          <el-button
            v-if="row.status !== 'converted' && (auth.role !== 'store_clerk' || row.owner_user_id)"
            size="small" text type="primary" @click="openEdit(row)"
          >{{ !row.owner_user_id ? $t('分配') : $t('编辑') }}</el-button>
          <el-button
            v-if="row.status !== 'converted' && (auth.role !== 'store_clerk' || row.owner_user_id)"
            size="small" text type="success" @click="openConvert(row)"
          >{{ $t('转为客户') }}</el-button>
        </template>
      </el-table-column>
    </ScrollTable>

    <el-dialog v-model="dialog" :title="$t(editingId ? '编辑线索' : '新增线索')" width="560px">
      <el-form label-position="top">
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
            <el-checkbox v-model="form.create_customer">{{ $t('同时创建客户档案') }}</el-checkbox>
            <span class="muted">{{ $t('未匹配到已有客户，将按新客户建档') }}</span>
          </div>
        </el-form-item>
        <el-form-item :label="$t('电话')">
          <PhoneInput v-model="form.phone" :placeholder="$t('请输入手机号')" />
        </el-form-item>
        <el-form-item :label="$t('意向描述')">
          <el-input v-model="form.intent" type="textarea" :rows="3" maxlength="1000" show-word-limit />
        </el-form-item>
        <el-form-item :label="$t('线索模式')">
          <el-select
            v-model="form.lead_mode" style="width:100%"
            :disabled="auth.role === 'store_clerk' || Boolean(editingId)"
            @change="onModeChange"
          >
            <el-option v-for="item in MODE_OPTIONS" :key="item.value" :value="item.value" :label="$t(item.label)" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('来源')">
          <el-select v-model="form.source" style="width:100%" :disabled="form.lead_mode === 'public'">
            <el-option v-for="item in SOURCE_OPTIONS" :key="item.value" :value="item.value" :label="$t(item.label)" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('状态')">
          <el-select v-model="form.status" style="width:100%" :disabled="form.status === 'converted'">
            <el-option
              v-for="item in STATUS_OPTIONS"
              :key="item.value"
              :value="item.value"
              :label="$t(item.label)"
              :disabled="item.value === 'converted'"
            />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('负责人')">
          <el-select
            v-model="form.owner_user_id"
            filterable clearable style="width:100%"
            :placeholder="form.lead_mode === 'public' ? $t('不选择则进入公共池') : $t('请选择负责人')"
            :disabled="auth.role === 'store_clerk' || form.status === 'converted'"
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
        <el-button type="primary" :loading="saving" :disabled="form.status === 'converted'" @click="save">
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
            <el-descriptions-item :label="$t('意向描述')">{{ detail.lead.intent || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('状态')">
              <el-tag size="small" :type="statusType(detail.lead.status)">{{ statusLabel(detail.lead.status) }}</el-tag>
            </el-descriptions-item>
            <el-descriptions-item :label="$t('线索模式')">{{ modeLabel(detail.lead.lead_mode) }}</el-descriptions-item>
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
          <el-form label-position="top" v-if="detail.lead.status !== 'converted'">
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
          <div v-else class="muted">{{ $t('已转为客户的线索不能再跟进') }}</div>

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

          <div v-if="detail.lead.status !== 'converted'" class="drawer-footer">
            <el-button type="success" @click="openConvert(detail.lead)">{{ $t('转为客户') }}</el-button>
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
  </div>
</template>

<style scoped>
.detail-title { margin: 16px 0 8px; font-weight: 600; }
.followup-row { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; }
.drawer-footer { margin-top: 16px; display: flex; justify-content: flex-end; }
.customer-option { display: flex; justify-content: space-between; gap: 12px; min-width: 0; }
.customer-option-meta { color: #909399; font-size: 12px; white-space: nowrap; }
.customer-tip { margin-top: 6px; font-size: 12px; line-height: 1.6; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.customer-tip-matched { color: #67c23a; }
</style>
