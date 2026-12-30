const assert = require('node:assert/strict');
const test = require('node:test');
const { buildCompareEmbedCode } = require('../lib/compare-embed-code');
const { normalizeHtmlSource } = require('../lib/html-normalizer');

const page = body => `<!doctype html><html><head><title>t</title></head><body>${body}</body></html>`;

test('the compare embed clips the before layer at the handle and sweeps once as a hint', () => {
  const code = buildCompareEmbedCode({ rootClass: 'pair', beforeClass: 'pair__before', handleClass: 'pair__handle' });
  assert.match(code, /"beforeSelector":".pair__before"/);
  assert.match(code, /before\.style\.clipPath = 'inset\(0 ' \+ \(100 - value\) \+ '% 0 0\)'/);
  assert.match(code, /handle\.style\.left = value \+ '%'/);
  assert.match(code, /prefers-reduced-motion: reduce/);
  assert.match(code, /ArrowLeft/);
  assert.throws(() => buildCompareEmbedCode({ rootClass: 'pair', beforeClass: 'a b', handleClass: 'h' }), /COMPARE_CONFIG_INVALID/);
  assert.throws(() => buildCompareEmbedCode({ rootClass: 'pair', beforeClass: 'b', handleClass: 'h', start: 140 }), /COMPARE_CONFIG_INVALID/);
});

test('the normalizer declares a before/after comparison from plain layers', async () => {
  const html = page('<div class="pair" data-taptop-behavior="compare"><img class="pair__after" src="a.jpg" alt="" width="10" height="10"><img class="pair__before" src="b.jpg" alt="" width="10" height="10"><div class="pair__handle"></div></div>');
  const css = '.pair { position: relative; } .pair__before { position: absolute; clip-path: inset(0 50% 0 0); } .pair__handle { position: absolute; left: 50%; width: 4px; }';
  const result = await normalizeHtmlSource({ htmlText: html, cssText: css });
  assert.equal(result.report.ok, true);
  const compare = result.behaviors.behaviors.find(item => item.adapter === 'taptop/embed-compare-v1');
  assert.deepEqual(compare.config, { rootClass: 'pair', beforeClass: 'pair__before', handleClass: 'pair__handle' });
  assert.equal(compare.nodeKeys.length, 3);
});

test('a comparison without a handle is refused', async () => {
  const html = page('<div class="pair" data-taptop-behavior="compare"><div class="pair__before">A</div><div class="pair__after">B</div></div>');
  const result = await normalizeHtmlSource({ htmlText: html, cssText: '' });
  assert.equal(result.report.ok, false);
  assert.ok(result.report.items.some(item => item.code === 'BEHAVIOR_STRUCTURE'));
});
