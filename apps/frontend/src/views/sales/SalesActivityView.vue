<script setup>
import { ref, reactive, computed, nextTick, onMounted, onBeforeUnmount, watch } from 'vue';
import {
  select, hierarchy, tree, linkHorizontal, zoom as d3Zoom, zoomIdentity,
} from 'd3';
import { get, post, patch, del } from '@/api/client';
import { t, state as i18nState } from '@/i18n';
import { ElMessage, ElMessageBox } from 'element-plus';
import { useAuthStore } from '@/stores/auth';
import {
  LEAD_STATUS as LEAD_STATUS_MAP,
  PROSPECT_STATUS as PROSPECT_STATUS_MAP,
  ORDER_STATUS as ORDER_STATUS_MAP,
  LEAD_STATUS_TYPE,
  PROSPECT_STATUS_TYPE,
  leadInfoReady,
  leadMissingInfo,
} from '@/utils/format';
import { QUIZ_ITEMS } from '@/constants/quiz';
import TicketDrawer from '@/views/aftersales/TicketDrawer.vue';

const auth = useAuthStore();

const loading = ref(false);
const data = ref({ store_nodes: [], totals: {} });

// 实体类型筛选器：线索 / 商机 / 订单 / 售后工单（客户已从看板移除）
const TYPE_KEYS = ['lead', 'prospect', 'order', 'ticket'];
const TYPE_META = {
  lead: { label: '线索', key: 'leads', color: '#409eff' },
  prospect: { label: '商机', key: 'prospects', color: '#e6a23c' },
  order: { label: '订单', key: 'orders', color: '#67c23a' },
  ticket: { label: '售后工单', key: 'tickets', color: '#f56c6c' },
};
const activeTypes = ref([...TYPE_KEYS]);

const leadStatus = ref('');
const prospectStatus = ref('');
const orderStatus = ref('');

// 门店选择：admin 可选择任意门店/全部；店长/店员固定本店；工程师/队长可选择其负责门店
const storeOptions = ref([]);
const canSelectStore = ref(false);
const currentStoreId = ref(auth.user?.store_id ? Number(auth.user.store_id) : '');

// 店员多选筛选：空数组=全部人员；选中后 Canvas 与手机卡片共用同一过滤结果
const selectedClerkIds = ref([]);
const isMobile = ref(typeof window !== 'undefined' && window.innerWidth <= 768);

const clerkOptions = computed(() => {
  const map = new Map();
  for (const storeNode of data.value.store_nodes || []) {
    const storeName = storeNode.store?.name || '';
    for (const person of storeNode.people || []) {
      if (person.virtual || person.role !== 'store_clerk') continue;
      const id = String(person.id);
      if (!map.has(id)) {
        map.set(id, { value: id, label: person.name, storeNames: [] });
      }
      const option = map.get(id);
      if (storeName && !option.storeNames.includes(storeName)) option.storeNames.push(storeName);
    }
  }
  return [...map.values()].map((option) => ({
    value: option.value,
    label: option.storeNames.length > 1
      ? `${option.label}（${option.storeNames.join(' / ')}）`
      : option.label,
  }));
});

const visibleTotals = computed(() => {
  const totals = { leads: 0, prospects: 0, orders: 0, tickets: 0 };
  for (const storeNode of getFilteredStoreNodes()) {
    for (const person of storeNode.people || []) {
      for (const type of TYPE_KEYS) {
        totals[TYPE_META[type].key] += (person[TYPE_META[type].key] || []).length;
      }
    }
  }
  return totals;
});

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
// new(新建) 是已废弃的历史初始态，统一由 unassigned/assigned 表达，筛选器不再暴露
const LEAD_STATUS = toStatusOptions(LEAD_STATUS_MAP).filter((option) => option.value !== 'new');
const PROSPECT_STATUS = toStatusOptions(PROSPECT_STATUS_MAP);
const ORDER_STATUS = toStatusOptions(ORDER_STATUS_MAP);
const STATUS_TEXT = {
  lead: LEAD_STATUS_MAP,
  prospect: PROSPECT_STATUS_MAP,
  order: ORDER_STATUS_MAP,
};

// 售后工单状态/优先级（与售后工单模块一致）
const TICKET_STATUS_MAP = {
  open: '待受理', in_progress: '处理中', resolved: '已解决', closed: '已关闭',
};
const TICKET_STATUS_TYPE = {
  open: 'danger', in_progress: 'warning', resolved: 'success', closed: 'info',
};
const TICKET_PRIORITY_MAP = { low: '低', normal: '普通', high: '高', urgent: '紧急' };

// 看板人员角色（含售后工单可能的 Owner：店长/工程师/队长）
const ROLE_LABELS = {
  store_manager: '店长',
  store_clerk: '销售店员',
  structural_engineer: '结构工程师',
  electrical_engineer: '电气工程师',
  construction_captain: '施工队长',
  unassigned: '未分配',
};
const ROLE_COLORS = {
  store_manager: '#7c3aed',
  store_clerk: '#409eff',
  structural_engineer: '#d97706',
  electrical_engineer: '#0891b2',
  construction_captain: '#16a34a',
  unassigned: '#909399',
};

const svgRef = ref(null);
const svgWrap = ref(null);
const hasData = ref(false);
// 被折叠的节点 id（门店 / 人员 / 类型分组节点）
const collapsed = ref(new Set());
const collapsibleIds = ref([]);
let zoomBehavior = null;
let resizeObserver = null;
let lastWidth = 0;
let lastHeight = 0;
let measureCtx = null;

async function load(options = {}) {
  loading.value = true;
  try {
    const params = new URLSearchParams();
    if (currentStoreId.value !== '' && currentStoreId.value !== null) {
      params.set('store_id', currentStoreId.value);
    }
    if (leadStatus.value) params.set('lead_status', leadStatus.value);
    if (prospectStatus.value) params.set('prospect_status', prospectStatus.value);
    if (orderStatus.value) params.set('order_status', orderStatus.value);
    if (showQualified.value) params.set('include_qualified_leads', '1');
    const qs = params.toString();
    const resp = await get(`/org-chart/kanban${qs ? `?${qs}` : ''}`);
    data.value = resp || { store_nodes: [], totals: {} };
    storeOptions.value = resp?.stores || [];
    canSelectStore.value = !!resp?.can_select_store;

    if (!options.preserveCollapse) {
      // 数据量较大时默认收起类型分组；门店很多时连同门店一起收起
      let leafCount = 0;
      let storeCount = 0;
      const groupIds = new Set();
      for (const sn of data.value.store_nodes || []) {
        storeCount += 1;
        for (const person of sn.people || []) {
          for (const type of TYPE_KEYS) {
            const count = (person[TYPE_META[type].key] || []).length;
            leafCount += count;
            if (count) groupIds.add(`group-${sn.store.id}-${person.id}-${type}`);
          }
        }
      }
      const narrowView = typeof window !== 'undefined' && window.innerWidth <= 768;
      const next = new Set();
      if (leafCount > 60 || (narrowView && leafCount > 4)) {
        groupIds.forEach((id) => next.add(id));
      }
      if (storeCount > 3 || leafCount > 120) {
        (data.value.store_nodes || []).forEach((sn) => next.add(`store-${sn.store.id}`));
      }
      collapsed.value = next;
    }
    render();
  } catch (e) {
    ElMessage.error(t('加载Kanban失败'));
  } finally {
    loading.value = false;
  }
}

watch([leadStatus, prospectStatus, orderStatus], () => load());
watch(currentStoreId, () => load());
watch(activeTypes, () => render(), { deep: true });
watch(selectedClerkIds, () => {
  if (!isMobile.value) render();
});
watch(isMobile, async (mobile) => {
  await nextTick();
  if (!mobile) render();
});
// SVG 是命令式 d3 渲染：t() 结果固化在节点 label 里，语言切换必须触发重画
watch(() => i18nState.locale, () => render());

function handleViewportResize() {
  isMobile.value = typeof window !== 'undefined' && window.innerWidth <= 768;
}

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

function statusTextOf(type, item) {
  const map = STATUS_TEXT[type];
  if (!item.status) return '';
  return map?.[item.status] ? t(map[item.status]) : item.status;
}

/** 末端大卡片的两行内容：主标题 + 副标题（日期/单号/状态/介绍人） */
function leafCard(type, item) {
  if (type === 'lead') {
    const date = fmtDate(item.created_at);
    const title = item.name || item.lead_no || `#${item.id}`;
    const subParts = [date, item.lead_no, statusTextOf('lead', item)];
    // 看板卡片统一展示介绍人姓名；介绍人仅作为外部引荐来源，与标题同名（仅介绍人线索）时不重复
    if (item.referrer_name && item.referrer_name !== item.name) {
      subParts.push(`${t('介绍人')} ${item.referrer_name}`);
    }
    const sub = subParts.filter(Boolean).join(' · ');
    return { title, sub };
  }
  if (type === 'prospect') {
    const date = fmtDate(item.created_at || item.qualified_at);
    const title = item.name || item.prospect_no || `#${item.id}`;
    const sub = [date, item.prospect_no, statusTextOf('prospect', item)].filter(Boolean).join(' · ');
    return { title, sub };
  }
  if (type === 'order') {
    const title = item.order_no || `#${item.id}`;
    const amount = item.total_amount != null ? `$${Number(item.total_amount || 0).toLocaleString()}` : '';
    const sub = [item.customer_name, statusTextOf('order', item), amount].filter(Boolean).join(' · ');
    return { title, sub };
  }
  // ticket
  const title = item.title || item.ticket_no || `#${item.id}`;
  const status = item.status ? t(TICKET_STATUS_MAP[item.status] || item.status) : '';
  const priority = item.priority ? t(TICKET_PRIORITY_MAP[item.priority] || item.priority) : '';
  const sub = [item.ticket_no, status, priority].filter(Boolean).join(' · ');
  return { title, sub };
}

/**
 * 当前看板统一的门店/人员过滤结果。
 * 店员多选只在前端过滤已加载的看板聚合数据，不改变后端门店、状态筛选条件。
 */
function getFilteredStoreNodes() {
  const selected = new Set((selectedClerkIds.value || []).map(String));
  const storeNodes = data.value.store_nodes || [];
  if (!selected.size) return storeNodes;
  return storeNodes
    .map((storeNode) => ({
      ...storeNode,
      people: (storeNode.people || []).filter((person) => selected.has(String(person.id))),
    }))
    .filter((storeNode) => storeNode.people.length > 0);
}

function resolveRootLabel(storeNodes) {
  const selectedStoreId = currentStoreId.value !== '' && currentStoreId.value !== null
    ? Number(currentStoreId.value)
    : (data.value.current_store_id ? Number(data.value.current_store_id) : null);
  const selectedStore = storeOptions.value.find((store) => Number(store.id) === selectedStoreId)
    || storeNodes.find((storeNode) => Number(storeNode.store?.id) === selectedStoreId)?.store;
  if (selectedStore?.name) return selectedStore.name;
  if (storeNodes.length === 1 && storeNodes[0].store?.name) return storeNodes[0].store.name;
  return t('全部门店');
}

function openLeaf(type, item) {
  if (!item) return;
  if (type === 'ticket') openTicket(item);
  else openEntityDetail(type, item);
}

// 手机端卡片视图：按 门店 → 人员 → 类型分组，颜色与 PC Canvas 的类型色保持一致
const mobileSections = computed(() => {
  const sections = [];
  for (const storeNode of getFilteredStoreNodes()) {
    for (const person of storeNode.people || []) {
      const groups = [];
      for (const type of activeTypes.value) {
        const meta = TYPE_META[type];
        const items = (person[meta.key] || []).map((item) => ({
          ...leafCard(type, item),
          raw: item,
        }));
        if (items.length) groups.push({ type, meta, items });
      }
      if (groups.length) sections.push({ store: storeNode.store, person, groups });
    }
  }
  return sections;
});

function buildRootData() {
  const storeNodes = getFilteredStoreNodes();
  const root = {
    nodeId: 'root', label: resolveRootLabel(storeNodes), kind: 'root', hasChildren: false, children: [],
  };
  const multiStore = storeNodes.length > 1;

  for (const sn of storeNodes) {
    let parent = root;
    if (multiStore) {
      const storeNode = {
        nodeId: `store-${sn.store.id}`,
        label: sn.store.name,
        kind: 'store',
        hasChildren: false,
        children: [],
      };
      root.children.push(storeNode);
      parent = storeNode;
    }

    for (const person of sn.people || []) {
      const personNode = {
        nodeId: `person-${sn.store.id}-${person.id}`,
        label: person.name,
        role: person.role,
        virtual: !!person.virtual,
        kind: 'person',
        hasChildren: false,
        children: [],
      };
      for (const type of activeTypes.value) {
        const meta = TYPE_META[type];
        const items = person[meta.key] || [];
        if (!items.length) continue;
        const groupNode = {
          nodeId: `group-${sn.store.id}-${person.id}-${type}`,
          label: `${t(meta.label)} ${items.length}`,
          kind: 'group',
          entityType: type,
          hasChildren: true,
          children: items.map((item) => {
            const card = leafCard(type, item);
            return {
              nodeId: `${type}-${sn.store.id}-${person.id}-${item.id}`,
              label: card.title,
              cardTitle: card.title,
              cardSub: card.sub,
              kind: 'leaf',
              entityType: type,
              entityId: item.id,
              entity: item,
              hasChildren: false,
            };
          }),
        };
        personNode.children.push(groupNode);
        personNode.hasChildren = true;
      }
      if (personNode.children.length) parent.children.push(personNode);
    }

    if (multiStore) {
      parent.hasChildren = parent.children.length > 0;
    }
  }
  root.hasChildren = root.children.length > 0;
  return root;
}

function textWidth(text, font) {
  if (!measureCtx) {
    const canvas = document.createElement('canvas');
    measureCtx = canvas.getContext('2d');
  }
  measureCtx.font = font || '12px -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
  return measureCtx.measureText(String(text || '')).width;
}

function fitLabel(label, maxWidth = 240, font) {
  const text = String(label || '');
  if (textWidth(text, font) <= maxWidth) return text;
  // 按像素宽度二分截断，避免中英文混排时按字符截断浪费空间
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (textWidth(`${text.slice(0, mid)}…`, font) <= maxWidth) low = mid;
    else high = mid - 1;
  }
  return `${text.slice(0, low)}…`;
}

const LEAF_W = 272;
const LEAF_H = 56;
const LEAF_TITLE_FONT = '600 12.5px -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
const LEAF_SUB_FONT = '11px -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';

function renderLeafCard(el, d) {
  const type = d.data.entityType;
  const color = TYPE_META[type]?.color || '#909399';
  const title = fitLabel(d.data.cardTitle || d.data.label, LEAF_W - 30, LEAF_TITLE_FONT);
  const sub = fitLabel(d.data.cardSub || '', LEAF_W - 30, LEAF_SUB_FONT);

  el.append('rect')
    .attr('width', LEAF_W)
    .attr('height', LEAF_H)
    .attr('rx', 10)
    .attr('fill', '#ffffff')
    .attr('stroke', `${color}55`)
    .attr('stroke-width', 1.2);
  // 左侧类型色条
  el.append('rect')
    .attr('x', 0).attr('y', 10)
    .attr('width', 4).attr('height', LEAF_H - 20)
    .attr('rx', 2)
    .attr('fill', color);
  el.append('text')
    .attr('x', 14).attr('y', 23)
    .attr('font-size', 12.5)
    .attr('font-weight', 600)
    .attr('fill', '#1f2937')
    .text(title);
  el.append('text')
    .attr('x', 14).attr('y', 42)
    .attr('font-size', 11)
    .attr('fill', '#6b7280')
    .text(sub);
  el.append('title').text(`${d.data.cardTitle || ''}\n${d.data.cardSub || ''}`);
}

function render() {
  if (isMobile.value) return; // 手机端使用卡片视图，不构建/绘制 Canvas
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

  // d3-hierarchy/tree：水平树，x 为纵向坐标、y 为深度方向坐标。
  // 末端为 56px 高卡片，节点纵向间距加大到 82，保证不重叠。
  const layout = tree().nodeSize([82, 300]);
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
  const contentW = maxY + (hasVisibleLeaves ? LEAF_W + 32 : 170);
  const contentH = Math.max(1, maxX - minX + 56);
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

  // 连线：类型分支使用对应主题色，其他层级使用中性色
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
      .y((d) => d.x - minX + 28));

  const nodeGroups = viewport.append('g').attr('class', 'nodes')
    .selectAll('g.node')
    .data(root.descendants())
    .join('g')
    .attr('class', (d) => `node node--${d.data.kind}`)
    .attr('transform', (d) => `translate(${d.y},${d.x - minX + 28})`)
    .style('cursor', (d) => ((d.data.hasChildren || d.data.kind === 'leaf') ? 'pointer' : 'default'))
    .on('click', (event, d) => {
      event.stopPropagation();
      // 实体叶子节点点击弹出详情面板；分组/人员/门店节点展开折叠
      if (d.data.kind === 'leaf' && d.data.entityType && d.data.entity) {
        if (d.data.entityType === 'ticket') openTicket(d.data.entity);
        else openEntityDetail(d.data.entityType, d.data.entity);
      } else {
        toggleNode(d);
      }
    });

  nodeGroups.each(function renderNode(d) {
    const el = select(this);

    if (d.data.kind === 'leaf') {
      renderLeafCard(el, d);
      return;
    }

    const rawLabel = d.data.label || '';
    const isPerson = d.data.kind === 'person';
    const roleText = isPerson ? t(ROLE_LABELS[d.data.role] || '') : '';
    const rectH = isPerson ? 42 : 30;
    const labelFont = isPerson
      ? '600 12.5px -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif'
      : '12px -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
    const rectW = isPerson
      ? Math.max(108, textWidth(rawLabel, labelFont) + 32, textWidth(roleText, LEAF_SUB_FONT) + 32)
      : Math.max(46, textWidth(rawLabel) + 24);

    let fill = '#ffffff';
    let stroke = '#d4d7de';
    let textColor = '#4b5563';
    let strokeWidth = 1;
    if (d.data.kind === 'root') {
      fill = '#303133'; stroke = '#303133'; textColor = '#ffffff';
    } else if (d.data.kind === 'store') {
      fill = '#1f2937'; stroke = '#1f2937'; textColor = '#ffffff';
    } else if (isPerson) {
      fill = ROLE_COLORS[d.data.role] || '#409eff';
      stroke = fill;
      textColor = '#ffffff';
    } else if (d.data.kind === 'group' && d.data.entityType) {
      const color = TYPE_META[d.data.entityType].color;
      fill = `${color}14`; stroke = color; textColor = color; strokeWidth = 1.3;
    }

    el.append('rect')
      .attr('width', rectW)
      .attr('height', rectH)
      .attr('rx', isPerson ? 21 : 8)
      .attr('fill', fill)
      .attr('stroke', stroke)
      .attr('stroke-width', strokeWidth);

    if (isPerson) {
      el.append('text')
        .attr('x', 16).attr('y', 18)
        .attr('font-size', 12.5)
        .attr('font-weight', 600)
        .attr('fill', textColor)
        .text(fitLabel(rawLabel, rectW - 28, labelFont));
      el.append('text')
        .attr('x', 16).attr('y', 33)
        .attr('font-size', 10)
        .attr('fill', 'rgba(255,255,255,0.85)')
        .text(roleText);
    } else {
      el.append('text')
        .attr('x', 12)
        .attr('y', rectH / 2 + 4)
        .attr('font-size', 12)
        .attr('fill', textColor)
        .text(fitLabel(rawLabel, rectW - 20));
    }
    el.append('title').text(rawLabel);

    if (d.data.hasChildren) {
      const badgeX = rectW + 5;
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
// 节点点击 → 实体详情抽屉（线索 / 商机 / 订单）
// ---------------------------------------------------------------------------
const detailDrawer = ref(false);
const detailLoading = ref(false);
const detailType = ref('');
const currentEntityId = ref(null);
const leadDetail = ref(null);
const prospectDetail = ref(null);
const orderDetail = ref(null);

// 售后工单使用独立抽屉组件
const ticketDrawerVisible = ref(false);
const activeTicketId = ref(null);

const ENTITY_TITLE_KEY = {
  lead: '线索详情', prospect: '商机详情', order: '订单详情',
};
const detailTitle = computed(() => t(ENTITY_TITLE_KEY[detailType.value] || '详情'));

const currentLead = computed(() => leadDetail.value?.lead || null);
const currentProspect = computed(() => prospectDetail.value?.prospect || null);
const currentOrder = computed(() => orderDetail.value || null);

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

// 权限内写操作判断（与 LeadsView/ProspectsView/SalesOrdersView 保持一致）
function canWriteEntity(storeId, ownerId) {
  if (auth.isAdmin) return true;
  if (auth.role === 'store_manager') {
    return Number(storeId) === Number(auth.user?.store_id);
  }
  if (auth.role === 'store_clerk') {
    return Number(ownerId) === Number(auth.user?.id);
  }
  return false;
}
const leadCanWrite = computed(() => (currentLead.value
  ? canWriteEntity(currentLead.value.store_id, currentLead.value.owner_user_id)
  : false));
const prospectCanWrite = computed(() => (currentProspect.value
  ? canWriteEntity(currentProspect.value.store_id, currentProspect.value.owner_user_id)
  : false));
const canAssignOwner = computed(() => auth.isAdmin || auth.role === 'store_manager');

const leadCanClaim = computed(() => {
  const lead = currentLead.value;
  if (!lead || lead.owner_user_id) return false;
  if (['qualified', 'lost_lead', 'disqualified'].includes(lead.status)) return false;
  const stage = lead.claim_stage || 'clerk';
  if (auth.role === 'store_manager') return stage === 'manager';
  if (auth.role === 'store_clerk') return stage === 'clerk';
  return false;
});

const leadCanQualify = computed(() => {
  const lead = currentLead.value;
  if (!lead || !leadCanWrite.value || leadDetail.value?.prospect) return false;
  // 店员提交的转化申请待店长/管理员审批期间，隐藏转化入口（驳回后可重新提交）
  if (leadDetail.value?.conversion_request?.status === 'pending') return false;
  // 资料五项齐全即可转化；状态未 qualified 时点击 Convert 会自动补置（见 openQualifyDialog）
  return leadInfoReady(lead);
});

const orderCanConfirm = computed(() => !!currentOrder.value
  && currentOrder.value.status === 'draft'
  && (auth.isAdmin || auth.role === 'store_manager'));
const orderCanCancel = computed(() => {
  const order = currentOrder.value;
  if (!order || order.status !== 'draft') return false;
  if (auth.isAdmin || auth.role === 'store_manager') return true;
  return auth.role === 'store_clerk' && Number(order.created_by) === Number(auth.user?.id);
});
const orderCanDelete = computed(() => auth.isAdmin && currentOrder.value?.status === 'cancelled');

async function loadDetail(type, id) {
  detailLoading.value = true;
  try {
    if (type === 'lead') {
      leadDetail.value = await get(`/project/leads/${id}`);
    } else if (type === 'prospect') {
      const [detail, links] = await Promise.all([
        get(`/project/prospects/${id}`),
        get(`/project/prospects/${id}/order-links`).catch(() => ({ items: [] })),
      ]);
      prospectDetail.value = { ...detail, orderLinks: links.items || [] };
    } else if (type === 'order') {
      orderDetail.value = await get(`/sales/orders/${id}`);
    }
  } catch (error) {
    ElMessage.error(error?.message || t('详情加载失败'));
  } finally {
    detailLoading.value = false;
  }
}

async function openEntityDetail(type, entity) {
  if (!entity || !entity.id) return;
  detailType.value = type;
  currentEntityId.value = entity.id;
  detailDrawer.value = true;
  leadDetail.value = null;
  prospectDetail.value = null;
  orderDetail.value = null;
  showFollowup.value = false;
  await loadDetail(type, entity.id);
}

function openTicket(entity) {
  if (!entity?.id) return;
  activeTicketId.value = entity.id;
  ticketDrawerVisible.value = true;
}

/** 写操作后：刷新抽屉详情 + 看板（保留折叠态）+ Review 队列 */
async function afterMutation() {
  if (detailDrawer.value && detailType.value && currentEntityId.value != null) {
    await loadDetail(detailType.value, currentEntityId.value);
  }
  await load({ preserveCollapse: true });
  if (review.active) await refreshReviewQueue();
}

// ---------------------------------------------------------------------------
// 线索操作：认领 / 同步客户 / 跟进 / 转化商机（含 Quiz）/ 分配 Owner
// ---------------------------------------------------------------------------
async function claimLead() {
  const lead = currentLead.value;
  if (!lead) return;
  const isManager = auth.role === 'store_manager';
  try {
    await ElMessageBox.confirm(
      isManager
        ? t('确认认领线索「{name}」？认领后将流转给本店店员认领。', { name: lead.contact_name })
        : t('确认提交认领申请「{name}」？需店长审批通过后完成归属。', { name: lead.contact_name }),
      isManager ? t('认领线索') : t('申请认领线索'),
      {
        confirmButtonText: isManager ? t('确认认领') : t('提交申请'),
        cancelButtonText: t('取消'),
        type: 'warning',
      },
    );
  } catch { return; }
  try {
    const result = await post(`/project/leads/${lead.id}/claim`);
    ElMessage.success(result?.status === 'pending' ? t('认领申请已提交，等待店长审批') : t('认领成功'));
    await afterMutation();
  } catch (error) {
    if (error.code === 'lead_claim_pending') ElMessage.error(t('该线索已有待审批的认领申请'));
    else if (error.code === 'lead_already_claimed') ElMessage.error(t('该线索已被其他销售认领'));
    else ElMessage.error(error.message || t('认领失败'));
  }
}

async function syncLeadCustomer() {
  const lead = currentLead.value;
  if (!lead) return;
  try {
    const result = await post(`/project/leads/${lead.id}/sync-customer`);
    const name = result?.customer_name || lead.contact_name || '';
    const code = result?.customer_code || '';
    if (result?.action === 'created') {
      ElMessage.success(t('已同步并新建客户档案「{name}」（{code}）', { name, code }));
    } else if (result?.action === 'updated') {
      ElMessage.success(t('已同步客户档案「{name}」（{code}），补齐缺失信息', { name, code }));
    } else {
      ElMessage.success(t('客户档案「{name}」（{code}）信息已完整，无需更新', { name, code }));
    }
    await afterMutation();
  } catch (error) {
    ElMessage.error(error.code === 'customer_phone_exists'
      ? t('该手机号已存在客户档案，无法新建')
      : (error.message || t('同步失败')));
  }
}

const showFollowup = ref(false);
const followupSaving = ref(false);
const followup = reactive({ content: '', status: '', next_follow_at: '' });
const FOLLOWUP_STATUS_OPTIONS = [
  { value: 'unassigned', label: '未分配' },
  { value: 'assigned', label: '已分配' },
  { value: 'contacted', label: '已联系' },
];

async function submitFollowup() {
  const lead = currentLead.value;
  if (!lead) return;
  if (!String(followup.content || '').trim()) return ElMessage.warning(t('请填写跟进内容'));
  followupSaving.value = true;
  try {
    await post(`/project/leads/${lead.id}/followups`, {
      content: followup.content,
      status: followup.status || undefined,
      next_follow_at: followup.next_follow_at || undefined,
    });
    ElMessage.success(t('已添加跟进记录'));
    Object.assign(followup, { content: '', status: '', next_follow_at: '' });
    showFollowup.value = false;
    await afterMutation();
  } catch (error) {
    ElMessage.error(error.message || t('操作失败'));
  } finally {
    followupSaving.value = false;
  }
}

// 转化商机 / 商机问卷共用一个对话框（mode: qualify | prospectQuiz）
const quizCtx = reactive({
  visible: false,
  mode: 'qualify',
  saving: false,
  qualifying: false,
  target: null,
  expectedAmount: 0,
  answers: {
    quiz_willingness: null,
    quiz_requirement: null,
    quiz_budget: null,
    quiz_timeline: null,
    quiz_authority: null,
  },
});
const quizAnswered = computed(() => QUIZ_ITEMS.every(
  (item) => quizCtx.answers[item.key] !== null
    && quizCtx.answers[item.key] !== undefined
    && quizCtx.answers[item.key] !== '',
));
const quizTotal = computed(() => QUIZ_ITEMS.reduce(
  (sum, item) => sum + (Number(quizCtx.answers[item.key]) || 0), 0,
));

function resetQuizAnswers() {
  for (const item of QUIZ_ITEMS) quizCtx.answers[item.key] = null;
}

async function openQualifyDialog() {
  const lead = currentLead.value;
  if (!lead) return;
  if (!leadInfoReady(lead)) {
    const missing = leadMissingInfo(lead).map((item) => t(item)).join('、');
    ElMessage.warning(t('线索信息未达到转商机要求：{missing}', { missing: missing || t('请先完善线索信息') }));
    return;
  }
  // 资料齐全但状态未合格：点 Convert 即合格判定，先补 qualified（后端 /qualify 仍硬校验），
  // PATCH 写审计日志；失败（如无负责人）则中止并提示。
  if (lead.status !== 'qualified') {
    quizCtx.qualifying = true;
    try {
      await patch(`/project/leads/${lead.id}`, { status: 'qualified' });
      lead.status = 'qualified';
    } catch (error) {
      ElMessage.error(
        error.code === 'lead_owner_required' ? t('合格线索必须已有负责人')
          : (error.message || t('操作失败')),
      );
      return;
    } finally {
      quizCtx.qualifying = false;
    }
  }
  quizCtx.mode = 'qualify';
  quizCtx.target = lead;
  quizCtx.expectedAmount = 0;
  resetQuizAnswers();
  quizCtx.visible = true;
}

function openProspectQuiz() {
  const prospect = currentProspect.value;
  if (!prospect) return;
  quizCtx.mode = 'prospectQuiz';
  quizCtx.target = prospect;
  for (const item of QUIZ_ITEMS) quizCtx.answers[item.key] = prospect[item.key] ?? null;
  quizCtx.visible = true;
}

async function submitQuiz() {
  if (!quizAnswered.value) return ElMessage.warning(t('请完成全部 5 个问卷问题'));
  quizCtx.saving = true;
  try {
    if (quizCtx.mode === 'qualify') {
      const lead = quizCtx.target;
      const payload = { expected_amount: quizCtx.expectedAmount, ...quizCtx.answers };
      const prospect = await post(`/project/leads/${lead.id}/qualify`, payload);
      if (prospect && prospect.conversion_approval_required) {
        quizCtx.visible = false;
        await ElMessageBox.alert(
          t('转化申请 {no} 已提交，等待店长或管理员审批；审批通过后将自动创建商机。', {
            no: prospect.request_no || '',
          }),
          t('转化审批中'),
          { confirmButtonText: t('我知道了'), type: 'success' },
        );
        await afterMutation();
        return;
      }
      if (prospect && prospect.requires_approval) {
        quizCtx.visible = false;
        await ElMessageBox.alert(
          prospect.new_approval
            ? t('该客户已有未成交商机 {no}，已向店长提交新增商机审批申请，请等待店长审批后重试。', {
              no: prospect.duplicate_prospect_no,
            })
            : t('该客户已有未成交商机 {no}，新增商机审批正在等待店长处理，请审批通过后重试。', {
              no: prospect.duplicate_prospect_no,
            }),
          t('需店长审批'),
          { confirmButtonText: t('我知道了'), type: 'warning' },
        );
        await afterMutation();
        return;
      }
      ElMessage.success(t('已转为商机 {no}，商机等级：{level}', {
        no: prospect.prospect_no, level: prospect.level_name || t('未评级'),
      }));
      quizCtx.visible = false;
      await afterMutation();
    } else {
      const prospect = quizCtx.target;
      const updated = await patch(`/project/prospects/${prospect.id}/quiz`, { ...quizCtx.answers });
      ElMessage.success(t('问卷已更新，商机等级：{level}', { level: updated.level_name || t('未评级') }));
      quizCtx.visible = false;
      await afterMutation();
    }
  } catch (error) {
    ElMessage.error(
      error.code === 'prospect_exists' ? t('该线索已转为商机')
        : error.code === 'lead_not_qualified' ? t('请先将线索状态设为已合格')
          : error.code === 'lead_info_incomplete' ? t('线索信息不完整，请先完善联系人、联系方式、意向描述和负责人')
            : error.code === 'prospect_quiz_required' ? t('请完成全部 5 个问卷问题')
              : error.code === 'duplicate_prospect_rejected' ? t('该线索已被店长判定为重复商机，不能转商机')
                : error.code === 'conversion_request_pending' ? t('该线索已有待审批的转化申请，请勿重复提交')
                  : error.code === 'conversion_blocked_by_arbitration' ? t('转化申请被重复商机仲裁阻塞，请先处理重复机会仲裁')
                  : (error.message || t('操作失败')),
    );
  } finally {
    quizCtx.saving = false;
  }
}

// 负责人移交（线索走 org-chart reassign；商机走 prospects PATCH，与各自列表页一致）
const owners = ref([]);
const transferCtx = reactive({
  visible: false,
  saving: false,
  mode: 'prospect', // prospect | lead
  target: null,
  owner_user_id: null,
  reason: '',
});
const transferOwnerOptions = computed(() => owners.value.filter((owner) => {
  const sid = transferCtx.target?.store_id;
  return !sid || Number(owner.store_id) === Number(sid);
}));

async function loadOwners() {
  try {
    const data = await get('/project/leads/owners');
    owners.value = data.items || [];
  } catch { owners.value = []; }
}

function openLeadAssign() {
  const lead = currentLead.value;
  if (!lead) return;
  transferCtx.mode = 'lead';
  transferCtx.target = lead;
  transferCtx.owner_user_id = lead.owner_user_id ?? null;
  transferCtx.reason = '';
  transferCtx.visible = true;
}

function openProspectTransfer() {
  const prospect = currentProspect.value;
  if (!prospect) return;
  transferCtx.mode = 'prospect';
  transferCtx.target = prospect;
  transferCtx.owner_user_id = prospect.owner_user_id ?? null;
  transferCtx.reason = '';
  transferCtx.visible = true;
}

async function submitTransfer() {
  const target = transferCtx.target;
  if (!target) return;
  if (!transferCtx.owner_user_id) return ElMessage.warning(t('请选择负责人'));
  if (Number(transferCtx.owner_user_id) === Number(target.owner_user_id || 0)) {
    return ElMessage.warning(t('请选择新的负责人'));
  }
  transferCtx.saving = true;
  try {
    if (transferCtx.mode === 'lead') {
      await post('/org-chart/reassign-owner', {
        entity_type: 'lead',
        entity_id: target.id,
        new_owner_id: transferCtx.owner_user_id,
      });
    } else {
      await patch(`/project/prospects/${target.id}`, {
        owner_user_id: transferCtx.owner_user_id,
        transfer_reason: transferCtx.reason,
      });
    }
    ElMessage.success(t('移交成功'));
    transferCtx.visible = false;
    await afterMutation();
  } catch (error) {
    ElMessage.error(error.message || t('移交失败'));
  } finally {
    transferCtx.saving = false;
  }
}

// ---------------------------------------------------------------------------
// 商机操作：成交 / 暂缓 / 流失（流失店员触发审批）
// ---------------------------------------------------------------------------
function notifyWinWarnings(warnings) {
  if (!Array.isArray(warnings)) return;
  warnings.forEach((w) => {
    if (w.code === 'win_without_order') {
      ElMessage.warning(t('该商机没有关联有效销售订单；正常流程由订单确认自动赢单，请核对是否需要补开订单。'));
    } else if (w.code === 'won_amount_differs_from_order') {
      ElMessage.warning(t('赢单金额 {won} 与订单 {order_no} 金额 {order_amount} 不一致，请核对。', {
        won: w.won_amount, order_no: w.order_no, order_amount: w.order_amount,
      }));
    }
  });
}

async function winProspect() {
  const prospect = currentProspect.value;
  if (!prospect) return;
  try {
    await ElMessageBox.confirm(
      t('确认商机「{name}」已成交？成交后将自动转为客户。', { name: prospect.name }),
      t('商机成交'),
      { confirmButtonText: t('确认成交'), cancelButtonText: t('取消'), type: 'success' },
    );
  } catch { return; }
  try {
    const result = await post(`/project/prospects/${prospect.id}/win`, {});
    ElMessage.success(t('已成交并转为客户 {code}', { code: result.customer_code || '-' }));
    notifyWinWarnings(result.warnings);
    await afterMutation();
  } catch (error) {
    ElMessage.error(error.code === 'prospect_already_won'
      ? t('该商机已成交')
      : (error.message || t('操作失败')));
  }
}

async function markProspectStatus(status) {
  const prospect = currentProspect.value;
  if (!prospect) return;
  const label = status === 'lost' ? t('流失原因') : t('暂缓原因');
  let reason;
  try {
    const result = await ElMessageBox.prompt(label, status === 'lost' ? t('标记流失') : t('标记暂缓'), {
      confirmButtonText: t('确认'),
      cancelButtonText: t('取消'),
      inputType: 'textarea',
    });
    reason = result.value;
  } catch { return; }
  try {
    const payload = { status };
    if (status === 'lost') payload.lost_reason = reason;
    else payload.on_hold_reason = reason;
    const result = await patch(`/project/prospects/${prospect.id}`, payload);
    if (result?.loss_approval_required) ElMessage.success(t('商机流失申请已提交，等待店长审批'));
    else ElMessage.success(t('已保存'));
    await afterMutation();
  } catch (error) {
    ElMessage.error(error.message || t('操作失败'));
  }
}

// ---------------------------------------------------------------------------
// 订单操作：确认 / 作废 / 删除（与 SalesOrdersView 权限一致）
// ---------------------------------------------------------------------------
async function confirmOrder() {
  const order = currentOrder.value;
  if (!order) return;
  try {
    await post(`/sales/orders/${order.id}/confirm`);
    ElMessage.success(t('已确认'));
    await afterMutation();
  } catch (error) { ElMessage.error(error.message || t('操作失败')); }
}

async function cancelOrder() {
  const order = currentOrder.value;
  if (!order) return;
  try {
    await ElMessageBox.confirm(t('确认作废该销售单？'), t('提示'), {
      confirmButtonText: t('确认'), cancelButtonText: t('取消'), type: 'warning',
    });
  } catch { return; }
  try {
    await post(`/sales/orders/${order.id}/cancel`);
    ElMessage.success(t('已作废'));
    await afterMutation();
  } catch (error) { ElMessage.error(error.message || t('操作失败')); }
}

async function deleteOrder() {
  const order = currentOrder.value;
  if (!order) return;
  try {
    await ElMessageBox.confirm(
      t('确认删除该销售单？仅已作废且未发生退款的订单可删除，删除后不可恢复。'),
      t('提示'),
      { confirmButtonText: t('确认删除'), cancelButtonText: t('取消'), type: 'warning' },
    );
  } catch { return; }
  try {
    await del(`/sales/orders/${order.id}`);
    ElMessage.success(t('已删除'));
    detailDrawer.value = false;
    await load({ preserveCollapse: true });
  } catch (error) { ElMessage.error(error.message || t('删除失败')); }
}

// ---------------------------------------------------------------------------
// Review Task（店长/管理员）：逐个点开当前门店所有待处理线索/商机/订单
// ---------------------------------------------------------------------------
const review = reactive({
  active: false,
  loading: false,
  items: [],
  index: 0,
  visited: [],
});
const canReview = computed(() => auth.isAdmin || auth.role === 'store_manager');
const reviewCurrent = computed(() => review.items[review.index] || null);
const reviewPercent = computed(() => (review.items.length
  ? Math.round(((review.index + 1) / review.items.length) * 100)
  : 0));

function reviewTypeText(type) {
  return t({ lead: '线索', prospect: '商机', order: '订单' }[type] || '详情');
}
const reviewCurrentLabel = computed(() => {
  const item = reviewCurrent.value;
  if (!item) return '';
  return item.name || item.no || `#${item.id}`;
});

async function fetchReviewQueue() {
  const params = new URLSearchParams();
  if (currentStoreId.value !== '' && currentStoreId.value !== null) {
    params.set('store_id', currentStoreId.value);
  }
  const qs = params.toString();
  return get(`/org-chart/review-queue${qs ? `?${qs}` : ''}`);
}

async function startReview() {
  if (auth.isAdmin && (currentStoreId.value === '' || currentStoreId.value === null)) {
    ElMessage.warning(t('请先在门店选择器中选择一个门店，再开始 Review'));
    return;
  }
  review.loading = true;
  try {
    const result = await fetchReviewQueue();
    if (!result.items?.length) {
      ElMessage.success(t('当前门店暂无待处理的线索、商机或订单'));
      return;
    }
    review.active = true;
    review.items = result.items;
    review.index = 0;
    review.visited = [];
    await openReviewIndex(0);
  } catch (error) {
    ElMessage.error(error.message || t('加载 Review 队列失败'));
  } finally {
    review.loading = false;
  }
}

async function openReviewIndex(index) {
  if (index < 0 || index >= review.items.length) return;
  review.index = index;
  const item = review.items[index];
  const key = `${item.type}:${item.id}`;
  if (!review.visited.includes(key)) review.visited.push(key);
  await openEntityDetail(item.type, item);
}

function reviewPrev() {
  if (review.index > 0) openReviewIndex(review.index - 1);
}

async function reviewNext() {
  if (review.index < review.items.length - 1) {
    await openReviewIndex(review.index + 1);
  } else {
    finishReview();
  }
}

function finishReview() {
  const count = review.visited.length;
  review.active = false;
  detailDrawer.value = false;
  ElMessage.success(t('Review 完成：已逐个查看 {n} 个待处理项', { n: count }));
}

function exitReview() {
  review.active = false;
  detailDrawer.value = false;
}

async function refreshReviewQueue() {
  if (!review.active) return;
  try {
    const result = await fetchReviewQueue();
    const currentKey = reviewCurrent.value
      ? `${reviewCurrent.value.type}:${reviewCurrent.value.id}`
      : null;
    review.items = result.items || [];
    let index = review.items.findIndex(
      (item) => `${item.type}:${item.id}` === currentKey,
    );
    if (index < 0) index = Math.min(review.index, Math.max(0, review.items.length - 1));
    review.index = index;
  } catch { /* 保留旧队列，不阻断操作 */ }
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
  window.addEventListener('resize', handleViewportResize, { passive: true });
  load();
  loadOwners();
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
  window.removeEventListener('resize', handleViewportResize);
  if (resizeObserver) resizeObserver.disconnect();
});
</script>

<template>
  <div class="page sales-kanban-view">
    <div class="toolbar">
      <span class="title">{{ $t('Kanban') }}</span>
      <el-select
        v-if="canSelectStore"
        v-model="currentStoreId"
        size="small"
        class="store-select"
        :placeholder="$t('选择门店')"
      >
        <el-option
          v-if="auth.isAdmin || storeOptions.length > 1"
          :value="''"
          :label="$t('全部门店')"
        />
        <el-option
          v-for="store in storeOptions"
          :key="store.id"
          :value="store.id"
          :label="store.name"
        />
      </el-select>
      <el-select
        v-model="selectedClerkIds"
        multiple
        filterable
        clearable
        collapse-tags
        collapse-tags-tooltip
        size="small"
        class="clerk-select"
        :placeholder="$t('筛选店员（可多选）')"
        :no-data-text="$t('暂无店员')"
      >
        <el-option
          v-for="clerk in clerkOptions"
          :key="clerk.value"
          :value="clerk.value"
          :label="clerk.label"
        />
      </el-select>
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
      <el-button
        v-if="canReview && !isMobile"
        type="danger"
        plain
        size="small"
        class="review-btn"
        :loading="review.loading"
        @click="startReview"
      >
        {{ $t('Review Task') }}
      </el-button>
      <span class="totals">
        {{ $t('线索') }} {{ visibleTotals.leads }} ·
        {{ $t('商机') }} {{ visibleTotals.prospects }} ·
        {{ $t('订单') }} {{ visibleTotals.orders }} ·
        {{ $t('售后工单') }} {{ visibleTotals.tickets }}
      </span>
    </div>

    <div v-if="!isMobile" class="sub-toolbar">
      <div class="legend">
        <span v-for="type in TYPE_KEYS" :key="type" class="legend-item">
          <span class="dot" :style="{ background: TYPE_META[type].color }"></span>{{ $t(TYPE_META[type].label) }}
        </span>
        <span class="hint">{{ $t('点击线索 / 商机 / 订单 / 工单节点查看详情并处理；点击分组节点展开 / 折叠；拖拽画布平移，滚轮缩放') }}</span>
      </div>
      <div class="tree-actions">
        <el-button size="small" @click="zoomBy(1.2)">+</el-button>
        <el-button size="small" @click="zoomBy(0.8)">−</el-button>
        <el-button size="small" @click="fitView">{{ $t('适应画布') }}</el-button>
        <el-button size="small" @click="expandAll">{{ $t('全部展开') }}</el-button>
        <el-button size="small" @click="collapseAll">{{ $t('全部折叠') }}</el-button>
      </div>
    </div>

    <!-- 手机版：不同业务类型使用对应颜色的卡片，不渲染 Canvas -->
    <div v-if="isMobile" class="mobile-kanban" v-loading="loading">
      <div v-if="!loading && !mobileSections.length" class="mobile-empty">
        {{ activeTypes.length ? $t('暂无销售数据') : $t('请至少选择一种类型') }}
      </div>

      <section
        v-for="section in mobileSections"
        :key="`mobile-person-${section.store.id}-${section.person.id}`"
        class="m-person"
      >
        <div
          class="m-person__head"
          :style="{ background: ROLE_COLORS[section.person.role] || ROLE_COLORS.unassigned }"
        >
          <div class="m-person__name">{{ section.person.name }}</div>
          <div class="m-person__meta">
            {{ section.store.name }}
            <template v-if="ROLE_LABELS[section.person.role]">
              · {{ $t(ROLE_LABELS[section.person.role]) }}
            </template>
          </div>
        </div>

        <div v-for="group in section.groups" :key="`mobile-group-${group.type}`" class="m-group">
          <div
            class="m-group__title"
            :style="{ color: group.meta.color, '--group-color': group.meta.color }"
          >
            <span class="m-group__dot" :style="{ background: group.meta.color }"></span>
            <span>{{ $t(group.meta.label) }}</span>
            <b>{{ group.items.length }}</b>
          </div>
          <div class="m-cards">
            <button
              v-for="item in group.items"
              :key="`mobile-${group.type}-${item.raw.id}`"
              type="button"
              class="m-card"
              :style="{
                '--card-color': group.meta.color,
                borderLeftColor: group.meta.color,
                background: `${group.meta.color}0d`,
              }"
              @click="openLeaf(group.type, item.raw)"
            >
              <span class="m-card__title">{{ item.title }}</span>
              <span class="m-card__sub">{{ item.sub }}</span>
              <span class="m-card__arrow" aria-hidden="true">›</span>
            </button>
          </div>
        </div>
      </section>

      <div v-if="mobileSections.length" class="mobile-hint">{{ $t('点击卡片查看详情并处理') }}</div>
    </div>

    <div v-show="!isMobile" ref="svgWrap" class="tree-container" v-loading="loading">
      <svg ref="svgRef"></svg>
      <div v-if="!loading && !hasData" class="tree-empty">
        {{ activeTypes.length ? $t('暂无销售数据') : $t('请至少选择一种类型') }}
      </div>

      <!-- Review Task 悬浮控制条 -->
      <transition name="review-slide">
        <div v-if="review.active" class="review-bar">
          <div class="review-progress">
            <el-tag size="small" type="danger" class="review-index">
              Review {{ review.index + 1 }}/{{ review.items.length }}
            </el-tag>
            <el-progress
              :percentage="reviewPercent"
              :stroke-width="6"
              :show-text="false"
              class="review-progress-line"
            />
            <span class="review-name">
              {{ reviewCurrent ? $t(reviewTypeText(reviewCurrent.type)) : '' }} · {{ reviewCurrentLabel }}
            </span>
          </div>
          <div class="review-btns">
            <el-button size="small" :disabled="review.index === 0" @click="reviewPrev">{{ $t('上一条') }}</el-button>
            <el-button size="small" type="primary" @click="reviewNext">
              {{ review.index === review.items.length - 1 ? $t('完成 Review') : $t('下一条') }}
            </el-button>
            <el-button size="small" text @click="exitReview">{{ $t('退出') }}</el-button>
          </div>
        </div>
      </transition>
    </div>

    <!-- 节点实体详情抽屉 -->
    <el-drawer v-model="detailDrawer" :title="detailTitle" size="min(520px, 96vw)" destroy-on-close>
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
            <el-descriptions-item :label="$t('线索负责人')">{{ leadDetail.lead.owner_user_name || $t('未分配') }}</el-descriptions-item>
            <el-descriptions-item :label="$t('介绍人')">
              <template v-if="leadDetail.lead.referrer_name">
                {{ leadDetail.lead.referrer_name }}<span v-if="leadDetail.lead.referrer_relationship">（{{ leadDetail.lead.referrer_relationship }}）</span><span v-if="leadDetail.lead.referrer_contact"> · {{ leadDetail.lead.referrer_contact }}</span>
              </template>
              <template v-else>-</template>
            </el-descriptions-item>
            <el-descriptions-item :label="$t('来源')">{{ leadDetail.lead.source || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('创建时间')">{{ fmtDateTime(leadDetail.lead.created_at) || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('意向描述')">{{ leadDetail.lead.intent || '-' }}</el-descriptions-item>
            <el-descriptions-item v-if="leadDetail.lead.remark" :label="$t('备注')">{{ leadDetail.lead.remark }}</el-descriptions-item>
          </el-descriptions>

          <div v-if="leadDetail.customer" class="related-card">
            <span class="related-label">{{ $t('客户档案') }}：</span>
            {{ leadDetail.customer.code }} · {{ leadDetail.customer.name }} · {{ leadDetail.customer.phone || '-' }}
          </div>
          <div v-if="leadDetail.prospect" class="related-card">
            <span class="related-label">{{ $t('已转商机') }}：</span>
            {{ leadDetail.prospect.prospect_no }}
            <el-tag size="small" :type="prospectTagType(leadDetail.prospect.status)" class="inline-tag">
              {{ prospectStatusText(leadDetail.prospect.status) }}
            </el-tag>
          </div>

          <!-- 添加跟进（负责人/店长/管理员） -->
          <div v-if="leadCanWrite" class="followup-box">
            <el-button size="small" :type="showFollowup ? 'default' : 'primary'" plain @click="showFollowup = !showFollowup">
              {{ showFollowup ? $t('收起跟进表单') : $t('添加跟进') }}
            </el-button>
            <el-form v-if="showFollowup" class="followup-form" label-position="top">
              <el-form-item :label="$t('跟进内容')">
                <el-input v-model="followup.content" type="textarea" :rows="3" :placeholder="$t('记录本次沟通内容、客户反馈与下一步计划')" />
              </el-form-item>
              <div class="followup-row">
                <el-select v-model="followup.status" clearable :placeholder="$t('更新状态')" style="width:150px">
                  <el-option v-for="item in FOLLOWUP_STATUS_OPTIONS" :key="item.value"
                    :value="item.value" :label="$t(item.label)" />
                </el-select>
                <el-date-picker v-model="followup.next_follow_at" type="date" value-format="YYYY-MM-DD"
                  :placeholder="$t('下一次跟进')" style="width:170px" />
                <el-button type="primary" :loading="followupSaving" @click="submitFollowup">{{ $t('提交') }}</el-button>
              </div>
            </el-form>
          </div>

          <div class="detail-title">{{ $t('跟进记录') }}（{{ leadDetail.followups?.length || 0 }}）</div>
          <el-timeline v-if="leadDetail.followups?.length" class="follow-timeline">
            <el-timeline-item
              v-for="item in leadDetail.followups" :key="item.id"
              :timestamp="fmtDateTime(item.created_at)" placement="top"
            >
              <div class="fu-content">{{ item.content }}</div>
              <div class="fu-meta muted">
                {{ item.user_name || '-' }}
                <span v-if="item.status"> · {{ leadStatusText(item.status) }}</span>
                <span v-if="item.next_follow_at"> · {{ $t('下次跟进') }} {{ fmtDate(item.next_follow_at) }}</span>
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
            <el-tag v-if="prospectDetail.prospect.pending_loss_request_id" size="small" type="warning">
              {{ $t('流失审批中') }}
            </el-tag>
            <el-tag v-if="prospectDetail.prospect.level_name || prospectDetail.prospect.quiz_grade" size="small" type="warning">
              {{ prospectDetail.prospect.level_name || prospectDetail.prospect.quiz_grade }}
            </el-tag>
          </div>
          <el-descriptions :column="1" border size="small">
            <el-descriptions-item :label="$t('商机名称')">{{ prospectDetail.prospect.name || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('客户')">{{ prospectDetail.customer?.name || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('电话')">{{ prospectDetail.prospect.phone || prospectDetail.customer?.phone || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('门店')">{{ prospectDetail.prospect.store_name || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('负责人')">{{ prospectDetail.prospect.owner_user_name || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('来源')">{{ prospectDetail.prospect.source || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('预计金额')">${{ Number(prospectDetail.prospect.expected_amount || 0).toLocaleString() }}</el-descriptions-item>
            <el-descriptions-item :label="$t('转化日期')">{{ fmtDate(prospectDetail.prospect.created_at) || '-' }}</el-descriptions-item>
            <el-descriptions-item v-if="prospectDetail.prospect.won_at" :label="$t('成交时间')">
              {{ fmtDateTime(prospectDetail.prospect.won_at) }}
            </el-descriptions-item>
            <el-descriptions-item v-if="prospectDetail.prospect.lost_reason" :label="$t('流失原因')">
              {{ prospectDetail.prospect.lost_reason }}
            </el-descriptions-item>
            <el-descriptions-item v-if="prospectDetail.prospect.on_hold_reason" :label="$t('暂缓原因')">
              {{ prospectDetail.prospect.on_hold_reason }}
            </el-descriptions-item>
            <el-descriptions-item v-if="prospectDetail.prospect.remark" :label="$t('备注')">
              {{ prospectDetail.prospect.remark }}
            </el-descriptions-item>
          </el-descriptions>

          <div v-if="prospectDetail.lead" class="related-card">
            <span class="related-label">{{ $t('来源线索') }}：</span>
            {{ prospectDetail.lead.lead_no }} · {{ prospectDetail.lead.contact_name }} ·
            {{ prospectDetail.lead.phone || '-' }}
            <div v-if="prospectDetail.lead.intent" class="muted">{{ prospectDetail.lead.intent }}</div>
          </div>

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

      <!-- 抽屉底部：各实体在用户权限内的操作（与对应列表页一致） -->
      <template #footer>
        <div class="drawer-actions">
          <template v-if="detailType === 'lead' && currentLead">
            <el-button v-if="leadCanClaim" type="warning" plain size="small" @click="claimLead">
              {{ auth.role === 'store_manager' ? $t('认领线索') : $t('申请认领') }}
            </el-button>
            <el-button v-if="leadCanWrite" size="small" @click="syncLeadCustomer">{{ $t('同步客户') }}</el-button>
            <el-button v-if="canAssignOwner" size="small" @click="openLeadAssign">{{ $t('分配 / 改派 Owner') }}</el-button>
            <el-button
              v-if="leadCanQualify"
              type="primary"
              size="small"
              :loading="quizCtx.qualifying"
              @click="openQualifyDialog"
            >
              {{ $t('转为商机') }}
            </el-button>
            <el-tag
              v-if="leadDetail?.conversion_request?.status === 'pending'"
              type="warning"
              size="small"
            >{{ $t('转化审批中') }}</el-tag>
          </template>

          <template v-else-if="detailType === 'prospect' && currentProspect">
            <el-button v-if="prospectCanWrite" size="small" @click="openProspectQuiz">{{ $t('商机 Quiz') }}</el-button>
            <el-button v-if="canAssignOwner" type="warning" plain size="small" @click="openProspectTransfer">
              {{ $t('更换 Prospect Owner') }}
            </el-button>
            <el-button
              v-if="prospectCanWrite && !['won', 'lost'].includes(currentProspect.status)"
              type="success" plain size="small" @click="winProspect"
            >{{ $t('成交') }}</el-button>
            <el-button
              v-if="prospectCanWrite && !['won', 'lost', 'on_hold'].includes(currentProspect.status)"
              size="small" @click="markProspectStatus('on_hold')"
            >{{ $t('暂缓') }}</el-button>
            <el-button
              v-if="prospectCanWrite && !['won', 'lost'].includes(currentProspect.status) && !currentProspect.pending_loss_request_id"
              type="danger" plain size="small" @click="markProspectStatus('lost')"
            >{{ $t('流失') }}</el-button>
          </template>

          <template v-else-if="detailType === 'order' && currentOrder">
            <el-button v-if="orderCanConfirm" type="primary" size="small" @click="confirmOrder">{{ $t('确认订单') }}</el-button>
            <el-button v-if="orderCanCancel" type="warning" plain size="small" @click="cancelOrder">{{ $t('作废') }}</el-button>
            <el-button v-if="orderCanDelete" type="danger" plain size="small" @click="deleteOrder">{{ $t('删除') }}</el-button>
          </template>
        </div>
      </template>
    </el-drawer>

    <!-- 转商机问卷 / 商机 Quiz -->
    <el-dialog
      v-model="quizCtx.visible"
      :title="quizCtx.mode === 'qualify' ? $t('线索转化商机问卷') : $t('商机 Quiz')"
      width="min(680px, 94vw)"
      append-to-body
    >
      <el-form v-if="quizCtx.mode === 'qualify'" label-position="top">
        <el-form-item :label="$t('预计金额')">
          <el-input-number v-model="quizCtx.expectedAmount" :min="0" :step="100" controls-position="right" style="width:220px" />
        </el-form-item>
      </el-form>
      <div v-for="item in QUIZ_ITEMS" :key="item.key" class="quiz-item">
        <div class="quiz-q">{{ $t(item.label) }}</div>
        <el-radio-group v-model="quizCtx.answers[item.key]" class="quiz-options">
          <el-radio v-for="opt in item.options" :key="opt.value" :value="opt.value" class="quiz-opt">
            {{ $t(opt.label) }}（{{ opt.value }}）
          </el-radio>
        </el-radio-group>
      </div>
      <div class="quiz-total">{{ $t('问卷总分') }}：{{ quizTotal }}</div>
      <template #footer>
        <el-button @click="quizCtx.visible = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="quizCtx.saving" @click="submitQuiz">{{ $t('提交') }}</el-button>
      </template>
    </el-dialog>

    <!-- 负责人移交（线索/商机共用） -->
    <el-dialog
      v-model="transferCtx.visible"
      :title="transferCtx.mode === 'lead' ? $t('分配线索负责人') : $t('更换 Prospect Owner')"
      width="min(480px, 94vw)"
      append-to-body
    >
      <el-form label-position="top">
        <el-form-item :label="$t('新负责人')" required>
          <el-select v-model="transferCtx.owner_user_id" filterable style="width:100%">
            <el-option
              v-for="owner in transferOwnerOptions"
              :key="owner.id"
              :value="owner.id"
              :label="`${owner.name}${owner.store_name ? `（${owner.store_name}）` : ''}`"
            />
          </el-select>
        </el-form-item>
        <el-form-item v-if="transferCtx.mode === 'prospect'" :label="$t('移交原因')">
          <el-input v-model="transferCtx.reason" type="textarea" :rows="3" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="transferCtx.visible = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="transferCtx.saving" @click="submitTransfer">{{ $t('确认移交') }}</el-button>
      </template>
    </el-dialog>

    <!-- 售后工单详情抽屉（来自售后工单模块） -->
    <TicketDrawer v-model="ticketDrawerVisible" :ticket-id="activeTicketId" @changed="load({ preserveCollapse: true })" />
  </div>
</template>

<style scoped>
.sales-kanban-view { display: flex; flex-direction: column; min-height: 100%; }
.toolbar {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 10px;
}
.title { font-size: 16px; font-weight: 600; color: #303133; }
.store-select { width: 170px; }
.clerk-select { width: 220px; }
.type-filters { display: flex; flex-wrap: wrap; gap: 6px; }
.type-filters :deep(.el-checkbox-button) { margin-right: 0; }
.status-select { width: 118px; }
.review-btn { font-weight: 600; }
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

/* 手机版彩色卡片看板 */
.mobile-kanban {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 320px;
}
.mobile-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 280px;
  color: #909399;
  font-size: 13px;
  background: #fff;
  border: 1px dashed #dcdfe6;
  border-radius: 12px;
}
.m-person {
  overflow: hidden;
  background: #f7f8fa;
  border: 1px solid #e5e7eb;
  border-radius: 14px;
  box-shadow: 0 2px 10px rgba(15, 23, 42, 0.04);
}
.m-person__head {
  padding: 11px 14px;
  color: #fff;
}
.m-person__name {
  font-size: 15px;
  font-weight: 700;
  line-height: 1.3;
  word-break: break-word;
}
.m-person__meta {
  margin-top: 3px;
  font-size: 11.5px;
  line-height: 1.35;
  color: rgba(255, 255, 255, 0.86);
  word-break: break-word;
}
.m-group { padding: 11px 12px 2px; }
.m-group__title {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 8px;
  font-size: 12.5px;
  font-weight: 700;
}
.m-group__title b {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 18px;
  padding: 0 6px;
  border-radius: 9px;
  background: var(--group-color, #909399);
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
}
.m-group__dot { width: 9px; height: 9px; border-radius: 50%; flex: 0 0 auto; }
.m-cards { display: flex; flex-direction: column; gap: 8px; padding-bottom: 9px; }
.m-card {
  position: relative;
  display: block;
  width: 100%;
  padding: 10px 30px 10px 12px;
  text-align: left;
  border: 1px solid #e5e7eb;
  border-left: 4px solid var(--card-color, #909399);
  border-radius: 10px;
  cursor: pointer;
  transition: transform 0.12s ease, box-shadow 0.12s ease;
}
.m-card:active { transform: scale(0.992); }
.m-card:focus-visible { outline: 2px solid var(--card-color, #409eff); outline-offset: 2px; }
.m-card__title {
  display: block;
  color: #1f2937;
  font-size: 13.5px;
  font-weight: 650;
  line-height: 1.4;
  word-break: break-word;
}
.m-card__sub {
  display: block;
  margin-top: 4px;
  color: #6b7280;
  font-size: 11.5px;
  line-height: 1.45;
  word-break: break-word;
}
.m-card__arrow {
  position: absolute;
  top: 9px;
  right: 11px;
  color: #9ca3af;
  font-size: 20px;
  line-height: 1;
}
.mobile-hint {
  padding: 2px 2px 8px;
  color: #909399;
  font-size: 12px;
  text-align: center;
}

/* Review 悬浮控制条 */
.review-bar {
  position: absolute;
  left: 50%;
  bottom: 14px;
  transform: translateX(-50%);
  z-index: 20;
  display: flex;
  align-items: center;
  gap: 14px;
  max-width: calc(100% - 28px);
  padding: 10px 14px;
  background: rgba(255, 255, 255, 0.98);
  border: 1px solid #f56c6c55;
  border-radius: 10px;
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.12);
  flex-wrap: wrap;
}
.review-progress { display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1 1 280px; }
.review-index { flex-shrink: 0; }
.review-progress-line { width: 130px; flex-shrink: 0; }
.review-name {
  font-size: 12.5px; color: #303133; font-weight: 600;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0;
}
.review-btns { display: flex; gap: 6px; flex-shrink: 0; }
.review-slide-enter-active, .review-slide-leave-active { transition: all 0.22s ease; }
.review-slide-enter-from, .review-slide-leave-to { opacity: 0; transform: translate(-50%, 12px); }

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
  margin-top: 10px;
}
.related-label { color: #909399; }
.muted { color: #909399; font-size: 12px; }
.follow-timeline { margin-top: 8px; padding-left: 4px; }
.fu-content { font-size: 13px; line-height: 1.6; }
.fu-meta { margin-top: 2px; }
.commission-hint { margin-bottom: 12px; }
.entity-detail :deep(.el-descriptions__label) { width: 96px; }

.followup-box { margin-top: 12px; }
.followup-form { margin-top: 10px; padding: 12px; background: var(--el-fill-color-light); border-radius: 8px; }
.followup-form :deep(.el-form-item) { margin-bottom: 10px; }
.followup-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }

.drawer-actions { display: flex; gap: 8px; flex-wrap: wrap; }

.quiz-item { margin-bottom: 16px; }
.quiz-q { font-weight: 600; font-size: 13.5px; color: #303133; margin-bottom: 8px; }
.quiz-options { display: flex; flex-direction: column; gap: 4px; width: 100%; }
.quiz-opt { display: flex; align-items: flex-start; height: auto; margin-right: 0; white-space: normal; }
.quiz-opt :deep(.el-radio__label) { white-space: normal; line-height: 1.5; }
.quiz-total { text-align: right; font-weight: 600; color: #409eff; font-size: 13px; }

@media (max-width: 768px) {
  .toolbar { gap: 8px; }
  .store-select { width: calc(50% - 4px); }
  .clerk-select { width: 100%; flex: 1 1 100%; }
  .status-select { width: calc(50% - 4px); }
  .qualified-switch { width: 100%; margin-right: 0; }
  .review-btn { width: 100%; margin-left: 0; }
  .totals { margin-left: 0; width: 100%; }
  .sub-toolbar { align-items: flex-start; }
  .tree-actions .el-button { padding: 7px 10px; }
  .tree-container { height: calc(100vh - 360px); min-height: 380px; }
  .entity-detail :deep(.el-table) { font-size: 12px; }
  .review-bar { gap: 8px; padding: 8px 10px; bottom: 8px; }
  .review-progress { flex-basis: 100%; }
  .review-progress-line { flex: 1; width: auto; }
  .review-btns { width: 100%; justify-content: flex-end; }
  .drawer-actions .el-button { flex: 1 1 auto; }
}
</style>
