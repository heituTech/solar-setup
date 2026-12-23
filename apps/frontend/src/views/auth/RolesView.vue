<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { get, put } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { ROLE_LABEL } from '@/utils/format';
import { t } from '@/i18n';

const auth = useAuthStore();
const loading = ref(false);
const saving = ref(false);
const roles = ref([]);
const role = ref('');
const pages = ref([]);
const apis = ref([]);
const matrix = ref({});
const draft = ref({});
const filters = reactive({ keyword: '', module: '' });

const MODULE_LABEL = {
  dashboard: '概览', customers: '客户档案', sales: '销售', projects: '项目/客户', aftersales: '售后',
  inventory: '库存', finance: '财务', master: '主数据', pdm: '产品管理', product: '产品管理', auth: '账号与权限',
  users: '账号与权限', roles: '账号与权限', agent: 'AI 助手', notification: '消息', common: '公共',
  procurement: '采购管理',
};

const origin = (code) => matrix.value[role.value]?.[code];
const isChanged = (code) => {
  const base = origin(code);
  return Boolean(base) && Boolean(base.allowed) !== Boolean(draft.value[code]);
};
const isOverridden = (code) => Boolean(origin(code)?.overridden) || isChanged(code);

const changes = computed(() => [...pages.value, ...apis.value]
  .filter((entry) => isChanged(entry.code))
  .map((entry) => ({ code: entry.code, allowed: Boolean(draft.value[entry.code]) })));
const dirty = computed(() => changes.value.length > 0);

const apiModules = computed(() => [...new Set(apis.value.map((entry) => entry.module))]);
const filteredApis = computed(() => {
  const keyword = filters.keyword.trim().toLowerCase();
  return apis.value.filter((entry) => {
    if (filters.module && entry.module !== filters.module) return false;
    if (!keyword) return true;
    return [entry.path, entry.name, entry.method, entry.module]
      .some((value) => String(value || '').toLowerCase().includes(keyword));
  });
});

function defaultLabel(entry) {
  const value = entry.default_roles;
  if (value === null || value === undefined) return t('所有登录用户');
  if (!value.length) return t('仅管理员');
  return value.map((item) => t(ROLE_LABEL[item] || item)).join('、');
}
const moduleLabel = (module) => t(MODULE_LABEL[module] || module);

function resetDraft() {
  const source = matrix.value[role.value] || {};
  const next = {};
  for (const entry of [...pages.value, ...apis.value]) next[entry.code] = Boolean(source[entry.code]?.allowed);
  draft.value = next;
}

async function load() {
  loading.value = true;
  try {
    const data = await get('/auth/permissions');
    roles.value = (data.roles || []).filter((item) => item !== 'admin');
    pages.value = data.pages || [];
    apis.value = data.apis || [];
    matrix.value = data.matrix || {};
    if (!roles.value.includes(role.value)) {
      role.value = roles.value.includes('store_clerk') ? 'store_clerk' : (roles.value[0] || '');
    }
    filters.module = '';
    resetDraft();
  } catch (error) {
    ElMessage.error(error.message || t('加载失败'));
  } finally {
    loading.value = false;
  }
}

async function save() {
  if (!changes.value.length) return;
  saving.value = true;
  try {
    await put('/auth/permissions', { role: role.value, updates: changes.value });
    ElMessage.success(t('已保存'));
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('保存失败'));
  } finally {
    saving.value = false;
  }
}

async function resetToDefault() {
  try {
    await ElMessageBox.confirm(
      t('确认恢复「{role}」的默认权限？已保存的调整将被清除。', { role: t(ROLE_LABEL[role.value] || role.value) }),
      t('提示'),
      { confirmButtonText: t('确认恢复'), cancelButtonText: t('取消'), type: 'warning' },
    );
  } catch { return; }
  saving.value = true;
  try {
    await put('/auth/permissions', { role: role.value, reset: true });
    ElMessage.success(t('已恢复默认'));
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('保存失败'));
  } finally {
    saving.value = false;
  }
}

function spanModule({ rowIndex, columnIndex }) {
  if (columnIndex !== 0) return { rowspan: 1, colspan: 1 };
  const data = filteredApis.value;
  if (rowIndex > 0 && data[rowIndex - 1].module === data[rowIndex].module) return { rowspan: 0, colspan: 0 };
  let span = 1;
  while (rowIndex + span < data.length && data[rowIndex + span].module === data[rowIndex].module) span += 1;
  return { rowspan: span, colspan: 1 };
}

onMounted(async () => {
  if (!Array.isArray(auth.user?.permissions)) await auth.refresh();
  await load();
});
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div class="page-title">{{ $t('权限管理') }}</div>
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <el-select v-model="role" style="width:180px" :placeholder="$t('请选择角色')" @change="resetDraft">
          <el-option v-for="item in roles" :key="item" :value="item" :label="$t(ROLE_LABEL[item] || item)" />
        </el-select>
        <el-button :disabled="!dirty || saving" @click="resetToDefault">{{ $t('恢复默认') }}</el-button>
        <el-button type="primary" :disabled="!dirty" :loading="saving" @click="save">{{ $t('保存') }}</el-button>
      </div>
    </div>

    <el-card shadow="never" style="margin-bottom:14px">
      <template #header>
        <div style="display:flex;justify-content:space-between;align-items:center">
          <b>{{ $t('页面权限') }}</b>
          <span class="muted">{{ $t('共 {count} 条', { count: pages.length }) }}</span>
        </div>
      </template>
      <el-table v-loading="loading" :data="pages" size="small" border max-height="38vh">
        <el-table-column :label="$t('模块')" width="130">
          <template #default="{ row }">{{ moduleLabel(row.module) }}</template>
        </el-table-column>
        <el-table-column prop="name" :label="$t('页面')" width="160">
          <template #default="{ row }">{{ $t(row.name) }}</template>
        </el-table-column>
        <el-table-column prop="code" :label="$t('权限码')" min-width="160" />
        <el-table-column :label="$t('开关')" width="90" align="center">
          <template #default="{ row }">
            <el-switch v-model="draft[row.code]" :disabled="!role" size="small" />
          </template>
        </el-table-column>
        <el-table-column :label="$t('状态')" width="110">
          <template #default="{ row }">
            <el-tag v-if="isChanged(row.code)" size="small" type="warning">{{ $t('已修改') }}</el-tag>
            <el-tag v-else-if="origin(row.code)?.overridden" size="small" type="info">{{ $t('已修改') }}</el-tag>
            <span v-else class="muted">{{ $t('默认') }}</span>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-card shadow="never">
      <template #header>
        <div style="display:flex;justify-content:space-between;align-items:center">
          <b>{{ $t('接口权限') }}</b>
          <span class="muted">{{ $t('共 {count} 条', { count: filteredApis.length }) }}</span>
        </div>
      </template>
      <div class="filters">
        <el-input v-model="filters.keyword" :placeholder="$t('接口 / 名称 / 模块')" clearable style="width:240px" />
        <el-select v-model="filters.module" :placeholder="$t('模块')" clearable style="width:160px">
          <el-option v-for="item in apiModules" :key="item" :value="item" :label="moduleLabel(item)" />
        </el-select>
      </div>
      <el-table v-loading="loading" :data="filteredApis" size="small" border max-height="46vh" :span-method="spanModule">
        <el-table-column :label="$t('模块')" width="120">
          <template #default="{ row }">{{ moduleLabel(row.module) }}</template>
        </el-table-column>
        <el-table-column :label="$t('接口')" min-width="240">
          <template #default="{ row }">
            <el-tag size="small" :type="row.method === 'GET' ? 'success' : row.method === 'DELETE' ? 'danger' : 'warning'">
              {{ row.method }}
            </el-tag>
            <span style="margin-left:6px">{{ row.path }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="name" :label="$t('名称')" min-width="200" show-overflow-tooltip />
        <el-table-column :label="$t('默认值')" min-width="150">
          <template #default="{ row }">{{ defaultLabel(row) }}</template>
        </el-table-column>
        <el-table-column :label="$t('开关')" width="90" align="center">
          <template #default="{ row }">
            <el-switch v-model="draft[row.code]" :disabled="!role" size="small" />
          </template>
        </el-table-column>
        <el-table-column :label="$t('修改标记')" width="110">
          <template #default="{ row }">
            <el-tag v-if="isChanged(row.code)" size="small" type="warning">{{ $t('已修改') }}</el-tag>
            <el-tag v-else-if="origin(row.code)?.overridden" size="small" type="info">{{ $t('已修改') }}</el-tag>
            <span v-else class="muted">{{ $t('默认') }}</span>
          </template>
        </el-table-column>
      </el-table>
    </el-card>
  </div>
</template>
