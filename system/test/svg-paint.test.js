const assert = require('node:assert/strict');
const test = require('node:test');
const { normalizeHtmlSource } = require('../lib/html-normalizer');

const page = body => `<!doctype html><html><head><title>t</title></head><body>${body}</body></html>`;
const badge = '<svg class="mark" width="40" height="40" viewBox="0 0 40 40"><circle cx="20" cy="20" r="20" fill="#ff6600"/><g fill="#ffffff"><circle cx="20" cy="20" r="6"/></g></svg>';

test('multicolour inline SVG keeps its colours through a per-icon Embed rule', async () => {
  const result = await normalizeHtmlSource({ htmlText: page(`<div class="hero">${badge}</div>`), cssText: '.hero { padding: 10px; }' });
  assert.equal(result.report.ok, true);
  assert.match(result.html, /class="mark mark--paint"/);
  assert.match(result.embedCss, /\.mark--paint > svg > :nth-child\(1\), svg\.mark--paint > :nth-child\(1\) \{ fill: #ff6600 !important; \}/);
  assert.match(result.embedCss, /\.mark--paint > svg > :nth-child\(2\), svg\.mark--paint > :nth-child\(2\) \{ fill: #ffffff !important; \}/);
  assert.ok(result.report.items.some(item => item.code === 'SVG_PAINT_TO_EMBED'));
  // The preview repaints like Taptop, so a missing rule shows in the comparison.
  assert.match(result.previewCss, /\[fill\]:not\(\[fill="none"\]\) \{ fill: currentcolor; \}/);
});

test('a stroke-width without its own stroke keeps the inherited stroke, and none stays none', async () => {
  const icon = '<svg class="line" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="#123456"><path d="M0 0h20" stroke-width="2"/><rect width="4" height="4" fill="#abcdef" stroke="none"/></svg>';
  const result = await normalizeHtmlSource({ htmlText: page(`<div class="row">${icon}</div>`), cssText: '' });
  assert.match(result.embedCss, /svg\.line--paint \{ stroke: #123456 !important; \}/);
  assert.match(result.embedCss, /svg\.line--paint > :nth-child\(1\) \{ stroke: #123456 !important; \}/);
  assert.match(result.embedCss, /svg\.line--paint > :nth-child\(2\) \{ fill: #abcdef !important; \}/);
});

test('icons painted with currentColor need no rule, and equal icons share one paint class', async () => {
  const plain = '<svg class="ico" width="16" height="16" viewBox="0 0 16 16"><path d="M0 0h16v16z" fill="currentColor"/></svg>';
  const result = await normalizeHtmlSource({ htmlText: page(`<div class="row">${plain}${badge}${badge}</div>`), cssText: '' });
  assert.doesNotMatch(result.html, /ico--paint/);
  assert.equal(result.html.match(/mark--paint/g).length, 2);
  assert.equal(result.embedCss.match(/svg\.mark--paint > :nth-child\(1\) \{/g).length, 1);
});
