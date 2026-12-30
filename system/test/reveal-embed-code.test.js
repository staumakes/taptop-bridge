const assert = require('node:assert');
const { test } = require('node:test');
const { buildRevealEmbedCode } = require('../lib/reveal-embed-code');

test('buildRevealEmbedCode starts Tilda animation classes and has a visibility fallback', () => {
  const code = buildRevealEmbedCode({ targetClass: 't-animate', startedClass: 't-animate_started' });
  assert.match(code, /IntersectionObserver/);
  assert.match(code, /t-animate_started/);
  assert.match(code, /toolkit-animate-visible/);
});

test('buildRevealEmbedCode rejects an unsafe class contract', () => {
  assert.throws(() => buildRevealEmbedCode({ targetClass: 't-animate bad', startedClass: 't-animate_started' }), /REVEAL_CONFIG_INVALID/);
});

test('the state reveal hides targets only while its script runs and adds each state class in view', () => {
  const code = buildRevealEmbedCode({ mode: 'state', targets: [{ targetClass: 'card', stateClass: 'is-visible' }] });
  assert.match(code, /classList\.add\('toolkit-reveal-on'\)/);
  assert.match(code, /prefers-reduced-motion: reduce/);
  assert.match(code, /"targetClass":"card","stateClass":"is-visible"/);
  assert.throws(() => buildRevealEmbedCode({ mode: 'state', targets: [] }), /REVEAL_CONFIG_INVALID/);
  assert.throws(() => buildRevealEmbedCode({ mode: 'state', targets: [{ targetClass: 'a b', stateClass: 'x' }] }), /REVEAL_CONFIG_INVALID/);
});
