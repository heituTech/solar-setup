<script setup>
import { onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { get } from '@/api/client';
import { t } from '@/i18n';

const router = useRouter();
const loading = ref(false);
const data = ref({
  stores: [],
  project_columns: [],
  ticket_columns: [],
  summary: {},
});
const filters = reactive({
  store_id: null,
  assigned_only: false,
  keyword: '',
});

const PROJECT_COLUMN_LABELS = {
  pending_survey: '待勘测',
  surveyed_quoted: '勘测/报价',
  contracted_material: '签约/领料',
  constructing: '施工中',
  acceptance_grid: '验收/并网',
  settled_closed: '结清/闭环',
};
const TICKET_COLUMN_LABELS = {
  open: '待受理',
  in_progress: '处理中',
  resolved: '已解决',
  closed: '已关闭',
};
const PRIORITY_LABELS = { low: '低', normal: '普通', high: '高', urgent: '紧急' };

async function load() {
  loading.value = true;
  try {
    const params = new URLSearchParams();
    if (filters.store_id) params.set('store_id', filters.store_id);
    if (filters.assigned_only) params.set('assigned_only', '1');
    if (filters.keyword.trim()) params.set('keyword', filters.keyword.trim());
    const qs = params.toString();
    data.value = await get(`/org-chart/engineering-kanban${qs ? `?${qs}` : ''}`);
  } catch (error) {
    ElMessage.error(t(error.message) || error.message || t('加载失败'));
  } finally {
    loading.value = false;
  }
}

function projectColumnLabel(key) {
  return t(PROJECT_COLUMN_LABELS[key] || key);
}
function ticketColumnLabel(key) {
  return t(TICKET_COLUMN_LABELS[key] || key);
}
function priorityLabel(priority) {
  return t(PRIORITY_LABELS[priority] || priority || '普通');
}
function priorityType(priority) {
  if (priority === 'urgent') return 'danger';
  if (priority === 'high') return 'warning';
  if (priority === 'low') return 'info';
  return '';
}
function openProject(id) {
  router.push(`/projects/${id}`);
}
function openAftersales() {
  router.push('/aftersales');
}

onMounted(load);
</script>

<template>
  <div v-loading="loading" class="page engineering-kanban">
    <div class="page-header">
      <div>
        <div class="page-title">{{ $t('工程看板') }}</div>
        <div class="page-subtitle">{{ $t('按所属门店聚合项目阶段与售后工单，支持多门店协作视角') }}</div>
      </div>
      <div class="page-actions">
        <el-button @click="load">{{ $t('刷新') }}</el-button>
      </div>
    </div>

    <div class="filters engineering-filters">
      <el-select v-model="filters.store_id" clearable :placeholder="$t('全部门店')" class="store-select" @change="load">
        <el-option v-for="store in data.stores" :key="store.id" :label="store.name" :value="store.id" />
      </el-select>
      <el-input
        v-model="filters.keyword"
        clearable
        class="keyword-input"
        :placeholder="$t('项目编号 / 客户 / 工单标题')"
        @keyup.enter="load"
        @clear="load"
      />
      <el-checkbox v-model="filters.assigned_only" @change="load">{{ $t('只看我负责/指派') }}</el-checkbox>
      <el-button type="primary" plain @click="load">{{ $t('查询') }}</el-button>
    </div>

    <div class="summary-grid">
      <div class="summary-card">
        <div class="summary-value">{{ data.summary.project_total || 0 }}</div>
        <div class="summary-label">{{ $t('工程项目') }}</div>
      </div>
      <div class="summary-card warning">
        <div class="summary-value">{{ data.summary.constructing_project || 0 }}</div>
        <div class="summary-label">{{ $t('施工/领料中') }}</div>
      </div>
      <div class="summary-card success">
        <div class="summary-value">{{ data.summary.acceptance_project || 0 }}</div>
        <div class="summary-label">{{ $t('验收/并网') }}</div>
      </div>
      <div class="summary-card danger">
        <div class="summary-value">{{ data.summary.open_ticket || 0 }}</div>
        <div class="summary-label">{{ $t('未闭环售后') }}</div>
      </div>
      <div class="summary-card urgent">
        <div class="summary-value">{{ data.summary.urgent_ticket || 0 }}</div>
        <div class="summary-label">{{ $t('紧急工单') }}</div>
      </div>
    </div>

    <section class="board-section">
      <div class="section-header">
        <h3>{{ $t('项目阶段看板') }}</h3>
        <el-button text type="primary" @click="router.push('/projects')">{{ $t('项目列表') }}</el-button>
      </div>
      <div class="board-scroll">
        <div v-for="column in data.project_columns" :key="`p-${column.key}`" class="board-column">
          <div class="column-header">
            <span>{{ projectColumnLabel(column.key) }}</span>
            <el-tag size="small" round>{{ column.items.length }}</el-tag>
          </div>
          <div class="column-body">
            <article
              v-for="project in column.items"
              :key="project.id"
              class="kanban-card project-card"
              role="button"
              tabindex="0"
              @click="openProject(project.id)"
              @keydown.enter="openProject(project.id)"
            >
              <div class="card-title">{{ project.project_no }}</div>
              <div class="card-main">{{ project.customer_name || '-' }}</div>
              <div class="card-meta">{{ project.customer_address || project.store_name || '-' }}</div>
              <div class="card-footer">
                <span class="meta-text">{{ project.captain_name || project.surveyor_name || $t('未分配') }}</span>
                <el-tag size="small" type="info">{{ project.store_name || `#${project.store_id}` }}</el-tag>
              </div>
            </article>
            <div v-if="!column.items.length" class="empty-column">{{ $t('暂无数据') }}</div>
          </div>
        </div>
      </div>
    </section>

    <section class="board-section">
      <div class="section-header">
        <h3>{{ $t('售后工单看板') }}</h3>
        <el-button text type="primary" @click="openAftersales">{{ $t('售后中心') }}</el-button>
      </div>
      <div class="board-scroll">
        <div v-for="column in data.ticket_columns" :key="`t-${column.key}`" class="board-column ticket-column">
          <div class="column-header">
            <span>{{ ticketColumnLabel(column.key) }}</span>
            <el-tag size="small" round type="danger">{{ column.items.length }}</el-tag>
          </div>
          <div class="column-body">
            <article
              v-for="ticket in column.items"
              :key="ticket.id"
              class="kanban-card ticket-card"
              role="button"
              tabindex="0"
              @click="openAftersales"
              @keydown.enter="openAftersales"
            >
              <div class="card-title">{{ ticket.ticket_no }}</div>
              <div class="card-main">{{ ticket.title }}</div>
              <div class="card-footer">
                <el-tag size="small" :type="priorityType(ticket.priority)">{{ priorityLabel(ticket.priority) }}</el-tag>
                <el-tag size="small" type="info">{{ ticket.store_id ? `#${ticket.store_id}` : '-' }}</el-tag>
              </div>
            </article>
            <div v-if="!column.items.length" class="empty-column">{{ $t('暂无数据') }}</div>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.engineering-kanban { min-width: 0; }
.page-header { align-items: flex-start; }
.page-actions { display: flex; justify-content: flex-end; flex: 0 0 auto; }
.page-subtitle { margin-top: 4px; color: var(--el-text-color-secondary); font-size: 13px; }
.engineering-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin: 12px 0 16px;
}
.store-select { width: 180px; }
.keyword-input { width: 280px; max-width: 100%; }
.summary-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(130px, 1fr));
  gap: 12px;
  margin-bottom: 18px;
}
.summary-card {
  padding: 14px 16px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 12px;
  background: var(--el-bg-color);
}
.summary-value { font-size: 26px; font-weight: 700; line-height: 1.1; color: var(--el-color-primary); }
.summary-label { margin-top: 6px; color: var(--el-text-color-secondary); font-size: 13px; }
.summary-card.warning .summary-value { color: var(--el-color-warning); }
.summary-card.success .summary-value { color: var(--el-color-success); }
.summary-card.danger .summary-value { color: var(--el-color-danger); }
.summary-card.urgent .summary-value { color: #e11d48; }
.board-section { margin-bottom: 22px; }
.section-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
.section-header h3 { margin: 0; font-size: 16px; }
.board-scroll {
  display: flex;
  gap: 12px;
  overflow-x: auto;
  padding-bottom: 10px;
  scroll-snap-type: x proximity;
}
.board-column {
  flex: 0 0 270px;
  width: 270px;
  max-height: calc(100vh - 260px);
  display: flex;
  flex-direction: column;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 14px;
  background: var(--el-fill-color-light);
  scroll-snap-align: start;
}
.ticket-column { flex-basis: 250px; width: 250px; }
.column-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 14px;
  font-weight: 600;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.column-body { padding: 10px; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; }
.kanban-card {
  padding: 12px;
  border-radius: 12px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  box-shadow: 0 4px 14px rgba(15, 23, 42, 0.05);
  cursor: pointer;
  transition: transform .16s ease, box-shadow .16s ease, border-color .16s ease;
}
.kanban-card:hover, .kanban-card:focus-visible {
  transform: translateY(-1px);
  border-color: var(--el-color-primary-light-5);
  box-shadow: 0 10px 24px rgba(15, 23, 42, 0.10);
  outline: none;
}
.card-title { font-size: 12px; color: var(--el-color-primary); font-weight: 700; margin-bottom: 6px; }
.card-main { font-size: 14px; font-weight: 600; line-height: 1.4; margin-bottom: 4px; }
.card-meta { font-size: 12px; color: var(--el-text-color-secondary); line-height: 1.45; margin-bottom: 10px; }
.card-footer { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.meta-text { font-size: 12px; color: var(--el-text-color-secondary); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.empty-column { padding: 22px 8px; text-align: center; color: var(--el-text-color-placeholder); font-size: 13px; }

@media (max-width: 1024px) {
  .summary-grid { grid-template-columns: repeat(3, minmax(120px, 1fr)); }
}
@media (max-width: 768px) {
  .engineering-kanban .page-actions .el-button { width: auto; min-height: 40px; margin-left: auto; }
  .engineering-filters { align-items: stretch; }
  .store-select, .keyword-input { width: 100%; }
  .summary-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .summary-card { padding: 12px; }
  .summary-value { font-size: 22px; }
  .board-column, .ticket-column { flex-basis: 82vw; width: 82vw; max-height: none; }
  .column-body { overflow: visible; }
}
</style>
