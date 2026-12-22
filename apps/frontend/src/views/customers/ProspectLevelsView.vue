<script setup>
import { onMounted, reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { get, post, patch, del } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { state, t } from '@/i18n';
import ScrollTable from '@/components/ScrollTable.vue';

const auth = useAuthStore();
const tableRef = ref(null);
const filters = reactive({ keyword: '', status: '' });
const dialog = ref(false);
const editingId = ref(null);
const saving = ref(false);
const form = ref({});
const availablePackages = ref([]);
const packagesLoading = ref(false);

async function loadAvailablePackages() {
  packagesLoading.value = true;
  try {
    const data = await get('/project/prospect-levels/package-options');
    availablePackages.value = data.items || [];
  } catch (error) {
    ElMessage.error(error.message || t('操作失败'));
  } finally {
    packagesLoading.value = false;
  }
}

function localizedPackageName(pkg) {
  if (!pkg) return '';
  if (String(state.locale).startsWith('km')) return pkg.name_km || pkg.name_en || pkg.name;
  if (String(state.locale).startsWith('en')) return pkg.name_en || pkg.name;
  return pkg.name;
}

function packageLabel(code) {
  if (!code) return '';
  const pkg = availablePackages.value.find((item) => item.code === code);
  return pkg ? `${pkg.code} ${localizedPackageName(pkg)}` : code;
}

function fetchPage({ page, page_size, sort_by, sort_order }) {
  const params = new URLSearchParams({ page, page_size, keyword: filters.keyword });
  if (filters.status) params.set('status', filters.status);
  if (sort_by && sort_order) { params.set('sort_by', sort_by); params.set('sort_order', sort_order); }
  return get(`/project/prospect-levels?${params.toString()}`);
}

function load() { tableRef.value?.reload(); }

// 等级名称随界面语言切换：中 / 英 / 高棉
function levelName(row) {
  if (String(state.locale).startsWith('km')) return row.name_km || row.name;
  if (String(state.locale).startsWith('en')) return row.name_en || row.name;
  return row.name;
}

// 等级描述随界面语言切换：中 / 英 / 高棉
function levelDescription(row) {
  if (String(state.locale).startsWith('km')) return row.description_km || row.description;
  if (String(state.locale).startsWith('en')) return row.description || row.description_zh;
  return row.description_zh || row.description;
}

function resetForm(row) {
  form.value = {
    name: row?.name || '',
    name_en: row?.name_en || '',
    name_km: row?.name_km || '',
    description: row?.description || '',
    description_zh: row?.description_zh || '',
    description_km: row?.description_km || '',
    min_score: row?.min_score ?? null,
    max_score: row?.max_score ?? null,
    recommended_package: row?.recommended_package || '',
    response_hours: row?.response_hours ?? null,
    schedule_policy: row?.schedule_policy || '',
    sort: row?.sort ?? 0,
    status: row?.status || 'active',
  };
}

function openCreate() {
  editingId.value = null;
  resetForm(null);
  loadAvailablePackages();
  dialog.value = true;
}

function openEdit(row) {
  editingId.value = row.id;
  resetForm(row);
  loadAvailablePackages();
  dialog.value = true;
}

async function save() {
  if (!String(form.value.name || '').trim()) return ElMessage.warning(t('请填写等级名称'));
  if (form.value.min_score !== null && form.value.min_score !== undefined
    && form.value.max_score !== null && form.value.max_score !== undefined
    && Number(form.value.min_score) > Number(form.value.max_score)) {
    return ElMessage.warning(t('最低分不能高于最高分'));
  }
  if (form.value.recommended_package
    && !availablePackages.value.some((pkg) => pkg.code === form.value.recommended_package)) {
    return ElMessage.warning(t('推荐套餐不存在或已下架，请重新选择'));
  }
  const payload = {
    ...form.value,
    recommended_package: form.value.recommended_package || null,
  };
  saving.value = true;
  try {
    if (editingId.value) await patch(`/project/prospect-levels/${editingId.value}`, payload);
    else await post('/project/prospect-levels', payload);
    ElMessage.success(t('已保存'));
    dialog.value = false;
    await load();
  } catch (error) {
    if (error.code === 'prospect_level_exists') ElMessage.error(t('等级名称已存在'));
    else if (error.code === 'invalid_recommended_package') ElMessage.error(t('推荐套餐不存在或已下架，请重新选择'));
    else ElMessage.error(error.message || t('保存失败'));
  } finally {
    saving.value = false;
  }
}

onMounted(loadAvailablePackages);

async function remove(row) {
  try {
    await ElMessageBox.confirm(
      t('确认删除等级「{name}」？删除后不可恢复。', { name: row.name }),
      t('删除等级'),
      { confirmButtonText: t('确认删除'), cancelButtonText: t('取消'), type: 'warning' },
    );
  } catch { return; }
  try {
    await del(`/project/prospect-levels/${row.id}`);
    ElMessage.success(t('已删除'));
    await load();
  } catch (error) {
    ElMessage.error(
      error.code === 'prospect_level_in_use'
        ? t('该等级已被商机使用，无法删除')
        : (error.message || t('删除失败')),
    );
  }
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div class="page-title">{{ $t('商机等级') }}</div>
      <el-button v-if="auth.isAdmin" type="primary" @click="openCreate">+ {{ $t('新增等级') }}</el-button>
    </div>
    <div class="filters">
      <el-input
        v-model="filters.keyword"
        :placeholder="$t('等级名称 / 描述 / 编码')"
        clearable style="width:240px" @keyup.enter="load"
      />
      <el-select v-model="filters.status" clearable style="width:140px" :placeholder="$t('状态')" @change="load">
        <el-option :label="$t('启用')" value="active" />
        <el-option :label="$t('停用')" value="inactive" />
      </el-select>
      <el-button @click="load">{{ $t('查询') }}</el-button>
    </div>

    <ScrollTable ref="tableRef" :loader="fetchPage" height="calc(100vh - 300px)">
      <el-table-column prop="code" :label="$t('编码')" width="100" sortable="custom" />
      <el-table-column prop="name" :label="$t('等级名称')" min-width="190" sortable="custom">
        <template #default="{ row }">{{ levelName(row) }}</template>
      </el-table-column>
      <el-table-column :label="$t('问卷分数区间')" width="130" align="center">
        <template #default="{ row }">
          {{ row.min_score !== null && row.min_score !== undefined ? `${row.min_score} - ${row.max_score}` : '-' }}
        </template>
      </el-table-column>
      <el-table-column prop="recommended_package" :label="$t('推荐套餐')" min-width="220" show-overflow-tooltip>
        <template #default="{ row }">{{ packageLabel(row.recommended_package) || '-' }}</template>
      </el-table-column>
      <el-table-column :label="$t('响应时长')" width="100" align="center">
        <template #default="{ row }">{{ row.response_hours ? `${row.response_hours}h` : '-' }}</template>
      </el-table-column>
      <el-table-column :label="$t('等级描述')" min-width="320" class-name="col-desc">
        <template #default="{ row }">{{ levelDescription(row) }}</template>
      </el-table-column>
      <el-table-column prop="prospect_count" :label="$t('商机数量')" width="100" align="right" sortable="custom" />
      <el-table-column prop="sort" :label="$t('排序')" width="90" align="right" sortable="custom" />
      <el-table-column prop="status" :label="$t('状态')" width="90" sortable="custom">
        <template #default="{ row }">
          <el-tag size="small" :type="row.status === 'active' ? 'success' : 'info'">
            {{ $t(row.status === 'active' ? '启用' : '停用') }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="created_at" :label="$t('创建时间')" min-width="160" sortable="custom" />
      <el-table-column v-if="auth.isAdmin" :label="$t('操作')" width="140" class-name="col-actions" fixed="right">
        <template #default="{ row }">
          <el-button size="small" text type="primary" @click="openEdit(row)">{{ $t('编辑') }}</el-button>
          <el-button size="small" text type="danger" @click="remove(row)">{{ $t('删除') }}</el-button>
        </template>
      </el-table-column>
    </ScrollTable>

    <el-dialog v-model="dialog" :title="$t(editingId ? '编辑等级' : '新增等级')" width="640px">
      <el-form label-position="top">
        <el-form-item :label="$t('等级名称')" required>
          <el-input v-model="form.name" :placeholder="$t('例如：A级高价值商机')" maxlength="80" />
        </el-form-item>
        <el-form-item :label="$t('英文名称')">
          <el-input v-model="form.name_en" placeholder="Grade A - High-Value Opportunity" maxlength="120" />
        </el-form-item>
        <el-form-item :label="$t('高棉语名称')">
          <el-input v-model="form.name_km" maxlength="120" />
        </el-form-item>
        <div class="range-row">
          <el-form-item :label="$t('问卷最低分')">
            <el-input-number v-model="form.min_score" :min="0" :max="100" :precision="0" style="width:100%" />
          </el-form-item>
          <el-form-item :label="$t('问卷最高分')">
            <el-input-number v-model="form.max_score" :min="0" :max="100" :precision="0" style="width:100%" />
          </el-form-item>
          <el-form-item :label="$t('响应时长（小时）')">
            <el-input-number v-model="form.response_hours" :min="0" :max="720" :precision="0" style="width:100%" />
          </el-form-item>
        </div>
        <div class="score-hint">{{ $t('分数区间对应线索问卷总分（0-100），保存后自动重算所有商机等级') }}</div>
        <el-form-item :label="$t('推荐套餐')">
          <el-select v-model="form.recommended_package" clearable filterable style="width:100%"
            :loading="packagesLoading" :placeholder="$t('请选择当前在售套餐')"
            :no-data-text="$t('暂无可用套餐')">
            <el-option v-for="pkg in availablePackages" :key="pkg.code" :label="packageLabel(pkg.code)" :value="pkg.code" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('排期策略')">
          <el-input v-model="form.schedule_policy" maxlength="255" />
        </el-form-item>
        <el-form-item :label="$t('中文描述')">
          <el-input v-model="form.description_zh" type="textarea" :rows="2" maxlength="500" show-word-limit />
        </el-form-item>
        <el-form-item :label="$t('英文描述')">
          <el-input
            v-model="form.description"
            type="textarea" :rows="2" maxlength="500" show-word-limit
            placeholder="Priority survey and installation; 24-hour response; priority after-sales service."
          />
        </el-form-item>
        <el-form-item :label="$t('高棉语描述')">
          <el-input v-model="form.description_km" type="textarea" :rows="2" maxlength="500" show-word-limit />
        </el-form-item>
        <el-form-item :label="$t('排序')">
          <el-input-number v-model="form.sort" :min="0" :precision="0" style="width:100%" />
        </el-form-item>
        <el-form-item :label="$t('状态')">
          <el-select v-model="form.status" style="width:100%">
            <el-option :label="$t('启用')" value="active" />
            <el-option :label="$t('停用')" value="inactive" />
          </el-select>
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
.range-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0 12px;
}
.score-hint {
  margin: -8px 0 14px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.5;
}
/* 等级描述完整展示，超长自动换行 */
:deep(.el-table .col-desc .cell) {
  white-space: pre-wrap !important;
  word-break: break-word;
  line-height: 1.5;
}
</style>
