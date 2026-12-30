<script setup>
import { onMounted, reactive, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { get, put } from '@/api/client';
import { money } from '@/utils/format';
import { t } from '@/i18n';
import ScrollTable from '@/components/ScrollTable.vue';

const tableRef = ref(null);
// 产品筛选器：产品名称 / 产品编码 / 产品分类 / 状态，多条件 AND 组合
const filters = reactive({ name: '', code: '', category: '', status: '' });
const categoryOptions = ref([]);
const dialog = ref(false);
const saving = ref(false);
const current = ref(null);
const form = reactive({ cost_price: 0, remark: '' });
let debounceTimer = null;

function fetchPage({ page, page_size, sort_by, sort_order }) {
  const query = new URLSearchParams({ page, page_size });
  const name = filters.name.trim();
  const code = filters.code.trim();
  if (name) query.set('name', name);
  if (code) query.set('code', code);
  if (filters.category) query.set('category', filters.category);
  if (filters.status) query.set('status', filters.status);
  if (sort_by && sort_order) { query.set('sort_by', sort_by); query.set('sort_order', sort_order); }
  return get(`/procurement/cost-prices?${query.toString()}`);
}
function load() {
  clearTimeout(debounceTimer);
  tableRef.value?.reload();
}
// 输入停止 300ms 后自动刷新列表（分类/状态为精确选择，立即刷新）
function scheduleLoad() {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => tableRef.value?.reload(), 300);
}
watch(() => [filters.name, filters.code], scheduleLoad);
watch(() => [filters.category, filters.status], load);

function resetFilters() {
  clearTimeout(debounceTimer);
  filters.name = '';
  filters.code = '';
  filters.category = '';
  filters.status = '';
  tableRef.value?.reload();
}

onMounted(async () => {
  try {
    const options = await get('/master/options');
    categoryOptions.value = (options.product_categories || [])
      .filter((item) => !['package', 'combination'].includes(item.value));
  } catch {
    categoryOptions.value = [];
  }
});

function openEdit(row) {
  current.value = row;
  form.cost_price = Number(row.cost_price || 0);
  form.remark = '';
  dialog.value = true;
}

// 项目开单价 = 成本价 / (1 - 项目毛利率)，项目毛利率由销售管理模块维护，本页不展示不编辑
function projectSalePrice(row) {
  const cost = Number(row?.cost_price || 0);
  if (cost <= 0) return null;
  const rate = Number(row?.project_margin_rate || 0);
  if (!Number.isFinite(rate) || rate <= 0 || rate >= 100) return null;
  return Math.round((cost / (1 - rate / 100)) * 100) / 100;
}

async function save() {
  const cost = Number(form.cost_price);
  if (!Number.isFinite(cost) || cost < 0) {
    return ElMessage.warning(t('请输入不低于 0 的成本价'));
  }
  saving.value = true;
  try {
    await put(`/procurement/cost-prices/${current.value.product_id}`, {
      cost_price: cost,
      remark: form.remark || undefined,
    });
    ElMessage.success(t('成本价已更新，零售价与项目开单价已自动联动重算'));
    dialog.value = false;
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('保存失败'));
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div class="page-title">{{ $t('成本价管理') }}</div>
    </div>

    <el-alert type="info" :closable="false" show-icon class="mb12"
      :title="$t('采购管理统一维护成本价：保存后将按销售管理维护的零售毛利率与项目毛利率，自动联动重算零售价与项目开单价。')" />

    <div class="filters cost-price-filters">
      <el-input v-model="filters.name" :placeholder="$t('产品名称（模糊）')" clearable class="cost-filter-item cost-filter-name" />
      <el-input v-model="filters.code" :placeholder="$t('产品编码（模糊）')" clearable class="cost-filter-item cost-filter-code" />
      <el-select v-model="filters.category" :placeholder="$t('产品分类')" clearable filterable
        class="cost-filter-item cost-filter-category">
        <el-option v-for="item in categoryOptions" :key="item.value" :value="item.value" :label="$t(item.label)" />
      </el-select>
      <el-select v-model="filters.status" :placeholder="$t('状态')" clearable class="cost-filter-item cost-filter-status">
        <el-option :label="$t('启用')" value="active" />
        <el-option :label="$t('停用')" value="inactive" />
      </el-select>
      <el-button type="primary" @click="load">{{ $t('查询') }}</el-button>
      <el-button @click="resetFilters">{{ $t('重置') }}</el-button>
    </div>

    <ScrollTable ref="tableRef" :loader="fetchPage" height="calc(100vh - 340px)">
      <el-table-column prop="code" :label="$t('编码')" min-width="110" sortable="custom" />
      <el-table-column prop="name" :label="$t('产品名称')" min-width="200" sortable="custom" />
      <el-table-column :label="$t('品牌 / 型号')" min-width="180">
        <template #default="{ row }">{{ [row.brand, row.model].filter(Boolean).join(' / ') || '-' }}</template>
      </el-table-column>
      <el-table-column :label="$t('供应商')" min-width="170">
        <template #default="{ row }">{{ row.supplier_name || '-' }}</template>
      </el-table-column>
      <el-table-column prop="cost_price" :label="$t('当前成本价')" min-width="120" align="right" sortable="custom">
        <template #default="{ row }">{{ money(row.cost_price) }}</template>
      </el-table-column>
      <el-table-column :label="$t('联动零售价')" min-width="120" align="right">
        <template #default="{ row }">{{ row.sale_price === null ? '-' : money(row.sale_price) }}</template>
      </el-table-column>
      <el-table-column :label="$t('联动项目开单价')" min-width="130" align="right">
        <template #default="{ row }">{{ projectSalePrice(row) === null ? '-' : money(projectSalePrice(row)) }}</template>
      </el-table-column>
      <el-table-column prop="updated_at" :label="$t('最近更新')" min-width="160" sortable="custom" />
      <el-table-column :label="$t('操作')" width="130" fixed="right">
        <template #default="{ row }">
          <el-button size="small" text type="primary" @click="openEdit(row)">{{ $t('维护成本价') }}</el-button>
        </template>
      </el-table-column>
    </ScrollTable>

    <el-dialog v-model="dialog" :title="$t('维护成本价')" width="480px">
      <el-form label-width="110px">
        <el-form-item :label="$t('产品')">
          <span>{{ current?.code }} {{ current?.name }}</span>
        </el-form-item>
        <el-form-item :label="$t('当前成本价')" required>
          <el-input-number v-model="form.cost_price" :min="0" :precision="2" style="width:100%" />
        </el-form-item>
        <el-form-item :label="$t('备注')">
          <el-input v-model="form.remark" maxlength="255" :placeholder="$t('选填，记录成本价调整说明')" />
        </el-form-item>
        <div class="muted">{{ $t('保存后采购管理输出最新成本价，销售管理将按零售毛利率与项目毛利率自动联动重算零售价与项目开单价。') }}</div>
      </el-form>
      <template #footer>
        <el-button @click="dialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="saving" @click="save">{{ $t('保存并联动零售价与项目开单价') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.mb12 { margin-bottom: 12px; }
.cost-price-filters { align-items: center; }
.cost-filter-name { width: 200px; }
.cost-filter-code { width: 170px; }
.cost-filter-category { width: 160px; }
.cost-filter-status { width: 120px; }

@media (max-width: 768px) {
  .cost-price-filters { gap: 8px; }
  .cost-price-filters .cost-filter-item,
  .cost-price-filters .el-button {
    width: 100%;
    margin-left: 0;
  }
}
</style>
