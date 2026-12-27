<script setup>
import { computed, ref } from 'vue';
import { max, scaleBand, scaleLinear } from 'd3';
import { useChartWidth } from './useChartWidth';
import { formatAxis, formatTooltip, tickIndexes } from './chart-utils';
import { t } from '@/i18n';

const props = defineProps({
  data: { type: Array, default: () => [] },
  unit: { type: String, default: 'number' },
  horizontal: { type: Boolean, default: false },
  height: { type: Number, default: 210 },
});

const host = ref(null);
const width = useChartWidth(host);
const hoverIndex = ref(-1);

const chartHeight = computed(() => {
  if (!props.horizontal) return props.height;
  return Math.max(150, props.data.length * 34 + 24);
});
const horizontalLabelWidth = computed(() => {
  if (!props.horizontal) return 96;
  const longest = props.data.reduce((max, item) => Math.max(max, t(item.label).length), 0);
  return Math.min(176, Math.max(88, longest * 6.1 + 14));
});
const margin = computed(() => (props.horizontal
  ? { top: 8, right: 56, bottom: 20, left: horizontalLabelWidth.value }
  : { top: 18, right: 12, bottom: 26, left: 52 }));
const innerWidth = computed(() => Math.max(20, width.value - margin.value.left - margin.value.right));
const innerHeight = computed(() => Math.max(20, chartHeight.value - margin.value.top - margin.value.bottom));

const maxValue = computed(() => max(props.data, (item) => Number(item.value) || 0) || 1);

// 横向条形：类目在纵轴，数值在横轴（门店、客户、账龄等标签较长的场景）
const hBand = computed(() => scaleBand()
  .domain(props.data.map((item, index) => String(index)))
  .range([0, innerHeight.value])
  .padding(0.28));
const hScale = computed(() => scaleLinear()
  .domain([0, maxValue.value * 1.12])
  .range([0, innerWidth.value]));
const hTicks = computed(() => hScale.value.ticks(4).map((value) => ({
  x: hScale.value(value),
  label: formatAxis(value, props.unit),
})));

// 纵向柱状：类目在横轴
const vBand = computed(() => scaleBand()
  .domain(props.data.map((item, index) => String(index)))
  .range([0, innerWidth.value])
  .padding(0.32));
const vScale = computed(() => scaleLinear()
  .domain([0, maxValue.value * 1.15])
  .range([innerHeight.value, 0]));
const vTicks = computed(() => vScale.value.ticks(4).map((value) => ({
  y: vScale.value(value),
  label: formatAxis(value, props.unit),
})));
const vLabels = computed(() => {
  const maxTicks = Math.max(3, Math.floor(innerWidth.value / 64));
  return tickIndexes(props.data.length, maxTicks).map((index) => ({
    x: (vBand.value(String(index)) || 0) + vBand.value.bandwidth() / 2,
    label: props.data[index] ? t(props.data[index].label) : '',
  }));
});

const hover = computed(() => {
  const item = props.data[hoverIndex.value];
  if (!item) return null;
  if (props.horizontal) {
    return {
      x: margin.value.left + hScale.value(Number(item.value) || 0),
      y: margin.value.top + (hBand.value(String(hoverIndex.value)) || 0) + hBand.value.bandwidth() / 2,
      label: t(item.label),
      text: formatTooltip(item.value, props.unit),
    };
  }
  return {
    x: margin.value.left + (vBand.value(String(hoverIndex.value)) || 0) + vBand.value.bandwidth() / 2,
    y: margin.value.top + vScale.value(Number(item.value) || 0),
    label: t(item.label),
    text: formatTooltip(item.value, props.unit),
  };
});
const tipStyle = computed(() => (hover.value
  ? { left: `${hover.value.x}px`, top: `${hover.value.y}px` }
  : {}));

const shortLabel = (label) => {
  const text = String(label || '');
  const maxChars = Math.max(10, Math.floor((margin.value.left - 16) / 6.1));
  return text.length > maxChars ? `${text.slice(0, maxChars - 1)}…` : text;
};
</script>

<template>
  <div ref="host" class="chart">
    <svg v-if="data.length" :width="width" :height="chartHeight">
      <g :transform="`translate(${margin.left},${margin.top})`">
        <template v-if="horizontal">
          <line
            v-for="tick in hTicks" :key="`grid-${tick.x}`"
            :x1="tick.x" :x2="tick.x" y1="0" :y2="innerHeight" stroke="#f2f4f7"
          />
          <text
            v-for="tick in hTicks" :key="`t-${tick.x}`"
            :x="tick.x" :y="innerHeight + 15" text-anchor="middle" class="axis"
          >{{ tick.label }}</text>
          <g
            v-for="(item, index) in data" :key="`bar-${index}`"
            @mouseenter="hoverIndex = index" @mouseleave="hoverIndex = -1"
          >
            <text
              :x="-8" :y="(hBand(String(index)) || 0) + hBand.bandwidth() / 2"
              text-anchor="end" dominant-baseline="middle" class="axis cat"
            >{{ shortLabel(t(item.label)) }}</text>
            <rect
              x="0" :y="hBand(String(index))" :width="Math.max(2, hScale(Number(item.value) || 0))"
              :height="hBand.bandwidth()" rx="3"
              :fill="hoverIndex === index ? '#2b7de9' : '#409eff'"
            />
            <text
              :x="hScale(Number(item.value) || 0) + 6"
              :y="(hBand(String(index)) || 0) + hBand.bandwidth() / 2"
              dominant-baseline="middle" class="axis value"
            >{{ formatAxis(item.value, unit) }}</text>
          </g>
        </template>
        <template v-else>
          <line
            v-for="tick in vTicks" :key="`grid-${tick.y}`"
            x1="0" :x2="innerWidth" :y1="tick.y" :y2="tick.y" stroke="#f2f4f7"
          />
          <text
            v-for="tick in vTicks" :key="`t-${tick.y}`"
            x="-8" :y="tick.y" text-anchor="end" dominant-baseline="middle" class="axis"
          >{{ tick.label }}</text>
          <g
            v-for="(item, index) in data" :key="`bar-${index}`"
            @mouseenter="hoverIndex = index" @mouseleave="hoverIndex = -1"
          >
            <rect
              :x="vBand(String(index))" :y="vScale(Number(item.value) || 0)"
              :width="vBand.bandwidth()" :height="Math.max(1, innerHeight - vScale(Number(item.value) || 0))"
              rx="3" :fill="hoverIndex === index ? '#2b7de9' : '#409eff'"
            />
          </g>
          <text
            v-for="tick in vLabels" :key="`x-${tick.x}`"
            :x="tick.x" :y="innerHeight + 17" text-anchor="middle" class="axis"
          >{{ tick.label }}</text>
        </template>
      </g>
    </svg>
    <div v-else class="chart-empty">{{ t('暂无数据') }}</div>
    <div v-if="hover" class="chart-tip" :style="tipStyle">
      {{ hover.label }} · {{ hover.text }}
    </div>
  </div>
</template>

<style scoped>
.chart { position: relative; width: 100%; }
.chart svg { display: block; }
.axis { font-size: 11px; fill: #909399; }
.axis.cat { fill: #606266; }
.axis.value { fill: #606266; font-size: 11px; }
.chart-empty { height: 180px; display: flex; align-items: center; justify-content: center; color: #909399; font-size: 13px; }
.chart-tip {
  position: absolute; padding: 4px 8px; border-radius: 4px; background: rgba(48, 49, 51, 0.92);
  color: #fff; font-size: 12px; white-space: nowrap; pointer-events: none;
  transform: translate(-50%, -50%);
}
</style>
