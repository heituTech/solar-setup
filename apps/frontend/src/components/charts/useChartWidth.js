import { onBeforeUnmount, onMounted, ref } from 'vue';

/** 按容器实际宽度绘制（避免 SVG 拉伸导致文字变形），窗口尺寸变化时重绘。 */
export function useChartWidth(hostRef, fallback = 560) {
  const width = ref(fallback);
  let observer = null;

  onMounted(() => {
    const host = hostRef.value;
    if (!host) return;
    width.value = Math.max(240, Math.round(host.clientWidth || fallback));
    observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        width.value = Math.max(240, Math.round(entry.contentRect.width));
      }
    });
    observer.observe(host);
  });

  onBeforeUnmount(() => {
    if (observer) observer.disconnect();
  });

  return width;
}
