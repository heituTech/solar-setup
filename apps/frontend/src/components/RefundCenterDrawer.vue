<script setup>
/**
 * 退款中心共享抽屉：客户档案、门店销售订单、（未来）订单财务区统一使用。
 * 同一套 /project/customer-refunds 接口与两级审批状态机；审批中心是同一后端能力的统一待办入口。
 * - customer 模式：展示该客户全部可退订单与退款记录
 * - order 模式：预填并聚焦指定订单，退款记录按 order_id 过滤
 */
import { computed, reactive, ref, watch, nextTick, onBeforeUnmount } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { get, post } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { t } from '@/i18n';
import ScrollTable from '@/components/ScrollTable.vue';

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  customer: { type: Object, default: null },
  order: { type: Object, default: null },
});
const emit = defineEmits(['update:modelValue', 'changed']);

const auth = useAuthStore();
const visible = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value),
});

const REFUND_STATUS = {
  pending_manager: '待店长初审',
  pending_admin: '待管理员终审',
  completed: '已完成',
  rejected: '已驳回',
};
const REFUND_METHODS = [
  { value: 'cash', label: '现金' },
  { value: 'bank_transfer', label: '银行转账' },
  { value: 'original_route', label: '原路退回' },
  { value: 'other', label: '其他' },
];

const tableRef = ref(null);
const loading = ref(false);
const saving = ref(false);
const orders = ref([]);
// order_id -> { completed, pending } 用于订单选项展示已退/可退余额与智能填充
const summaryMap = ref({});

const form = reactive({
  order_id: null, refund_type: 'partial', amount: 0, reason: '',
  refund_method: null, voucher_no: '',
});

// 管理员终审补登退款方式/凭证号
const finalizeVisible = ref(false);
const finalizeSaving = ref(false);
const finalizeForm = reactive({ id: null, refund_method: null, voucher_no: '' });

const isMobile = ref(typeof window !== 'undefined' && window.matchMedia('(max-width: 768px)').matches);
const mql = typeof window !== 'undefined' ? window.matchMedia('(max-width: 768px)') : null;
function onMqlChange(e) { isMobile.value = e.matches; }
if (mql) mql.addEventListener('change', onMqlChange);
onBeforeUnmount(() => { if (mql) mql.removeEventListener('change', onMqlChange); });

const customerId = computed(() => props.customer?.id ?? props.order?.customer_id ?? null);
const contextName = computed(() => props.customer?.name || props.order?.customer_name || props.order?.order_no || '');
const orderScoped = computed(() => Boolean(props.order?.id));
const dialogTitle = computed(() => (orderScoped.value ? t('订单退款') : t('客户退款')));

const orderOptions = computed(() => orders.value.map((order) => {
  const sum = summaryMap.value[order.id] || { completed: 0, pending: 0 };
  const total = Number(order.total_amount) || 0;
  const remaining = Math.max(0, Math.round((total - sum.completed) * 100) / 100);
  return { ...order, _refunded: sum.completed, _pending: sum.pending, _remaining: remaining };
}));

const selectedOrder = computed(() => orderOptions.value.find((o) => Number(o.id) === Number(form.order_id)) || null);

function resetForm() {
  Object.assign(form, {
    order_id: props.order?.id ? Number(props.order.id) : null,
    refund_type: 'partial', amount: 0, reason: '', refund_method: null, voucher_no: '',
  });
  if (props.order?.id) onOrderChange(props.order.id);
}

async function loadOrdersAndSummary() {
  if (!customerId.value) return;
  loading.value = true;
  try {
    const [detail, refundsPage] = await Promise.all([
      get(`/project/customers/${customerId.value}/orders`),
      get(`/project/customer-refunds?page=1&page_size=200&customer_id=${customerId.value}`),
    ]);
    const confirmed = (detail.orders || []).filter((o) => o.status === 'confirmed');
    // 订单页传入的订单可能在客户订单列表之外（极端数据），用行数据补一个选项
    if (props.order?.id && !confirmed.some((o) => Number(o.id) === Number(props.order.id))) {
      confirmed.unshift({ ...props.order });
    }
    orders.value = confirmed;
    const map = {};
    for (const r of refundsPage.items || []) {
      const key = Number(r.order_id);
      if (!map[key]) map[key] = { completed: 0, pending: 0 };
      if (r.status === 'completed') map[key].completed = Math.round((map[key].completed + Number(r.amount || 0)) * 100) / 100;
      if (r.status === 'pending_manager' || r.status === 'pending_admin') map[key].pending += 1;
    }
    summaryMap.value = map;
  } finally {
    loading.value = false;
  }
}

function fetchRefunds({ page, page_size, sort_by, sort_order }) {
  const params = new URLSearchParams({ page, page_size });
  if (customerId.value) params.set('customer_id', customerId.value);
  if (orderScoped.value) params.set('order_id', props.order.id);
  if (sort_by && sort_order) { params.set('sort_by', sort_by); params.set('sort_order', sort_order); }
  return get(`/project/customer-refunds?${params.toString()}`);
}

function onOrderChange(orderId) {
  const order = orderOptions.value.find((item) => Number(item.id) === Number(orderId));
  if (!order) return;
  // 智能填充「剩余可退金额」：从未退过默认全额，已部分退则补剩余，避免再次恒填全额被后端拒绝
  form.amount = order._remaining;
  form.refund_type = order._refunded > 0 ? 'partial' : 'full';
}

async function refreshAll() {
  await loadOrdersAndSummary();
  await nextTick();
  tableRef.value?.reload?.();
}

watch(() => props.modelValue, async (open) => {
  if (!open) return;
  resetForm();
  await loadOrdersAndSummary();
  await nextTick();
  tableRef.value?.reload?.();
});

function close() { visible.value = false; }

async function submitRefund() {
  if (!customerId.value) return ElMessage.warning(t('未找到关联客户'));
  if (!form.order_id) return ElMessage.warning(t('请选择订单'));
  if (!(Number(form.amount) > 0)) return ElMessage.warning(t('请填写退款金额'));
  saving.value = true;
  try {
    await post('/project/customer-refunds', {
      customer_id: customerId.value,
      order_id: form.order_id,
      refund_type: form.refund_type,
      amount: form.amount,
      reason: form.reason,
      refund_method: form.refund_method || undefined,
      voucher_no: form.voucher_no || undefined,
    });
    ElMessage.success(t('退款申请已提交'));
    Object.assign(form, {
      order_id: props.order?.id ? Number(props.order.id) : null,
      refund_type: 'partial', amount: 0, reason: '', refund_method: null, voucher_no: '',
    });
    if (props.order?.id) onOrderChange(props.order.id);
    await refreshAll();
    emit('changed');
  } catch (error) {
    ElMessage.error(error.message || t('操作失败'));
  } finally {
    saving.value = false;
  }
}

async function reviewRefund(row, action) {
  try {
    if (action === 'reject') {
      await ElMessageBox.confirm(t('确认驳回该退款申请？'), t('驳回退款'), {
        confirmButtonText: t('确认驳回'), cancelButtonText: t('取消'), type: 'warning',
      });
      await post(`/project/customer-refunds/${row.id}/reject`, {});
    } else if (row.status === 'pending_admin') {
      // 管理员终审：弹窗补登退款方式/凭证号（可留空），再 complete
      finalizeForm.id = row.id;
      finalizeForm.refund_method = row.refund_method || null;
      finalizeForm.voucher_no = row.voucher_no || '';
      finalizeVisible.value = true;
      return;
    } else {
      await ElMessageBox.confirm(t('确认通过该退款申请？'), t('审批退款'), {
        confirmButtonText: t('确认通过'), cancelButtonText: t('取消'), type: 'warning',
      });
      await post(`/project/customer-refunds/${row.id}/approve`, {});
    }
    ElMessage.success(t('已处理'));
    await refreshAll();
    emit('changed');
  } catch (error) {
    if (error === 'cancel' || error?.action === 'cancel') return;
    ElMessage.error(error.message || t('操作失败'));
  }
}

async function submitFinalize() {
  finalizeSaving.value = true;
  try {
    await post(`/project/customer-refunds/${finalizeForm.id}/complete`, {
      refund_method: finalizeForm.refund_method || undefined,
      voucher_no: finalizeForm.voucher_no || undefined,
    });
    ElMessage.success(t('退款已完成'));
    finalizeVisible.value = false;
    await refreshAll();
    emit('changed');
  } catch (error) {
    ElMessage.error(error.message || t('操作失败'));
  } finally {
    finalizeSaving.value = false;
  }
}

function methodLabel(value) {
  return REFUND_METHODS.find((m) => m.value === value)?.label || '';
}
</script>

<template>
  <el-dialog
    v-model="visible"
    :title="dialogTitle"
    :width="isMobile ? '96vw' : '820px'"
    :fullscreen="isMobile"
    class="refund-center-dialog"
    destroy-on-close
  >
    <div v-loading="loading" class="refund-center">
      <div class="rc-context muted">
        <span v-if="contextName">{{ contextName }}</span>
      </div>

      <div class="detail-title">{{ $t('申请退款') }}</div>
      <el-form label-position="top">
        <div class="refund-grid">
          <el-form-item :label="$t('订单')">
            <el-select v-model="form.order_id" style="width:100%" :disabled="orderScoped" @change="onOrderChange">
              <el-option
                v-for="order in orderOptions"
                :key="order.id"
                :value="order.id"
                :label="`${order.order_no} · ${Number(order.total_amount || 0).toFixed(2)}`"
              >
                <div class="order-option">
                  <span>{{ order.order_no }} · {{ Number(order.total_amount || 0).toFixed(2) }}</span>
                  <span class="muted">
                    {{ $t('已退') }} {{ order._refunded.toFixed(2) }} · {{ $t('可退') }} {{ order._remaining.toFixed(2) }}
                    <em v-if="order._pending > 0" class="pending-hint">（{{ $t('退款审批中') }}）</em>
                  </span>
                </div>
              </el-option>
            </el-select>
          </el-form-item>
          <el-form-item :label="$t('退款类型')">
            <el-select v-model="form.refund_type" style="width:100%">
              <el-option :label="$t('全额退款')" value="full" />
              <el-option :label="$t('部分退款')" value="partial" />
            </el-select>
          </el-form-item>
          <el-form-item :label="$t('退款金额')">
            <el-input-number v-model="form.amount" :min="0" :precision="2" style="width:100%" />
          </el-form-item>
          <el-form-item :label="$t('退款方式')">
            <el-select v-model="form.refund_method" clearable style="width:100%" :placeholder="$t('选填')">
              <el-option v-for="m in REFUND_METHODS" :key="m.value" :label="$t(m.label)" :value="m.value" />
            </el-select>
          </el-form-item>
          <el-form-item :label="$t('退款凭证号')">
            <el-input v-model="form.voucher_no" maxlength="80" :placeholder="$t('选填，如银行流水/交易号')" />
          </el-form-item>
        </div>
        <el-form-item :label="$t('退款原因')">
          <el-input v-model="form.reason" type="textarea" :rows="2" maxlength="500" />
        </el-form-item>
        <el-alert
          v-if="selectedOrder && selectedOrder._pending > 0"
          :title="$t('该订单已有退款申请在审批中，提交新申请可能被拒绝')"
          type="warning" :closable="false" show-icon style="margin-bottom:10px"
        />
        <el-button type="primary" :loading="saving" @click="submitRefund">{{ $t('提交申请') }}</el-button>
      </el-form>

      <div class="detail-title">{{ $t('退款记录') }}</div>
      <ScrollTable ref="tableRef" :loader="fetchRefunds" height="320px" size="small">
        <el-table-column prop="refund_no" :label="$t('退款单号')" width="140" />
        <el-table-column prop="order_no" :label="$t('订单号')" width="150" />
        <el-table-column :label="$t('类型')" width="90">
          <template #default="{ row }">
            {{ row.refund_type === 'full' ? $t('全额退款') : $t('部分退款') }}
          </template>
        </el-table-column>
        <el-table-column :label="$t('退款金额')" width="105" align="right">
          <template #default="{ row }">{{ Number(row.amount || 0).toFixed(2) }}</template>
        </el-table-column>
        <el-table-column :label="$t('退款方式/凭证')" min-width="150">
          <template #default="{ row }">
            <span v-if="row.refund_method">{{ $t(methodLabel(row.refund_method)) }}</span>
            <span v-if="row.voucher_no" class="muted"> · {{ row.voucher_no }}</span>
            <span v-if="!row.refund_method && !row.voucher_no" class="muted">-</span>
          </template>
        </el-table-column>
        <el-table-column :label="$t('状态')" width="115">
          <template #default="{ row }">
            <el-tag size="small" :type="row.status === 'completed' ? 'success' : row.status === 'rejected' ? 'danger' : 'warning'">
              {{ $t(REFUND_STATUS[row.status] || row.status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="requested_by_name" :label="$t('申请人')" width="100" />
        <el-table-column prop="created_at" :label="$t('申请时间')" width="160" />
        <el-table-column :label="$t('操作')" width="140" class-name="col-actions" fixed="right">
          <template #default="{ row }">
            <template v-if="row.status === 'pending_manager' && auth.isManager">
              <el-button size="small" text type="success" @click="reviewRefund(row, 'approve')">{{ $t('通过') }}</el-button>
              <el-button size="small" text type="danger" @click="reviewRefund(row, 'reject')">{{ $t('驳回') }}</el-button>
            </template>
            <template v-else-if="row.status === 'pending_admin'">
              <el-button v-if="auth.isAdmin" size="small" text type="success"
                @click="reviewRefund(row, 'approve')">{{ $t('终审') }}</el-button>
              <el-button v-if="auth.isManager" size="small" text type="danger"
                @click="reviewRefund(row, 'reject')">{{ $t('驳回') }}</el-button>
            </template>
            <span v-else class="muted">-</span>
          </template>
        </el-table-column>
      </ScrollTable>
    </div>

    <template #footer>
      <el-button @click="close">{{ $t('关闭') }}</el-button>
    </template>
  </el-dialog>

  <!-- 管理员终审补登资金凭证 -->
  <el-dialog
    v-model="finalizeVisible"
    :title="$t('退款终审与资金凭证')"
    :width="isMobile ? '94vw' : '460px'"
    :fullscreen="isMobile"
    append-to-body
    destroy-on-close
  >
    <el-form label-position="top">
      <el-form-item :label="$t('退款方式')">
        <el-select v-model="finalizeForm.refund_method" clearable style="width:100%" :placeholder="$t('选填')">
          <el-option v-for="m in REFUND_METHODS" :key="m.value" :label="$t(m.label)" :value="m.value" />
        </el-select>
      </el-form-item>
      <el-form-item :label="$t('退款凭证号')">
        <el-input v-model="finalizeForm.voucher_no" maxlength="80" :placeholder="$t('选填，如银行流水/交易号')" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="finalizeVisible = false">{{ $t('取消') }}</el-button>
      <el-button type="primary" :loading="finalizeSaving" @click="submitFinalize">{{ $t('确认终审完成退款') }}</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.rc-context { margin-bottom: 8px; font-size: 13px; }
.detail-title { margin: 16px 0 8px; font-weight: 600; }
.refund-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0 12px; }
.order-option { display: flex; flex-direction: column; gap: 2px; line-height: 1.35; }
.order-option .muted { font-size: 12px; }
.pending-hint { color: #e6a23c; font-style: normal; }
@media (max-width: 768px) {
  .refund-grid { grid-template-columns: 1fr; gap: 0; }
  .detail-title { margin-top: 14px; }
}
</style>
