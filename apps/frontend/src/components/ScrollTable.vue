<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { t } from '../i18n';

// PC 端操作列最多直接展示 3 个控件：超过 3 个操作时，保留前 2 个，其余收进“更多”下拉菜单
const PC_ACTION_FOLD_THRESHOLD = 3;
const PC_ACTION_VISIBLE_COUNT = 2;
const ACTION_MORE_CLASS = 'row-actions-more';
const ACTION_OVERFLOW_CLASS = 'action-overflow-hidden';

defineOptions({ inheritAttrs: false });

const props = defineProps({
  loader: { type: Function, required: true },
  rowKey: { type: String, default: 'id' },
  pageSize: { type: Number, default: 20 },
  height: { type: String, default: 'calc(100vh - 300px)' },
  // 初始排序（服务端排序）：{ prop, order: 'ascending' | 'descending' }
  defaultSort: { type: Object, default: () => ({}) },
});

const emit = defineEmits(['loaded']);

const tableRef = ref(null);
const rows = ref([]);
const loading = ref(false);
const initialLoading = ref(true);
const finished = ref(false);
const total = ref(0);
// 操作列是否展示：按当前视图实际渲染出的操作内容判断，全空则整列隐藏
const actionsVisible = ref(true);
const emptyCellClass = 'action-empty';
// 服务端排序状态：仅在列标记 sortable="custom" 时生效
function normalizeSort(value) {
  const prop = value && value.prop ? String(value.prop) : '';
  const raw = value && value.order ? String(value.order) : '';
  const order = raw === 'asc' || raw === 'ascending' ? 'ascending'
    : raw === 'desc' || raw === 'descending' ? 'descending' : '';
  return prop && order ? { prop, order } : null;
}
const initialSort = normalizeSort(props.defaultSort);
const sortState = ref(initialSort ? { ...initialSort } : { prop: '', order: '' });
// 手机端滚动分页（<=768px），PC 端使用分页组件逐页查询
const isMobile = ref(typeof window !== 'undefined' && window.innerWidth <= 768);
const currentPage = ref(1);
const currentPageSize = ref(props.pageSize);
const tableLoading = computed(
  () => (isMobile.value ? initialLoading.value : initialLoading.value || loading.value)
);

let page = 0;
let seq = 0;
let wrap = null;
let destroyed = false;
let fitTimer = null;
let fitting = false;
let resizeHandler = null;
let observer = null;
let openActionCell = null;
let backdropEl = null;
let sheetEl = null;
let actionMenuEl = null;
let actionMenuTrigger = null;
let actionMenuCleanup = null;
const measureCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;

function measureText(text, el) {
  if (!measureCanvas || !text) return 0;
  const style = getComputedStyle(el);
  const ctx = measureCanvas.getContext('2d');
  ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  return ctx.measureText(text).width;
}

// 计算操作列单元格内按钮/文字的实际内容宽度（含内边距）
function actionCellWidth(cell) {
  const style = getComputedStyle(cell);
  const padding = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
  const wrapper = cell.querySelector('.row-actions');
  const container = wrapper || cell;
  const children = Array.from(container.children).filter((el) => el.getClientRects().length);
  if (!children.length) {
    const text = (cell.textContent || '').trim();
    return text ? measureText(text, cell) + padding : 0;
  }
  const gap = wrapper ? (parseFloat(getComputedStyle(wrapper).columnGap) || 0) : 0;
  const content = children.reduce((sum, el, index) => {
    const cs = getComputedStyle(el);
    const margin = (parseFloat(cs.marginLeft) || 0) + (parseFloat(cs.marginRight) || 0);
    return sum + el.getBoundingClientRect().width + margin + (index ? gap : 0);
  }, 0);
  return content + padding;
}

// 操作列单元格内是否有可操作内容（手机端内容被 CSS 折叠，但仍需按 DOM 判断）
function cellHasActions(cell) {
  if (!cell) return false;
  if (cell.querySelector('.el-button, .el-link, .el-switch, .el-dropdown')) return true;
  return Array.from(cell.children).some((el) => (el.textContent || '').trim().length > 0);
}

// 按当前视图实际渲染的操作内容决定是否显示操作列：整列都为空（无按钮、无文字）时隐藏
// 不按角色预先判断，避免出现「角色有权限但当前数据无可操作项」时的空操作列
function updateActionVisibility() {
  const table = tableRef.value;
  const root = table?.$el;
  const columns = table?.store?.states?.columns?.value;
  if (!root || !Array.isArray(columns)) return;
  const targets = columns.filter((column) => String(column.className || '').split(/\s+/).includes('col-actions'));
  if (!targets.length) return;
  const actionIds = new Set(targets.map((column) => column.id));
  const cells = Array.from(root.querySelectorAll('td.col-actions'));
  if (!cells.length) return;
  let hasActions = false;
  cells.forEach((td) => {
    const cell = td.querySelector('.cell') || td;
    const hasContent = cellHasActions(cell);
    td.classList.toggle(emptyCellClass, !hasContent);
    if (hasContent) hasActions = true;
  });
  actionsVisible.value = hasActions;
  const container = root.closest('.scroll-table');
  if (container) container.classList.toggle('scroll-table--no-actions', !hasActions);
  // Element Plus 通过 col 的 width 控制列宽，给操作列 col 加标记后由 CSS 整列隐藏
  root.querySelectorAll('colgroup > col').forEach((col) => {
    if (!actionIds.has(col.getAttribute('name'))) return;
    col.classList.toggle('action-col-hidden', !hasActions);
    col.classList.add('action-col-mobile-hidden');
  });
  // 仅靠 CSS 隐藏列时，表格布局仍按原宽度为操作列留白；无操作时把列宽归零，
  // 让其余数据列自动铺满右侧。有操作时由 fitActionColumns 重新计算宽度。
  if (!hasActions) {
    let changed = false;
    targets.forEach((column) => {
      if (Number(column.width) !== 0) {
        column.width = 0;
        changed = true;
      }
    });
    if (changed) table.doLayout();
  }
}

// PC 端操作列折叠：单行操作超过 3 个时，保留前 2 个，其余放入“更多”下拉菜单
// 手机端维持现状：由全局 CSS 统一折叠为 ⋯ 并弹出底部面板，这里不生成“更多”按钮
function closeActionMenu() {
  if (actionMenuCleanup) {
    actionMenuCleanup();
    actionMenuCleanup = null;
  }
  if (actionMenuEl && actionMenuEl.parentNode) actionMenuEl.parentNode.removeChild(actionMenuEl);
  actionMenuEl = null;
  if (actionMenuTrigger) actionMenuTrigger.classList.remove('is-open');
  actionMenuTrigger = null;
}

function openActionMenu(cell, trigger, buttons) {
  if (actionMenuTrigger === trigger && actionMenuEl) {
    closeActionMenu();
    return;
  }
  closeActionMenu();
  if (!buttons.length) return;
  const menu = document.createElement('div');
  menu.className = 'row-actions-menu';
  buttons.forEach((source) => {
    const clone = source.cloneNode(true);
    clone.classList.remove(ACTION_OVERFLOW_CLASS);
    clone.classList.add('row-actions-menu__item');
    const disabled = source.disabled
      || source.classList.contains('is-disabled')
      || source.getAttribute('aria-disabled') === 'true';
    if (disabled) {
      clone.classList.add('is-disabled');
      clone.setAttribute('aria-disabled', 'true');
    }
    clone.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (disabled) return;
      closeActionMenu();
      source.click();
    });
    menu.appendChild(clone);
  });
  document.body.appendChild(menu);
  const triggerRect = trigger.getBoundingClientRect();
  const menuRect = menu.getBoundingClientRect();
  let left = triggerRect.right - menuRect.width;
  left = Math.max(8, Math.min(left, window.innerWidth - menuRect.width - 8));
  let top = triggerRect.bottom + 4;
  if (top + menuRect.height > window.innerHeight - 8) {
    top = Math.max(8, triggerRect.top - menuRect.height - 4);
  }
  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;
  trigger.classList.add('is-open');
  actionMenuEl = menu;
  actionMenuTrigger = trigger;

  const onDocClick = (event) => {
    if (menu.contains(event.target) || trigger.contains(event.target)) return;
    closeActionMenu();
  };
  const onScroll = () => closeActionMenu();
  const onResize = () => closeActionMenu();
  const onKeydown = (event) => {
    if (event.key === 'Escape') closeActionMenu();
  };
  const timer = setTimeout(() => {
    document.addEventListener('click', onDocClick, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    document.addEventListener('keydown', onKeydown);
  }, 0);
  actionMenuCleanup = () => {
    clearTimeout(timer);
    document.removeEventListener('click', onDocClick, true);
    window.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('resize', onResize);
    document.removeEventListener('keydown', onKeydown);
  };
}

function actionButtonsOf(cell) {
  return Array.from(cell.querySelectorAll('.el-button'))
    .filter((btn) => !btn.classList.contains(ACTION_MORE_CLASS) && !btn.closest('.row-actions-menu'));
}

function syncActionFolding() {
  const root = tableRef.value?.$el;
  if (!root) return;
  root.querySelectorAll('td.col-actions').forEach((cell) => {
    const buttons = actionButtonsOf(cell);
    const shouldFold = !isMobile.value && buttons.length > PC_ACTION_FOLD_THRESHOLD;
    const existingMore = cell.querySelector(`.${ACTION_MORE_CLASS}`);
    if (!shouldFold) {
      if (existingMore) existingMore.remove();
      buttons.forEach((btn) => btn.classList.remove(ACTION_OVERFLOW_CLASS));
      return;
    }
    buttons.forEach((btn, index) => {
      btn.classList.toggle(ACTION_OVERFLOW_CLASS, index >= PC_ACTION_VISIBLE_COUNT);
    });
    const label = t('更多');
    if (!existingMore) {
      const more = document.createElement('button');
      more.type = 'button';
      more.className = `el-button is-link ${ACTION_MORE_CLASS}`;
      more.textContent = label;
      more.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        const currentButtons = actionButtonsOf(cell);
        openActionMenu(cell, more, currentButtons.slice(PC_ACTION_VISIBLE_COUNT));
      });
      // 必须放进 .cell 内（或 .row-actions 内），直接挂到 td 上会掉到下一行
      const container = cell.querySelector('.row-actions') || cell.querySelector('.cell') || cell;
      container.appendChild(more);
    } else if (existingMore.textContent !== label) {
      existingMore.textContent = label;
    }
  });
  if (actionMenuTrigger && !actionMenuTrigger.isConnected) closeActionMenu();
}

// 操作列宽度自适应内容；手机端折叠为 ⋯，固定窄宽度
function fitActionColumns() {
  const table = tableRef.value;
  const columns = table?.store?.states?.columns?.value;
  if (!table || !Array.isArray(columns) || !actionsVisible.value) return;
  const targets = columns.filter((column) => String(column.className || '').split(/\s+/).includes('col-actions'));
  if (!targets.length) return;
  const root = table.$el;
  if (!root) return;
  syncActionFolding();
  if (isMobile.value) {
    // 手机端操作列直接隐藏，点击整行弹出底部操作面板
    let phoneChanged = false;
    targets.forEach((column) => {
      if (Number(column.width) !== 0) {
        column.width = 0;
        phoneChanged = true;
      }
    });
    if (phoneChanged) table.doLayout();
    return;
  }
  let width;
  {
    let maxWidth = 0;
    root.querySelectorAll('td.col-actions .cell').forEach((cell) => {
      maxWidth = Math.max(maxWidth, actionCellWidth(cell));
    });
    const headerCell = root.querySelector('th.col-actions .cell');
    if (headerCell) {
      const style = getComputedStyle(headerCell);
      const padding = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
      maxWidth = Math.max(maxWidth, measureText((headerCell.textContent || '').trim(), headerCell) + padding);
    }
    if (!maxWidth) return;
    width = Math.max(40, Math.ceil(maxWidth) + 2);
  }
  let changed = false;
  targets.forEach((column) => {
    if (Math.abs((Number(column.width) || 0) - width) > 2) {
      column.width = width;
      changed = true;
    }
  });
  if (changed) table.doLayout();
}

function scheduleFit() {
  if (fitTimer) clearTimeout(fitTimer);
  fitTimer = setTimeout(() => {
    fitTimer = null;
    if (fitting) return;
    fitting = true;
    try {
      updateActionVisibility();
      fitActionColumns();
    } finally {
      requestAnimationFrame(() => { fitting = false; });
    }
  }, 80);
}

// 手机端操作列：点击单元格弹出底部操作面板
// 面板挂到 body 上，避免被表格祖先的定位上下文限制
function closeActionSheet() {
  if (openActionCell) {
    openActionCell.classList.remove('action-open');
    openActionCell = null;
  }
  if (sheetEl && sheetEl.parentNode) sheetEl.parentNode.removeChild(sheetEl);
  sheetEl = null;
  if (backdropEl && backdropEl.parentNode) backdropEl.parentNode.removeChild(backdropEl);
}

// 克隆操作按钮到面板，点击时回点原按钮，保留原有事件逻辑
function buildActionSheet(cell) {
  // el-table 会在 td 内再包一层 .cell，操作按钮实际在 .cell 内，
  // 直接取 td 子节点会把整个 .cell 当成一个文本块，导致所有按钮挤成一行
  const container = cell.querySelector('.cell') || cell;
  const sheet = document.createElement('div');
  sheet.className = 'col-actions-sheet';
  // 收集所有操作按钮（兼容直接放按钮和 .row-actions 等容器包裹两种结构）
  container.querySelectorAll('.el-button').forEach((source) => {
    const clone = source.cloneNode(true);
    clone.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      closeActionSheet();
      source.click();
    });
    sheet.appendChild(clone);
  });
  // 非按钮的说明文字（如「仅本人可编辑」）单独作为文字行展示
  Array.from(container.children).forEach((child) => {
    if (child.classList.contains('el-button') || child.querySelector('.el-button')) return;
    const text = (child.textContent || '').trim();
    if (!text) return;
    const row = document.createElement('div');
    row.className = 'col-actions-sheet__text';
    row.textContent = text;
    sheet.appendChild(row);
  });
  return sheet;
}

function openActionSheet(cell) {
  closeActionSheet();
  cell.classList.add('action-open');
  openActionCell = cell;
  sheetEl = buildActionSheet(cell);
  document.body.appendChild(sheetEl);
  if (!backdropEl) {
    backdropEl = document.createElement('div');
    backdropEl.className = 'col-actions-backdrop';
    backdropEl.addEventListener('click', closeActionSheet);
  }
  document.body.appendChild(backdropEl);
}

function onTableClick(event) {
  if (!isMobile.value) return;
  const cellInActions = event.target.closest('td.col-actions');
  if (cellInActions) {
    // 兼容操作列仍可点击的场景
    if (event.target.closest('.el-button')) {
      setTimeout(closeActionSheet, 0);
      return;
    }
    if (cellInActions === openActionCell) return;
    if (cellInActions.classList.contains(emptyCellClass)) return;
    openActionSheet(cellInActions);
    return;
  }
  // 手机端点击数据列中的可交互控件时不拦截
  if (event.target.closest('button, a, input, textarea, select, .el-switch, .el-checkbox, .el-radio, .el-dropdown, .el-link')) return;
  const row = event.target.closest('tr.el-table__row');
  if (!row || !tableRef.value?.$el?.contains(row)) return;
  const cell = row.querySelector('td.col-actions');
  if (!cell || cell.classList.contains(emptyCellClass) || cell === openActionCell) return;
  openActionSheet(cell);
}

function sortQuery() {
  const { prop, order } = sortState.value;
  if (!prop || !order) return {};
  return { sort_by: prop, sort_order: order === 'ascending' ? 'asc' : 'desc' };
}

// 手机端：滚动到底部追加下一页
async function loadMore() {
  if (!isMobile.value || loading.value || finished.value) return;
  const current = ++seq;
  loading.value = true;
  try {
    const data = await props.loader({ page: page + 1, page_size: currentPageSize.value, ...sortQuery() });
    if (destroyed || current !== seq) return;
    const items = data?.items || [];
    total.value = Number(data?.total ?? items.length);
    page += 1;
    rows.value = page === 1 ? items : rows.value.concat(items);
    finished.value = rows.value.length >= total.value || items.length < currentPageSize.value;
    emit('loaded', { items: rows.value, total: total.value, page, append: page > 1 });
  } catch (error) {
    if (current === seq) {
      finished.value = true;
      ElMessage.error(error?.message || '加载失败');
    }
  } finally {
    if (current === seq) {
      loading.value = false;
      initialLoading.value = false;
      nextTick(() => { measure(); scheduleFit(); });
    }
  }
}

// PC 端：按页码加载当前页，由分页组件切换
async function loadPage(targetPage) {
  const current = ++seq;
  loading.value = true;
  currentPage.value = targetPage;
  try {
    const data = await props.loader({ page: targetPage, page_size: currentPageSize.value, ...sortQuery() });
    if (destroyed || current !== seq) return;
    const items = data?.items || [];
    total.value = Number(data?.total ?? items.length);
    rows.value = items;
    emit('loaded', { items: rows.value, total: total.value, page: targetPage, append: false });
  } catch (error) {
    if (current === seq) ElMessage.error(error?.message || '加载失败');
  } finally {
    if (current === seq) {
      loading.value = false;
      initialLoading.value = false;
      nextTick(() => { measure(); scheduleFit(); });
    }
  }
}

function onPageChange(targetPage) {
  loadPage(targetPage);
}

function onPageSizeChange(size) {
  currentPageSize.value = size;
  currentPage.value = 1;
  loadPage(1);
}

async function reload() {
  closeActionMenu();
  seq += 1;
  page = 0;
  currentPage.value = 1;
  rows.value = [];
  total.value = 0;
  finished.value = false;
  loading.value = false;
  initialLoading.value = true;
  if (wrap) wrap.scrollTop = 0;
  if (isMobile.value) await loadMore();
  else await loadPage(1);
}

// 排序交给服务端：重新从第一页加载，保证排序基于完整数据集
function onSortChange({ prop, order }) {
  sortState.value = { prop: prop || '', order: order || '' };
  reload();
}

function onScroll() {
  if (!wrap) return;
  if (openActionCell) closeActionSheet();
  if (actionMenuEl) closeActionMenu();
  if (!isMobile.value) return;
  const { scrollTop, scrollHeight, clientHeight } = wrap;
  if (scrollHeight - scrollTop - clientHeight < 150) loadMore();
}

function measure() {
  if (!wrap || !isMobile.value || finished.value || loading.value) return;
  // 首屏内容不足一屏时继续补页，保证可滚动
  if (wrap.scrollHeight <= wrap.clientHeight + 4) loadMore();
}

function bindScroll() {
  const el = tableRef.value?.$el;
  wrap = el?.querySelector('.el-table__body-wrapper .el-scrollbar__wrap')
    || el?.querySelector('.el-table__body-wrapper');
  if (wrap) wrap.addEventListener('scroll', onScroll, { passive: true });
  measure();
  scheduleFit();
  if (el) {
    resizeHandler = () => {
      closeActionMenu();
      const nowMobile = window.innerWidth <= 768;
      if (nowMobile !== isMobile.value) {
        closeActionSheet();
        isMobile.value = nowMobile;
        reload();
      }
      scheduleFit();
    };
    window.addEventListener('resize', resizeHandler);
    el.addEventListener('click', onTableClick);
    observer = new MutationObserver(() => scheduleFit());
    observer.observe(el, { childList: true, subtree: true, characterData: true });
  }
}

// 数据变更后强制再校准一次列宽（含权限差异导致的按钮增删）
watch(rows, () => {
  closeActionMenu();
  scheduleFit();
});

onMounted(() => {
  nextTick(() => {
    bindScroll();
    reload();
  });
});

onBeforeUnmount(() => {
  destroyed = true;
  if (wrap) wrap.removeEventListener('scroll', onScroll);
  if (resizeHandler) window.removeEventListener('resize', resizeHandler);
  const el = tableRef.value?.$el;
  if (el) el.removeEventListener('click', onTableClick);
  if (observer) observer.disconnect();
  if (fitTimer) clearTimeout(fitTimer);
  closeActionSheet();
  closeActionMenu();
});

defineExpose({ reload, rows, total });
</script>

<template>
  <div class="scroll-table" :style="{ height }">
    <div class="scroll-table__body">
      <el-table
        ref="tableRef"
        v-bind="$attrs"
        v-loading="tableLoading"
        :data="rows"
        :row-key="rowKey"
        border
        stripe
        height="100%"
        show-overflow-tooltip
        :default-sort="initialSort || undefined"
        @sort-change="onSortChange"
      >
        <slot />
        <template #append>
          <div v-if="isMobile" class="scroll-table__append">
            <span v-if="loading">加载中…</span>
            <span v-else-if="finished && rows.length">{{ $t('已加载全部') }}</span>
            <span v-else-if="finished">{{ $t('暂无数据') }}</span>
          </div>
        </template>
      </el-table>
    </div>
    <div v-if="!isMobile" class="scroll-table__pager">
      <el-pagination
        v-model:current-page="currentPage"
        v-model:page-size="currentPageSize"
        :page-sizes="[10, 20, 50, 100]"
        :total="total"
        background
        layout="total, sizes, prev, pager, next, jumper"
        @current-change="onPageChange"
        @size-change="onPageSizeChange"
      />
    </div>
  </div>
</template>

<style scoped>
.scroll-table {
  width: 100%;
  display: flex;
  flex-direction: column;
}

.scroll-table__body {
  flex: 1;
  min-height: 0;
}

.scroll-table__pager {
  display: flex;
  justify-content: flex-end;
  padding-top: 10px;
}

.scroll-table__pager :deep(.el-pagination) {
  flex-wrap: wrap;
  justify-content: flex-end;
  row-gap: 6px;
}

/* 单元格不换行，超出省略；表格超出容器时出现横向滚动条 */
.scroll-table :deep(.el-table .cell) {
  white-space: nowrap;
}

.scroll-table__append {
  padding: 6px 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
  text-align: center;
}

/* 当前视图没有任何可操作内容时，操作列整列隐藏（按实际渲染内容判断，不按角色预设） */
.scroll-table--no-actions :deep(th.col-actions),
.scroll-table--no-actions :deep(td.col-actions) {
  display: none !important;
}
.scroll-table :deep(col.action-col-hidden) {
  visibility: collapse;
}
</style>
