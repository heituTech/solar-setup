<script setup>
import { computed } from 'vue';

// 全局共享 PC 分页组件：统一列表页分页样式与交互
const props = defineProps({
  currentPage: { type: Number, default: 1 },
  pageSize: { type: Number, default: 20 },
  total: { type: Number, default: 0 },
  pageSizes: { type: Array, default: () => [10, 20, 50, 100] },
  background: { type: Boolean, default: true },
  layout: { type: String, default: 'total, sizes, prev, pager, next, jumper' },
});

const emit = defineEmits(['update:currentPage', 'update:pageSize', 'page-change', 'size-change']);

const page = computed({
  get: () => props.currentPage,
  set: (value) => emit('update:currentPage', value),
});
const size = computed({
  get: () => props.pageSize,
  set: (value) => emit('update:pageSize', value),
});

function onCurrentChange(value) {
  emit('page-change', value);
}

function onSizeChange(value) {
  emit('size-change', value);
}
</script>

<template>
  <div class="pc-pagination">
    <el-pagination
      v-model:current-page="page"
      v-model:page-size="size"
      :page-sizes="pageSizes"
      :total="total"
      :background="background"
      :layout="layout"
      @current-change="onCurrentChange"
      @size-change="onSizeChange"
    />
  </div>
</template>

<style scoped>
.pc-pagination {
  display: flex;
  justify-content: flex-end;
  padding-top: 10px;
}

.pc-pagination :deep(.el-pagination) {
  flex-wrap: wrap;
  justify-content: flex-end;
  row-gap: 6px;
}
</style>
