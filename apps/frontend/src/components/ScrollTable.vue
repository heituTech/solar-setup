<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';

defineOptions({ inheritAttrs: false });

const props = defineProps({
  loader: { type: Function, required: true },
  rowKey: { type: String, default: 'id' },
  pageSize: { type: Number, default: 20 },
  height: { type: String, default: 'calc(100vh - 300px)' },
});

const emit = defineEmits(['loaded']);

const tableRef = ref(null);
const rows = ref([]);
const loading = ref(false);
const initialLoading = ref(true);
const finished = ref(false);
const total = ref(0);

let page = 0;
let seq = 0;
let wrap = null;
let destroyed = false;
let fitTimer = null;
let fitting = false;
let resizeHandler = null;
let observer = null;
let isMobile = typeof window !== 'undefined' && window.innerWidth <= 768;
let openActionCell = null;
let backdropEl = null;
let sheetEl = null;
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

// 操作列宽度自适应内容；手机端折叠为 ⋯，固定窄宽度
function fitActionColumns() {
  const table = tableRef.value;
  const columns = table?.store?.states?.columns?.value;
  if (!table || !Array.isArray(columns)) return;
  const targets = columns.filter((column) => String(column.className || '').split(/\s+/).includes('col-actions'));
  if (!targets.length) return;
  const root = table.$el;
  if (!root) return;
  let width;
  if (isMobile) {
    // 手机端操作列折叠只显示 ⋯，宽度固定
    width = 56;
  } else {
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
  if (!isMobile) return;
  const cell = event.target.closest('td.col-actions');
  if (!cell) return;
  // 点了面板里的操作按钮后自动收起
  if (event.target.closest('.el-button')) {
    setTimeout(closeActionSheet, 0);
    return;
  }
  // 正在展开的面板内部点击不切换，避免点空白处误关
  if (cell === openActionCell) return;
  openActionSheet(cell);
}

async function loadMore() {
  if (loading.value || finished.value) return;
  const current = ++seq;
  loading.value = true;
  try {
    const data = await props.loader({ page: page + 1, page_size: props.pageSize });
    if (destroyed || current !== seq) return;
    const items = data?.items || [];
    total.value = Number(data?.total ?? items.length);
    page += 1;
    rows.value = page === 1 ? items : rows.value.concat(items);
    finished.value = rows.value.length >= total.value || items.length < props.pageSize;
    emit('loaded', { items: rows.value, total: total.value });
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

async function reload() {
  seq += 1;
  page = 0;
  rows.value = [];
  total.value = 0;
  finished.value = false;
  loading.value = false;
  initialLoading.value = true;
  await loadMore();
}

function onScroll() {
  if (!wrap) return;
  if (openActionCell) closeActionSheet();
  const { scrollTop, scrollHeight, clientHeight } = wrap;
  if (scrollHeight - scrollTop - clientHeight < 150) loadMore();
}

function measure() {
  if (!wrap || finished.value || loading.value) return;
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
      const nowMobile = window.innerWidth <= 768;
      if (nowMobile !== isMobile) {
        closeActionSheet();
        isMobile = nowMobile;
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
watch(rows, () => { scheduleFit(); });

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
});

defineExpose({ reload, rows, total });
</script>

<template>
  <div class="scroll-table" :style="{ height }">
    <el-table
      ref="tableRef"
      v-bind="$attrs"
      v-loading="initialLoading"
      :data="rows"
      :row-key="rowKey"
      border
      stripe
      height="100%"
      show-overflow-tooltip
    >
      <slot />
      <template #append>
        <div class="scroll-table__append">
          <span v-if="loading">加载中…</span>
          <span v-else-if="finished && rows.length">{{ $t('已加载全部') }}</span>
          <span v-else-if="finished">{{ $t('暂无数据') }}</span>
        </div>
      </template>
    </el-table>
  </div>
</template>

<style scoped>
.scroll-table {
  width: 100%;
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
</style>
