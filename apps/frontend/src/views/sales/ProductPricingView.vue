<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { get, put } from '@/api/client';
import { money } from '@/utils/format';
import { MATERIAL_TAGS } from '@/utils/materialCategory';
import { t } from '@/i18n';
import ScrollTable from '@/components/ScrollTable.vue';

const tableRef = ref(null);
// 与产品主数据页面完全一致的筛选维度：关键字 / 分类 / 分类标签 / 状态 / 在售状态
const filters = reactive({ keyword: '', category: '', material_tag: '', status: '', sale_status: '' });
const options = ref({ product_categories: [] });
const dialog = ref(false);
const saving = ref(false);
const current = ref(null);
const form = reactive({ margin_mode: 'rate', margin_rate: 30, margin_amount: 0 });

const previewSale = computed(() => {
  const cost = Number(current.value?.cost_price || 0);
  if (form.margin_mode === 'amount') {
    return Math.round((cost + Number(form.margin_amount || 0)) * 100) / 100;
  }
  const rate = Number(form.margin_rate);
  if (!Number.isFinite(rate) || rate < 0 || rate >= 100) return 0;
  return Math.round((cost / (1 - rate / 100)) * 100) / 100;
});

async function loadOptions() {
  try {
    const data = await get('/master/options');
    options.value = { product_categories: (data && data.product_categories) || [] };
  } catch (error) {
    options.value = { product_categories: [] };
  }
}
onMounted(loadOptions);

function fetchPage({ page, page_size, sort_by, sort_order }) {
  const query = new URLSearchParams({ page, page_size, keyword: filters.keyword });
  if (filters.category) query.set('category', filters.category);
  if (filters.material_tag) query.set('material_tag', filters.material_tag);
  if (filters.status) query.set('status', filters.status);
  if (filters.sale_status) query.set('sale_status', filters.sale_status);
  if (sort_by && sort_order) { query.set('sort_by', sort_by); query.set('sort_order', sort_order); }
  return get(`/sales/product-pricing?${query.toString()}`);
}
function load() { tableRef.value?.reload(); }

function openConfig(row) {
  current.value = row;
  form.margin_mode = row.margin_mode === 'amount' ? 'amount' : 'rate';
  form.margin_rate = Number(row.margin_rate === null || row.margin_rate === undefined ? 30 : row.margin_rate);
  form.margin_amount = Number(row.margin_amount || 0);
  dialog.value = true;
}

async function save() {
  if (form.margin_mode === 'rate') {
    const rate = Number(form.margin_rate);
    if (!Number.isFinite(rate) || rate < 0 || rate >= 100) {
      return ElMessage.warning(t('毛利率需在 0（含）至 100（不含）之间'));
    }
  } else if (!Number.isFinite(Number(form.margin_amount)) || Number(form.margin_amount) < 0) {
    return ElMessage.warning(t('毛利额不能小于 0'));
  }
  saving.value = true;
  try {
    await put(`/sales/product-pricing/${current.value.product_id}`, {
      margin_mode: form.margin_mode,
      margin_rate: form.margin_mode === 'rate' ? Number(form.margin_rate) : undefined,
      margin_amount: form.margin_mode === 'amount' ? Number(form.margin_amount) : undefined,
    });
    ElMessage.success(t('销售价已自动核算并确认'));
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
      <div class="page-title">{{ $t('销售定价') }}</div>
    </div>

    <el-alert type="info" :closable="false" show-icon class="mb12"
      :title="$t('成本价自动同步采购管理；在此配置毛利率或固定毛利额后，系统自动核算并确认销售价。')" />

    <div class="filters">
      <el-input v-model="filters.keyword" :placeholder="$t('编码 / 名称 / 关键字')" clearable style="width:220px"
        @keyup.enter="load" />
      <el-select v-model="filters.category" :placeholder="$t('分类')" clearable style="width:140px" @change="load">
        <el-option v-for="item in options.product_categories.filter((c) => !['package', 'combination'].includes(c.value))"
          :key="item.value" :label="$t(item.label)" :value="item.value" />
      </el-select>
      <el-select v-model="filters.material_tag" :placeholder="$t('分类标签')" clearable style="width:140px" @change="load">
        <el-option v-for="item in MATERIAL_TAGS" :key="item.value" :label="$t(item.label)" :value="item.value" />
      </el-select>
      <el-select v-model="filters.status" :placeholder="$t('状态')" clearable style="width:110px" @change="load">
        <el-option :label="$t('启用')" value="active" />
        <el-option :label="$t('停用')" value="inactive" />
      </el-select>
      <el-select v-model="filters.sale_status" :placeholder="$t('在售状态')" clearable style="width:120px" @change="load">
        <el-option :label="$t('上架在售')" value="on_sale" />
        <el-option :label="$t('已下架')" value="off_sale" />
      </el-select>
      <el-button @click="load">{{ $t('查询') }}</el-button>
    </div>

    <ScrollTable ref="tableRef" :loader="fetchPage" height="calc(100vh - 340px)">
      <el-table-column prop="code" :label="$t('编码')" min-width="110" sortable="custom" />
      <el-table-column prop="name" :label="$t('产品名称')" min-width="200" sortable="custom" />
      <el-table-column :label="$t('品牌 / 型号')" min-width="170">
        <template #default="{ row }">{{ [row.brand, row.model].filter(Boolean).join(' / ') || '-' }}</template>
      </el-table-column>
      <el-table-column :label="$t('供应商')" min-width="160">
        <template #default="{ row }">{{ row.supplier_name || '-' }}</template>
      </el-table-column>
      <el-table-column prop="cost_price" :label="$t('采购成本价')" min-width="115" align="right" sortable="custom">
        <template #default="{ row }">{{ money(row.cost_price) }}</template>
      </el-table-column>
      <el-table-column :label="$t('毛利配置')" min-width="140">
        <template #default="{ row }">
          <span v-if="row.margin_mode === 'amount'">{{ $t('固定毛利额') }}：{{ money(row.margin_amount) }}</span>
          <span v-else>{{ $t('毛利率') }}：{{ Number(row.margin_rate || 0) }}%</span>
        </template>
      </el-table-column>
      <el-table-column prop="sale_price" :label="$t('销售价')" min-width="115" align="right" sortable="custom">
        <template #default="{ row }">{{ money(row.sale_price) }}</template>
      </el-table-column>
      <el-table-column :label="$t('核算时间')" min-width="160">
        <template #default="{ row }">{{ row.calculated_at || '-' }}</template>
      </el-table-column>
      <el-table-column :label="$t('操作')" width="130" fixed="right">
        <template #default="{ row }">
          <el-button size="small" text type="primary" @click="openConfig(row)">{{ $t('配置毛利') }}</el-button>
        </template>
      </el-table-column>
    </ScrollTable>

    <el-dialog v-model="dialog" :title="$t('配置销售毛利')" width="520px">
      <el-form label-width="110px">
        <el-form-item :label="$t('产品')">
          <span>{{ current?.code }} {{ current?.name }}</span>
        </el-form-item>
        <el-form-item :label="$t('采购成本价')">
          <b>{{ money(current?.cost_price || 0) }}</b>
        </el-form-item>
        <el-form-item :label="$t('定价方式')">
          <el-radio-group v-model="form.margin_mode">
            <el-radio value="rate">{{ $t('毛利率(%)') }}</el-radio>
            <el-radio value="amount">{{ $t('固定毛利额') }}</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item v-if="form.margin_mode === 'rate'" :label="$t('毛利率(%)')" required>
          <el-input-number v-model="form.margin_rate" :min="0" :max="99.99" :precision="2" style="width:220px" />
        </el-form-item>
        <el-form-item v-else :label="$t('固定毛利额')" required>
          <el-input-number v-model="form.margin_amount" :min="0" :precision="2" style="width:220px" />
        </el-form-item>
        <el-form-item :label="$t('核算销售价')">
          <b>{{ money(previewSale) }}</b>
          <span class="muted" style="margin-left:10px">
            {{ form.margin_mode === 'rate' ? t('售价 = 成本价 ÷（1 - 毛利率）') : t('售价 = 成本价 + 固定毛利额') }}
          </span>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="saving" @click="save">{{ $t('保存并确认销售价') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.mb12 { margin-bottom: 12px; }
</style>
