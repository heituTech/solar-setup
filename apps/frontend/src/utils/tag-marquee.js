'use strict';

/**
 * 标签悬浮滚动：标签与表头等元素不换行，内容溢出时鼠标悬浮自动左右滚动。
 * 通过事件委托实现，新渲染的标签无需额外绑定。
 */

const SPEED = 32; // px/s
let rafId = null;
let active = null;

function textOverflow(el) {
  return el.scrollWidth - el.clientWidth;
}

function stop() {
  if (rafId) cancelAnimationFrame(rafId);
  rafId = null;
  if (active) {
    active.scrollLeft = 0;
    active = null;
  }
}

function start(el) {
  stop();
  if (textOverflow(el) < 2) return;
  active = el;
  const max = textOverflow(el);
  const begin = performance.now();
  const step = (now) => {
    const distance = ((now - begin) / 1000) * SPEED;
    const cycle = max * 2;
    const offset = distance % cycle;
    el.scrollLeft = offset <= max ? offset : cycle - offset;
    rafId = requestAnimationFrame(step);
  };
  rafId = requestAnimationFrame(step);
}

export function initTagMarquee() {
  const resolveHost = (target) => (target && target.closest ? target.closest('.el-tag, .el-check-tag') : null);

  // 选择器多选标签的文本实际在 .el-select__tags-text 内滚动，普通标签在 .el-tag__content 内滚动
  const resolveScroll = (host) => {
    if (!host) return null;
    const candidates = [...host.querySelectorAll('.el-select__tags-text, .el-input-tag__text, .el-tag__content')];
    return candidates.find((el) => textOverflow(el) > 1) || candidates[0] || host;
  };

  document.addEventListener('mouseover', (event) => {
    const host = resolveHost(event.target);
    if (!host) return;
    const el = resolveScroll(host);
    if (!el || el === active) return;
    // 原生提示：内容被截断时悬浮显示完整文本
    if (!host.title && textOverflow(el) > 0) host.title = el.textContent.trim();
    start(el);
  });

  document.addEventListener('mouseout', (event) => {
    const host = resolveHost(event.target);
    if (host) stop();
  });

  window.addEventListener('blur', stop);
}
