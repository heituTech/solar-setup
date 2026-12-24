<script setup>
import { ref, onMounted, onBeforeUnmount, watch } from 'vue';
import {
  select, hierarchy, tree, linkHorizontal, zoom as d3Zoom, zoomIdentity,
} from 'd3';
import { get } from '@/api/client';
import { t } from '@/i18n';
import { ElMessage } from 'element-plus';
import {
  LEAD_STATUS as LEAD_STATUS_MAP,
  PROSPECT_STATUS as PROSPECT_STATUS_MAP,
  ORDER_STATUS as ORDER_STATUS_MAP,
} from '@/utils/format';

const loading = ref(false);
const data = ref({ clusters: [], totals: {} });

// 实体类型筛选器：线索 / 商机 / 订单 / 客户
const TYPE_KEYS = ['lead', 'prospect', 'order', 'customer'];
const TYPE_META = {
  lead: { label: '线索', key: 'leads', color: '#409eff' },
  prospect: { label: '商机', key: 'prospects', color: '#e6a23c' },
  order: { label: '订单', key: 'orders', color: '#67c23a' },
  customer: { label: '客户', key: 'customers', color: '#909399' },
};
const activeTypes = ref([...TYPE_KEYS]);

const leadStatus = ref('');
const prospectStatus = ref('');
const orderStatus = ref('');

// 状态选项与系统其他页面保持同一套枚举（见 utils/format.js）
const toStatusOptions = (map) => [{ value: '', label: '全部' }]
  .concat(Object.entries(map).map(([value, label]) => ({ value, label })));
const LEAD_STATUS = toStatusOptions(LEAD_STATUS_MAP);
const PROSPECT_STATUS = toStatusOptions(PROSPECT_STATUS_MAP);
const ORDER_STATUS = toStatusOptions(ORDER_STATUS_MAP);
const STATUS_TEXT = {
  lead: LEAD_STATUS_MAP,
  prospect: PROSPECT_STATUS_MAP,
  order: ORDER_STATUS_MAP,
};

const svgRef = ref(null);
const svgWrap = ref(null);
const hasData = ref(false);
// 被折叠的节点 id（销售员节点 / 类型分组节点）
const collapsed = ref(new Set());
const collapsibleIds = ref([]);
let zoomBehavior = null;
let resizeObserver = null;
let lastWidth = 0;
let lastHeight = 0;
let measureCtx = null;

async function load() {
  loading.value = true;
  try {
    const params = new URLSearchParams();
    if (leadStatus.value) params.set('lead_status', leadStatus.value);
    if (prospectStatus.value) params.set('prospect_status', prospectStatus.value);
    if (orderStatus.value) params.set('order_status', orderStatus.value);
    const qs = params.toString();
    data.value = await get(`/org-chart/sales-overview${qs ? `?${qs}` : ''}`);
    // 数据量较大时默认收起明细叶子，仅展开到「销售员 → 类型分组」
    const leafCount = (data.value.clusters || []).reduce((sum, cluster) => (
      sum + TYPE_KEYS.reduce((sub, type) => sub + (cluster[TYPE_META[type].key] || []).length, 0)
    ), 0);
    const narrowView = typeof window !== 'undefined' && window.innerWidth <= 768;
    if (leafCount > 60 || (narrowView && leafCount > 4)) {
      const ids = new Set();
      for (const cluster of data.value.clusters || []) {
        for (const type of TYPE_KEYS) {
          if ((cluster[TYPE_META[type].key] || []).length) ids.add(`group-${cluster.sales_person.id}-${type}`);
        }
      }
      collapsed.value = ids;
    } else {
      collapsed.value = new Set();
    }
    render();
  } catch (e) {
    ElMessage.error(t('加载销售概览失败'));
  } finally {
    loading.value = false;
  }
}

watch([leadStatus, prospectStatus, orderStatus], load);
watch(activeTypes, () => render(), { deep: true });

function leafLabel(type, item) {
  let base = '';
  if (type === 'lead') base = item.lead_no + (item.name ? ` · ${item.name}` : '');
  else if (type === 'prospect') base = item.prospect_no || item.name || `#${item.id}`;
  else if (type === 'order') base = item.order_no || `#${item.id}`;
  else base = item.name || item.code || `#${item.id}`;
  const statusMap = STATUS_TEXT[type];
  const statusText = item.status ? (statusMap?.[item.status] ? t(statusMap[item.status]) : item.status) : '';
  return statusText ? `${base} [${statusText}]` : base;
}

function buildRootData() {
  const root = {
    nodeId: 'root', label: t('销售团队'), kind: 'root', hasChildren: false, children: [],
  };
  for (const cluster of data.value.clusters || []) {
    const sales = cluster.sales_person;
    const salesNode = {
      nodeId: `sales-${sales.id}`, label: sales.name, kind: 'sales', hasChildren: false, children: [],
    };
    for (const type of activeTypes.value) {
      const meta = TYPE_META[type];
      const items = cluster[meta.key] || [];
      if (!items.length) continue;
      const groupNode = {
        nodeId: `group-${sales.id}-${type}`,
        label: `${t(meta.label)} ${items.length}`,
        kind: 'group',
        entityType: type,
        hasChildren: true,
        children: items.map((item) => ({
          nodeId: `${type}-${item.id}`,
          label: leafLabel(type, item),
          kind: 'leaf',
          entityType: type,
          hasChildren: false,
        })),
      };
      salesNode.children.push(groupNode);
      salesNode.hasChildren = true;
    }
    if (salesNode.children.length) root.children.push(salesNode);
  }
  root.hasChildren = root.children.length > 0;
  return root;
}

function textWidth(text) {
  if (!measureCtx) {
    const canvas = document.createElement('canvas');
    measureCtx = canvas.getContext('2d');
    measureCtx.font = '12px -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
  }
  return measureCtx.measureText(text).width;
}

function fitLabel(label, maxWidth = 320) {
  if (textWidth(label) <= maxWidth) return label;
  // 按像素宽度二分截断，避免中英文混排时按字符截断浪费空间
  let low = 0;
  let high = label.length;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (textWidth(`${label.slice(0, mid)}…`) <= maxWidth) low = mid;
    else high = mid - 1;
  }
  return `${label.slice(0, low)}…`;
}

function render() {
  const wrap = svgWrap.value;
  const svgEl = svgRef.value;
  if (!wrap || !svgEl) return;
  const width = Math.max(320, wrap.clientWidth || 0);
  const height = Math.max(460, wrap.clientHeight || 0);
  const svg = select(svgEl);
  svg.selectAll('*').remove();
  svg.attr('width', width).attr('height', height);

  const rootData = buildRootData();
  if (!rootData.children.length) {
    hasData.value = false;
    return;
  }
  hasData.value = true;

  const root = hierarchy(rootData);
  const collapsible = [];
  root.each((node) => {
    if (node.data.hasChildren && node.children) {
      collapsible.push(node.data.nodeId);
      if (collapsed.value.has(node.data.nodeId)) node.children = null;
    }
  });
  collapsibleIds.value = collapsible;

  // d3-hierarchy/tree：水平树，x 为纵向坐标、y 为深度方向坐标
  const layout = tree().nodeSize([38, 240]);
  layout(root);

  let minX = Infinity;
  let maxX = -Infinity;
  let maxY = 0;
  root.each((node) => {
    minX = Math.min(minX, node.x);
    maxX = Math.max(maxX, node.x);
    maxY = Math.max(maxY, node.y);
  });
  const hasVisibleLeaves = root.descendants().some((d) => d.data.kind === 'leaf');
  const contentW = maxY + (hasVisibleLeaves ? 390 : 150);
  const contentH = Math.max(1, maxX - minX + 40);
  const narrow = width <= 480;
  const fitScale = Math.min(1, (width - 16) / contentW, (height - 16) / contentH);
  // 窄屏：折叠态完整居中展示；展开叶子后全量适配过小，保底缩放并从左上开始，允许拖拽 / 双指平移
  const scale = narrow && hasVisibleLeaves ? Math.max(fitScale, 0.5) : fitScale;
  const tx = narrow ? Math.max(8, (width - contentW * scale) / 2) : (width - contentW * scale) / 2;
  const ty = narrow ? Math.max(12, (height - contentH * scale) / 2) : (height - contentH * scale) / 2;
  const fitTransform = zoomIdentity
    .translate(tx, ty)
    .scale(scale);

  const viewport = svg.append('g').attr('class', 'tree-viewport');

  // 连线：类型分支使用对应主题色，销售员到分组使用中性色
  viewport.append('g').attr('class', 'links')
    .selectAll('path')
    .data(root.links())
    .join('path')
    .attr('fill', 'none')
    .attr('stroke', (d) => (d.source.data.entityType
      ? TYPE_META[d.source.data.entityType].color
      : '#d7dce5'))
    .attr('stroke-opacity', (d) => (d.source.data.entityType ? 0.45 : 0.9))
    .attr('stroke-width', 1.3)
    .attr('d', linkHorizontal()
      .x((d) => d.y)
      .y((d) => d.x - minX + 20));

  const nodeGroups = viewport.append('g').attr('class', 'nodes')
    .selectAll('g.node')
    .data(root.descendants())
    .join('g')
    .attr('class', (d) => `node node--${d.data.kind}`)
    .attr('transform', (d) => `translate(${d.y},${d.x - minX + 20})`)
    .style('cursor', (d) => (d.data.hasChildren ? 'pointer' : 'default'))
    .on('click', (event, d) => {
      event.stopPropagation();
      toggleNode(d);
    });

  nodeGroups.each(function renderNode(d) {
    const el = select(this);
    const rawLabel = d.data.label || '';
    const label = d.data.kind === 'leaf' ? fitLabel(rawLabel) : rawLabel;
    const rectW = Math.max(44, textWidth(label) + 22);
    const rectH = 28;
    let fill = '#ffffff';
    let stroke = '#d4d7de';
    let textColor = '#4b5563';
    let strokeWidth = 1;
    if (d.data.kind === 'root') {
      fill = '#303133'; stroke = '#303133'; textColor = '#ffffff';
    } else if (d.data.kind === 'sales') {
      fill = '#409eff'; stroke = '#409eff'; textColor = '#ffffff';
    } else if (d.data.kind === 'group' && d.data.entityType) {
      const color = TYPE_META[d.data.entityType].color;
      fill = `${color}14`; stroke = color; textColor = color; strokeWidth = 1.3;
    } else if (d.data.kind === 'leaf' && d.data.entityType) {
      stroke = `${TYPE_META[d.data.entityType].color}88`;
    }

    el.append('rect')
      .attr('width', rectW)
      .attr('height', rectH)
      .attr('rx', 8)
      .attr('fill', fill)
      .attr('stroke', stroke)
      .attr('stroke-width', strokeWidth);
    el.append('text')
      .attr('x', 11)
      .attr('y', rectH / 2 + 4)
      .attr('font-size', 12)
      .attr('fill', textColor)
      .text(label);
    el.append('title').text(rawLabel);

    if (d.data.hasChildren) {
      const badgeX = rectW + 4;
      const badgeY = rectH / 2;
      const isCollapsed = collapsed.value.has(d.data.nodeId);
      el.append('circle')
        .attr('cx', badgeX)
        .attr('cy', badgeY)
        .attr('r', 8)
        .attr('fill', '#ffffff')
        .attr('stroke', '#c0c4cc')
        .attr('stroke-width', 1);
      el.append('text')
        .attr('x', badgeX)
        .attr('y', badgeY + 3.5)
        .attr('text-anchor', 'middle')
        .attr('font-size', 12)
        .attr('fill', '#606266')
        .text(isCollapsed ? '+' : '−');
    }
  });

  // 缩放 / 平移：滚轮缩放、拖拽平移、触屏双指缩放
  zoomBehavior = d3Zoom()
    .scaleExtent([0.2, 2.5])
    .on('zoom', (event) => viewport.attr('transform', event.transform));
  svg.call(zoomBehavior);
  svg.call(zoomBehavior.transform, fitTransform);
}

function toggleNode(d) {
  if (!d.data.hasChildren) return;
  const id = d.data.nodeId;
  const next = new Set(collapsed.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  collapsed.value = next;
  render();
}

function zoomBy(factor) {
  if (!svgRef.value || !zoomBehavior) return;
  select(svgRef.value).transition().duration(180).call(zoomBehavior.scaleBy, factor);
}

function fitView() {
  render();
}

function expandAll() {
  collapsed.value = new Set();
  render();
}

function collapseAll() {
  collapsed.value = new Set(collapsibleIds.value);
  render();
}

onMounted(() => {
  load();
  if (svgWrap.value && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver((entries) => {
      const rect = entries[0].contentRect;
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      if (w === lastWidth && h === lastHeight) return;
      lastWidth = w;
      lastHeight = h;
      render();
    });
    resizeObserver.observe(svgWrap.value);
  }
});

onBeforeUnmount(() => {
  if (resizeObserver) resizeObserver.disconnect();
});
</script>

<template>
  <div class="page sales-tree-view">
    <div class="toolbar">
      <span class="title">{{ $t('任务树') }}</span>
      <el-checkbox-group v-model="activeTypes" size="small" class="type-filters">
        <el-checkbox-button v-for="type in TYPE_KEYS" :key="type" :value="type">
          {{ $t(TYPE_META[type].label) }}
        </el-checkbox-button>
      </el-checkbox-group>
      <el-select
        v-show="activeTypes.includes('lead')"
        v-model="leadStatus" size="small" class="status-select"
        :placeholder="$t('线索状态')"
      >
        <el-option v-for="s in LEAD_STATUS" :key="s.value" :label="$t(s.label)" :value="s.value" />
      </el-select>
      <el-select
        v-show="activeTypes.includes('prospect')"
        v-model="prospectStatus" size="small" class="status-select"
        :placeholder="$t('商机状态')"
      >
        <el-option v-for="s in PROSPECT_STATUS" :key="s.value" :label="$t(s.label)" :value="s.value" />
      </el-select>
      <el-select
        v-show="activeTypes.includes('order')"
        v-model="orderStatus" size="small" class="status-select"
        :placeholder="$t('订单状态')"
      >
        <el-option v-for="s in ORDER_STATUS" :key="s.value" :label="$t(s.label)" :value="s.value" />
      </el-select>
      <span class="totals">
        {{ $t('线索') }} {{ data.totals?.leads || 0 }} ·
        {{ $t('商机') }} {{ data.totals?.prospects || 0 }} ·
        {{ $t('订单') }} {{ data.totals?.orders || 0 }} ·
        {{ $t('客户') }} {{ data.totals?.customers || 0 }}
      </span>
    </div>

    <div class="sub-toolbar">
      <div class="legend">
        <span v-for="type in TYPE_KEYS" :key="type" class="legend-item">
          <span class="dot" :style="{ background: TYPE_META[type].color }"></span>{{ $t(TYPE_META[type].label) }}
        </span>
        <span class="hint">{{ $t('点击节点展开 / 折叠，拖拽画布平移，滚轮缩放') }}</span>
      </div>
      <div class="tree-actions">
        <el-button size="small" @click="zoomBy(1.2)">+</el-button>
        <el-button size="small" @click="zoomBy(0.8)">−</el-button>
        <el-button size="small" @click="fitView">{{ $t('适应画布') }}</el-button>
        <el-button size="small" @click="expandAll">{{ $t('全部展开') }}</el-button>
        <el-button size="small" @click="collapseAll">{{ $t('全部折叠') }}</el-button>
      </div>
    </div>

    <div ref="svgWrap" class="tree-container" v-loading="loading">
      <svg ref="svgRef"></svg>
      <div v-if="!loading && !hasData" class="tree-empty">
        {{ activeTypes.length ? $t('暂无销售数据') : $t('请至少选择一种类型') }}
      </div>
    </div>
  </div>
</template>

<style scoped>
.sales-tree-view { display: flex; flex-direction: column; min-height: 100%; }
.toolbar {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 10px;
}
.title { font-size: 16px; font-weight: 600; color: #303133; }
.type-filters { display: flex; flex-wrap: wrap; gap: 6px; }
.type-filters :deep(.el-checkbox-button) { margin-right: 0; }
.status-select { width: 118px; }
.totals { margin-left: auto; font-size: 12px; color: #909399; white-space: nowrap; }

.sub-toolbar {
  display: flex; align-items: center; justify-content: space-between;
  gap: 10px; flex-wrap: wrap; margin-bottom: 8px;
}
.legend { font-size: 12px; color: #606266; display: flex; align-items: center; flex-wrap: wrap; gap: 4px 0; }
.legend-item { margin-right: 14px; display: inline-flex; align-items: center; gap: 4px; }
.dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; }
.hint { color: #909399; margin-left: 4px; }
.tree-actions { display: flex; gap: 6px; flex-wrap: wrap; }

.tree-container {
  position: relative;
  flex: 1;
  min-height: 480px;
  height: calc(100vh - 250px);
  background: #fff;
  border: 1px solid #ebeef5;
  border-radius: 8px;
  overflow: hidden;
}
.tree-container svg { display: block; width: 100%; height: 100%; }
.tree-empty {
  position: absolute; inset: 0;
  display: flex; align-items: center; justify-content: center;
  color: #909399; font-size: 13px; pointer-events: none;
}

@media (max-width: 768px) {
  .toolbar { gap: 8px; }
  .status-select { width: calc(50% - 4px); }
  .totals { margin-left: 0; width: 100%; }
  .sub-toolbar { align-items: flex-start; }
  .tree-actions .el-button { padding: 7px 10px; }
  .tree-container { height: calc(100vh - 320px); min-height: 380px; }
}
</style>
