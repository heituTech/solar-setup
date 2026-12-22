<script setup>
import { Goods, Plus } from '@element-plus/icons-vue';

// 门店开单、项目开单、套餐维护、订单模拟器共用的产品与服务选择区域
const props = defineProps({
  title: { type: String, default: '' },
  hint: { type: String, default: '' },
  addText: { type: String, default: '' },
  empty: { type: Boolean, default: false },
  showAdd: { type: Boolean, default: true },
});
const emit = defineEmits(['add']);
</script>

<template>
  <section class="product-selection-panel">
    <div class="product-selection-panel__header">
      <div class="product-selection-panel__heading">
        <span class="product-selection-panel__icon">
          <el-icon :size="18"><Goods /></el-icon>
        </span>
        <div class="product-selection-panel__text">
          <div class="product-selection-panel__title">{{ title || $t('选择产品和服务') }}</div>
          <div class="product-selection-panel__hint">
            {{ hint || $t('从产品主数据中选择产品、产品组合、服务或服务组合') }}
          </div>
        </div>
      </div>
      <el-button v-if="showAdd" class="product-selection-panel__add" type="primary" plain :icon="Plus"
        @click="emit('add')">
        {{ addText || $t('添加产品 / 服务') }}
      </el-button>
    </div>
    <div v-if="empty" class="product-selection-panel__empty">
      <el-icon :size="20"><Goods /></el-icon>
      <span>{{ $t('尚未添加产品和服务，点击「添加产品 / 服务」开始选择') }}</span>
    </div>
    <div v-else class="product-selection-panel__body">
      <slot />
    </div>
  </section>
</template>

<style scoped>
.product-selection-panel {
  width: 100%;
  box-sizing: border-box;
  padding: 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: linear-gradient(180deg, var(--el-fill-color-light) 0%, #fff 88px);
}
.product-selection-panel__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
}
.product-selection-panel__heading {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.product-selection-panel__icon {
  flex: none;
  width: 36px;
  height: 36px;
  border-radius: 8px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
.product-selection-panel__text { min-width: 0; }
.product-selection-panel__title {
  font-size: 14px;
  font-weight: 600;
  line-height: 20px;
  color: var(--el-text-color-primary);
}
.product-selection-panel__hint {
  margin-top: 2px;
  font-size: 12px;
  line-height: 18px;
  color: var(--el-text-color-secondary);
}
.product-selection-panel__add {
  flex: none;
  margin: 0;
  border-style: dashed;
  font-weight: 500;
}
.product-selection-panel__add:hover { border-style: solid; }
.product-selection-panel__body { min-width: 0; }
.product-selection-panel__empty {
  min-height: 96px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 12px;
  border: 1px dashed var(--el-border-color);
  border-radius: 6px;
  background: #fff;
  color: var(--el-text-color-placeholder);
  font-size: 13px;
  text-align: center;
}
:deep(.product-selection-row) {
  box-sizing: border-box;
  padding: 8px 10px;
  margin-bottom: 8px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  background: #fff;
}
:deep(.product-selection-type-tag) { flex: none; }

@media (max-width: 768px) {
  .product-selection-panel { padding: 10px; }
  .product-selection-panel__header {
    flex-wrap: wrap;
    align-items: stretch;
  }
  .product-selection-panel__add {
    width: 100%;
    min-height: 44px;
  }
  .product-selection-panel__empty { min-height: 84px; }
}
</style>
