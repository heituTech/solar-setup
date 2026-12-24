<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { get, post, patch, del } from '@/api/client';
import { money } from '@/utils/format';
import { t } from '@/i18n';
import ScrollTable from '@/components/ScrollTable.vue';
import PhoneInput from '@/components/PhoneInput.vue';

const route = useRoute();
const active = ref('stores');
const tableRef = ref(null);
const options = ref({ stores: [], suppliers: [], engineers: [], crews: [], captains: [] });
const state = reactive({ keyword: '' });
const dialog = ref(false);
const editingId = ref(null);
const form = ref({});

const CONFIGS = {
  stores: {
    label: '门店', api: 'stores',
    columns: [
      { prop: 'code', label: '编码', width: 100 }, { prop: 'name', label: '门店名称', minWidth: 160 },
      { prop: 'region', label: '地区', width: 130 }, { prop: 'address', label: '地址', minWidth: 200 },
      { prop: 'phone', label: '电话', width: 140 }, { prop: 'manager_name', label: '店长', width: 110 },
      { prop: 'status', label: '状态', width: 90 },
    ],
    fields: [
      { key: 'name', label: '门店名称', required: true }, { key: 'region', label: '地区' },
      { key: 'address', label: '地址' }, { key: 'phone', label: '电话', type: 'phone' }, { key: 'manager_name', label: '店长' },
    ],
  },
  suppliers: {
    label: '供应商', api: 'suppliers',
    columns: [
      { prop: 'code', label: '编码', width: 100 }, { prop: 'name', label: '供应商', minWidth: 180 },
      { prop: 'contact', label: '销售联系人', width: 130 }, { prop: 'phone', label: '销售电话', width: 140 },
      { prop: 'email', label: '销售邮箱', minWidth: 180 },
      { prop: 'service_contact', label: '售后联系人', width: 130 }, { prop: 'service_phone', label: '售后电话', width: 140 },
      { prop: 'service_email', label: '售后邮箱', minWidth: 180 },
      { prop: 'address', label: '地址', minWidth: 200 }, { prop: 'status', label: '状态', width: 90 },
    ],
    fields: [
      { key: 'name', label: '供应商名称', required: true },
      { key: 'contact', label: '销售联系人' }, { key: 'phone', label: '销售电话', type: 'phone' },
      { key: 'email', label: '销售邮箱' },
      { key: 'service_contact', label: '售后联系人' }, { key: 'service_phone', label: '售后电话', type: 'phone' },
      { key: 'service_email', label: '售后邮箱' },
      { key: 'address', label: '地址' },
    ],
  },
  engineers: {
    label: '工程师', api: 'engineers',
    // 与班组列表保持同一套列宽规则：编码/状态等短列固定，名称列 minWidth 自适应铺满
    columns: [
      { prop: 'code', label: '编码', width: 100 }, { prop: 'name', label: '姓名', minWidth: 160 },
      { prop: 'type', label: '类型', width: 120 }, { prop: 'phone', label: '电话', width: 150 },
      { prop: 'status', label: '状态', width: 100 },
    ],
    fields: [
      { key: 'name', label: '姓名', required: true },
      { key: 'type', label: '类型', type: 'select', inlineOptions: [{ value: 'electrical', label: '电气工程师' }, { value: 'structural', label: '结构工程师' }] },
      { key: 'phone', label: '电话', type: 'phone' },
      { key: 'user_id', label: '关联账号ID', type: 'number' },
    ],
  },
  crews: {
    label: '班组', api: 'crews',
    columns: [
      { prop: 'code', label: '编码', width: 100 }, { prop: 'name', label: '班组名称', minWidth: 160 },
      { prop: 'leader_name', label: '队长', width: 110 }, { prop: 'phone', label: '电话', width: 140 },
      { prop: 'store_id', label: '所属门店', width: 110 }, { prop: 'status', label: '状态', width: 90 },
    ],
    fields: [
      { key: 'name', label: '班组名称', required: true }, { key: 'leader_name', label: '队长姓名' },
      { key: 'captain_user_id', label: '队长账号', type: 'select', optionKey: 'captains', valueKey: 'id', labelKey: 'name' },
      { key: 'phone', label: '电话', type: 'phone' },
      { key: 'store_id', label: '所属门店', type: 'select', optionKey: 'stores', valueKey: 'id', labelKey: 'name' },
    ],
  },
};

// 按路由 meta 限定可见主数据页签：主数据/员工数据与采购-供应商主数据共用同一套维护逻辑
const tabKeys = computed(() => {
  const allowed = Array.isArray(route.meta.masterTabs) ? route.meta.masterTabs : null;
  if (allowed && allowed.length) return allowed.filter((key) => CONFIGS[key]);
  if (route.meta.masterTab && CONFIGS[route.meta.masterTab]) return [route.meta.masterTab];
  return Object.keys(CONFIGS);
});
const tabConfigs = computed(() => Object.fromEntries(tabKeys.value.map((key) => [key, CONFIGS[key]])));
const config = computed(() => CONFIGS[active.value] || CONFIGS[tabKeys.value[0]]);
watch(tabKeys, (keys) => {
  if (!keys.includes(active.value)) {
    active.value = keys[0] || 'stores';
    state.keyword = '';
    load();
  }
}, { immediate: true });
const cellText = (row, prop) => {
  if (prop === 'status') return row.status === 'inactive' ? t('停用') : t('启用');
  if (prop === 'type') return row.type === 'electrical' ? t('电气') : t('结构');
  if (['sale_price', 'cost_price'].includes(prop)) return money(row[prop]);
  if (prop === 'store_id') return (options.value.stores.find((store) => store.id === row.store_id) || {}).name || row.store_id || '-';
  return row[prop] ?? '-';
};

function fetchPage({ page, page_size, sort_by, sort_order }) {
  const params = new URLSearchParams({ page, page_size, keyword: state.keyword });
  if (sort_by && sort_order) { params.set('sort_by', sort_by); params.set('sort_order', sort_order); }
  return get(`/master/${config.value.api}?${params.toString()}`);
}
function load() { tableRef.value?.reload(); }
async function loadOptions() { options.value = await get('/master/options'); }

function switchTab() { state.keyword = ''; load(); }

function openCreate() {
  const payload = {};
  for (const field of config.value.fields) payload[field.key] = field.type === 'number' ? 0 : (field.type === 'select' ? null : '');
  form.value = payload;
  editingId.value = null;
  dialog.value = true;
}
function openEdit(row) {
  const payload = {};
  for (const field of config.value.fields) payload[field.key] = row[field.key] ?? (field.type === 'number' ? 0 : null);
  form.value = payload;
  editingId.value = row.id;
  dialog.value = true;
}
async function save() {
  try {
    if (editingId.value) await patch(`/master/${config.value.api}/${editingId.value}`, form.value);
    else await post(`/master/${config.value.api}`, form.value);
    ElMessage.success(t('已保存'));
    dialog.value = false;
    await load();
  } catch (error) { ElMessage.error(error.message || t('保存失败')); }
}
async function remove(row) {
  try {
    await ElMessageBox.confirm(t('确认停用「{name}」？', { name: row.name }), t('提示'), {
      confirmButtonText: t('确认停用'), cancelButtonText: t('取消'), type: 'warning',
    });
    await del(`/master/${config.value.api}/${row.id}`);
    ElMessage.success(t('已停用'));
    await load();
  } catch (error) { if (error !== 'cancel') ElMessage.error(error.message); }
}
function fieldOptions(field) {
  if (field.inlineOptions) return field.inlineOptions;
  return (options.value[field.optionKey] || []).map((item) => ({
    value: item[field.valueKey || 'value'],
    label: item[field.labelKey || 'label'],
  }));
}

onMounted(async () => { await loadOptions(); });
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div class="page-title">{{ $t(route.meta.masterTab === 'suppliers' ? '供应商主数据' : '主数据（简易 MDM）') }}</div>
      <el-button type="primary" @click="openCreate">+ {{ $t(`新增${config.label}`) }}</el-button>
    </div>
    <el-tabs v-model="active" type="border-card" @tab-change="switchTab">
      <el-tab-pane v-for="(item, key) in tabConfigs" :key="key" :label="$t(item.label)" :name="key" />
    </el-tabs>
    <div class="filters mt12">
      <el-input v-model="state.keyword" :placeholder="$t('编码 / 名称 / 关键字')" clearable style="width:240px" @keyup.enter="load" />
      <el-button @click="load">{{ $t('查询') }}</el-button>
    </div>
    <ScrollTable ref="tableRef" :loader="fetchPage" height="calc(100vh - 360px)">
      <el-table-column v-for="column in config.columns" :key="column.prop" :prop="column.prop"
        :label="$t(column.label)" :width="column.width" :min-width="column.minWidth" sortable="custom">
        <template #default="{ row }">{{ cellText(row, column.prop) }}</template>
      </el-table-column>
      <el-table-column :label="$t('操作')" width="170" class-name="col-actions" fixed="right">
        <template #default="{ row }">
          <el-button size="small" text type="primary" @click="openEdit(row)">{{ $t('编辑') }}</el-button>
          <el-button size="small" text type="danger" @click="remove(row)">{{ $t('停用') }}</el-button>
        </template>
      </el-table-column>
    </ScrollTable>

    <el-dialog v-model="dialog" :title="$t(`${editingId ? '编辑' : '新增'}${config.label}`)" width="520px">
      <el-form label-width="110px">
        <el-form-item v-for="field in config.fields" :key="field.key" :label="$t(field.label)" :required="field.required">
          <el-select v-if="field.type === 'select'" v-model="form[field.key]" clearable filterable style="width:100%">
            <el-option v-for="item in fieldOptions(field)" :key="item.value" :value="item.value" :label="$t(item.label)" />
          </el-select>
          <el-input-number v-else-if="field.type === 'number'" v-model="form[field.key]" :min="0" :precision="2" style="width:100%" />
          <PhoneInput v-else-if="field.type === 'phone'" v-model="form[field.key]" :placeholder="$t('请输入手机号')" />
          <el-input v-else v-model="form[field.key]" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="save">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>
