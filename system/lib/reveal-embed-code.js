const CLASS_NAME = /^-?[_a-zA-Z]+[_a-zA-Z0-9-]*$/;

// Scroll reveal of an AI-generated or hand-written page: each target's class
// holds its final (editable, visible) state; the Embed CSS keeps it at the
// source start values while <html> has `toolkit-reveal-on` and the target lacks
// its state class. The script adds both, so without it (editor canvas, reduced
// motion, no IntersectionObserver) the content simply stays visible.
function buildStateRevealCode(config) {
  const targets = Array.isArray(config.targets) ? config.targets : [];
  if (!targets.length || targets.some(item => !CLASS_NAME.test(item?.targetClass || '') || !CLASS_NAME.test(item?.stateClass || ''))) {
    throw new TypeError('REVEAL_CONFIG_INVALID');
  }
  const safe = JSON.stringify({ targets }).replace(/</g, '\\u003c');
  return `<style>
.toolkit-behavior { display: none; }
</style>
<script>
(function () {
  'use strict';
  const config = ${safe};
  if (!('IntersectionObserver' in window)) return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  document.documentElement.classList.add('toolkit-reveal-on');
  const init = () => {
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add(entry.target.dataset.taptopRevealState);
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.15, rootMargin: '0px 0px -5% 0px' });
    config.targets.forEach(target => document.querySelectorAll('.' + target.targetClass).forEach(element => {
      element.dataset.taptopRevealState = target.stateClass;
      observer.observe(element);
    }));
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
</script>`;
}

function buildRevealEmbedCode(config) {
  if (config && config.mode === 'state') return buildStateRevealCode(config);
  if (!config || !CLASS_NAME.test(config.targetClass || '') || !CLASS_NAME.test(config.startedClass || '')) {
    throw new TypeError('REVEAL_CONFIG_INVALID');
  }
  const safe = JSON.stringify(config).replace(/</g, '\\u003c');
  return `<style>
.${config.targetClass}.toolkit-animate-visible { opacity: 1 !important; }
</style>
<script>
(function () {
  'use strict';
  const config = ${safe};
  const reveal = target => {
    if (target.dataset.taptopRevealBound === 'true') return;
    target.dataset.taptopRevealBound = 'true';
    target.classList.add(config.startedClass);
    // Some Tilda effects depend on runtime-only classes. Keep their authored
    // animation when present, then guarantee that a missed effect cannot hide
    // content permanently.
    window.setTimeout(() => target.classList.add('toolkit-animate-visible'), 1400);
  };
  const init = () => {
    const targets = [...document.querySelectorAll('.' + config.targetClass)];
    if (!targets.length) return;
    if (!('IntersectionObserver' in window)) { targets.forEach(reveal); return; }
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        reveal(entry.target);
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.01, rootMargin: '0px 0px 20% 0px' });
    targets.forEach(target => observer.observe(target));
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
</script>`;
}

module.exports = { buildRevealEmbedCode };
