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
  const resolve = (target) => {
    const tag = target && target.closest ? target.closest('.el-tag') : null;
    if (!tag) return null;
    return tag.querySelector('.el-tag__content') || tag;
  };

  document.addEventListener('mouseover', (event) => {
    const el = resolve(event.target);
    if (!el || el === active) return;
    const tag = el.closest('.el-tag');
    // 原生提示：内容被截断时悬浮显示完整文本
    if (tag && !tag.title && textOverflow(el) > 0) tag.title = el.textContent.trim();
    start(el);
  });

  document.addEventListener('mouseout', (event) => {
    const el = resolve(event.target);
    if (el) stop();
  });

  window.addEventListener('blur', stop);
}
