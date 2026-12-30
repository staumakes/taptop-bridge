'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const lib = require('../lib/design-library');

const ROOT = path.resolve(__dirname, '../..');
const fonts = JSON.parse(fs.readFileSync(path.join(ROOT, 'system/design-library/fonts.json'), 'utf8'));

function sourcedStyle(overrides = {}) {
  const front = {
    id: 'sample-style', name: 'Образец', family: 'editorial', status: 'sourced',
    axes: '{theme: light, type: serif, density: airy, shape: sharp, energy: calm}', hero: 'type',
    carrier: 'typography', pages: '[landing, blog]', needs: '"тексты"', neighbors: '"other-style — отличается"', ...overrides
  };
  const head = Object.entries(front).filter(([, v]) => v !== null).map(([k, v]) => `${k}: ${v}`).join('\n');
  const source = 'source:\n  kind: superdesign\n  url: https://example.test/style\n  read: 2026-12-01';
  const body = [
    '# Образец', '', '> Механизм одной строкой.', '',
    '## Суть', 'текст', '## Подписи стиля', '- приём',
    '## Токены', '', '| Роль | Значение | Основание |', '| --- | --- | --- |', '| Фон | `#FFFFFF` | источник |', '',
    '| Роль | В источнике | Замена с кириллицей | Размер | Основание |', '| --- | --- | --- | --- | --- |', '| Дисплей | Closed Sans | Inter 600 | 48 | источник |', '',
    '## Композиция источника', 'x', '## Компоненты', 'x', '## Движение', 'x', '## Запреты', 'x',
    '## Продолжение: новые блоки', 'x', '## Медиа: ChatGPT и Claude', 'x', '## Пробелы источника', 'x'
  ].join('\n');
  return `---\n${head}\n${source}\n---\n\n${body}\n`;
}

function asStyle(text, slug = 'sample-style') {
  const parsed = lib.parseFrontmatter(text);
  return { scope: 'public', file: `system/design-library/styles/${slug}.md`, slug, text, meta: parsed && parsed.meta, body: parsed ? parsed.body : text };
}
const IDS = new Set(['sample-style', 'other-style']);
const codes = errors => errors.map(error => error.code);

test('the shipped design library passes its own format check', () => {
  const errors = lib.checkLibrary(ROOT);
  assert.deepEqual(errors, [], errors.map(e => `${e.code} ${e.file}: ${e.message}`).join('\n'));
});

test('a complete sourced style has no errors', () => {
  assert.deepEqual(lib.checkStyle(asStyle(sourcedStyle()), IDS, fonts), []);
});

test('front matter parser reads inline objects, lists and nested source', () => {
  const { meta } = lib.parseFrontmatter(sourcedStyle());
  assert.equal(meta.axes.theme, 'light');
  assert.deepEqual(meta.pages, ['landing', 'blog']);
  assert.equal(meta.source.url, 'https://example.test/style');
  assert.equal(lib.parseFrontmatter('# no front matter'), null);
});

test('missing fields, unknown family and enums are refused', () => {
  const errors = codes(lib.checkStyle(asStyle(sourcedStyle({ family: 'saas', hero: 'video', pages: '[landing, wiki]', needs: null })), IDS, fonts));
  assert.ok(errors.includes('STYLE_FAMILY_UNKNOWN'));
  assert.equal(errors.filter(code => code === 'STYLE_ENUM_INVALID').length, 2);
  assert.ok(errors.includes('STYLE_FIELD_MISSING'));
});

test('id must match the file name and neighbors must name a real style', () => {
  const errors = codes(lib.checkStyle(asStyle(sourcedStyle({ neighbors: '"something else"' }), 'renamed-style'), IDS, fonts));
  assert.ok(errors.includes('STYLE_ID_MISMATCH'));
  assert.ok(errors.includes('STYLE_NEIGHBOR_UNKNOWN'));
});

test('a sourced style needs every section, tagged tokens and Cyrillic fonts', () => {
  const broken = sourcedStyle()
    .replace('| Фон | `#FFFFFF` | источник |', '| Фон | `#FFFFFF` | 12px |')
    .replace('Inter 600', 'Closed Sans 600')
    .replace('## Запреты', '## Нельзя');
  const errors = codes(lib.checkStyle(asStyle(broken), IDS, fonts));
  assert.ok(errors.includes('STYLE_TOKEN_UNTAGGED'));
  assert.ok(errors.includes('STYLE_FONT_NO_CYRILLIC'));
  assert.ok(errors.includes('STYLE_SECTION_MISSING'));
});

test('a token table without the basis column is refused', () => {
  const broken = sourcedStyle().replace('| Роль | Значение | Основание |', '| Роль | Значение | Правило |');
  assert.ok(codes(lib.checkStyle(asStyle(broken), IDS, fonts)).includes('STYLE_TOKEN_UNTAGGED'));
});

test('an experimental style only needs its front matter', () => {
  const text = sourcedStyle({ status: 'experimental' }).replace(/## [\s\S]*$/, '');
  assert.deepEqual(lib.checkStyle(asStyle(text), IDS, fonts), []);
});

test('font matching takes whole family names, not fragments', () => {
  assert.ok(lib.fontAllowed('Inter Tight 600', fonts));
  assert.ok(lib.fontAllowed('PT Serif 400', fonts));
  assert.ok(!lib.fontAllowed('Interstate 400', fonts));
});

test('long lines pasted into four sourced styles are reported as boilerplate', () => {
  const line = 'Эта длинная строка без изменений повторяется в каждом файле стиля и описывает общий шаблон.';
  const styles = ['a-one', 'b-two', 'c-three', 'd-four'].map(slug => asStyle(sourcedStyle({ id: slug }).replace('## Суть\nтекст', `## Суть\n${line}`), slug));
  const found = lib.boilerplate(styles);
  assert.equal(found.length, 1);
  assert.equal(found[0].code, 'STYLE_BOILERPLATE');
  assert.equal(lib.boilerplate(styles.slice(0, 3)).length, 0);
});

test('the index groups styles by family, sourced first, and lists empty families', () => {
  const sourced = asStyle(sourcedStyle(), 'sample-style');
  const experimental = asStyle(sourcedStyle({ id: 'other-style', status: 'experimental', name: 'Другой' }), 'other-style');
  const index = lib.renderIndex([experimental, sourced], 'public');
  assert.match(index, /## Журнал, блог, издание/);
  assert.ok(index.indexOf('sample-style') < index.indexOf('other-style'));
  assert.match(index, /опытный/);
  assert.match(index, /Механизм одной строкой/);
  assert.match(index, /Семьи без стилей/);
});

test('the private folder gets its own index only when it has styles', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'design-library-'));
  fs.mkdirSync(path.join(root, 'system/design-library/styles'), { recursive: true });
  fs.writeFileSync(path.join(root, 'system/design-library/styles/sample-style.md'), sourcedStyle());
  assert.deepEqual([...lib.libraryIndexes(root).keys()], ['system/design-library/index.md']);
  fs.mkdirSync(path.join(root, 'system/design-library/private'));
  fs.writeFileSync(path.join(root, 'system/design-library/private/other-style.md'), sourcedStyle({ id: 'other-style', status: 'experimental' }));
  assert.deepEqual([...lib.libraryIndexes(root).keys()].sort(), ['system/design-library/index.md', 'system/design-library/private/index.md']);
});

test('the shipped index is generated from the style files', () => {
  const expected = lib.libraryIndexes(ROOT).get('system/design-library/index.md');
  assert.equal(fs.readFileSync(path.join(ROOT, 'system/design-library/index.md'), 'utf8'), expected, 'run npm run docs:sync');
});

test('the private style folder never ships in a release', () => {
  const allowlist = require('../contracts/distribution/allowlist.json');
  assert.ok(allowlist.exclude.some(item => item.path === 'system/design-library/private/'));
  const ignore = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  assert.match(ignore, /^system\/design-library\/private\/\*$/m);
});
