<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { get } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { money } from '@/utils/format';

const router = useRouter();
const auth = useAuthStore();
const data = ref({ statuses: [], sales_today: {}, receipts_today: {}, low_stock: 0, low_stock_items: [], outstanding: 0, outstanding_items: [], engineer: {} });
const loading = ref(false);
const targetLoading = ref(false);
const target = ref(null);
const stores = ref([]);
const targetMonth = ref(new Date().toISOString().slice(0, 7));
const targetStoreId = ref(auth.isAdmin ? null : auth.user?.store_id || null);

const TIER_LABEL = { conservative: '保底', standard: '标准', challenge: '冲刺' };
const fmt = (value) => (value === null || value === undefined ? '-' : Number(value).toFixed(2));
const rateType = (value) => (Number(value) >= 100 ? 'success' : Number(value) >= 60 ? 'warning' : 'danger');
const progressStatus = (value) => (Number(value) >= 100 ? 'success' : Number(value) >= 60 ? 'warning' : 'exception');

const STAGE = {
  created: '待勘测', surveying: '勘测中', surveyed: '已勘测', quoted: '已报价',
  contracted: '已签约', material_issued: '已领料', constructing: '施工中',
  constructed: '施工完成', accepted: '已验收待并网', grid_connected: '已并网',
  settled: '已结清', closed: '已闭环',
};
const ORDER_STATUS = { created: '已创建', dispatched: '已派工', on_site: '上门中', completed: '已完成', closed: '已关闭', cancelled: '已取消' };

// 工程师概览只看自己负责的项目与售后工单，不展示金额、目标、库存
const isEngineer = computed(() => ['electrical_engineer', 'structural_engineer'].includes(auth.role));
const engineer = computed(() => data.value.engineer || {});
// 公司仓库概览只看库存、待发料与出入库，不展示销售、收款与门店目标
const isWarehouse = computed(() => auth.role === 'warehouse');
const warehouse = computed(() => data.value.warehouse || {});
const MOVE_TYPE = { in: '入库', out: '出库', return: '退料', adjust: '盘点' };
const MOVE_TAG = { in: 'success', out: 'danger', return: 'warning', adjust: 'info' };

async function load() {
  loading.value = true;
  try { data.value = await get('/project/dashboard'); } finally { loading.value = false; }
}

async function loadTarget() {
  const params = new URLSearchParams({ year_month: targetMonth.value });
  if (targetStoreId.value) params.set('store_id', targetStoreId.value);
  targetLoading.value = true;
  try {
    target.value = await get(`/project/monthly-targets/summary?${params.toString()}`);
  } finally {
    targetLoading.value = false;
  }
}

watch([targetMonth, targetStoreId], loadTarget);

onMounted(async () => {
  load();
  if (isEngineer.value || isWarehouse.value) return;
  if (auth.isAdmin) {
    const master = await get('/master/options');
    stores.value = master.stores || [];
    if (!targetStoreId.value && stores.value.length) targetStoreId.value = stores.value[0].id;
  }
  loadTarget();
});
</script>

<template>
  <div class="page" v-loading="loading">
    <div class="page-header">
      <div>
        <div class="page-title">{{ $t('你好，{name}', { name: auth.user?.name }) }}</div>
        <div class="muted">{{ $t('今天的工作概览') }}</div>
      </div>
      <div class="row-actions">
        <el-button v-if="isWarehouse" type="primary" @click="router.push('/inventory')">{{ $t('库存管理') }}</el-button>
        <el-button v-if="auth.canSell" type="primary" @click="router.push('/sales')">{{ $t('门店开单') }}</el-button>
        <el-button @click="router.push('/agent')">{{ $t('问 AI 助手') }}</el-button>
      </div>
    </div>

    <template v-if="isEngineer">
      <div class="cards">
        <el-card shadow="never">
          <div class="muted">{{ $t('在建项目') }}</div>
          <div class="card-value">{{ engineer.in_progress || 0 }}</div>
          <div class="muted">{{ $t('我负责且未结清') }}</div>
        </el-card>
        <el-card shadow="never">
          <div class="muted">{{ $t('待处理售后工单') }}</div>
          <div class="card-value" :style="{ color: engineer.service_orders?.total ? '#e6a23c' : '#67c23a' }">
            {{ engineer.service_orders?.total || 0 }}
          </div>
          <div class="muted">{{ $t('已派工 / 上门中') }}</div>
        </el-card>
        <el-card shadow="never">
          <div class="muted">{{ $t('已完成项目') }}</div>
          <div class="card-value">{{ engineer.completed || 0 }}</div>
          <div class="muted">{{ $t('已结清 / 已闭环') }}</div>
        </el-card>
      </div>

      <el-row :gutter="12">
        <el-col :xs="24" :md="12">
          <el-card shadow="never">
            <template #header>{{ $t('我的在建项目') }}</template>
            <div v-if="!engineer.active_projects?.length" class="muted">{{ $t('暂无在建项目') }}</div>
            <div
              v-for="row in engineer.active_projects" :key="row.id"
              class="eng-row" @click="router.push(`/projects/${row.id}`)"
            >
              <span>{{ row.project_no }} {{ row.customer_name }}</span>
              <el-tag size="small">{{ $t(STAGE[row.status] || row.status) }}</el-tag>
            </div>
          </el-card>
        </el-col>
        <el-col :xs="24" :md="12">
          <el-card shadow="never">
            <template #header>{{ $t('待处理售后工单') }}</template>
            <div v-if="!engineer.service_orders?.items?.length" class="muted">{{ $t('暂无待处理工单') }}</div>
            <div
              v-for="row in engineer.service_orders?.items || []" :key="row.id"
              class="eng-row" @click="router.push('/aftersales')"
            >
              <span>{{ row.order_no }} {{ row.customer_name || row.project_no || '' }}</span>
              <el-tag size="small" type="warning">{{ $t(ORDER_STATUS[row.status] || row.status) }}</el-tag>
            </div>
          </el-card>
        </el-col>
      </el-row>
    </template>

    <template v-else-if="isWarehouse">
      <div class="cards">
        <el-card shadow="never">
          <div class="muted">{{ $t('在库品类') }}</div>
          <div class="card-value">{{ warehouse.stocks?.sku_count || 0 }}</div>
          <div class="muted">{{ $t('库存总量 {n}', { n: warehouse.stocks?.total_qty || 0 }) }}</div>
        </el-card>
        <el-card shadow="never">
          <div class="muted">{{ $t('库存金额') }}</div>
          <div class="card-value">{{ money(warehouse.stocks?.value) }}</div>
          <div class="muted">{{ $t('按成本价估算') }}</div>
        </el-card>
        <el-card shadow="never">
          <div class="muted">{{ $t('库存预警') }}</div>
          <div class="card-value" :style="{ color: warehouse.low_stock?.total ? '#f56c6c' : '#67c23a' }">
            {{ warehouse.low_stock?.total || 0 }}
          </div>
          <div class="muted">{{ $t('低于安全库存') }}</div>
        </el-card>
        <el-card shadow="never">
          <div class="muted">{{ $t('待发料领料单') }}</div>
          <div class="card-value" :style="{ color: warehouse.pending_issues?.total ? '#e6a23c' : '#67c23a' }">
            {{ warehouse.pending_issues?.total || 0 }}
          </div>
          <div class="muted">{{ $t('待审批 / 待出库') }}</div>
        </el-card>
      </div>

      <el-card class="mt12" shadow="never">
        <template #header>{{ $t('今日出入库') }}</template>
        <div class="target-grid">
          <div class="target-item">
            <div class="muted">{{ $t('入库笔数') }}</div>
            <div class="target-value"><strong>{{ warehouse.movements_today?.in_count || 0 }}</strong></div>
          </div>
          <div class="target-item">
            <div class="muted">{{ $t('出库笔数') }}</div>
            <div class="target-value"><strong>{{ warehouse.movements_today?.out_count || 0 }}</strong></div>
          </div>
          <div class="target-item">
            <div class="muted">{{ $t('退料笔数') }}</div>
            <div class="target-value"><strong>{{ warehouse.movements_today?.return_count || 0 }}</strong></div>
          </div>
          <div class="target-item">
            <div class="muted">{{ $t('盘点笔数') }}</div>
            <div class="target-value"><strong>{{ warehouse.movements_today?.adjust_count || 0 }}</strong></div>
          </div>
        </div>
      </el-card>

      <el-row :gutter="12" class="mt12">
        <el-col :xs="24" :md="12">
          <el-card shadow="never">
            <template #header>{{ $t('待发料领料单') }}</template>
            <div v-if="!warehouse.pending_issues?.items?.length" class="muted">{{ $t('暂无待发料单') }}</div>
            <div
              v-for="row in warehouse.pending_issues?.items || []" :key="row.id"
              class="eng-row" @click="router.push('/inventory')"
            >
              <span>{{ row.issue_no }} {{ row.customer_name || row.project_no || '' }}</span>
              <el-tag size="small" type="warning">{{ $t(row.status === 'approved' ? '已审批待出库' : '待审批') }}</el-tag>
            </div>
            <el-button class="mt12" text type="primary" @click="router.push('/inventory')">{{ $t('去处理领料') }}</el-button>
          </el-card>
        </el-col>
        <el-col :xs="24" :md="12">
          <el-card shadow="never">
            <template #header>{{ $t('库存预警明细') }}</template>
            <div v-if="!warehouse.low_stock?.items?.length" class="muted">{{ $t('库存充足，无预警') }}</div>
            <div
              v-for="row in warehouse.low_stock?.items || []" :key="row.id"
              style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px dashed #f0f0f0"
            >
              <span>{{ row.product_name }}</span>
              <span style="color:#f56c6c">{{ row.qty }} / {{ row.safety_qty }} {{ row.unit }}</span>
            </div>
          </el-card>
        </el-col>
      </el-row>

      <el-card class="mt12" shadow="never">
        <template #header>{{ $t('最近出入库流水') }}</template>
        <div v-if="!warehouse.recent_movements?.length" class="muted">{{ $t('暂无出入库记录') }}</div>
        <div v-for="row in warehouse.recent_movements || []" :key="row.id" class="move-row">
          <span>{{ row.product_code }} {{ row.product_name }}</span>
          <span class="row-actions">
            <el-tag size="small" :type="MOVE_TAG[row.type] || 'info'">{{ $t(MOVE_TYPE[row.type] || row.type) }}</el-tag>
            <span>{{ row.qty }} {{ row.unit }}</span>
            <span class="muted">{{ $t('结存 {n}', { n: row.after_qty }) }}</span>
            <span class="muted">{{ row.operator_name }}</span>
            <span class="muted">{{ row.created_at }}</span>
          </span>
        </div>
      </el-card>
    </template>

    <template v-else>
    <div class="cards">
      <el-card shadow="never"><div class="muted">{{ $t('今日销售') }}</div><div class="card-value">{{ money(data.sales_today.amount) }}</div><div class="muted">{{ $t('{n} 单', { n: data.sales_today.count || 0 }) }}</div></el-card>
      <el-card shadow="never"><div class="muted">{{ $t('今日收款') }}</div><div class="card-value">{{ money(data.receipts_today.amount) }}</div><div class="muted">{{ $t('{n} 笔', { n: data.receipts_today.count || 0 }) }}</div></el-card>
      <el-card shadow="never"><div class="muted">{{ $t('待收款合计') }}</div><div class="card-value" style="color:#e6a23c">{{ money(data.outstanding) }}</div><div class="muted">{{ $t('含逾期款项') }}</div></el-card>
      <el-card shadow="never"><div class="muted">{{ $t('库存预警') }}</div><div class="card-value" :style="{ color: data.low_stock ? '#f56c6c' : '#67c23a' }">{{ data.low_stock }}</div><div class="muted">{{ $t('低于安全库存') }}</div></el-card>
    </div>

    <el-card class="mt12" shadow="never" v-loading="targetLoading">
      <template #header>
        <div class="target-header">
          <span>{{ $t('门店月度目标') }}</span>
          <div class="row-actions">
            <el-select
              v-if="auth.isAdmin" v-model="targetStoreId" size="small"
              :placeholder="$t('门店')" style="width:170px"
            >
              <el-option v-for="store in stores" :key="store.id" :value="store.id" :label="store.name" />
            </el-select>
            <el-date-picker
              v-model="targetMonth" type="month" value-format="YYYY-MM"
              size="small" style="width:130px"
            />
          </div>
        </div>
      </template>
      <template v-if="target">
        <div v-if="!target.has_target" class="muted">{{ $t('本月尚未设置门店目标，请到「门店目标」维护。') }}</div>
        <template v-else>
          <div class="target-grid">
            <div class="target-item">
              <div class="muted">{{ $t('折算成交（当量）') }}</div>
              <div class="target-value">
                <strong>{{ fmt(target.actual.converted_deal) }}</strong>
                <span class="muted"> / {{ fmt(target.effective_target.converted_deal) }}</span>
              </div>
              <el-progress
                :percentage="Math.min(100, Number(target.achievement.converted_deal) || 0)"
                :show-text="false" :stroke-width="8" :status="progressStatus(target.achievement.converted_deal)"
              />
              <el-tag size="small" :type="rateType(target.achievement.converted_deal)">
                {{ fmt(target.achievement.converted_deal) }}%
              </el-tag>
            </div>
            <div class="target-item">
              <div class="muted">{{ $t('新增客户（折算）') }}</div>
              <div class="target-value">
                <strong>{{ fmt(target.actual.new_customer) }}</strong>
                <span class="muted"> / {{ fmt(target.effective_target.new_customer) }}</span>
              </div>
              <el-progress
                :percentage="Math.min(100, Number(target.achievement.new_customer) || 0)"
                :show-text="false" :stroke-width="8" :status="progressStatus(target.achievement.new_customer)"
              />
              <el-tag size="small" :type="rateType(target.achievement.new_customer)">
                {{ fmt(target.achievement.new_customer) }}%
              </el-tag>
            </div>
            <div class="target-item">
              <div class="muted">{{ $t('有效线索') }}</div>
              <div class="target-value">
                <strong>{{ target.actual.valid_lead }}</strong>
                <span class="muted"> / {{ target.effective_target.valid_lead }}</span>
              </div>
              <el-progress
                :percentage="Math.min(100, Number(target.achievement.valid_lead) || 0)"
                :show-text="false" :stroke-width="8" :status="progressStatus(target.achievement.valid_lead)"
              />
              <el-tag size="small" :type="rateType(target.achievement.valid_lead)">
                {{ fmt(target.achievement.valid_lead) }}%
              </el-tag>
            </div>
            <div class="target-item">
              <div class="muted">{{ $t('转化率（基准 / 实际）') }}</div>
              <div class="target-value">
                <strong>{{ fmt(target.actual.conversion_rate) }}%</strong>
                <span class="muted"> / {{ fmt(target.target.baseline_conversion_rate) }}%</span>
              </div>
              <div class="muted">
                {{ $t('成交单数') }} {{ target.actual.deal_count }} · {{ $t('新增客户数') }} {{ target.actual.new_customer_count }}
              </div>
            </div>
          </div>
          <div class="target-foot muted">
            {{ target.store_name }} · {{ target.year_month }} ·
            {{ $t(target.equivalent_mode === 'revenue' ? '营收当量模式' : '装机当量模式') }} ·
            {{ $t(target.target.season_type === 'off' ? '淡季' : '旺季') }}（×{{ target.target.season_coefficient }}）·
            {{ $t(TIER_LABEL[target.target.target_tier] || target.target.target_tier) }} ·
            {{ $t('最后调整') }} {{ target.target.updated_by_name || '-' }} {{ target.target.updated_at || '' }}
          </div>
        </template>
      </template>
    </el-card>

    <el-row :gutter="12">
      <el-col :xs="24" :md="12">
        <el-card shadow="never">
          <template #header>{{ $t('项目阶段分布') }}</template>
          <div v-if="!data.statuses.length" class="muted">{{ $t('暂无项目，先去门店开单生成工单。') }}</div>
          <div v-for="row in data.statuses" :key="row.status" style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px dashed #f0f0f0">
            <span>{{ $t(STAGE[row.status] || row.status) }}</span>
            <el-tag size="small">{{ row.total }}</el-tag>
          </div>
        </el-card>
      </el-col>
      <el-col :xs="24" :md="12">
        <el-card shadow="never">
          <template #header>{{ $t('待收款项') }}</template>
          <div v-if="!data.outstanding_items?.length" class="muted">{{ $t('暂无待收款项') }}</div>
          <div v-for="row in data.outstanding_items" :key="row.id" style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px dashed #f0f0f0">
            <span>{{ row.project_no || '-' }} {{ row.name }}</span>
            <span style="color:#e6a23c">{{ money(Number(row.amount) - Number(row.received_amount)) }}</span>
          </div>
          <el-button v-if="auth.isManager" class="mt12" text type="primary" @click="router.push('/finance')">{{ $t('去处理收款') }}</el-button>
        </el-card>
      </el-col>
    </el-row>

    <el-card v-if="data.low_stock_items?.length" class="mt12" shadow="never">
      <template #header>{{ $t('库存预警明细') }}</template>
      <div v-for="row in data.low_stock_items" :key="row.id" style="padding:6px 0;border-bottom:1px dashed #f0f0f0">
        {{ $t('{product}（{store}）库存 {qty}{unit} / 安全库存 {safety}', { product: row.product_name, store: row.store_name, qty: row.qty, unit: row.unit, safety: row.safety_qty }) }}
      </div>
    </el-card>
    </template>
  </div>
</template>

<style scoped>
.eng-row {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 8px 0; border-bottom: 1px dashed #f0f0f0; cursor: pointer;
}
.eng-row:hover { color: var(--el-color-primary); }
.move-row {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 8px 0; border-bottom: 1px dashed #f0f0f0;
}
.target-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.target-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; }
.target-item {
  display: flex; flex-direction: column; gap: 6px;
  padding: 12px; border: 1px solid #f0f0f0; border-radius: 6px;
}
.target-value strong { font-size: 22px; }
.target-foot { margin-top: 12px; font-size: 12px; }
@media (max-width: 900px) {
  .target-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
