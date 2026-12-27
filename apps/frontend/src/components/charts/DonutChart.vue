<script setup>
import { computed, ref } from 'vue';
import { arc, pie } from 'd3';
import { CHART_COLORS, formatTooltip } from './chart-utils';
import { t } from '@/i18n';

const props = defineProps({
  data: { type: Array, default: () => [] },
  unit: { type: String, default: 'number' },
});

const hoverIndex = ref(-1);

const total = computed(() => props.data.reduce((sum, item) => sum + (Number(item.value) || 0), 0));
const slices = computed(() => {
  const layout = pie()
    .sort(null)
    .value((item) => Number(item.value) || 0)(props.data);
  return layout.map((item, index) => {
    const active = hoverIndex.value === index;
    const generator = arc().innerRadius(56).outerRadius(active ? 86 : 78).padAngle(0.015).cornerRadius(3);
    return {
      key: `${item.data.label}-${index}`,
      label: item.data.label,
      value: Number(item.data.value) || 0,
      color: CHART_COLORS[index % CHART_COLORS.length],
      path: generator(item) || '',
      percent: total.value > 0 ? ((Number(item.data.value) || 0) / total.value) * 100 : 0,
    };
  });
});

const centerText = computed(() => formatTooltip(total.value, props.unit));
const legend = computed(() => slices.value.map((item, index) => ({
  ...item,
  valueText: formatTooltip(item.value, props.unit),
  percentText: `${item.percent.toFixed(1)}%`,
  index,
})));

function setHover(index) {
  hoverIndex.value = index;
}
</script>

<template>
  <div v-if="data.length && total > 0" class="donut">
    <svg width="200" height="200" viewBox="0 0 200 200">
      <g transform="translate(100,100)">
        <path
          v-for="(slice, index) in slices" :key="slice.key"
          :d="slice.path" :fill="slice.color"
          :opacity="hoverIndex === -1 || hoverIndex === index ? 1 : 0.45"
          @mouseenter="setHover(index)" @mouseleave="setHover(-1)"
        >
          <title>{{ t(slice.label) }} {{ formatTooltip(slice.value, unit) }}</title>
        </path>
        <text text-anchor="middle" y="2" class="donut-center">{{ centerText }}</text>
        <text text-anchor="middle" y="20" class="donut-sub">{{ t('合计') }}</text>
      </g>
    </svg>
    <div class="legend">
      <div
        v-for="item in legend" :key="item.key" class="legend-row"
        @mouseenter="setHover(item.index)" @mouseleave="setHover(-1)"
      >
        <span class="dot" :style="{ background: item.color }" />
        <span class="legend-label">{{ $t(item.label) }}</span>
        <span class="legend-value">{{ item.valueText }}</span>
        <span class="legend-percent">{{ item.percentText }}</span>
      </div>
    </div>
  </div>
  <div v-else class="chart-empty">{{ t('暂无数据') }}</div>
</template>

<style scoped>
.donut { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.donut svg { flex: 0 0 auto; }
.donut-center { font-size: 15px; font-weight: 600; fill: #303133; }
.donut-sub { font-size: 11px; fill: #909399; }
.legend { flex: 1 1 180px; min-width: 150px; display: flex; flex-direction: column; gap: 6px; }
.legend-row { display: flex; align-items: center; gap: 6px; font-size: 12px; color: #606266; cursor: default; }
.dot { width: 8px; height: 8px; border-radius: 2px; flex: 0 0 auto; }
.legend-label { flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.legend-value { color: #303133; }
.legend-percent { width: 44px; text-align: right; color: #909399; }
.chart-empty { height: 180px; display: flex; align-items: center; justify-content: center; color: #909399; font-size: 13px; }
</style>
