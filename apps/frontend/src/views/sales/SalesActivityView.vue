<script setup>
import { ref, onMounted, onUnmounted, computed, watch } from 'vue';
import * as d3 from 'd3';
import { get, post } from '@/api/client';
import { t } from '@/i18n';
import { ElMessage } from 'element-plus';
import { useAuthStore } from '@/stores/auth';

const auth = useAuthStore();
const svgRef = ref(null);
const loading = ref(false);
const data = ref({ clusters: [], totals: {} });

const leadStatus = ref('');
const prospectStatus = ref('');
const orderStatus = ref('');

// 仅店长/管理员可拖拽转移负责人
const canReassign = computed(() => ['admin', 'store_manager'].includes(auth.role));

const LEAD_STATUS = [
  { value: '', label: '全部' },
  { value: 'new', label: '新建' },
  { value: 'claimed', label: '已认领' },
  { value: 'converted', label: '已转化' },
];
const PROSPECT_STATUS = [
  { value: '', label: '全部' },
  { value: 'new', label: '新建' },
  { value: 'following', label: '跟进中' },
  { value: 'quoted', label: '已报价' },
  { value: 'won', label: '已成交' },
  { value: 'lost', label: '已流失' },
];
const ORDER_STATUS = [
  { value: '', label: '全部' },
  { value: 'draft', label: '草稿' },
  { value: 'confirmed', label: '已确认' },
  { value: 'completed', label: '已完成' },
  { value: 'cancelled', label: '已取消' },
];

const DATA_COLORS = { lead: '#409eff', prospect: '#e6a23c', order: '#67c23a' };
const WIDTH = 1200;
const HEIGHT = 560;

let simulation = null;
let nodeSel = null;

async function load() {
  loading.value = true;
  try {
    const params = new URLSearchParams();
    if (leadStatus.value) params.set('lead_status', leadStatus.value);
    if (prospectStatus.value) params.set('prospect_status', prospectStatus.value);
    if (orderStatus.value) params.set('order_status', orderStatus.value);
    const qs = params.toString();
    data.value = await get(`/org-chart/sales-overview${qs ? `?${qs}` : ''}`);
    render();
  } catch (e) {
    ElMessage.error(t('加载销售概览失败'));
  } finally {
    loading.value = false;
  }
}

watch([leadStatus, prospectStatus, orderStatus], load);

function buildGraph() {
  const nodes = [];
  const links = [];
  for (const cluster of data.value.clusters) {
    const sales = cluster.sales_person;
    const salesNode = {
      id: `sales-${sales.id}`, name: sales.name, type: 'sales_person',
      r: 18, color: '#303133', label: `${sales.name}（销售员）`,
    };
    nodes.push(salesNode);

    for (const lead of cluster.leads) {
      nodes.push({
        id: `lead-${lead.id}`, name: lead.lead_no, type: 'lead', r: 9,
        color: DATA_COLORS.lead, label: `线索 ${lead.lead_no} [${lead.status}]`,
        entity_type: 'lead', entity_id: lead.id,
      });
      links.push({ source: salesNode.id, target: `lead-${lead.id}`, type: 'lead' });
    }
    for (const p of cluster.prospects) {
      nodes.push({
        id: `prospect-${p.id}`, name: p.prospect_no || p.name, type: 'prospect', r: 11,
        color: DATA_COLORS.prospect, label: `商机 ${p.prospect_no || p.name} [${p.status}]`,
        entity_type: 'prospect', entity_id: p.id,
      });
      links.push({ source: salesNode.id, target: `prospect-${p.id}`, type: 'prospect' });
    }
    for (const o of cluster.orders) {
      nodes.push({
        id: `order-${o.id}`, name: o.order_no, type: 'order', r: 13,
        color: DATA_COLORS.order, label: `订单 ${o.order_no} [${o.status}]`,
      });
      links.push({ source: salesNode.id, target: `order-${o.id}`, type: 'order' });
    }
  }
  return { nodes, links };
}

function render() {
  const svg = d3.select(svgRef.value);
  svg.selectAll('*').remove();
  svg.attr('viewBox', `0 0 ${WIDTH} ${HEIGHT}`).attr('width', '100%').attr('height', HEIGHT);

  const { nodes, links } = buildGraph();
  if (!nodes.length) {
    svg.append('text').text(t('暂无销售数据'))
      .attr('x', WIDTH / 2).attr('y', HEIGHT / 2)
      .attr('text-anchor', 'middle').attr('fill', '#909399');
    return;
  }

  simulation = d3.forceSimulation(nodes)
    .force('link', d3.forceLink(links).id((d) => d.id).distance(55).strength(0.7))
    .force('charge', d3.forceManyBody().strength(-160))
    .force('collide', d3.forceCollide().radius((d) => d.r + 5))
    .force('center', d3.forceCenter(WIDTH / 2, HEIGHT / 2));

  const link = svg.append('g').selectAll('line').data(links).join('line')
    .attr('stroke', (d) => DATA_COLORS[d.type] || '#dcdfe6')
    .attr('stroke-width', 1).attr('opacity', 0.45);

  nodeSel = svg.append('g').selectAll('g').data(nodes).join('g')
    .style('cursor', canReassign.value ? 'grab' : 'default')
    .call(d3.drag()
      .on('start', (event, d) => {
        if (!canReassign.value || d.type === 'sales_person') return;
        if (!event.active) simulation.alphaTarget(0.2).restart();
        d.fx = d.x; d.fy = d.y;
      })
      .on('drag', (event, d) => {
        if (!canReassign.value || d.type === 'sales_person') return;
        d.fx = event.x; d.fy = event.y;
      })
      .on('end', (event, d) => {
        if (!canReassign.value || d.type === 'sales_person') return;
        if (!event.active) simulation.alphaTarget(0);
        d.fx = null; d.fy = null;
        handleDrop(d, event.x, event.y);
      }));

  nodeSel.append('circle')
    .attr('r', (d) => d.r).attr('fill', (d) => d.color)
    .attr('stroke', '#fff').attr('stroke-width', 1.5)
    .attr('opacity', (d) => (d.type === 'sales_person' ? 1 : 0.9));

  nodeSel.append('text')
    .text((d) => d.name)
    .attr('font-size', 10).attr('fill', '#606266')
    .attr('text-anchor', 'middle').attr('dy', (d) => d.r + 12);

  nodeSel.append('title').text((d) => d.label || d.name);

  simulation.on('tick', () => {
    link.attr('x1', (d) => d.source.x).attr('y1', (d) => d.source.y)
      .attr('x2', (d) => d.target.x).attr('y2', (d) => d.target.y);
    nodeSel.attr('transform', (d) => `translate(${d.x},${d.y})`);
  });
}

async function handleDrop(d, x, y) {
  if (!['lead', 'prospect'].includes(d.entity_type)) return;
  let nearest = null;
  let minDist = 70;
  nodeSel.each((n) => {
    if (n.type !== 'sales_person' || n.x == null) return;
    const dist = Math.hypot(x - n.x, y - n.y);
    if (dist < minDist) { minDist = dist; nearest = n; }
  });
  if (!nearest) { render(); return; }

  const newOwnerId = Number(nearest.id.replace('sales-', ''));
  try {
    await post('/org-chart/reassign-owner', {
      entity_type: d.entity_type, entity_id: d.entity_id, new_owner_id: newOwnerId,
    });
    ElMessage.success(t('负责人已转移给 ') + nearest.name);
    await load();
  } catch (e) {
    ElMessage.error(t('转移失败：') + (e?.message || t('未知错误')));
    render();
  }
}

onMounted(load);
onUnmounted(() => {
  if (simulation) simulation.stop();
});
</script>

<template>
  <div class="sales-activity-view">
    <div class="toolbar">
      <span class="title">{{ t('销售数据概览') }}</span>
      <el-select v-model="leadStatus" size="small" style="width:110px" :placeholder="t('线索状态')">
        <el-option v-for="s in LEAD_STATUS" :key="s.value" :label="t(s.label)" :value="s.value" />
      </el-select>
      <el-select v-model="prospectStatus" size="small" style="width:110px" :placeholder="t('商机状态')">
        <el-option v-for="s in PROSPECT_STATUS" :key="s.value" :label="t(s.label)" :value="s.value" />
      </el-select>
      <el-select v-model="orderStatus" size="small" style="width:110px" :placeholder="t('订单状态')">
        <el-option v-for="s in ORDER_STATUS" :key="s.value" :label="t(s.label)" :value="s.value" />
      </el-select>
      <span class="totals">
        {{ t('线索') }} {{ data.totals?.leads || 0 }} · {{ t('商机') }} {{ data.totals?.prospects || 0 }} · {{ t('订单') }} {{ data.totals?.orders || 0 }}
      </span>
    </div>

    <div class="legend">
      <span v-for="(color, type) in DATA_COLORS" :key="type" class="legend-item">
        <span class="dot" :style="{ background: color }"></span>{{ t(type) }}
      </span>
      <span v-if="canReassign" class="hint">{{ t('拖拽线索/商机节点到销售员可转移负责人') }}</span>
      <span v-else class="hint">{{ t('只读：仅店长/管理员可转移负责人') }}</span>
    </div>

    <div class="chart-container" v-loading="loading">
      <svg ref="svgRef"></svg>
    </div>
  </div>
</template>

<style scoped>
.sales-activity-view { padding: 16px; }
.toolbar { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; }
.title { font-size: 15px; font-weight: 600; color: #303133; }
.totals { margin-left: auto; font-size: 12px; color: #909399; }
.legend { margin-bottom: 8px; font-size: 12px; color: #606266; }
.legend-item { margin-right: 16px; display: inline-flex; align-items: center; gap: 4px; }
.dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; }
.hint { color: #e6a23c; }
.chart-container { background: #fff; border-radius: 8px; border: 1px solid #ebeef5; }
</style>
