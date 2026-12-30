const assert = require('node:assert/strict');
const test = require('node:test');
const { normalizeHtmlSource } = require('../lib/html-normalizer');
const { validateIntake } = require('../lib/intake');

const page = body => `<!doctype html><html><head><title>t</title></head><body>${body}</body></html>`;
const pair = '<div class="pair" data-taptop-behavior="compare"><img class="pair__after" src="a.jpg" alt="" width="10" height="10"><img class="pair__before" src="b.jpg" alt="" width="10" height="10"><div class="pair__handle"></div></div>';
const flat = '<div class="pair"><img class="pair__after" src="a.jpg" alt="" width="10" height="10"><img class="pair__before" src="b.jpg" alt="" width="10" height="10"></div>';
const codes = result => result.report.items.map(item => item.code);

test('a declared interaction covered by its generated behavior passes', async () => {
  const result = await normalizeHtmlSource({ htmlText: page(pair), cssText: '', interactions: [{ selector: '.pair', what: 'before/after', behavior: 'compare' }], requireInteractions: true });
  assert.equal(result.report.ok, true);
});

test('a slider flattened into a static picture stops the build', async () => {
  const result = await normalizeHtmlSource({ htmlText: page(flat), cssText: '', interactions: [{ selector: '.pair', what: 'before/after', behavior: 'compare' }] });
  assert.equal(result.report.ok, false);
  assert.ok(codes(result).includes('INTERACTION_NOT_COVERED'));
});

test('a declared piece missing from the page and an unsupported one are reported', async () => {
  const result = await normalizeHtmlSource({ htmlText: page(pair), cssText: '', interactions: [
    { selector: '.pair', what: 'before/after', behavior: 'compare' },
    { selector: '.rail', what: 'events slider', behavior: 'swiper' },
    { selector: '.pair', what: 'form', behavior: 'unsupported' }
  ] });
  assert.ok(codes(result).includes('INTERACTION_UNMATCHED'));
  assert.ok(codes(result).includes('INTERACTION_UNSUPPORTED'));
});

test('a prototype with JavaScript and no inventory stops the build', async () => {
  const result = await normalizeHtmlSource({ htmlText: page(flat), cssText: '', requireInteractions: true });
  assert.equal(result.report.ok, false);
  assert.ok(codes(result).includes('AI_INTERACTIONS_UNDECLARED'));
});

test('a Swiper rail and a scroll reveal count as covered', async () => {
  const slides = [1, 2, 3].map(n => `<div class="swiper-slide card">${n}</div>`).join('');
  const html = page(`<div class="band"><div class="arrows"><div class="swiper-button-prev">‹</div><div class="swiper-button-next">›</div></div><div class="swiper rail"><div class="swiper-wrapper">${slides}</div></div><div class="tile">T</div></div>`);
  const css = '.tile { opacity: 0; transition: opacity 0.4s; } .tile.is-visible { opacity: 1; } .swiper-wrapper { display: flex; } .card { width: 200px; flex-shrink: 0; }';
  const result = await normalizeHtmlSource({ htmlText: html, cssText: css, sliders: [{ selector: '.rail', slidesPerView: 'auto', spaceBetween: 16 }], interactions: [
    { selector: '.rail', what: 'events slider', behavior: 'swiper' },
    { selector: '.tile', what: 'appear on scroll', behavior: 'reveal' }
  ] });
  assert.equal(result.report.ok, true, JSON.stringify(result.report.items.filter(item => item.level === 'error')));
});

test('the intake validates ai.interactions and asks for the prototype', () => {
  const base = { schemaVersion: 1, sourceType: 'ai-generated', ai: { brief: 'b', visualDirection: 'v', approved: true } };
  assert.ok(validateIntake(base).warnings.some(item => item.code === 'MISSING_AI_PROTOTYPE'));
  const bad = validateIntake({ ...base, ai: { ...base.ai, prototype: 'design/home.html', interactions: [{ selector: '.x', behavior: 'carousel' }] } });
  assert.ok(bad.errors.some(item => item.code === 'INVALID_AI_INTERACTIONS'));
  const good = validateIntake({ ...base, ai: { ...base.ai, prototype: 'design/home.html', interactions: [{ selector: '.x', what: 'slider', behavior: 'swiper' }] } });
  assert.equal(good.valid, true);
});
