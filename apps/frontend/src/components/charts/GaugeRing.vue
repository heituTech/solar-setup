<script setup>
import { computed } from 'vue';
import { arc } from 'd3';
import { t } from '@/i18n';

const props = defineProps({
  value: { type: Number, default: 0 },
  max: { type: Number, default: 100 },
  caption: { type: String, default: '' },
});

const ratio = computed(() => {
  if (!props.max) return 0;
  return Math.max(0, Math.min(1, Number(props.value) / props.max));
});
const percentText = computed(() => `${(Number(props.value) || 0).toFixed(1)}%`);
const tone = computed(() => {
  const value = Number(props.value) || 0;
  if (value >= 100) return '#67c23a';
  if (value >= 60) return '#e6a23c';
  return '#f56c6c';
});

const trackPath = computed(() => arc()
  .innerRadius(62).outerRadius(78)
  .startAngle(0).endAngle(Math.PI * 2)() || '');
const valuePath = computed(() => arc()
  .innerRadius(62).outerRadius(78)
  .cornerRadius(8)
  .startAngle(0).endAngle(Math.max(0.001, ratio.value * Math.PI * 2))() || '');
</script>

<template>
  <div class="ring">
    <svg width="200" height="200" viewBox="0 0 200 200">
      <g transform="translate(100,100)">
        <path :d="trackPath" fill="#f0f2f5" />
        <path :d="valuePath" :fill="tone" />
        <text text-anchor="middle" y="2" class="ring-value">{{ percentText }}</text>
        <text text-anchor="middle" y="22" class="ring-label">{{ t('目标达成率') }}</text>
      </g>
    </svg>
    <div v-if="caption" class="ring-caption">{{ caption }}</div>
  </div>
</template>

<style scoped>
.ring { display: flex; flex-direction: column; align-items: center; gap: 4px; }
.ring-value { font-size: 22px; font-weight: 600; fill: #303133; }
.ring-label { font-size: 11px; fill: #909399; }
.ring-caption { font-size: 12px; color: #606266; }
</style>
