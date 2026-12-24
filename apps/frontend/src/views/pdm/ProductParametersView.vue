<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { get, post, patch, put, del } from '@/api/client';
import { t } from '@/i18n';
import ScrollTable from '@/components/ScrollTable.vue';

const activeTab = ref('definitions');
const categoryOptions = ref([]);
const options = ref({ product_categories: [] });

const DATA_TYPES = [
  { value: 'text', label: '文本' },
  { value: 'number', label: '数字' },
  { value: 'select', label: '单选' },
  { value: 'boolean', label: '布尔开关' },
];

// ---------------- 参数定义管理 ----------------
const defTableRef = ref(null);
const defFilters = reactive({ keyword: '', data_type: '', status: '' });

function fetchDefinitions({ page, page_size, sort_by, sort_order }) {
  const query = new URLSearchParams({ page, page_size });
  if (defFilters.keyword) query.set('keyword', defFilters.keyword);
  if (defFilters.data_type) query.set('data_type', defFilters.data_type);
  if (defFilters.status) query.set('status', defFilters.status);
  if (sort_by && sort_order) { query.set('sort_by', sort_by); query.set('sort_order', sort_order); }
  return get(`/pdm/parameter-definitions?${query.toString()}`);
}
function reloadDefinitions() { defTableRef.value?.reload(); }

const defDialog = ref(false);
const defSaving = ref(false);
const defEditingId = ref(null);
const defForm = ref({});

function blankDefinition() {
  return {
    code: '', spec_key: '', name: '', name_en: '', name_km: '',
    data_type: 'text', unit: '', validation_rules_text: '{}',
    is_required: false, sort_order: 100, status: 'active', description: '',
  };
}
function openDefCreate() {
  defEditingId.value = null;
  defForm.value = blankDefinition();
  defDialog.value = true;
}
function openDefEdit(row) {
  defEditingId.value = row.id;
  const rules = row.validation_rules && Object.keys(row.validation_rules).length
    ? JSON.stringify(row.validation_rules, null, 2) : '{}';
  defForm.value = {
    code: row.code || '', spec_key: row.spec_key || '', name: row.name || '',
    name_en: row.name_en || '', name_km: row.name_km || '', data_type: row.data_type || 'text',
    unit: row.unit || '', validation_rules_text: rules, is_required: Boolean(row.is_required),
    sort_order: Number(row.sort_order) || 0, status: row.status || 'active', description: row.description || '',
  };
  defDialog.value = true;
}
async function saveDefinition() {
  const form = defForm.value;
  if (!form.code || !form.name) return ElMessage.warning(t('请填写参数标识和参数名称'));
  let rules;
  try {
    rules = JSON.parse(String(form.validation_rules_text || '{}').trim() || '{}');
    if (!rules || typeof rules !== 'object' || Array.isArray(rules)) throw new Error('invalid');
  } catch {
    return ElMessage.warning(t('校验规则需为合法的 JSON 对象'));
  }
  const payload = {
    code: form.code,
    spec_key: form.spec_key || null,
    name: form.name,
    name_en: form.name_en || null,
    name_km: form.name_km || null,
    data_type: form.data_type,
    unit: form.unit || null,
    validation_rules: rules,
    is_required: Boolean(form.is_required),
    sort_order: Number(form.sort_order) || 0,
    status: form.status,
    description: form.description || null,
  };
  defSaving.value = true;
  try {
    if (defEditingId.value) await patch(`/pdm/parameter-definitions/${defEditingId.value}`, payload);
    else await post('/pdm/parameter-definitions', payload);
    ElMessage.success(t('已保存'));
    defDialog.value = false;
    reloadDefinitions();
    await loadAllDefinitions();
  } catch (error) {
    ElMessage.error(definitionErrorMessage(error));
  } finally {
    defSaving.value = false;
  }
}
function definitionErrorMessage(error) {
  if (!error) return t('保存失败');
  if (error.code === 'parameter_code_exists') return t('参数标识已存在');
  if (error.code === 'parameter_values_conflict') return t('参数规则与已有产品参数值冲突，请先调整存量参数值');
  if (error.code === 'parameter_in_use') return t('该参数已被产品使用，不能删除');
  if (error.code === 'duplicate_spec_key_in_template') return t('模板中存在重复的兼容字段映射');
  if (error.code === 'invalid_validation_rules') return t('校验规则格式不正确');
  if (error.code === 'invalid_parameter_code') return t('参数标识需以字母开头，仅包含字母、数字、下划线');
  if (error.code === 'invalid_spec_key') return t('兼容字段键需以字母开头，仅包含字母、数字、下划线');
  return error.message || t('操作失败');
}
async function deleteDefinition(row) {
  try {
    await ElMessageBox.confirm(t('确认删除参数「{name}」？', { name: row.name }), t('提示'), { type: 'warning' });
  } catch { return; }
  try {
    await del(`/pdm/parameter-definitions/${row.id}`);
    ElMessage.success(t('已删除'));
    reloadDefinitions();
    await loadAllDefinitions();
    if (templateCategory.value) await loadTemplate(templateCategory.value);
  } catch (error) {
    ElMessage.error(definitionErrorMessage(error));
  }
}

// ---------------- 品类参数模板配置 ----------------
const allDefinitions = ref([]);
const templateCategory = ref('');
const boundIds = ref([]);
const templateLoading = ref(false);
const templateSaving = ref(false);
const transferData = computed(() => allDefinitions.value.map((item) => ({
  key: item.id,
  label: `${item.name}（${item.code}${item.status === 'inactive' ? ' / ' + t('停用') : ''}）`,
})));
const selectedCategoryLabel = computed(() => {
  const found = options.value.product_categories.find((item) => item.value === templateCategory.value);
  return found ? found.label : templateCategory.value;
});

async function loadAllDefinitions() {
  const res = await get('/pdm/parameter-definitions?all=1&include_inactive=1');
  allDefinitions.value = (res && res.items) || [];
}
async function loadTemplate(category) {
  if (!category) { boundIds.value = []; return; }
  templateLoading.value = true;
  try {
    const res = await get(`/pdm/categories/${encodeURIComponent(category)}/parameters?include_inactive=1`);
    boundIds.value = ((res && res.parameters) || []).map((item) => item.id);
  } catch (error) {
    boundIds.value = [];
    ElMessage.error(error.message || t('加载品类参数模板失败'));
  } finally {
    templateLoading.value = false;
  }
}
async function onTemplateCategoryChange() {
  await loadTemplate(templateCategory.value);
}
async function saveTemplate() {
  if (!templateCategory.value) return ElMessage.warning(t('请选择品类'));
  templateSaving.value = true;
  try {
    const res = await put(`/pdm/categories/${encodeURIComponent(templateCategory.value)}/parameters`, {
      parameter_ids: boundIds.value,
    });
    boundIds.value = ((res && res.parameters) || []).map((item) => item.id);
    ElMessage.success(t('品类参数模板已保存'));
  } catch (error) {
    ElMessage.error(definitionErrorMessage(error));
  } finally {
    templateSaving.value = false;
  }
}

async function loadOptions() {
  options.value = await get('/master/options');
  categoryOptions.value = options.value.product_categories || [];
  if (!templateCategory.value && categoryOptions.value.length) {
    templateCategory.value = categoryOptions.value[0].value;
    await loadTemplate(templateCategory.value);
  }
}

onMounted(async () => {
  await loadOptions();
  await loadAllDefinitions();
});
</script>

<template>
  <div class="page product-parameters-page">
    <div class="page-header">
      <div class="page-title">{{ $t('产品参数管理') }}</div>
    </div>

    <el-tabs v-model="activeTab" type="border-card">
      <el-tab-pane :label="$t('参数定义')" name="definitions">
        <div class="filters">
          <el-input v-model="defFilters.keyword" :placeholder="$t('参数标识 / 名称 / 兼容字段')" clearable
            style="width:240px" @keyup.enter="reloadDefinitions" />
          <el-select v-model="defFilters.data_type" :placeholder="$t('参数类型')" clearable style="width:140px"
            @change="reloadDefinitions">
            <el-option v-for="item in DATA_TYPES" :key="item.value" :label="$t(item.label)" :value="item.value" />
          </el-select>
          <el-select v-model="defFilters.status" :placeholder="$t('状态')" clearable style="width:120px"
            @change="reloadDefinitions">
            <el-option :label="$t('启用')" value="active" />
            <el-option :label="$t('停用')" value="inactive" />
          </el-select>
          <el-button type="primary" @click="reloadDefinitions">{{ $t('查询') }}</el-button>
          <el-button @click="openDefCreate">+ {{ $t('新增参数') }}</el-button>
        </div>
        <ScrollTable ref="defTableRef" :loader="fetchDefinitions" height="calc(100vh - 360px)">
          <el-table-column prop="code" :label="$t('参数标识')" min-width="170" sortable="custom" />
          <el-table-column prop="name" :label="$t('参数名称')" min-width="150" sortable="custom" />
          <el-table-column prop="spec_key" :label="$t('兼容字段键')" min-width="140">
            <template #default="{ row }">{{ row.spec_key || '-' }}</template>
          </el-table-column>
          <el-table-column prop="data_type" :label="$t('参数类型')" min-width="100" sortable="custom">
            <template #default="{ row }">
              {{ $t((DATA_TYPES.find((item) => item.value === row.data_type) || {}).label || row.data_type) }}
            </template>
          </el-table-column>
          <el-table-column :label="$t('校验规则')" min-width="180">
            <template #default="{ row }">
              <span class="muted">{{ row.validation_rules && Object.keys(row.validation_rules).length
                ? JSON.stringify(row.validation_rules) : '-' }}</span>
            </template>
          </el-table-column>
          <el-table-column :label="$t('是否必填')" width="90" align="center">
            <template #default="{ row }">{{ row.is_required ? $t('是') : $t('否') }}</template>
          </el-table-column>
          <el-table-column :label="$t('绑定品类数')" width="100" align="center">
            <template #default="{ row }">{{ row.bound_category_count || 0 }}</template>
          </el-table-column>
          <el-table-column :label="$t('状态')" width="90" align="center">
            <template #default="{ row }">
              <el-tag size="small" :type="row.status === 'active' ? 'success' : 'info'">
                {{ row.status === 'active' ? $t('启用') : $t('停用') }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column :label="$t('操作')" width="150" class-name="col-actions" fixed="right">
            <template #default="{ row }">
              <el-button size="small" text type="primary" @click="openDefEdit(row)">{{ $t('编辑') }}</el-button>
              <el-button size="small" text type="danger" @click="deleteDefinition(row)">{{ $t('删除') }}</el-button>
            </template>
          </el-table-column>
        </ScrollTable>
      </el-tab-pane>

      <el-tab-pane :label="$t('品类参数模板')" name="templates">
        <div class="template-toolbar">
          <span class="muted">{{ $t('品类') }}</span>
          <el-select v-model="templateCategory" style="width:200px" @change="onTemplateCategoryChange">
            <el-option v-for="item in categoryOptions" :key="item.value" :label="$t(item.label)" :value="item.value" />
          </el-select>
          <el-button type="primary" :loading="templateSaving" :disabled="!templateCategory" @click="saveTemplate">
            {{ $t('保存模板') }}
          </el-button>
          <span class="muted">{{ $t('仅模板中已绑定的参数会在该品类产品录入/编辑时展示') }}</span>
        </div>
        <div v-loading="templateLoading" class="transfer-wrap">
          <el-transfer
            v-model="boundIds"
            :data="transferData"
            :titles="[$t('可用参数'), $t('已绑定参数')]"
            filterable
            :filter-placeholder="$t('搜索参数')"
            :props="{ key: 'key', label: 'label' }"
          />
        </div>
        <div class="muted template-tips">
          {{ $t('当前品类') }}：{{ $t(selectedCategoryLabel) }}；{{ $t('已绑定 {count} 个参数', { count: boundIds.length }) }}
        </div>
      </el-tab-pane>
    </el-tabs>

    <el-dialog v-model="defDialog" :title="$t(`${defEditingId ? '编辑' : '新增'}参数`)"
      width="760px" :close-on-click-modal="false">
      <el-form label-width="120px">
        <el-row :gutter="12">
          <el-col :xs="24" :sm="12">
            <el-form-item :label="$t('参数标识')" required>
              <el-input v-model="defForm.code" maxlength="80" :placeholder="$t('例如 inverter__rated_kw')" />
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12">
            <el-form-item :label="$t('兼容字段键')">
              <el-input v-model="defForm.spec_key" maxlength="80" placeholder="rated_kw" />
            </el-form-item>
          </el-col>
        </el-row>
        <el-row :gutter="12">
          <el-col :xs="24" :sm="12">
            <el-form-item :label="$t('参数名称')" required><el-input v-model="defForm.name" maxlength="160" /></el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12">
            <el-form-item :label="$t('英文名称')"><el-input v-model="defForm.name_en" maxlength="160" /></el-form-item>
          </el-col>
        </el-row>
        <el-row :gutter="12">
          <el-col :xs="24" :sm="12">
            <el-form-item :label="$t('高棉语名称')"><el-input v-model="defForm.name_km" maxlength="160" /></el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12">
            <el-form-item :label="$t('参数类型')" required>
              <el-select v-model="defForm.data_type" style="width:100%">
                <el-option v-for="item in DATA_TYPES" :key="item.value" :label="$t(item.label)" :value="item.value" />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>
        <el-row :gutter="12">
          <el-col :xs="24" :sm="8">
            <el-form-item :label="$t('单位')"><el-input v-model="defForm.unit" maxlength="30" /></el-form-item>
          </el-col>
          <el-col :xs="24" :sm="8">
            <el-form-item :label="$t('排序')">
              <el-input-number v-model="defForm.sort_order" :min="0" :precision="0" style="width:100%" />
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="8">
            <el-form-item :label="$t('是否必填')"><el-switch v-model="defForm.is_required" /></el-form-item>
          </el-col>
        </el-row>
        <el-row :gutter="12">
          <el-col :xs="24" :sm="12">
            <el-form-item :label="$t('状态')">
              <el-radio-group v-model="defForm.status">
                <el-radio value="active">{{ $t('启用') }}</el-radio>
                <el-radio value="inactive">{{ $t('停用') }}</el-radio>
              </el-radio-group>
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12">
            <el-form-item :label="$t('说明')"><el-input v-model="defForm.description" maxlength="255" /></el-form-item>
          </el-col>
        </el-row>
        <el-form-item :label="$t('校验规则')">
          <el-input v-model="defForm.validation_rules_text" type="textarea" :rows="6"
            placeholder='{"min":0,"max":100,"minLength":1,"maxLength":20,"pattern":"^[A-Za-z0-9-]+$","options":["A","B"],"integer":true}' />
          <div class="muted" style="margin-top:4px;line-height:1.5">
            {{ $t('JSON 对象可选字段：min/max（数字范围）、minLength/maxLength（文本长度）、pattern（正则）、options（单选项）、integer（是否整数）') }}
          </div>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="defDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="defSaving" @click="saveDefinition">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.product-parameters-page .filters { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
.product-parameters-page .template-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-bottom: 12px; }
.product-parameters-page .transfer-wrap { min-height: 320px; }
.product-parameters-page .template-tips { margin-top: 10px; }
@media (max-width: 768px) {
  .product-parameters-page .filters > * { width: 100% !important; }
  .product-parameters-page .template-toolbar > * { width: 100% !important; }
  .product-parameters-page .transfer-wrap { overflow-x: auto; }
}
</style>
