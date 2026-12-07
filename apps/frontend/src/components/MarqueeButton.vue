<template>
  <el-button v-bind="$attrs">
    <span ref="viewport" class="marquee-viewport">
      <span
        ref="content"
        class="marquee-content"
        :class="{ 'is-scrolling': scrolling }"
        :style="contentStyle"
      ><slot /></span>
    </span>
  </el-button>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';

defineOptions({ inheritAttrs: false });

const viewport = ref(null);
const content = ref(null);
const distance = ref(0);
const scrolling = computed(() => distance.value > 1);
const contentStyle = computed(() => (scrolling.value
  ? { '--marquee-distance': `-${distance.value}px` }
  : {}));

let observer = null;

function measure() {
  if (!viewport.value || !content.value) return;
  distance.value = Math.max(0, content.value.scrollWidth - viewport.value.clientWidth);
}

onMounted(() => {
  nextTick(measure);
  observer = new ResizeObserver(measure);
  if (viewport.value) observer.observe(viewport.value);
  if (content.value) observer.observe(content.value);
});

onBeforeUnmount(() => {
  if (observer) observer.disconnect();
});
</script>
