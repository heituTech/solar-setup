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
const orgData = ref({ stores: [], cross_roles: [] });
const salesData = ref({ sales_persons: [], clusters: [], totals: {} });

// 筛选条件
const leadStatusFilter = ref('');
const prospectStatusFilter = ref('');
const orderStatusFilter = ref('');
const showSalesOverview = ref(true);

// 状态选项
const leadStatuses = [
  { value: '', label: '全部状态' },
  { value: 'new', label: '新建' },
  { value: 'claimed', label: '已认领' },
  { value: 'converted', label: '已转化' },
  { value: 'unassigned', label: '待分配' },
];
const prospectStatuses = [
  { value: '', label: '全部状态' },
  { value: 'qualified', label: '已 qualified' },
  { value: 'won', label: '已赢单' },
  { value: 'lost', label: '已输单' },
  { value: 'negotiating', label: '谈判中' },
];
const orderStatuses = [
  { value: '', label: '全部状态' },
  { value: 'draft', label: '草稿' },
  { value: 'confirmed', label: '已确认' },
  { value: 'completed', label: '已完成' },
  { value: 'cancelled', label: '已取消' },
];

const isAdmin = computed(() => auth.isAdmin);
const canReassign = computed(() => ['admin', 'store_manager'].includes(auth.role));

let simulation = null;

const ROLE_COLORS = {
  store_manager: '#e6a23c',
  store_clerk: '#409eff',
  electrical_engineer: '#67c23a',
  structural_engineer: '#909399',
  construction_captain: '#f56c6c',
};

const ROLE_LABELS = {
  store_manager: '店长',
  store_clerk: '销售员',
  electrical_engineer: '电气工程师',
  structural_engineer: '结构工程师',
  construction_captain: 'Captain',
};

const DATA_COLORS = {
  lead: '#409eff',
  prospect: '#e6a23c',
  order: '#67c23a',
};

async function loadOrgChart() {
  loading.value = true;
  try {
    const data = await get('/org-chart/org-structure');
    orgData.value = data;
    renderOrgChart();
  } catch (e) {
    ElMessage.error(t('加载组织架构失败'));
  } finally {
    loading.value = false;
  }
}

async function loadSalesOverview() {
  try {
    const params = new URLSearchParams();
    if (leadStatusFilter.value) params.set('lead_status', leadStatusFilter.value);
    if (prospectStatusFilter.value) params.set('prospect_status', prospectStatusFilter.value);
    if (orderStatusFilter.value) params.set('order_status', orderStatusFilter.value);
    const query = params.toString();
    const data = await get(`/org-chart/sales-overview${query ? `?${query}` : ''}`);
    salesData.value = data;
    if (showSalesOverview.value) renderSalesOverview();
  } catch (e) {
    ElMessage.error(t('加载销售概览失败'));
  }
}

watch([leadStatusFilter, prospectStatusFilter, orderStatusFilter], loadSalesOverview);

function buildNodesAndLinks() {
  const nodes = [];
  const links = [];
  let idx = 0;

  // 门店簇
  for (const store of orgData.value.stores) {
    const storeNode = {
      id: `store-${store.id}`,
      name: store.name,
      type: 'store',
      clusterId: store.id,
      r: 28,
      color: '#303133',
      label: store.name,
    };
    nodes.push(storeNode);

    for (const member of store.members) {
      const memberNode = {
        id: `user-${member.id}`,
        name: member.name,
        type: member.role,
        clusterId: store.id,
        store_id: store.id,
        r: member.role === 'store_manager' ? 18 : 14,
        color: ROLE_COLORS[member.role] || '#909399',
        label: `${member.name}（${ROLE_LABELS[member.role] || member.role}）`,
      };
      nodes.push(memberNode);
      links.push({ source: storeNode.id, target: memberNode.id, type: 'store_member' });
    }
  }

  // 跨门店角色节点
  for (const cross of orgData.value.cross_roles) {
    const crossNode = {
      id: `cross-${cross.id}`,
      name: cross.name,
      type: cross.role,
      clusterId: null,
      r: 16,
      color: ROLE_COLORS[cross.role] || '#909399',
      label: `${cross.name}（${ROLE_LABELS[cross.role] || cross.role}）`,
      isCrossRole: true,
      user_id: cross.id,
    };
    nodes.push(crossNode);

    // 跨门店连线
    if (cross.store_links) {
      for (const link of cross.store_links) {
        links.push({
          source: crossNode.id,
          target: `store-${link.store_id}`,
          type: 'cross_store',
          label: link.store_name,
        });
      }
    }
  }

  return { nodes, links };
}

function renderOrgChart() {
  const svg = d3.select(svgRef.value);
  svg.selectAll('*').remove();

  const width = 1200;
  const height = 600;

  svg.attr('viewBox', `0 0 ${width} ${height}`)
    .attr('width', '100%')
    .attr('height', height);

  const { nodes, links } = buildNodesAndLinks();
  if (!nodes.length) return;

  // 力学模拟
  simulation = d3.forceSimulation(nodes)
    .force('link', d3.forceLink(links).id((d) => d.id)
      .distance((l) => l.type === 'cross_store' ? 120 : 80)
      .strength((l) => l.type === 'cross_store' ? 0.3 : 0.8))
    .force('charge', d3.forceManyBody().strength(-200))
    .force('cluster', (alpha) => {
      // 簇内引力：同门店成员向门店中心聚拢
      const clusterGroups = d3.group(nodes, (d) => d.clusterId);
      for (const [cid, group] of clusterGroups) {
        if (!cid) continue;
        const cx = d3.mean(group, (d) => d.x);
        const cy = d3.mean(group, (d) => d.y);
        for (const d of group) {
          if (d.type === 'store') continue;
          d.vx += (cx - d.x) * 0.02 * alpha;
          d.vy += (cy - d.y) * 0.02 * alpha;
        }
      }
    })
    .force('center', d3.forceCenter(width / 2, height / 2));

  // 连线
  const link = svg.append('g')
    .selectAll('line')
    .data(links)
    .join('line')
    .attr('stroke', (d) => d.type === 'cross_store' ? '#c0c4cc' : '#dcdfe6')
    .attr('stroke-width', (d) => d.type === 'cross_store' ? 1.5 : 1)
    .attr('stroke-dasharray', (d) => d.type === 'cross_store' ? '5,3' : 'none');

  // 连线标签
  const linkLabel = svg.append('g')
    .selectAll('text')
    .data(links.filter((l) => l.type === 'cross_store'))
    .join('text')
    .text((d) => d.label)
    .attr('font-size', 10)
    .attr('fill', '#909399')
    .attr('text-anchor', 'middle');

  // 节点
  const node = svg.append('g')
    .selectAll('g')
    .data(nodes)
    .join('g')
    .call(d3.drag()
      .on('start', dragStart)
      .on('drag', dragged)
      .on('end', dragEnd));

  node.append('circle')
    .attr('r', (d) => d.r)
    .attr('fill', (d) => d.color)
    .attr('stroke', (d) => d.type === 'store' ? '#fff' : 'none')
    .attr('stroke-width', 2);

  node.append('text')
    .text((d) => d.type === 'store' ? d.label : d.name)
    .attr('font-size', (d) => d.type === 'store' ? 13 : 11)
    .attr('fill', '#303133')
    .attr('text-anchor', 'middle')
    .attr('dy', (d) => d.r + 14);

  // Tooltip
  node.append('title')
    .text((d) => d.label || d.name);

  function ticked() {
    link
      .attr('x1', (d) => d.source.x)
      .attr('y1', (d) => d.source.y)
      .attr('x2', (d) => d.target.x)
      .attr('y2', (d) => d.target.y);
    linkLabel
      .attr('x', (d) => (d.source.x + d.target.x) / 2)
      .attr('y', (d) => (d.source.y + d.target.y) / 2 - 5);
    node.attr('transform', (d) => `translate(${d.x},${d.y})`);
  }

  simulation.on('tick', ticked);
}

function dragStart(event, d) {
  if (!event.active) simulation.alphaTarget(0.3).restart();
  d.fx = d.x;
  d.fy = d.y;
}

function dragged(event, d) {
  d.fx = event.x;
  d.fy = event.y;
}

function dragEnd(event, d) {
  if (!event.active) simulation.alphaTarget(0);
  d.fx = null;
  d.fy = null;

  // 跨门店角色拖拽到门店 → 提示管理员更新关联
  if (d.isCrossRole && isAdmin.value) {
    // 计算最近的门店节点
    const storeNodes = orgData.value.stores;
    let nearest = null;
    let minDist = Infinity;
    for (const store of storeNodes) {
      const storeNode = d3.select(svgRef.value).selectAll('g').filter((n) => n.id === `store-${store.id}`).datum();
      if (!storeNode) continue;
      const dist = Math.hypot(d.x - storeNode.x, d.y - storeNode.y);
      if (dist < minDist) { minDist = dist; nearest = store; }
    }
    if (nearest && minDist < 80) {
      ElMessage.info(`拖拽到门店「${nearest.name}」：可通过右键菜单管理关联`);
    }
  }
}

function buildSalesNodesAndLinks() {
  const nodes = [];
  const links = [];
  for (const cluster of salesData.value.clusters) {
    const sales = cluster.sales_person;
    const salesNode = {
      id: `sales-${sales.id}`,
      name: sales.name,
      type: 'sales_person',
      r: 16,
      color: '#409eff',
      label: sales.name,
    };
    nodes.push(salesNode);

    for (const lead of cluster.leads) {
      const leadNode = {
        id: `lead-${lead.id}`,
        name: lead.lead_no,
        type: 'lead',
        r: 8,
        color: DATA_COLORS.lead,
        label: lead.lead_no,
        status: lead.status,
        entity_type: 'lead',
        entity_id: lead.id,
        owner_id: lead.owner_user_id,
      };
      nodes.push(leadNode);
      links.push({ source: salesNode.id, target: leadNode.id, type: 'lead' });
    }

    for (const prospect of cluster.prospects) {
      const prospectNode = {
        id: `prospect-${prospect.id}`,
        name: prospect.prospect_no || prospect.name,
        type: 'prospect',
        r: 10,
        color: DATA_COLORS.prospect,
        label: prospect.prospect_no || prospect.name,
        status: prospect.status,
        entity_type: 'prospect',
        entity_id: prospect.id,
        owner_id: prospect.owner_user_id,
      };
      nodes.push(prospectNode);
      links.push({ source: salesNode.id, target: prospectNode.id, type: 'prospect' });
    }

    for (const order of cluster.orders) {
      const orderNode = {
        id: `order-${order.id}`,
        name: order.order_no,
        type: 'order',
        r: 12,
        color: DATA_COLORS.order,
        label: order.order_no,
        status: order.status,
      };
      nodes.push(orderNode);
      links.push({ source: salesNode.id, target: orderNode.id, type: 'order' });
    }
  }
  return { nodes, links };
}

function renderSalesOverview() {
  const svg = d3.select(svgRef.value);
  svg.selectAll('*').remove();

  const width = 1200;
  const height = 500;
  svg.attr('viewBox', `0 0 ${width} ${height}`).attr('width', '100%').attr('height', height);

  const { nodes, links } = buildSalesNodesAndLinks();
  if (!nodes.length) {
    svg.append('text').text(t('暂无销售数据')).attr('x', width / 2).attr('y', height / 2).attr('text-anchor', 'middle').attr('fill', '#909399');
    return;
  }

  const sim = d3.forceSimulation(nodes)
    .force('link', d3.forceLink(links).id((d) => d.id).distance(50).strength(0.6))
    .force('charge', d3.forceManyBody().strength(-100))
    .force('center', d3.forceCenter(width / 2, height / 2));

  const link = svg.append('g').selectAll('line').data(links).join('line')
    .attr('stroke', (d) => DATA_COLORS[d.type] || '#dcdfe6')
    .attr('stroke-width', 1)
    .attr('opacity', 0.5);

  const node = svg.append('g').selectAll('g').data(nodes).join('g')
    .call(d3.drag().on('start', (event, d) => {
      if (!event.active) sim.alphaTarget(0.3).restart();
      d.fx = d.x; d.fy = d.y;
    }).on('drag', (event, d) => {
      d.fx = event.x; d.fy = event.y;
    }).on('end', (event, d) => {
      if (!event.active) sim.alphaTarget(0);
      d.fx = null; d.fy = null;
      // 店长拖拽 lead/prospect 节点到另一个销售员 → 调整 owner
      if (canReassign.value && d.entity_type && ['lead', 'prospect'].includes(d.entity_type)) {
        const salesNodes = nodes.filter((n) => n.type === 'sales_person');
        let nearest = null;
        let minDist = 50;
        for (const sn of salesNodes) {
          const dist = Math.hypot(d.x - sn.x, d.y - sn.y);
          if (dist < minDist) { minDist = dist; nearest = sn; }
        }
        if (nearest) {
          const newOwnerId = Number(nearest.id.replace('sales-', ''));
          reassignOwner(d.entity_type, d.entity_id, newOwnerId, nearest.name);
        }
      }
    }));

  node.append('circle')
    .attr('r', (d) => d.r)
    .attr('fill', (d) => d.color)
    .attr('opacity', (d) => d.type === 'sales_person' ? 1 : 0.8);

  node.append('text')
    .text((d) => d.name)
    .attr('font-size', 9)
    .attr('fill', '#606266')
    .attr('text-anchor', 'middle')
    .attr('dy', (d) => d.r + 10);

  node.append('title').text((d) => d.label || d.name);

  sim.on('tick', () => {
    link.attr('x1', (d) => d.source.x).attr('y1', (d) => d.source.y)
      .attr('x2', (d) => d.target.x).attr('y2', (d) => d.target.y);
    node.attr('transform', (d) => `translate(${d.x},${d.y})`);
  });
}

async function reassignOwner(entityType, entityId, newOwnerId, newOwnerName) {
  try {
    await post('/org-chart/reassign-owner', {
      entity_type: entityType, entity_id: entityId, new_owner_id: newOwnerId,
    });
    ElMessage.success(`${t('已调整归属给')} ${newOwnerName}`);
    loadSalesOverview();
  } catch (e) {
    ElMessage.error(t('调整归属失败'));
  }
}

onMounted(() => {
  loadOrgChart();
  loadSalesOverview();
});

onUnmounted(() => {
  if (simulation) simulation.stop();
});
</script>

<template>
  <div class="org-chart-view">
    <div class="toolbar">
      <el-radio-group v-model="showSalesOverview" size="small">
        <el-radio-button :value="false">{{ t('组织架构图') }}</el-radio-button>
        <el-radio-button :value="true">{{ t('销售数据概览') }}</el-radio-button>
      </el-radio-group>

      <template v-if="showSalesOverview">
        <el-select v-model="leadStatusFilter" :placeholder="t('线索状态')" size="small" style="width:120px;margin-left:12px">
          <el-option v-for="s in leadStatuses" :key="s.value" :label="s.label" :value="s.value" />
        </el-select>
        <el-select v-model="prospectStatusFilter" :placeholder="t('商机状态')" size="small" style="width:120px;margin-left:8px">
          <el-option v-for="s in prospectStatuses" :key="s.value" :label="s.label" :value="s.value" />
        </el-select>
        <el-select v-model="orderStatusFilter" :placeholder="t('订单状态')" size="small" style="width:120px;margin-left:8px">
          <el-option v-for="s in orderStatuses" :key="s.value" :label="s.label" :value="s.value" />
        </el-select>
      </template>
    </div>

    <div class="legend" v-if="!showSalesOverview">
      <span v-for="(color, role) in ROLE_COLORS" :key="role" class="legend-item">
        <span class="dot" :style="{ background: color }"></span>{{ ROLE_LABELS[role] || role }}
      </span>
    </div>
    <div class="legend" v-else>
      <span v-for="(color, type) in DATA_COLORS" :key="type" class="legend-item">
        <span class="dot" :style="{ background: color }"></span>{{ type }}
      </span>
      <span v-if="canReassign" class="hint">{{ t('拖拽 lead/prospect 节点到销售员可调整归属') }}</span>
    </div>

    <div class="chart-container" v-loading="loading">
      <svg ref="svgRef"></svg>
    </div>
  </div>
</template>

<style scoped>
.org-chart-view { padding: 16px; }
.toolbar { display: flex; align-items: center; margin-bottom: 12px; }
.legend { margin-bottom: 8px; font-size: 12px; color: #606266; }
.legend-item { margin-right: 16px; display: inline-flex; align-items: center; gap: 4px; }
.dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; }
.hint { color: #e6a23c; margin-left: 16px; }
.chart-container { background: #fff; border-radius: 8px; border: 1px solid #ebeef5; }
</style>
