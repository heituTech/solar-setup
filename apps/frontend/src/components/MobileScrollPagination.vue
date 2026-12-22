<script setup>
import { nextTick, onBeforeUnmount, watch } from 'vue';

// 全局共享手机端滚动分页组件：监听滚动容器触底并触发 load-more，同时展示加载状态
const props = defineProps({
  loading: { type: Boolean, default: false },
  finished: { type: Boolean, default: false },
  total: { type: Number, default: 0 },
  loadedCount: { type: Number, default: 0 },
  // 需要监听滚动的容器（通常为 el-table 的 body wrapper）
  scrollTarget: { type: Object, default: null },
  threshold: { type: Number, default: 150 },
  // 首屏内容不足一屏时自动继续加载下一页
  autoFill: { type: Boolean, default: true },
});

const emit = defineEmits(['load-more']);

let target = null;
let raf = 0;
let destroyed = false;

const canLoadMore = () => !props.loading && !props.finished;

function requestMore() {
  if (!canLoadMore()) return;
  emit('load-more');
}

function checkNearBottom() {
  if (!target || !canLoadMore()) return;
  const { scrollTop, scrollHeight, clientHeight } = target;
  if (scrollHeight - scrollTop - clientHeight < props.threshold) requestMore();
}

function checkFill() {
  if (!props.autoFill || !target || !canLoadMore()) return;
  if (target.scrollHeight <= target.clientHeight + 4) requestMore();
}

function scheduleCheck() {
  if (destroyed) return;
  if (raf) cancelAnimationFrame(raf);
  raf = requestAnimationFrame(() => {
    raf = 0;
    checkFill();
    checkNearBottom();
  });
}

function onScroll() {
  checkNearBottom();
}

function bindTarget(el) {
  if (target === el) return;
  if (target) target.removeEventListener('scroll', onScroll);
  target = el || null;
  if (target) target.addEventListener('scroll', onScroll, { passive: true });
  scheduleCheck();
}

watch(
  () => props.scrollTarget,
  (el) => {
    nextTick(() => bindTarget(el));
  },
  { immediate: true }
);

watch(
  () => [props.loading, props.finished, props.total, props.loadedCount],
  () => {
    nextTick(() => scheduleCheck());
  }
);

onBeforeUnmount(() => {
  destroyed = true;
  if (raf) cancelAnimationFrame(raf);
  if (target) target.removeEventListener('scroll', onScroll);
  target = null;
});

defineExpose({ check: scheduleCheck });
</script>

<template>
  <div class="mobile-scroll-pagination" :data-total="total" :data-loaded="loadedCount">
    <span v-if="loading">{{ $t('加载中…') }}</span>
    <span v-else-if="finished && loadedCount">{{ $t('已加载全部') }}</span>
    <span v-else-if="finished">{{ $t('暂无数据') }}</span>
    <span v-else class="mobile-scroll-pagination__hint">{{ $t('继续上滑加载更多') }}</span>
  </div>
</template>

<style scoped>
.mobile-scroll-pagination {
  padding: 8px 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
  text-align: center;
}

.mobile-scroll-pagination__hint {
  opacity: .8;
}
</style>
