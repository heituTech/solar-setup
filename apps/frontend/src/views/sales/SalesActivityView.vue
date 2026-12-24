<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue';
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
  LEAD_STATUS_TYPE,
  PROSPECT_STATUS_TYPE,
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

// 特殊配置：是否显示已合格(Qualified)线索。默认隐藏（已转化的合格线索以商机节点展示）
const SHOW_QUALIFIED_KEY = 'erp_tree_show_qualified';
const showQualified = ref(false);
try { showQualified.value = localStorage.getItem(SHOW_QUALIFIED_KEY) === '1'; } catch { /* ignore */ }
function onToggleShowQualified(value) {
  showQualified.value = value;
  try { localStorage.setItem(SHOW_QUALIFIED_KEY, value ? '1' : '0'); } catch { /* ignore */ }
  load();
}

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
    if (showQualified.value) params.set('include_qualified_leads', '1');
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

/** 日期格式化为 YYYY-MM-DD：兼容后端字符串日期与 ISO/Date 序列化值。 */
function fmtDate(value) {
  if (!value) return '';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value).slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
function fmtDateTime(value) {
  if (!value) return '';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(value)) {
    return value.replace('T', ' ').slice(0, 16);
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${fmtDate(value)} ${hh}:${mm}`;
}

function leafLabel(type, item) {
  const statusMap = STATUS_TEXT[type];
  const statusText = item.status ? (statusMap?.[item.status] ? t(statusMap[item.status]) : item.status) : '';
  if (type === 'lead') {
    // 统一格式：创建日期 + 空格 + 客户姓名 + 空格 + [线索状态]
    const date = fmtDate(item.created_at);
    const name = item.name || item.lead_no || `#${item.id}`;
    return `${date ? `${date} ` : ''}${name}${statusText ? ` [${statusText}]` : ''}`;
  }
  if (type === 'prospect') {
    // 统一格式：转化日期 + 空格 + 客户姓名 + [商机状态]（created_at 即转商机日期）
    const date = fmtDate(item.created_at || item.qualified_at);
    const name = item.name || item.prospect_no || `#${item.id}`;
    return `${date ? `${date} ` : ''}${name}${statusText ? ` [${statusText}]` : ''}`;
  }
  let base = '';
  if (type === 'order') base = item.order_no || `#${item.id}`;
  else base = item.name || item.code || `#${item.id}`;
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
          entityId: item.id,
          entity: item,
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
    .style('cursor', (d) => ((d.data.hasChildren || d.data.kind === 'leaf') ? 'pointer' : 'default'))
    .on('click', (event, d) => {
      event.stopPropagation();
      // 实体叶子节点（客户/线索/商机/订单）点击弹出详情面板；分组/人员节点保持展开折叠
      if (d.data.kind === 'leaf' && d.data.entityType && d.data.entity) {
        openEntityDetail(d.data.entityType, d.data.entity);
      } else {
        toggleNode(d);
      }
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

// ---------------------------------------------------------------------------
// 节点点击 → 实体详情抽屉（线索 / 商机 / 客户 / 订单）
// ---------------------------------------------------------------------------
const detailDrawer = ref(false);
const detailLoading = ref(false);
const detailType = ref('');
const leadDetail = ref(null);
const prospectDetail = ref(null);
const customerDetail = ref(null);
const orderDetail = ref(null);

const ENTITY_TITLE_KEY = {
  lead: '线索详情', prospect: '商机详情', customer: '客户详情', order: '订单详情',
};
const detailTitle = computed(() => t(ENTITY_TITLE_KEY[detailType.value] || '详情'));

function leadStatusText(value) { return value ? t(LEAD_STATUS_MAP[value] || value) : '-'; }
function prospectStatusText(value) { return value ? t(PROSPECT_STATUS_MAP[value] || value) : '-'; }
function orderStatusText(value) { return value ? t(ORDER_STATUS_MAP[value] || value) : '-'; }
function leadTagType(value) { return LEAD_STATUS_TYPE[value] || 'info'; }
function prospectTagType(value) { return PROSPECT_STATUS_TYPE[value] || 'info'; }
function orderTagType(value) {
  return ({ confirmed: 'success', cancelled: 'danger', draft: 'info' })[value] || 'info';
}
function orderKindText(kind) {
  return kind === 'project' ? t('项目订单') : t('门店零售单');
}

async function openEntityDetail(type, entity) {
  if (!entity || !entity.id) return;
  detailType.value = type;
  detailDrawer.value = true;
  detailLoading.value = true;
  leadDetail.value = null;
  prospectDetail.value = null;
  customerDetail.value = null;
  orderDetail.value = null;
  try {
    if (type === 'lead') {
      leadDetail.value = await get(`/project/leads/${entity.id}`);
    } else if (type === 'prospect') {
      const [detail, links] = await Promise.all([
        get(`/project/prospects/${entity.id}`),
        get(`/project/prospects/${entity.id}/order-links`).catch(() => ({ items: [] })),
      ]);
      prospectDetail.value = { ...detail, orderLinks: links.items || [] };
    } else if (type === 'customer') {
      customerDetail.value = await get(`/project/customers/${entity.id}/orders`);
    } else if (type === 'order') {
      orderDetail.value = await get(`/sales/orders/${entity.id}`);
    }
  } catch (error) {
    ElMessage.error(error?.message || t('详情加载失败'));
  } finally {
    detailLoading.value = false;
  }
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
      <el-tooltip :content="$t('默认隐藏已合格线索；开启后仅显示未转化的合格线索，已转化的以商机节点展示')" placement="top">
        <el-checkbox
          :model-value="showQualified"
          size="small"
          class="qualified-switch"
          @change="onToggleShowQualified"
        >{{ $t('显示已合格线索') }}</el-checkbox>
      </el-tooltip>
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
        <span class="hint">{{ $t('点击客户 / 线索 / 商机 / 订单节点查看详情，点击分组节点展开 / 折叠；拖拽画布平移，滚轮缩放') }}</span>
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

    <!-- 节点实体详情抽屉 -->
    <el-drawer v-model="detailDrawer" :title="detailTitle" size="min(500px, 94vw)" destroy-on-close>
      <div v-loading="detailLoading" class="entity-drawer-body">
        <!-- 线索详情 -->
        <div v-if="detailType === 'lead' && leadDetail" class="entity-detail">
          <div class="detail-head">
            <span class="detail-no">{{ leadDetail.lead.lead_no }}</span>
            <el-tag size="small" :type="leadTagType(leadDetail.lead.status)">
              {{ leadStatusText(leadDetail.lead.status) }}
            </el-tag>
          </div>
          <el-descriptions :column="1" border size="small">
            <el-descriptions-item :label="$t('联系人')">{{ leadDetail.lead.contact_name || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('电话')">{{ leadDetail.lead.phone || '-' }}</el-descriptions-item>
            <el-descriptions-item label="Telegram">{{ leadDetail.lead.telegram || '-' }}</el-descriptions-item>
            <el-descriptions-item label="WhatsApp">{{ leadDetail.lead.whatsapp || '-' }}</el-descriptions-item>
            <el-descriptions-item label="WeChat">{{ leadDetail.lead.wechat || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('门店')">{{ leadDetail.lead.store_name || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('负责人')">{{ leadDetail.lead.owner_user_name || $t('未分配') }}</el-descriptions-item>
            <el-descriptions-item :label="$t('线索提供人')">{{ leadDetail.lead.provider_user_name || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('来源')">{{ leadDetail.lead.source || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('创建时间')">{{ fmtDateTime(leadDetail.lead.created_at) || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('意向描述')">{{ leadDetail.lead.intent || '-' }}</el-descriptions-item>
            <el-descriptions-item v-if="leadDetail.lead.remark" :label="$t('备注')">{{ leadDetail.lead.remark }}</el-descriptions-item>
          </el-descriptions>

          <div class="detail-title">{{ $t('关联客户') }}</div>
          <div v-if="leadDetail.customer" class="related-card">
            {{ leadDetail.customer.code }} · {{ leadDetail.customer.name }} · {{ leadDetail.customer.phone || '-' }}
          </div>
          <div v-else class="muted">-</div>

          <div class="detail-title">{{ $t('关联商机') }}</div>
          <div v-if="leadDetail.prospect" class="related-card">
            {{ leadDetail.prospect.prospect_no }}
            <el-tag size="small" :type="prospectTagType(leadDetail.prospect.status)" class="inline-tag">
              {{ prospectStatusText(leadDetail.prospect.status) }}
            </el-tag>
          </div>
          <div v-else class="muted">{{ $t('暂未转商机') }}</div>

          <div class="detail-title">{{ $t('跟进记录') }}（{{ leadDetail.followups?.length || 0 }}）</div>
          <el-timeline v-if="leadDetail.followups?.length" class="follow-timeline">
            <el-timeline-item
              v-for="item in leadDetail.followups" :key="item.id"
              :timestamp="fmtDateTime(item.created_at)" placement="top"
            >
              <div class="fu-content">{{ item.content }}</div>
              <div class="muted fu-meta">
                {{ item.created_by_name }}
                <template v-if="item.next_follow_at"> · {{ $t('下次跟进') }} {{ fmtDateTime(item.next_follow_at) }}</template>
              </div>
            </el-timeline-item>
          </el-timeline>
          <div v-else class="muted">{{ $t('暂无跟进记录') }}</div>
        </div>

        <!-- 商机详情 -->
        <div v-else-if="detailType === 'prospect' && prospectDetail" class="entity-detail">
          <div class="detail-head">
            <span class="detail-no">{{ prospectDetail.prospect.prospect_no }}</span>
            <el-tag size="small" :type="prospectTagType(prospectDetail.prospect.status)">
              {{ prospectStatusText(prospectDetail.prospect.status) }}
            </el-tag>
            <el-tag v-if="prospectDetail.prospect.level_name || prospectDetail.prospect.quiz_grade" size="small" type="warning">
              {{ prospectDetail.prospect.level_name || prospectDetail.prospect.quiz_grade }}
            </el-tag>
          </div>
          <el-descriptions :column="1" border size="small">
            <el-descriptions-item :label="$t('商机名称')">{{ prospectDetail.prospect.name || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('客户')">{{ prospectDetail.customer?.name || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('电话')">{{ prospectDetail.prospect.phone || prospectDetail.customer?.phone || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('负责人')">{{ prospectDetail.prospect.owner_user_name || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('来源')">{{ prospectDetail.prospect.source || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('转化日期')">{{ fmtDate(prospectDetail.prospect.created_at) || '-' }}</el-descriptions-item>
            <el-descriptions-item v-if="prospectDetail.prospect.won_at" :label="$t('成交时间')">
              {{ fmtDateTime(prospectDetail.prospect.won_at) }}
            </el-descriptions-item>
            <el-descriptions-item v-if="prospectDetail.prospect.lost_reason" :label="$t('流失原因')">
              {{ prospectDetail.prospect.lost_reason }}
            </el-descriptions-item>
            <el-descriptions-item v-if="prospectDetail.prospect.remark" :label="$t('备注')">
              {{ prospectDetail.prospect.remark }}
            </el-descriptions-item>
          </el-descriptions>

          <div class="detail-title">{{ $t('来源线索') }}</div>
          <div v-if="prospectDetail.lead" class="related-card">
            {{ prospectDetail.lead.lead_no }} · {{ prospectDetail.lead.contact_name }} ·
            {{ prospectDetail.lead.phone || '-' }}
            <div v-if="prospectDetail.lead.intent" class="muted">{{ prospectDetail.lead.intent }}</div>
          </div>
          <div v-else class="muted">-</div>

          <div class="detail-title">{{ $t('关联订单') }}（{{ prospectDetail.orderLinks.length }}）</div>
          <el-table :data="prospectDetail.orderLinks" size="small" border v-if="prospectDetail.orderLinks.length">
            <el-table-column prop="order_no" :label="$t('订单号')" min-width="150" />
            <el-table-column :label="$t('类型')" width="92">
              <template #default="{ row }">{{ orderKindText(row.order_kind) }}</template>
            </el-table-column>
            <el-table-column :label="$t('状态')" width="86">
              <template #default="{ row }">
                <el-tag size="small" :type="orderTagType(row.status)">{{ orderStatusText(row.status) }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column :label="$t('金额')" width="92" align="right">
              <template #default="{ row }">{{ Number(row.total_amount || 0).toLocaleString() }}</template>
            </el-table-column>
          </el-table>
          <div v-else class="muted">{{ $t('暂无关联订单') }}</div>
        </div>

        <!-- 客户详情 -->
        <div v-else-if="detailType === 'customer' && customerDetail" class="entity-detail">
          <div class="detail-head">
            <span class="detail-no">{{ customerDetail.customer.name }}</span>
            <span class="muted">{{ customerDetail.customer.code }}</span>
            <el-tag v-if="customerDetail.customer.tier_name" size="small" type="warning">
              {{ customerDetail.customer.tier_name }}
            </el-tag>
          </div>
          <el-descriptions :column="1" border size="small">
            <el-descriptions-item :label="$t('电话')">{{ customerDetail.customer.phone || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('邮箱')">{{ customerDetail.customer.email || '-' }}</el-descriptions-item>
            <el-descriptions-item label="Telegram">{{ customerDetail.customer.telegram || '-' }}</el-descriptions-item>
            <el-descriptions-item label="WhatsApp">{{ customerDetail.customer.whatsapp || '-' }}</el-descriptions-item>
            <el-descriptions-item label="WeChat">{{ customerDetail.customer.wechat || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('地址')">{{ customerDetail.customer.address || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('所属销售')">{{ customerDetail.customer.owner_user_name || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('累计成交')">
              ${{ Number(customerDetail.customer.total_won_amount || 0).toLocaleString() }}
              ／ {{ customerDetail.customer.order_count || 0 }} {{ $t('单') }}
            </el-descriptions-item>
            <el-descriptions-item :label="$t('创建时间')">{{ fmtDateTime(customerDetail.customer.created_at) || '-' }}</el-descriptions-item>
            <el-descriptions-item v-if="customerDetail.customer.remark" :label="$t('备注')">{{ customerDetail.customer.remark }}</el-descriptions-item>
          </el-descriptions>

          <div class="detail-title">{{ $t('订单记录') }}（{{ customerDetail.orders.length }}）</div>
          <el-table :data="customerDetail.orders" size="small" border v-if="customerDetail.orders.length">
            <el-table-column prop="order_no" :label="$t('订单号')" min-width="150" />
            <el-table-column :label="$t('状态')" width="86">
              <template #default="{ row }">
                <el-tag size="small" :type="orderTagType(row.status)">{{ orderStatusText(row.status) }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column :label="$t('金额')" width="96" align="right">
              <template #default="{ row }">{{ Number(row.total_amount || 0).toLocaleString() }}</template>
            </el-table-column>
            <el-table-column :label="$t('日期')" width="104">
              <template #default="{ row }">{{ fmtDate(row.created_at) }}</template>
            </el-table-column>
          </el-table>
          <div v-else class="muted">{{ $t('暂无订单') }}</div>

          <div class="detail-title">{{ $t('关联线索') }}（{{ customerDetail.leads?.length || 0 }}）</div>
          <el-table :data="customerDetail.leads || []" size="small" border v-if="customerDetail.leads?.length">
            <el-table-column prop="lead_no" :label="$t('线索号')" min-width="140" />
            <el-table-column prop="contact_name" :label="$t('联系人')" min-width="100" />
            <el-table-column :label="$t('状态')" width="86">
              <template #default="{ row }">
                <el-tag size="small" :type="leadTagType(row.status)">{{ leadStatusText(row.status) }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column :label="$t('日期')" width="104">
              <template #default="{ row }">{{ fmtDate(row.created_at) }}</template>
            </el-table-column>
          </el-table>
          <div v-else class="muted">{{ $t('暂无线索') }}</div>
        </div>

        <!-- 订单详情 -->
        <div v-else-if="detailType === 'order' && orderDetail" class="entity-detail">
          <div class="detail-head">
            <span class="detail-no">{{ orderDetail.order_no }}</span>
            <el-tag size="small" :type="orderTagType(orderDetail.status)">{{ orderStatusText(orderDetail.status) }}</el-tag>
            <el-tag v-if="orderDetail.prospect_no" size="small" type="success">{{ orderDetail.prospect_no }}</el-tag>
            <el-tag v-else size="small" type="info">{{ $t('未绑定商机') }}</el-tag>
          </div>
          <el-alert
            v-if="!orderDetail.prospect_id" type="info" :closable="false" show-icon class="commission-hint"
            :title="$t('该订单未绑定商机，金额计入团队销售业绩，不纳入个人提成核算')"
          />
          <el-descriptions :column="1" border size="small">
            <el-descriptions-item :label="$t('客户')">{{ orderDetail.customer_name || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('电话')">{{ orderDetail.customer_phone || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('门店')">{{ orderDetail.store_name || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('订单金额')">${{ Number(orderDetail.total_amount || 0).toLocaleString() }}</el-descriptions-item>
            <el-descriptions-item :label="$t('已付金额')">${{ Number(orderDetail.paid_amount || 0).toLocaleString() }}</el-descriptions-item>
            <el-descriptions-item :label="$t('下单人')">{{ orderDetail.created_by_name || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('创建时间')">{{ fmtDateTime(orderDetail.created_at) || '-' }}</el-descriptions-item>
            <el-descriptions-item v-if="orderDetail.confirmed_at" :label="$t('确认时间')">
              {{ fmtDateTime(orderDetail.confirmed_at) }}
            </el-descriptions-item>
            <el-descriptions-item v-if="orderDetail.project" :label="$t('项目工单')">
              {{ orderDetail.project.project_no }}（{{ orderDetail.project.status }}）
            </el-descriptions-item>
            <el-descriptions-item v-if="orderDetail.remark" :label="$t('备注')">{{ orderDetail.remark }}</el-descriptions-item>
          </el-descriptions>
          <div class="detail-title">{{ $t('订单明细') }}（{{ orderDetail.items?.length || 0 }}）</div>
          <el-table :data="orderDetail.items || []" size="small" border>
            <el-table-column prop="product_name" :label="$t('产品')" min-width="160" />
            <el-table-column prop="qty" :label="$t('数量')" width="70" align="center" />
            <el-table-column :label="$t('单价')" width="100" align="right">
              <template #default="{ row }">{{ Number(row.unit_price ?? row.price ?? 0).toLocaleString() }}</template>
            </el-table-column>
          </el-table>
        </div>
      </div>
    </el-drawer>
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

/* 节点详情抽屉 */
.qualified-switch { height: 24px; }
.entity-drawer-body { padding: 0 2px; }
.detail-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }
.detail-no { font-weight: 600; font-size: 15px; color: #303133; }
.inline-tag { margin-left: 6px; }
.detail-title { margin: 16px 0 8px; font-weight: 600; font-size: 13px; color: #303133; }
.related-card {
  font-size: 13px; line-height: 1.6;
  background: var(--el-fill-color-light); border-radius: 6px; padding: 8px 10px;
}
.muted { color: #909399; font-size: 12px; }
.follow-timeline { margin-top: 8px; padding-left: 4px; }
.fu-content { font-size: 13px; line-height: 1.6; }
.fu-meta { margin-top: 2px; }
.commission-hint { margin-bottom: 12px; }
.entity-detail :deep(.el-descriptions__label) { width: 96px; }

@media (max-width: 768px) {
  .toolbar { gap: 8px; }
  .status-select { width: calc(50% - 4px); }
  .qualified-switch { width: 100%; margin-right: 0; }
  .totals { margin-left: 0; width: 100%; }
  .sub-toolbar { align-items: flex-start; }
  .tree-actions .el-button { padding: 7px 10px; }
  .tree-container { height: calc(100vh - 320px); min-height: 380px; }
  .entity-detail :deep(.el-table) { font-size: 12px; }
}
</style>
