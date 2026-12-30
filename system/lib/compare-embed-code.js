const CLASS_NAME = /^-?[_a-zA-Z]+[_a-zA-Z0-9-]*$/;

// Before/after comparison: two stacked images in one frame; the top ("before")
// layer is clipped at the handle. Dragging, a click or the arrow keys move the
// handle; the clip and the handle position are inline styles, so the editor
// keeps the source start state (clip-path and handle `left` from the page CSS)
// and every layer stays editable. Once in view the handle makes one short hint
// sweep unless the visitor prefers reduced motion.
function buildCompareEmbedCode(config) {
  const required = ['rootClass', 'beforeClass', 'handleClass'];
  if (!config || typeof config !== 'object' || required.some((key) => !CLASS_NAME.test(config[key] || ''))
    || (config.start !== undefined && !(Number.isFinite(config.start) && config.start >= 0 && config.start <= 100))
    || (config.hint !== undefined && typeof config.hint !== 'boolean')) {
    throw new TypeError('COMPARE_CONFIG_INVALID');
  }
  const runtimeConfig = {
    rootSelector: `.${config.rootClass}`,
    beforeSelector: `.${config.beforeClass}`,
    handleSelector: `.${config.handleClass}`,
    start: config.start === undefined ? 50 : config.start,
    hint: config.hint !== false
  };
  return `<style>
.toolkit-behavior { display: none; }
${runtimeConfig.rootSelector} { touch-action: pan-y; user-select: none; cursor: ew-resize; }
${runtimeConfig.rootSelector} ${runtimeConfig.handleSelector}:focus-visible { outline: 3px solid #ffffff; outline-offset: 2px; }
</style>
<script>
(function () {
  'use strict';
  const config = ${JSON.stringify(runtimeConfig)};
  const bind = (root) => {
    if (root.dataset.taptopCompareBound === 'true') return;
    const before = root.querySelector(config.beforeSelector);
    const handle = root.querySelector(config.handleSelector);
    if (!before || !handle) return;
    root.dataset.taptopCompareBound = 'true';
    let value = config.start;
    const set = (next) => {
      value = Math.min(100, Math.max(0, next));
      before.style.clipPath = 'inset(0 ' + (100 - value) + '% 0 0)';
      handle.style.left = value + '%';
      handle.setAttribute('aria-valuenow', String(Math.round(value)));
    };
    const fromEvent = (event) => {
      const box = root.getBoundingClientRect();
      return box.width ? ((event.clientX - box.left) / box.width) * 100 : value;
    };
    handle.setAttribute('role', 'slider');
    handle.setAttribute('tabindex', '0');
    handle.setAttribute('aria-label', root.getAttribute('aria-label') || 'Before and after');
    handle.setAttribute('aria-valuemin', '0');
    handle.setAttribute('aria-valuemax', '100');
    let dragging = false;
    let touched = false;
    root.addEventListener('pointerdown', (event) => {
      if (event.button !== undefined && event.button !== 0) return;
      dragging = true;
      touched = true;
      root.setPointerCapture?.(event.pointerId);
      set(fromEvent(event));
    });
    root.addEventListener('pointermove', (event) => { if (dragging) set(fromEvent(event)); });
    const stop = () => { dragging = false; };
    root.addEventListener('pointerup', stop);
    root.addEventListener('pointercancel', stop);
    handle.addEventListener('keydown', (event) => {
      const step = event.shiftKey ? 10 : 5;
      const keys = { ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step };
      if (event.key in keys) { event.preventDefault(); touched = true; set(value + keys[event.key]); }
      if (event.key === 'Home') { event.preventDefault(); touched = true; set(0); }
      if (event.key === 'End') { event.preventDefault(); touched = true; set(100); }
    });
    set(value);
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!config.hint || reduced || !('IntersectionObserver' in window)) return;
    const sweep = () => {
      const frames = [config.start, config.start - 14, config.start + 14, config.start];
      const duration = 1600;
      const begin = performance.now();
      const step = (now) => {
        if (touched) return;
        const t = Math.min(1, (now - begin) / duration);
        const scaled = t * (frames.length - 1);
        const index = Math.min(frames.length - 2, Math.floor(scaled));
        const local = scaled - index;
        const eased = local < 0.5 ? 2 * local * local : 1 - Math.pow(-2 * local + 2, 2) / 2;
        set(frames[index] + (frames[index + 1] - frames[index]) * eased);
        if (t < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    };
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) { observer.disconnect(); setTimeout(sweep, 300); }
    }, { threshold: 0.5 });
    observer.observe(root);
  };
  // Scripts is the first layer in Root, so this runs before the content exists.
  const init = () => document.querySelectorAll(config.rootSelector).forEach(bind);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
</script>`;
}

module.exports = { buildCompareEmbedCode };
