<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { get } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { money } from '@/utils/format';
import AreaTrendChart from '@/components/charts/AreaTrendChart.vue';
import BarChart from '@/components/charts/BarChart.vue';
import DonutChart from '@/components/charts/DonutChart.vue';
import GaugeRing from '@/components/charts/GaugeRing.vue';

const router = useRouter();
const auth = useAuthStore();
const data = ref({ scope: '', scope_label: '', cards: [], charts: [], lists: [] });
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

const cards = computed(() => data.value.cards || []);
const charts = computed(() => data.value.charts || []);
const lists = computed(() => data.value.lists || []);
const cardColumns = computed(() => Math.min(6, Math.max(1, cards.value.length)));
// PC 端同排面板等宽：图表 4 个时默认 2×2（超宽屏由 CSS 升为 1×4），2/3 个时均分一行；
// 列表 3 个三列、2 个两列。手机/窄屏由 CSS 统一降为单列。
const chartColumns = computed(() => Math.min(4, Math.max(1, charts.value.length)));
const listColumns = computed(() => Math.min(3, Math.max(1, lists.value.length)));
// 门店月度目标明细卡仅对经营角色展示（工程师与仓库不涉及销售目标）
const showTarget = computed(() => ['admin', 'store_manager', 'store_clerk'].includes(auth.role));

const numberFormat = new Intl.NumberFormat('en-US');
function formatValue(value, format) {
  if (value === null || value === undefined) return '-';
  if (format === 'money') return money(value);
  if (format === 'percent') return `${Number(value).toFixed(1)}%`;
  return numberFormat.format(Number(value));
}

function open(link) {
  if (link) router.push(link);
}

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
  if (!showTarget.value) return;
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
        <div class="muted">
          {{ $t('今天的工作概览') }}
          <el-tag v-if="data.scope_label" size="small" type="info" class="scope-tag">{{ $t(data.scope_label) }}</el-tag>
        </div>
      </div>
      <div class="row-actions">
        <el-button v-if="auth.role === 'warehouse'" type="primary" @click="router.push('/inventory')">{{ $t('库存管理') }}</el-button>
        <el-button v-if="auth.canSell" type="primary" @click="router.push('/sales')">{{ $t('门店开单') }}</el-button>
        <el-button @click="router.push('/agent')">{{ $t('问 AI 助手') }}</el-button>
      </div>
    </div>

    <div class="cards" :class="`cards-grid--c${cardColumns}`">
      <el-card v-for="item in cards" :key="item.key" shadow="never" :class="`stat-card tone-${item.tone}`">
        <div class="muted">{{ $t(item.label) }}</div>
        <div class="card-value">{{ formatValue(item.value, item.format) }}</div>
        <div class="muted card-hint">{{ item.hint ? $t(item.hint.key, item.hint.params) : '' }}</div>
      </el-card>
    </div>

    <div
      v-if="charts.length"
      class="panel-grid chart-grid mt12"
      :class="`panel-grid--c${chartColumns}`"
    >
      <el-card v-for="item in charts" :key="item.key" shadow="never" class="panel-card chart-card">
        <template #header>{{ $t(item.title) }}</template>
        <div class="chart-body">
          <AreaTrendChart
            v-if="item.type === 'area'" :data="item.data" :unit="item.unit"
          />
          <BarChart
            v-else-if="item.type === 'bar'" :data="item.data" :unit="item.unit" :horizontal="item.horizontal"
          />
          <DonutChart
            v-else-if="item.type === 'donut'" :data="item.data" :unit="item.unit"
          />
          <GaugeRing
            v-else-if="item.type === 'ring'" :value="item.value" :max="item.max" :caption="item.caption"
          />
        </div>
      </el-card>
    </div>

    <div
      v-if="lists.length"
      class="panel-grid list-grid mt12"
      :class="`panel-grid--c${listColumns}`"
    >
      <el-card v-for="item in lists" :key="item.key" shadow="never" class="panel-card list-card">
        <template #header>{{ $t(item.title) }}</template>
        <div class="list-body">
          <div v-if="!item.rows.length" class="muted">{{ $t(item.empty) }}</div>
          <div
            v-for="(line, index) in item.rows" :key="index"
            class="list-row" :class="{ clickable: line.link }"
            @click="open(line.link)"
          >
            <div class="list-main">
              <div class="list-primary">{{ line.primary }}</div>
              <div v-if="line.secondary" class="muted small">{{ line.secondary }}</div>
            </div>
            <div class="list-side">
              <span v-if="line.value !== null" class="list-value">{{ formatValue(line.value, line.format) }}</span>
              <el-tag v-if="line.tag" size="small" :type="line.tag_type">{{ $t(line.tag, line.tag_params || {}) }}</el-tag>
            </div>
          </div>
        </div>
        <el-button
          v-if="item.link" class="mt12" text type="primary"
          @click="router.push(item.link)"
        >{{ $t(item.link_label) }}</el-button>
      </el-card>
    </div>

    <el-card v-if="showTarget" class="mt12" shadow="never" v-loading="targetLoading">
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
        <div v-if="!target.has_target" class="muted">
          <div>{{ $t('本月尚未设置门店目标，请到「门店目标」维护。') }}</div>
          <div class="funnel-hint-line">
            {{ $t('线索→商机率（基准 / 实际）') }}：
            <strong>{{ fmt(target.actual.lead_to_prospect_rate ?? target.actual.conversion_rate) }}%</strong>
            · {{ $t('转商机 {a} / 新增线索 {b}', { a: target.actual.lead_to_prospect_count, b: target.actual.new_lead_count }) }}
            · {{ $t('商机赢单率 {rate}%（赢 {won} / 失 {lost}）', { rate: fmt(target.actual.prospect_win_rate), won: target.actual.prospect_deal_count, lost: target.actual.prospect_lost }) }}
          </div>
        </div>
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
              <div class="muted">{{ $t('线索→商机率（基准 / 实际）') }}</div>
              <div class="target-value">
                <strong>{{ fmt(target.actual.lead_to_prospect_rate ?? target.actual.conversion_rate) }}%</strong>
                <span class="muted"> / {{ fmt(target.target.baseline_conversion_rate) }}%</span>
              </div>
              <div class="muted">
                {{ $t('转商机 {a} / 新增线索 {b}', { a: target.actual.lead_to_prospect_count, b: target.actual.new_lead_count }) }}
                · {{ $t('商机赢单率 {rate}%（赢 {won} / 失 {lost}）', { rate: fmt(target.actual.prospect_win_rate), won: target.actual.prospect_deal_count, lost: target.actual.prospect_lost }) }}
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
  </div>
</template>

<style scoped>
.scope-tag { margin-left: 8px; }
.stat-card { height: 100%; }
.stat-card .card-value { margin: 6px 0 4px; }
.card-hint { min-height: 18px; }
.stat-card.tone-warning { border-left: 3px solid #e6a23c; }
.stat-card.tone-danger { border-left: 3px solid #f56c6c; }
.stat-card.tone-success { border-left: 3px solid #67c23a; }
.stat-card.tone-primary { border-left: 3px solid #409eff; }

/* 统计卡按数量成排，避免末行留下不规则空位；窄屏沿用全局两列 */
@media (min-width: 768px) {
  .cards.cards-grid--c4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .cards.cards-grid--c5,
  .cards.cards-grid--c6 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
@media (min-width: 1600px) {
  .cards.cards-grid--c5 { grid-template-columns: repeat(5, minmax(0, 1fr)); }
  .cards.cards-grid--c6 { grid-template-columns: repeat(6, minmax(0, 1fr)); }
}

/* PC 端面板网格：同排卡片等宽、等高，间距统一，保持整洁 */
.panel-grid {
  display: grid;
  gap: 12px;
  align-items: stretch;
}
.panel-grid--c1 { grid-template-columns: minmax(0, 1fr); }
.panel-grid--c2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.panel-grid--c3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
/* 4 个图表：普通 PC 走 2×2，超宽屏一行 4 个 */
.panel-grid--c4 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
@media (min-width: 1600px) {
  .chart-grid.panel-grid--c4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}
.panel-card {
  height: 100%;
  margin-bottom: 0;
  display: flex;
  flex-direction: column;
}
.panel-card :deep(.el-card__body) {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
/* 图表主体统一最小高度并居中，避免环形/柱图/面积图高度不一造成卡片参差 */
.chart-body {
  flex: 1;
  min-height: 232px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.chart-body > * { width: 100%; }
/* 列表卡：行区域撑满，底部按钮始终贴在卡片底部一侧 */
.list-body { flex: 1; min-height: 0; }
.list-row {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 8px 0; border-bottom: 1px dashed #f0f0f0;
}
.list-row:last-of-type { border-bottom: none; }
.list-row.clickable { cursor: pointer; }
.list-row.clickable:hover .list-primary { color: var(--el-color-primary); }
.list-main { min-width: 0; flex: 1 1 auto; }
.list-primary { font-size: 13px; color: #303133; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.list-side { display: flex; align-items: center; gap: 6px; flex: 0 0 auto; }
.list-value { font-size: 13px; color: #303133; }
.small { font-size: 12px; }
.target-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.target-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; }
.target-item {
  display: flex; flex-direction: column; gap: 6px;
  padding: 12px; border: 1px solid #f0f0f0; border-radius: 6px;
}
.target-value strong { font-size: 22px; }
.target-foot { margin-top: 12px; font-size: 12px; }
.funnel-hint-line { margin-top: 8px; line-height: 1.8; }
@media (max-width: 991px) {
  .panel-grid--c2,
  .panel-grid--c3,
  .panel-grid--c4 { grid-template-columns: minmax(0, 1fr); }
  .chart-body { min-height: 200px; }
}
@media (max-width: 900px) {
  .target-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
