<script setup>
import { ref, onMounted, onUnmounted, computed } from 'vue';
import * as d3 from 'd3';
import { get, post } from '@/api/client';
import { t } from '@/i18n';
import { ElMessage, ElMessageBox } from 'element-plus';
import { useAuthStore } from '@/stores/auth';

const auth = useAuthStore();
const svgRef = ref(null);
const loading = ref(false);
const orgData = ref({ stores: [], cross_roles: [] });

// 组织关系管理：仅管理员可拖拽调整归属与覆盖（店长只读本店结构）
const canEditOrg = computed(() => auth.isAdmin);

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

const WIDTH = 1200;
const HEIGHT = 620;
// 删除关联放置区
const TRASH = { x: 1030, y: 530, w: 150, h: 64 };

let simulation = null;
let nodeSel = null;

async function loadOrgChart() {
  loading.value = true;
  try {
    orgData.value = await get('/org-chart/org-structure');
    render();
  } catch (e) {
    ElMessage.error(t('加载组织架构失败'));
  } finally {
    loading.value = false;
  }
}

/**
 * 构建节点与连线：
 * - 门店簇：门店节点 → 店长 → 销售员（体现上下级从属）
 * - 跨门店角色：独立节点 → 门店（带标签覆盖连线）
 */
function buildGraph() {
  const nodes = [];
  const links = [];

  for (const store of orgData.value.stores) {
    const storeNode = {
      id: `store-${store.id}`,
      name: store.name,
      type: 'store',
      clusterId: store.id,
      r: 28,
      color: '#303133',
      label: `门店：${store.name}`,
    };
    nodes.push(storeNode);

    const manager = store.members.find((m) => m.role === 'store_manager');
    for (const member of store.members) {
      const node = {
        id: `user-${member.id}`,
        user_id: Number(member.id),
        name: member.name,
        type: member.role,
        clusterId: store.id,
        store_id: store.id,
        manager_id: member.manager_id,
        r: member.role === 'store_manager' ? 18 : 14,
        color: ROLE_COLORS[member.role] || '#909399',
        label: `${member.name}（${ROLE_LABELS[member.role] || member.role}）`,
      };
      nodes.push(node);
      // 上下级：店长直接挂门店，销售员挂店长（无店长时挂门店）
      const parentId = member.role === 'store_clerk' && manager ? `user-${manager.id}` : storeNode.id;
      links.push({ source: parentId, target: node.id, type: 'org' });
    }
  }

  for (const cross of orgData.value.cross_roles) {
    const node = {
      id: `cross-${cross.id}`,
      name: cross.name,
      type: cross.role,
      clusterId: null,
      r: 16,
      color: ROLE_COLORS[cross.role] || '#909399',
      label: `${cross.name}（${ROLE_LABELS[cross.role] || cross.role}）`,
      isCrossRole: true,
      user_id: cross.id,
      store_links: cross.store_links || [],
    };
    nodes.push(node);
    for (const link of node.store_links) {
      links.push({
        source: node.id,
        target: `store-${link.store_id}`,
        type: 'cover',
        label: link.store_name,
        store_id: link.store_id,
      });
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
    svg.append('text')
      .text(t('暂无组织数据'))
      .attr('x', WIDTH / 2).attr('y', HEIGHT / 2)
      .attr('text-anchor', 'middle').attr('fill', '#909399');
    return;
  }

  simulation = d3.forceSimulation(nodes)
    .force('link', d3.forceLink(links).id((d) => d.id)
      .distance((l) => (l.type === 'cover' ? 130 : l.type === 'org' ? 70 : 90))
      .strength((l) => (l.type === 'cover' ? 0.15 : 0.9)))
    .force('charge', d3.forceManyBody().strength(-260))
    .force('cluster', (alpha) => {
      const groups = d3.group(nodes, (d) => d.clusterId);
      for (const [cid, group] of groups) {
        if (!cid) continue;
        const cx = d3.mean(group, (d) => d.x);
        const cy = d3.mean(group, (d) => d.y);
        for (const d of group) {
          if (d.type === 'store') continue;
          d.vx += (cx - d.x) * 0.03 * alpha;
          d.vy += (cy - d.y) * 0.03 * alpha;
        }
      }
    })
    .force('collide', d3.forceCollide().radius((d) => d.r + 6))
    .force('center', d3.forceCenter(WIDTH / 2, HEIGHT / 2 - 20))
    .force('bounds', () => {
      for (const d of nodes) {
        d.x = Math.max(40, Math.min(WIDTH - 40, d.x));
        d.y = Math.max(40, Math.min(HEIGHT - 40, d.y));
      }
    });

  const link = svg.append('g').selectAll('line').data(links).join('line')
    .attr('stroke', (d) => (d.type === 'cover' ? '#c0c4cc' : '#dcdfe6'))
    .attr('stroke-width', (d) => (d.type === 'cover' ? 1.5 : 1.2))
    .attr('stroke-dasharray', (d) => (d.type === 'cover' ? '5,3' : 'none'));

  const linkLabel = svg.append('g').selectAll('text')
    .data(links.filter((l) => l.type === 'cover')).join('text')
    .text((d) => d.label)
    .attr('font-size', 10).attr('fill', '#909399').attr('text-anchor', 'middle');

  // 删除放置区
  const trash = svg.append('g').attr('class', 'trash-zone');
  trash.append('rect')
    .attr('x', TRASH.x).attr('y', TRASH.y).attr('width', TRASH.w).attr('height', TRASH.h)
    .attr('rx', 8).attr('fill', '#fef0f0').attr('stroke', '#f56c6c')
    .attr('stroke-dasharray', '6,4');
  trash.append('text')
    .attr('x', TRASH.x + TRASH.w / 2).attr('y', TRASH.y + TRASH.h / 2 + 4)
    .attr('text-anchor', 'middle').attr('font-size', 12).attr('fill', '#f56c6c')
    .text(canEditOrg.value ? t('拖到此处解除覆盖') : t('无操作权限'));

  nodeSel = svg.append('g').selectAll('g').data(nodes).join('g')
    .style('cursor', canEditOrg.value ? 'grab' : 'default')
    .call(d3.drag()
      .on('start', dragStart)
      .on('drag', dragged)
      .on('end', dragEnd));

  nodeSel.append('circle')
    .attr('r', (d) => d.r)
    .attr('fill', (d) => d.color)
    .attr('stroke', (d) => (d.type === 'store' ? '#fff' : '#fff'))
    .attr('stroke-width', 2);

  nodeSel.append('text')
    .text((d) => d.name)
    .attr('font-size', (d) => (d.type === 'store' ? 13 : 11))
    .attr('fill', '#303133')
    .attr('text-anchor', 'middle')
    .attr('dy', (d) => d.r + 14);

  nodeSel.append('title').text((d) => d.label || d.name);

  simulation.on('tick', () => {
    link
      .attr('x1', (d) => d.source.x).attr('y1', (d) => d.source.y)
      .attr('x2', (d) => d.target.x).attr('y2', (d) => d.target.y);
    linkLabel
      .attr('x', (d) => (d.source.x + d.target.x) / 2)
      .attr('y', (d) => (d.source.y + d.target.y) / 2 - 5);
    nodeSel.attr('transform', (d) => `translate(${d.x},${d.y})`);
  });
}

function dragStart(event, d) {
  if (!canEditOrg.value) return;
  if (!event.active) simulation.alphaTarget(0.2).restart();
  d.fx = d.x;
  d.fy = d.y;
}

function dragged(event, d) {
  if (!canEditOrg.value) return;
  d.fx = event.x;
  d.fy = event.y;
}

async function dragEnd(event, d) {
  if (!canEditOrg.value) {
    if (d.type !== 'store') ElMessage.warning(t('仅管理员可调整组织关系'));
    return;
  }
  if (!event.active) simulation.alphaTarget(0);
  d.fx = null;
  d.fy = null;

  const x = event.x;
  const y = event.y;

  // 1) 拖入删除区 → 解除工程师覆盖关联
  if (x >= TRASH.x && x <= TRASH.x + TRASH.w && y >= TRASH.y && y <= TRASH.y + TRASH.h) {
    await handleTrashDrop(d);
    return;
  }

  // 2) 拖到门店节点上 → 调整员工归属 / 追加工程师覆盖
  const target = nearestStore(x, y);
  if (!target) return;

  if (d.type === 'store_manager' || d.type === 'store_clerk') {
    await handleMemberDrop(d, target);
  } else if (d.isCrossRole) {
    await handleCoverDrop(d, target);
  }
}

function nearestStore(x, y) {
  if (!nodeSel) return null;
  let nearest = null;
  let minDist = 90;
  nodeSel.each((n) => {
    if (n.type !== 'store' || n.x == null) return;
    const dist = Math.hypot(x - n.x, y - n.y);
    if (dist < minDist) {
      minDist = dist;
      nearest = n;
    }
  });
  return nearest;
}

async function handleMemberDrop(member, targetStore) {
  const storeId = Number(targetStore.id.replace('store-', ''));
  if (Number(member.store_id) === storeId) return;
  try {
    await ElMessageBox.confirm(
      t('确认将「{name}」调整到「{store}」？').replace('{name}', member.name).replace('{store}', targetStore.name),
      t('调整员工归属'), { type: 'warning' }
    );
  } catch (e) {
    render();
    return;
  }
  try {
    const res = await post('/org-chart/member-store', { user_id: member.user_id || Number(member.id.replace('user-', '')), store_id: storeId });
    ElMessage.success(res.changed ? t('归属已更新') : t('归属未变化'));
    await loadOrgChart();
  } catch (err) {
    ElMessage.error(t('调整失败：') + (err?.message || t('未知错误')));
    render();
  }
}

async function handleCoverDrop(cross, targetStore) {
  const storeId = Number(targetStore.id.replace('store-', ''));
  const exists = (cross.store_links || []).some((l) => Number(l.store_id) === storeId);
  if (exists) {
    ElMessage.info(t('该员工已覆盖此门店'));
    render();
    return;
  }
  try {
    await ElMessageBox.confirm(
      t('确认为「{name}」增加「{store}」的覆盖？').replace('{name}', cross.name).replace('{store}', targetStore.name),
      t('增加门店覆盖'), { type: 'warning' }
    );
  } catch (e) {
    render();
    return;
  }
  const storeIds = [...(cross.store_links || []).map((l) => Number(l.store_id)), storeId];
  try {
    await post('/org-chart/cross-store-links', { user_id: cross.user_id, store_ids: storeIds });
    ElMessage.success(t('门店覆盖已更新'));
    await loadOrgChart();
  } catch (err) {
    ElMessage.error(t('操作失败：') + (err?.message || t('未知错误')));
    render();
  }
}

async function handleTrashDrop(d) {
  if (!d.isCrossRole) {
    ElMessage.warning(t('仅支持解除工程师/ Captain 的门店覆盖'));
    render();
    return;
  }
  const links = d.store_links || [];
  if (!links.length) {
    ElMessage.info(t('该员工暂无门店覆盖'));
    render();
    return;
  }
  // 解除距离拖拽落点最近的门店覆盖（仅一个，避免误删）
  let target = links[0];
  let minDist = Infinity;
  nodeSel.each((n) => {
    if (n.type !== 'store' || n.x == null) return;
    const storeId = Number(n.id.replace('store-', ''));
    if (!links.some((l) => Number(l.store_id) === storeId)) return;
    const dist = Math.hypot(d.x - n.x, d.y - n.y);
    if (dist < minDist) {
      minDist = dist;
      target = links.find((l) => Number(l.store_id) === storeId);
    }
  });
  try {
    await ElMessageBox.confirm(
      t('确认解除「{name}」对「{store}」的覆盖？').replace('{name}', d.name).replace('{store}', target.store_name),
      t('解除门店覆盖'), { type: 'warning' }
    );
  } catch (e) {
    render();
    return;
  }
  try {
    await post('/org-chart/cross-store-unlink', { user_id: d.user_id, store_id: Number(target.store_id) });
    ElMessage.success(t('已解除门店覆盖'));
    await loadOrgChart();
  } catch (err) {
    ElMessage.error(t('操作失败：') + (err?.message || t('未知错误')));
    render();
  }
}

onMounted(loadOrgChart);
onUnmounted(() => {
  if (simulation) simulation.stop();
});
</script>

<template>
  <div class="org-chart-view">
    <div class="toolbar">
      <span class="title">{{ t('组织关系管理') }}</span>
      <span class="rule">{{ t('门店：店长 → 销售员；跨门店：工程师 / Captain 覆盖多个门店') }}</span>
      <el-tag v-if="!canEditOrg" size="small" type="info">{{ t('只读') }}</el-tag>
      <el-tag v-else size="small" type="warning">{{ t('可拖拽调整') }}</el-tag>
    </div>

    <div class="legend">
      <span v-for="(color, role) in ROLE_COLORS" :key="role" class="legend-item">
        <span class="dot" :style="{ background: color }"></span>{{ ROLE_LABELS[role] || role }}
      </span>
      <span v-if="canEditOrg" class="hint">
        {{ t('拖拽员工到门店可调整归属；拖拽工程师到门店可增加覆盖；拖入红色区域可解除覆盖') }}
      </span>
    </div>

    <div class="chart-container" v-loading="loading">
      <svg ref="svgRef"></svg>
    </div>
  </div>
</template>

<style scoped>
.org-chart-view { padding: 16px; }
.toolbar { display: flex; align-items: center; gap: 12px; margin-bottom: 10px; }
.title { font-size: 15px; font-weight: 600; color: #303133; }
.rule { font-size: 12px; color: #909399; }
.legend { margin-bottom: 8px; font-size: 12px; color: #606266; }
.legend-item { margin-right: 16px; display: inline-flex; align-items: center; gap: 4px; }
.dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; }
.hint { color: #e6a23c; }
.chart-container { background: #fff; border-radius: 8px; border: 1px solid #ebeef5; }
</style>
