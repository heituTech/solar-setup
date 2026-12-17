<script setup>
import { onMounted, reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { get, patch } from '@/api/client';
import { money } from '@/utils/format';
import { t } from '@/i18n';
import ScrollTable from '@/components/ScrollTable.vue';

// 供应商自助页：只展示绑定供应商的产品主数据（不含销售价），可维护供货价（成本价）
const tableRef = ref(null);
const supplier = ref(null);
const filters = reactive({ keyword: '', status: '' });

const CATEGORY_LABEL = {
  module: '光伏组件',
  inverter: '逆变器',
  battery: '电池',
  bracket: '支架',
  cable: '线缆',
  distribution_box: '配电箱',
  other: '其他',
};
const categoryLabel = (value) => CATEGORY_LABEL[value] || value || '-';

function fetchPage({ page, page_size, sort_by, sort_order }) {
  const query = new URLSearchParams({ page, page_size });
  if (filters.keyword) query.set('keyword', filters.keyword);
  if (filters.status) query.set('status', filters.status);
  if (sort_by && sort_order) { query.set('sort_by', sort_by); query.set('sort_order', sort_order); }
  return get(`/supplier/products?${query.toString()}`);
}

function load() { tableRef.value?.reload(); }

const priceDialog = ref(false);
const priceSaving = ref(false);
const priceTarget = ref(null);
const priceForm = reactive({ cost_price: 0 });

function openPrice(row) {
  priceTarget.value = row;
  priceForm.cost_price = Number(row.pending_cost_price ?? row.cost_price ?? 0);
  priceDialog.value = true;
}

async function savePrice() {
  if (priceForm.cost_price === null || priceForm.cost_price < 0) {
    return ElMessage.warning(t('请输入有效的供货价'));
  }
  if (!priceTarget.value.pending_request_id
    && Number(priceForm.cost_price) === Number(priceTarget.value.cost_price)) {
    return ElMessage.warning(t('与当前供货价相同，无需提交'));
  }
  priceSaving.value = true;
  try {
    await patch(`/supplier/products/${priceTarget.value.id}/price`, { cost_price: priceForm.cost_price });
    ElMessage.success(t('供货价修改申请已提交，等待管理员审批'));
    priceDialog.value = false;
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('提交失败'));
  } finally {
    priceSaving.value = false;
  }
}

onMounted(async () => {
  try {
    const data = await get('/supplier/profile');
    supplier.value = data.supplier || null;
  } catch { /* 供应商信息加载失败不阻塞列表 */ }
});
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div class="page-title">
        {{ $t('供应商产品') }}
        <span v-if="supplier" class="supplier-name">（{{ supplier.name }}）</span>
      </div>
    </div>

    <div class="filters">
      <el-input v-model="filters.keyword" :placeholder="$t('编码 / 名称 / 品牌 / 型号')" clearable
        style="width:240px" @keyup.enter="load" />
      <el-select v-model="filters.status" :placeholder="$t('状态')" clearable style="width:120px" @change="load">
        <el-option :label="$t('启用')" value="active" />
        <el-option :label="$t('停用')" value="inactive" />
      </el-select>
      <el-button @click="load">{{ $t('查询') }}</el-button>
    </div>

    <ScrollTable ref="tableRef" :loader="fetchPage" height="calc(100vh - 320px)">
      <el-table-column prop="code" :label="$t('编码')" min-width="110" sortable="custom" />
      <el-table-column prop="name" :label="$t('产品名称')" min-width="200" sortable="custom" />
      <el-table-column prop="category" :label="$t('分类')" min-width="120" sortable="custom">
        <template #default="{ row }">{{ $t(categoryLabel(row.category)) }}</template>
      </el-table-column>
      <el-table-column prop="brand" :label="$t('品牌')" min-width="110" sortable="custom" />
      <el-table-column prop="model" :label="$t('型号')" min-width="140" sortable="custom" />
      <el-table-column prop="unit" :label="$t('单位')" width="80" sortable="custom" />
      <el-table-column prop="cost_price" :label="$t('供货价')" min-width="120" align="right" sortable="custom">
        <template #default="{ row }">{{ money(row.cost_price) }}</template>
      </el-table-column>
      <el-table-column :label="$t('审批状态')" min-width="150">
        <template #default="{ row }">
          <el-tag v-if="row.pending_request_id" size="small" type="warning">
            {{ $t('待审批') }} {{ money(row.pending_cost_price) }}
          </el-tag>
          <span v-else class="muted">-</span>
        </template>
      </el-table-column>
      <el-table-column prop="status" :label="$t('状态')" width="90" sortable="custom">
        <template #default="{ row }">
          <el-tag size="small" :type="row.status === 'active' ? 'success' : 'info'">
            {{ row.status === 'active' ? $t('启用') : $t('停用') }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="updated_at" :label="$t('更新时间')" min-width="160" sortable="custom" />
      <el-table-column :label="$t('操作')" width="120" class-name="col-actions" fixed="right">
        <template #default="{ row }">
          <el-button size="small" text type="primary" @click="openPrice(row)">{{ $t('维护价格') }}</el-button>
        </template>
      </el-table-column>
    </ScrollTable>

    <el-dialog v-model="priceDialog" :title="$t('提交供货价审批')" width="420px">
      <p v-if="priceTarget" class="muted">
        {{ priceTarget.code }} {{ priceTarget.name }}
      </p>
      <p v-if="priceTarget" class="muted">
        {{ $t('当前供货价') }}：{{ money(priceTarget.cost_price) }}
        <template v-if="priceTarget.pending_request_id">
          ｜{{ $t('待审批') }}：{{ money(priceTarget.pending_cost_price) }}
        </template>
      </p>
      <el-form label-width="90px" class="mt12">
        <el-form-item :label="$t('供货价')">
          <el-input-number v-model="priceForm.cost_price" :min="0" :precision="2" style="width:100%" />
        </el-form-item>
      </el-form>
      <p class="muted">{{ $t('提交后需管理员审批通过后生效') }}</p>
      <template #footer>
        <el-button @click="priceDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="priceSaving" @click="savePrice">{{ $t('提交审批') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.supplier-name {
  margin-left: 6px;
  font-size: 14px;
  font-weight: 400;
  color: var(--el-text-color-secondary);
}
.mb12 { margin-bottom: 12px; }
</style>
