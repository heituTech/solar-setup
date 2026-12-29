<script setup>
import { reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { get, post } from '@/api/client';
import { money } from '@/utils/format';
import { t } from '@/i18n';
import ScrollTable from '@/components/ScrollTable.vue';

const tableRef = ref(null);
const filters = reactive({ status: 'pending', keyword: '' });

const STATUS_OPTIONS = [
  { value: 'pending', label: '待审批' },
  { value: 'approved', label: '已通过' },
  { value: 'rejected', label: '已驳回' },
];
const STATUS_TAG = { pending: 'warning', approved: 'success', rejected: 'danger' };
const STATUS_LABEL = { pending: '待审批', approved: '已通过', rejected: '已驳回' };

function fetchPage({ page, page_size }) {
  const query = new URLSearchParams({ page, page_size, status: filters.status });
  if (filters.keyword) query.set('keyword', filters.keyword);
  return get(`/pdm/supplier-price-requests?${query.toString()}`);
}

function load() { tableRef.value?.reload(); }

async function approve(row) {
  try {
    await ElMessageBox.confirm(
      t('审批通过后将更新产品供货价（成本价），不会修改任何门店的销售价。确认通过？'),
      t('提示'), { type: 'warning', confirmButtonText: t('通过'), cancelButtonText: t('取消') }
    );
  } catch { return; }
  try {
    await post(`/pdm/supplier-price-requests/${row.id}/approve`, {});
    ElMessage.success(t('已通过审批'));
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('操作失败'));
  }
}

async function reject(row) {
  let note;
  try {
    const result = await ElMessageBox.prompt(t('请输入驳回原因'), t('驳回'), {
      confirmButtonText: t('驳回'),
      cancelButtonText: t('取消'),
      inputPlaceholder: t('驳回原因'),
      inputValidator: (value) => Boolean(String(value || '').trim()) || t('请输入驳回原因'),
    });
    note = result.value;
  } catch { return; }
  try {
    await post(`/pdm/supplier-price-requests/${row.id}/reject`, { note });
    ElMessage.success(t('已驳回申请'));
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('操作失败'));
  }
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div class="page-title">{{ $t('供货价审批') }}</div>
    </div>

    <el-alert type="info" :closable="false" show-icon class="mb12"
      :title="$t('审批只更新供货价（成本价），不会修改任何门店的销售价；销售价请在「销售管理 → 销售状态和价格」中维护。')" />

    <div class="filters">
      <el-input v-model="filters.keyword" :placeholder="$t('编码 / 产品名称 / 供应商')" clearable
        style="width:240px" @keyup.enter="load" />
      <el-select v-model="filters.status" style="width:140px" @change="load">
        <el-option v-for="item in STATUS_OPTIONS" :key="item.value" :value="item.value" :label="$t(item.label)" />
      </el-select>
      <el-button @click="load">{{ $t('查询') }}</el-button>
    </div>

    <ScrollTable ref="tableRef" :loader="fetchPage" height="calc(100vh - 320px)">
      <el-table-column prop="code" :label="$t('编码')" min-width="110" />
      <el-table-column prop="name" :label="$t('产品名称')" min-width="200" />
      <el-table-column :label="$t('供应商')" min-width="180">
        <template #default="{ row }">{{ row.supplier_code }} {{ row.supplier_name }}</template>
      </el-table-column>
      <el-table-column prop="cost_price" :label="$t('当前供货价')" min-width="120" align="right">
        <template #default="{ row }">{{ money(row.cost_price) }}</template>
      </el-table-column>
      <el-table-column prop="requested_cost_price" :label="$t('申请供货价')" min-width="120" align="right">
        <template #default="{ row }">{{ money(row.requested_cost_price) }}</template>
      </el-table-column>
      <el-table-column prop="requested_by_name" :label="$t('申请人')" min-width="120" />
      <el-table-column prop="requested_at" :label="$t('申请时间')" min-width="160" />
      <el-table-column :label="$t('审批状态')" width="110">
        <template #default="{ row }">
          <el-tag size="small" :type="STATUS_TAG[row.status] || 'info'">{{ $t(STATUS_LABEL[row.status] || row.status) }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column :label="$t('驳回原因')" min-width="160">
        <template #default="{ row }">{{ row.review_note || '-' }}</template>
      </el-table-column>
      <el-table-column :label="$t('操作')" width="150" fixed="right">
        <template #default="{ row }">
          <template v-if="row.status === 'pending'">
            <el-button size="small" text type="success" @click="approve(row)">{{ $t('通过') }}</el-button>
            <el-button size="small" text type="danger" @click="reject(row)">{{ $t('驳回') }}</el-button>
          </template>
          <span v-else class="muted">-</span>
        </template>
      </el-table-column>
    </ScrollTable>
  </div>
</template>

<style scoped>
.mb12 { margin-bottom: 12px; }
</style>
