<script setup>
import { onMounted, reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { get, post } from '@/api/client';
import { t } from '@/i18n';
import { money, PAY_STATUS, paymentMethodLabel } from '@/utils/format';
import { useAuthStore } from '@/stores/auth';
import ScrollTable from '@/components/ScrollTable.vue';

const auth = useAuthStore();

const tab = ref('receivables');
const summary = ref({ outstanding_total: 0, overdue_count: 0, receipts_today: { amount: 0, count: 0 } });
const options = ref({ payment_methods: [] });
const receivables = reactive({ status: '', overdue: '', keyword: '' });
const receipts = reactive({ keyword: '' });
const receivablesTableRef = ref(null);
const receiptsTableRef = ref(null);

async function loadSummary() { summary.value = await get('/finance/summary'); }
function fetchReceivables({ page, page_size, sort_by, sort_order }) {
  const params = new URLSearchParams({
    page, page_size, status: receivables.status, overdue: receivables.overdue, keyword: receivables.keyword,
  });
  if (sort_by && sort_order) { params.set('sort_by', sort_by); params.set('sort_order', sort_order); }
  return get(`/finance/receivables?${params.toString()}`);
}
function fetchReceipts({ page, page_size, sort_by, sort_order }) {
  const params = new URLSearchParams({ page, page_size, keyword: receipts.keyword });
  if (sort_by && sort_order) { params.set('sort_by', sort_by); params.set('sort_order', sort_order); }
  return get(`/finance/receipts?${params.toString()}`);
}
function loadReceivables() { receivablesTableRef.value?.reload(); }
function loadReceipts() { receiptsTableRef.value?.reload(); }

const dialog = ref(false);
const form = reactive({ receivable_id: null, amount: 0, method: 'bank', received_at: '', remark: '' });
const RECEIPT_ERRORS = {
  receipt_not_found: '收款单不存在',
  receipt_already_confirmed: '该收款单已确认',
  receipt_manager_confirm_only: '仅销售经理可确认收款',
  over_receipt: '收款金额超过应收余额',
  receivable_already_paid: '该应收已结清',
  receivable_not_found: '应收单不存在',
  invalid_amount: '收款金额无效',
  receivable_required: '缺少应收单',
  receipt_finance_only: '仅公司财务或系统管理员可录入收款',
};
function receiptError(error) {
  return RECEIPT_ERRORS[error.code] ? t(RECEIPT_ERRORS[error.code]) : (error.message || t('操作失败'));
}
function receiptAvailable(row) {
  return Math.round((Number(row.amount) - Number(row.received_amount) - Number(row.pending_amount || 0)) * 100) / 100;
}
function canEnterReceipt(row) {
  return auth.canReceive && row.status !== 'paid' && receiptAvailable(row) > 0.001;
}
function openReceive(row) {
  const available = receiptAvailable(row);
  if (available <= 0.001) { ElMessage.warning(t('该应收已有待确认收款')); return; }
  form.receivable_id = row.id;
  form.amount = available;
  form.method = 'bank';
  form.received_at = '';
  form.remark = '';
  dialog.value = true;
}
async function submit() {
  try {
    await post('/finance/receipts', { ...form, amount: Number(form.amount) });
    ElMessage.success(t('收款已录入，待销售经理确认'));
    dialog.value = false;
    await Promise.all([loadReceivables(), loadReceipts(), loadSummary()]);
  } catch (error) { ElMessage.error(receiptError(error)); }
}
async function confirmReceipt(row) {
  try {
    const result = await post(`/finance/receipts/${row.id}/confirm`, {});
    if (result?.settlement_pending) {
      ElMessage.warning(t('收款已确认，全款收讫；项目尚未竣工验收，验收通过后再结清'));
    } else {
      ElMessage.success(t('收款已确认'));
    }
    await Promise.all([loadReceivables(), loadReceipts(), loadSummary()]);
  } catch (error) { ElMessage.error(receiptError(error)); }
}

onMounted(async () => {
  options.value = await get('/master/options');
  await loadSummary();
});
</script>

<template>
  <div class="page">
    <div class="page-header"><div class="page-title">{{ $t('财务应收') }}</div></div>
    <div class="cards">
      <el-card shadow="never"><div class="muted">{{ $t('待收款合计') }}</div><div class="card-value" style="color:#e6a23c">{{ money(summary.outstanding_total) }}</div></el-card>
      <el-card shadow="never"><div class="muted">{{ $t('逾期笔数') }}</div><div class="card-value" style="color:#f56c6c">{{ summary.overdue_count }}</div></el-card>
      <el-card shadow="never"><div class="muted">{{ $t('今日收款') }}</div><div class="card-value" style="color:#67c23a">{{ money(summary.receipts_today.amount) }}</div></el-card>
      <el-card shadow="never"><div class="muted">{{ $t('今日笔数') }}</div><div class="card-value">{{ summary.receipts_today.count }}</div></el-card>
    </div>

    <el-tabs v-model="tab" type="border-card">
      <el-tab-pane :label="$t('应收台账')" name="receivables" lazy>
        <div class="filters">
          <el-input v-model="receivables.keyword" :placeholder="$t('项目编号 / 客户 / 款项')" clearable style="width:240px" @keyup.enter="loadReceivables" />
          <el-select v-model="receivables.status" :placeholder="$t('状态')" clearable style="width:130px" @change="loadReceivables">
            <el-option v-for="(label, value) in PAY_STATUS" :key="value" :label="$t(label)" :value="value" />
          </el-select>
          <el-checkbox v-model="receivables.overdue" true-value="1" false-value="" @change="loadReceivables">{{ $t('只看逾期') }}</el-checkbox>
          <el-button @click="loadReceivables">{{ $t('查询') }}</el-button>
        </div>
        <ScrollTable ref="receivablesTableRef" :loader="fetchReceivables" height="calc(100vh - 360px)">
          <el-table-column prop="project_no" :label="$t('项目编号')" min-width="150" sortable="custom" />
          <el-table-column prop="customer_name" :label="$t('客户')" min-width="120" sortable="custom" />
          <el-table-column prop="name" :label="$t('应收项')" min-width="110" sortable="custom" />
          <el-table-column prop="amount" :label="$t('金额')" min-width="120" align="right" sortable="custom"><template #default="{ row }">{{ money(row.amount) }}</template></el-table-column>
          <el-table-column prop="received_amount" :label="$t('已收')" min-width="120" align="right" sortable="custom"><template #default="{ row }">{{ money(row.received_amount) }}</template></el-table-column>
          <el-table-column prop="due_date" :label="$t('到期日')" min-width="120" sortable="custom" />
          <el-table-column prop="status" :label="$t('状态')" width="100" sortable="custom">
            <template #default="{ row }"><el-tag size="small" :type="row.status === 'paid' ? 'success' : row.status === 'partial' ? 'warning' : 'info'">{{ $t(PAY_STATUS[row.status]) }}</el-tag></template>
          </el-table-column>
          <el-table-column :label="$t('操作')" width="150" class-name="col-actions" fixed="right">
            <template #default="{ row }">
              <el-button v-if="canEnterReceipt(row)" size="small" text type="primary" @click="openReceive(row)">{{ $t('收款核销') }}</el-button>
              <span v-else-if="row.status !== 'paid' && auth.canReceive" class="muted">{{ $t('待销售经理确认') }}</span>
              <span v-else-if="!auth.canReceive && row.status !== 'paid'" class="muted">{{ $t('由财务录入') }}</span>
            </template>
          </el-table-column>
        </ScrollTable>
      </el-tab-pane>

      <el-tab-pane :label="$t('收款流水')" name="receipts" lazy>
        <div class="filters">
          <el-input v-model="receipts.keyword" :placeholder="$t('收款单号 / 项目编号')" clearable style="width:240px" @keyup.enter="loadReceipts" />
          <el-button @click="loadReceipts">{{ $t('查询') }}</el-button>
        </div>
        <ScrollTable ref="receiptsTableRef" :loader="fetchReceipts" height="calc(100vh - 360px)">
          <el-table-column prop="receipt_no" :label="$t('收款单号')" min-width="160" sortable="custom" />
          <el-table-column prop="project_no" :label="$t('项目编号')" min-width="150" sortable="custom" />
          <el-table-column prop="customer_name" :label="$t('客户')" min-width="120" sortable="custom" />
          <el-table-column prop="amount" :label="$t('金额')" min-width="120" align="right" sortable="custom"><template #default="{ row }">{{ money(row.amount) }}</template></el-table-column>
          <el-table-column prop="method" :label="$t('方式')" min-width="110" sortable="custom"><template #default="{ row }">{{ paymentMethodLabel(row.method) }}</template></el-table-column>
          <el-table-column prop="received_at" :label="$t('收款日期')" min-width="120" sortable="custom" />
          <el-table-column prop="operator_name" :label="$t('经办人')" min-width="100" sortable="custom" />
          <el-table-column prop="status" :label="$t('状态')" min-width="100" sortable="custom">
            <template #default="{ row }">
              <el-tag size="small" :type="row.status === 'confirmed' ? 'success' : 'warning'">{{ row.status === 'confirmed' ? $t('已确认') : $t('待确认') }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="confirmed_by_name" :label="$t('确认人')" min-width="100" sortable="custom" />
          <el-table-column v-if="auth.canConfirmReceipt" :label="$t('操作')" width="120" class-name="col-actions" fixed="right">
            <template #default="{ row }">
              <el-button v-if="row.status === 'pending'" size="small" text type="primary" @click="confirmReceipt(row)">{{ $t('确认收款') }}</el-button>
            </template>
          </el-table-column>
          <el-table-column prop="remark" :label="$t('备注')" min-width="160" />
        </ScrollTable>
      </el-tab-pane>
    </el-tabs>

    <el-dialog v-model="dialog" :title="$t('收款核销')" width="480px">
      <el-form label-width="90px">
        <el-form-item :label="$t('收款金额')"><el-input-number v-model="form.amount" :min="0.01" :precision="2" style="width:100%" /></el-form-item>
        <el-form-item :label="$t('收款方式')">
          <el-select v-model="form.method" style="width:100%">
            <el-option v-for="item in options.payment_methods" :key="item.value" :label="item.label" :value="item.value" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('收款日期')"><el-input v-model="form.received_at" placeholder="2026-11-26" /></el-form-item>
        <el-form-item :label="$t('备注')"><el-input v-model="form.remark" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="submit">{{ $t('提交收款') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>
