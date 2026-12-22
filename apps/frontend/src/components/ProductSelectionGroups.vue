<script setup>
import { computed } from 'vue';
import {
  PRODUCT_SELECTION_GROUPS, normalizeProductSelectionType, productSelectionTypeTagType,
} from '@/utils/productSelection';

// 已选内容按类型分五个独立区域展示：产品 / 产品组合 / 服务 / 服务包 / 套餐
const props = defineProps({
  items: { type: Array, default: () => [] },
  getType: { type: Function, default: null },
});

const rows = computed(() => props.items.map((item, index) => {
  const rawType = props.getType
    ? props.getType(item, index)
    : (item.product_type || item.item_type || 'material');
  return { item, index, groupKey: normalizeProductSelectionType(rawType) };
}));

const groups = computed(() => PRODUCT_SELECTION_GROUPS.map((group) => ({
  ...group,
  rows: rows.value.filter((row) => row.groupKey === group.key),
})));
</script>

<template>
  <div class="product-selection-groups">
    <section v-for="group in groups" :key="group.key" class="product-selection-group" :data-group="group.key">
      <div class="product-selection-group__head">
        <span class="product-selection-group__title">{{ $t(group.label) }}</span>
        <el-tag class="product-selection-group__count" size="small" round
          :type="productSelectionTypeTagType(group.key)">
          {{ group.rows.length }}
        </el-tag>
      </div>
      <div v-if="group.rows.length" class="product-selection-group__list">
        <template v-for="row in group.rows" :key="row.index">
          <slot name="item" :item="row.item" :index="row.index" :type="group.key" />
        </template>
      </div>
      <div v-else class="product-selection-group__empty">{{ $t('暂无已选内容') }}</div>
    </section>
  </div>
</template>

<style scoped>
.product-selection-groups {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
}
.product-selection-group {
  padding: 8px 10px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  background: #fff;
}
.product-selection-group__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}
.product-selection-group__title {
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.product-selection-group__count {
  min-width: 24px;
  justify-content: center;
}
.product-selection-group__list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.product-selection-group__empty {
  min-height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 4px 8px;
  border: 1px dashed var(--el-border-color-lighter);
  border-radius: 4px;
  background: var(--el-fill-color-lighter);
  color: var(--el-text-color-placeholder);
  font-size: 12px;
}
</style>
