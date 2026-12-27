<script setup>
import { computed, ref } from 'vue';
import { area, curveMonotoneX, line, max, scaleLinear, scalePoint } from 'd3';
import { useChartWidth } from './useChartWidth';
import { formatAxis, formatTooltip, tickIndexes } from './chart-utils';
import { t } from '@/i18n';

let gradientSeed = 0;

const props = defineProps({
  data: { type: Array, default: () => [] },
  unit: { type: String, default: 'number' },
  height: { type: Number, default: 210 },
});

const gradientId = `area-gradient-${(gradientSeed += 1)}`;
const host = ref(null);
const width = useChartWidth(host);
const hoverIndex = ref(-1);

const margin = { top: 12, right: 12, bottom: 24, left: 48 };
const innerWidth = computed(() => Math.max(20, width.value - margin.left - margin.right));
const innerHeight = computed(() => Math.max(20, props.height - margin.top - margin.bottom));

const xScale = computed(() => scalePoint()
  .domain(props.data.map((item, index) => String(index)))
  .range([0, innerWidth.value]));

const yScale = computed(() => {
  const top = max(props.data, (item) => Number(item.value) || 0) || 1;
  return scaleLinear().domain([0, top * 1.15]).nice().range([innerHeight.value, 0]);
});

const linePath = computed(() => line()
  .x((item, index) => xScale.value(String(index)))
  .y((item) => yScale.value(Number(item.value) || 0))
  .curve(curveMonotoneX)(props.data) || '');

const areaPath = computed(() => area()
  .x((item, index) => xScale.value(String(index)))
  .y0(innerHeight.value)
  .y1((item) => yScale.value(Number(item.value) || 0))
  .curve(curveMonotoneX)(props.data) || '');

const yTicks = computed(() => yScale.value.ticks(4).map((value) => ({
  y: yScale.value(value),
  label: formatAxis(value, props.unit),
})));

const xTicks = computed(() => {
  const maxTicks = Math.max(3, Math.floor(innerWidth.value / 72));
  return tickIndexes(props.data.length, maxTicks).map((index) => ({
    x: xScale.value(String(index)),
    label: props.data[index] ? t(props.data[index].label) : '',
  }));
});

const hoverPoint = computed(() => {
  const item = props.data[hoverIndex.value];
  if (!item) return null;
  return {
    x: xScale.value(String(hoverIndex.value)),
    y: yScale.value(Number(item.value) || 0),
    label: t(item.label),
    text: formatTooltip(item.value, props.unit),
  };
});

const tipStyle = computed(() => (hoverPoint.value
  ? {
    left: `${margin.left + hoverPoint.value.x}px`,
    top: `${margin.top + hoverPoint.value.y - 8}px`,
  }
  : {}));

function onMove(event) {
  const total = props.data.length;
  if (!total) return;
  const rect = event.currentTarget.getBoundingClientRect();
  const offset = event.clientX - rect.left - margin.left;
  const step = total > 1 ? innerWidth.value / (total - 1) : innerWidth.value;
  const index = Math.max(0, Math.min(total - 1, Math.round(offset / step)));
  hoverIndex.value = index;
}

function clearHover() {
  hoverIndex.value = -1;
}
</script>

<template>
  <div ref="host" class="chart">
    <svg
      v-if="data.length" :width="width" :height="height"
      @mousemove="onMove" @mouseleave="clearHover"
    >
      <defs>
        <linearGradient :id="gradientId" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stop-color="#409eff" stop-opacity="0.30" />
          <stop offset="100%" stop-color="#409eff" stop-opacity="0.02" />
        </linearGradient>
      </defs>
      <g :transform="`translate(${margin.left},${margin.top})`">
        <line
          v-for="tick in yTicks" :key="`grid-${tick.y}`"
          x1="0" :x2="innerWidth" :y1="tick.y" :y2="tick.y" stroke="#f2f4f7"
        />
        <text
          v-for="tick in yTicks" :key="`y-${tick.y}`"
          x="-8" :y="tick.y" text-anchor="end" dominant-baseline="middle" class="axis"
        >{{ tick.label }}</text>
        <path :d="areaPath" :fill="`url(#${gradientId})`" />
        <path :d="linePath" fill="none" stroke="#409eff" stroke-width="2" stroke-linejoin="round" />
        <g v-if="hoverPoint">
          <line
            :x1="hoverPoint.x" :x2="hoverPoint.x" y1="0" :y2="innerHeight"
            stroke="#c0c4cc" stroke-dasharray="3 3"
          />
          <circle
            :cx="hoverPoint.x" :cy="hoverPoint.y" r="4"
            fill="#ffffff" stroke="#409eff" stroke-width="2"
          />
        </g>
        <text
          v-for="tick in xTicks" :key="`x-${tick.x}`"
          :x="tick.x" :y="innerHeight + 17" text-anchor="middle" class="axis"
        >{{ tick.label }}</text>
      </g>
    </svg>
    <div v-else class="chart-empty">{{ t('暂无数据') }}</div>
    <div v-if="hoverPoint" class="chart-tip" :style="tipStyle">
      {{ hoverPoint.label }} · {{ hoverPoint.text }}
    </div>
  </div>
</template>

<style scoped>
.chart { position: relative; width: 100%; }
.chart svg { display: block; }
.axis { font-size: 11px; fill: #909399; }
.chart-empty { height: 180px; display: flex; align-items: center; justify-content: center; color: #909399; font-size: 13px; }
.chart-tip {
  position: absolute; padding: 4px 8px; border-radius: 4px; background: rgba(48, 49, 51, 0.92);
  color: #fff; font-size: 12px; white-space: nowrap; pointer-events: none;
  transform: translate(-50%, -100%);
}
</style>
