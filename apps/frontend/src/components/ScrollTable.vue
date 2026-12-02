<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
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
      nextTick(measure);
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
}

onMounted(() => {
  nextTick(() => {
    bindScroll();
    reload();
  });
});

onBeforeUnmount(() => {
  destroyed = true;
  if (wrap) wrap.removeEventListener('scroll', onScroll);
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
