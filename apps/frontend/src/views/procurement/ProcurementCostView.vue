<script setup>
import { reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { get, put } from '@/api/client';
import { money } from '@/utils/format';
import { t } from '@/i18n';
import ScrollTable from '@/components/ScrollTable.vue';

const tableRef = ref(null);
const filters = reactive({ keyword: '', status: '' });
const dialog = ref(false);
const saving = ref(false);
const current = ref(null);
const form = reactive({ cost_price: 0, remark: '' });

function fetchPage({ page, page_size, sort_by, sort_order }) {
  const query = new URLSearchParams({ page, page_size, keyword: filters.keyword });
  if (filters.status) query.set('status', filters.status);
  if (sort_by && sort_order) { query.set('sort_by', sort_by); query.set('sort_order', sort_order); }
  return get(`/procurement/cost-prices?${query.toString()}`);
}
function load() { tableRef.value?.reload(); }

function openEdit(row) {
  current.value = row;
  form.cost_price = Number(row.cost_price || 0);
  form.remark = '';
  dialog.value = true;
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
    ElMessage.success(t('成本价已更新，销售价已自动重算'));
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
      :title="$t('采购管理统一维护成本价：保存后将自动同步至销售管理，并按销售毛利配置重算销售价。')" />

    <div class="filters">
      <el-input v-model="filters.keyword" :placeholder="$t('编码 / 产品名称 / 品牌 / 型号')" clearable
        style="width:260px" @keyup.enter="load" />
      <el-select v-model="filters.status" :placeholder="$t('状态')" clearable style="width:120px" @change="load">
        <el-option :label="$t('启用')" value="active" />
        <el-option :label="$t('停用')" value="inactive" />
      </el-select>
      <el-button @click="load">{{ $t('查询') }}</el-button>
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
      <el-table-column :label="$t('联动销售价')" min-width="120" align="right">
        <template #default="{ row }">{{ row.sale_price === null ? '-' : money(row.sale_price) }}</template>
      </el-table-column>
      <el-table-column :label="$t('定价方式')" min-width="130">
        <template #default="{ row }">
          <span v-if="row.margin_mode === 'amount'">{{ $t('固定毛利额') }}：{{ money(row.margin_amount) }}</span>
          <span v-else-if="row.margin_mode === 'rate'">{{ $t('毛利率') }}：{{ Number(row.margin_rate || 0) }}%</span>
          <span v-else>-</span>
        </template>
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
        <div class="muted">{{ $t('保存后采购管理输出最新成本价，销售管理将同步重算并确认销售价。') }}</div>
      </el-form>
      <template #footer>
        <el-button @click="dialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="saving" @click="save">{{ $t('保存并重算销售价') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.mb12 { margin-bottom: 12px; }
</style>
