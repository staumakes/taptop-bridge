'use strict';
// Design library: style files in system/design-library/styles/ (public) and
// system/design-library/private/ (local, gitignored). Each file starts with a
// small YAML-like front matter; the catalog index.md is generated from it.
const fs = require('node:fs');
const path = require('node:path');

const LIBRARY = 'system/design-library';
const DIRS = { public: `${LIBRARY}/styles`, private: `${LIBRARY}/private` };

const FAMILIES = [
  ['local-service', 'Локальный бизнес и услуги'],
  ['shop-retail', 'Магазин, доставка, товар'],
  ['travel-hospitality', 'Путешествия и гостеприимство'],
  ['corporate', 'Корпорация, агентство, институция'],
  ['ai-product', 'AI-продукт и автоматизация'],
  ['light-saas', 'Светлый продукт и сервис'],
  ['dark-tech', 'Тёмный техно-продукт'],
  ['fintech-trust', 'Деньги и доверие'],
  ['premium-object', 'Премиальный предмет'],
  ['playful-tactile', 'Игровое и тактильное'],
  ['editorial', 'Журнал, блог, издание'],
  ['documentary', 'Документальная история'],
  ['type-poster', 'Типографическая афиша и событие'],
  ['quiet-luxury', 'Тихая роскошь и материал'],
  ['portfolio-gallery', 'Портфолио и выставка'],
  ['nature-craft', 'Природа, места и ремесло'],
  ['retro-subculture', 'Ретро и субкультуры']
];
const FAMILY_IDS = FAMILIES.map(([id]) => id);
const STATUSES = ['sourced', 'experimental'];
const HEROES = ['type', 'photo', 'object', 'interface', 'scene', 'illustration', 'data', 'device'];
const PAGES = ['landing', 'multipage', 'blog', 'article', 'portfolio', 'shop', 'event'];
const AXES = ['theme', 'type', 'density', 'shape', 'energy'];
const REQUIRED = ['id', 'name', 'family', 'status', 'axes', 'hero', 'carrier', 'pages', 'needs', 'neighbors'];
const SOURCED_SECTIONS = [
  'Суть', 'Подписи стиля', 'Токены', 'Композиция источника', 'Компоненты', 'Движение', 'Запреты',
  'Продолжение: новые блоки', 'Медиа: ChatGPT и Claude', 'Пробелы источника'
];
const BASIS = /(источник|вывод|предложение)/;

function scalar(raw) {
  const value = raw.trim();
  if (/^".*"$/.test(value) || /^'.*'$/.test(value)) return value.slice(1, -1);
  if (/^\[.*\]$/.test(value)) return value.slice(1, -1).split(',').map(item => item.trim()).filter(Boolean);
  if (/^\{.*\}$/.test(value)) {
    const out = {};
    for (const pair of value.slice(1, -1).split(',')) {
      const at = pair.indexOf(':');
      if (at > 0) out[pair.slice(0, at).trim()] = pair.slice(at + 1).trim();
    }
    return out;
  }
  return value;
}

// Parses the limited front matter the style files use: `key: value`, one level
// of indented `key:` blocks, inline {…} objects and […] lists.
function parseFrontmatter(text) {
  const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  if (!match) return null;
  const meta = {};
  let block = null;
  for (const line of match[1].split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const nested = /^\s{2,}([\w-]+):\s*(.*)$/.exec(line);
    if (nested && block) { meta[block][nested[1]] = scalar(nested[2]); continue; }
    const top = /^([\w-]+):\s*(.*)$/.exec(line);
    if (!top) return null;
    if (top[2] === '') { block = top[1]; meta[block] = {}; } else { block = null; meta[top[1]] = scalar(top[2]); }
  }
  return { meta, body: match[2] };
}

function loadStyles(root, scope) {
  const dir = path.join(root, DIRS[scope]);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(name => name.endsWith('.md') && !/^(index|README)\.md$/.test(name) && !name.startsWith('_')).sort()
    .map(name => {
      const text = fs.readFileSync(path.join(dir, name), 'utf8');
      const parsed = parseFrontmatter(text);
      return { scope, file: `${DIRS[scope]}/${name}`, slug: name.replace(/\.md$/, ''), text, meta: parsed && parsed.meta, body: parsed ? parsed.body : text };
    });
}

function sections(body) {
  const out = new Map();
  let current = null;
  for (const line of body.split('\n')) {
    const heading = /^## (.+)$/.exec(line);
    if (heading) { current = heading[1].trim(); out.set(current, []); continue; }
    if (current) out.get(current).push(line);
  }
  return out;
}

function tables(lines) {
  const result = [];
  let table = null;
  for (const line of lines) {
    if (line.trim().startsWith('|')) {
      const cells = line.trim().replace(/^\||\|$/g, '').split('|').map(cell => cell.trim());
      if (!table) { table = { header: cells, rows: [] }; result.push(table); } else if (!cells.every(cell => /^:?-{3,}:?$/.test(cell))) table.rows.push(cells);
    } else table = null;
  }
  return result;
}

function fontsList(root) {
  return JSON.parse(fs.readFileSync(path.join(root, LIBRARY, 'fonts.json'), 'utf8'));
}

function fontAllowed(cell, fonts) {
  const names = [...fonts.cyrillic, ...fonts.icons].sort((a, b) => b.length - a.length);
  return names.some(name => new RegExp(`(^|[^\\w])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\w]|$)`).test(cell));
}

function checkStyle(style, ids, fonts) {
  const errors = [];
  const fail = (code, message) => errors.push({ code, file: style.file, message });
  if (!style.meta) { fail('STYLE_FRONTMATTER_INVALID', 'front matter is missing or unreadable'); return errors; }
  const meta = style.meta;
  for (const key of REQUIRED) if (meta[key] === undefined || meta[key] === '') fail('STYLE_FIELD_MISSING', `missing ${key}`);
  if (meta.id && meta.id !== style.slug) fail('STYLE_ID_MISMATCH', `id ${meta.id} differs from file name ${style.slug}`);
  if (meta.family && !FAMILY_IDS.includes(meta.family)) fail('STYLE_FAMILY_UNKNOWN', `family ${meta.family}`);
  if (meta.status && !STATUSES.includes(meta.status)) fail('STYLE_ENUM_INVALID', `status ${meta.status}`);
  if (meta.hero && !HEROES.includes(meta.hero)) fail('STYLE_ENUM_INVALID', `hero ${meta.hero}`);
  if (meta.pages && (!Array.isArray(meta.pages) || meta.pages.some(page => !PAGES.includes(page)))) fail('STYLE_ENUM_INVALID', `pages ${meta.pages}`);
  if (meta.axes && (typeof meta.axes !== 'object' || AXES.some(axis => !meta.axes[axis]))) fail('STYLE_FIELD_MISSING', `axes need ${AXES.join(', ')}`);
  if (meta.neighbors && ![...String(meta.neighbors).matchAll(/[a-z0-9]+(?:-[a-z0-9]+)+/g)].some(m => ids.has(m[0]) && m[0] !== style.slug)) {
    fail('STYLE_NEIGHBOR_UNKNOWN', 'neighbors must name at least one other library style by id');
  }
  if (meta.status !== 'sourced') return errors;
  if (!meta.source || !meta.source.url || !meta.source.kind || !meta.source.read) fail('STYLE_FIELD_MISSING', 'a sourced style needs source.kind, source.url and source.read');
  const parts = sections(style.body);
  for (const name of SOURCED_SECTIONS) if (!parts.has(name)) fail('STYLE_SECTION_MISSING', `section «${name}»`);
  for (const table of tables(parts.get('Токены') || [])) {
    const basis = table.header.findIndex(cell => cell === 'Основание');
    if (basis < 0) { fail('STYLE_TOKEN_UNTAGGED', `table «${table.header.join(' | ')}» has no «Основание» column`); continue; }
    for (const row of table.rows) if (!BASIS.test(row[basis] || '')) fail('STYLE_TOKEN_UNTAGGED', `row «${row[0]}» has no basis (источник / вывод / предложение)`);
    const replacement = table.header.findIndex(cell => /^Замена/.test(cell));
    if (replacement >= 0) for (const row of table.rows) if (!fontAllowed(row[replacement] || '', fonts)) fail('STYLE_FONT_NO_CYRILLIC', `«${row[replacement]}» is not in fonts.json`);
  }
  return errors;
}

// Long lines repeated word for word across many sourced styles mean a template
// was pasted instead of a style being described.
function boilerplate(styles, limit = 4) {
  const seen = new Map();
  for (const style of styles.filter(item => item.meta && item.meta.status === 'sourced')) {
    for (const line of new Set(style.body.split('\n').map(item => item.trim()).filter(item => item.length > 70))) {
      if (!seen.has(line)) seen.set(line, []);
      seen.get(line).push(style.file);
    }
  }
  return [...seen].filter(([, files]) => files.length >= limit)
    .map(([line, files]) => ({ code: 'STYLE_BOILERPLATE', file: files[0], message: `repeated in ${files.length} styles: «${line.slice(0, 80)}…»` }));
}

function checkLibrary(root) {
  const fonts = fontsList(root);
  const all = [...loadStyles(root, 'public'), ...loadStyles(root, 'private')];
  const ids = new Set(all.map(style => style.slug));
  const errors = all.flatMap(style => checkStyle(style, ids, fonts));
  return [...errors, ...boilerplate(all)];
}

function oneLine(text) {
  return String(text || '').replace(/\s+/g, ' ').replace(/\|/g, '/').trim();
}

function tagline(style) {
  const quote = /^> (.+)$/m.exec(style.body);
  return oneLine(quote ? quote[1] : '');
}

function renderIndex(styles, scope) {
  const intro = scope === 'private'
    ? ['# Личный каталог стилей', '', '<!-- Generated by `npm run docs:sync` from the front matter of private/*.md. Do not edit by hand. -->', '', 'Стили из источников, которые нельзя публиковать в Bridge (например, промпты Refero). Папка в `.gitignore`; читай её вместе с [общим каталогом](../index.md).', '']
    : ['# Каталог стилей', '', '<!-- Generated by `npm run docs:sync` from the front matter of styles/*.md. Do not edit by hand. -->', '',
      'Первый проход: читай только этот каталог (и `private/index.md`, если он есть). Выбери **три** стиля из **трёх разных семей**, попарно различных минимум по трём осям, и проверь колонку «Нужно» против материалов клиента. Затем открой три полных файла и [`styles/_common.md`](styles/_common.md). Порядок — в скиле `taptop-site-design`.', '',
      'Оси: тема · шрифт · плотность · форма · энергия. «Опытный» — стиль, описанный по реальному сайту с точными значениями; «эксперимент» — придуман Bridge без источника, бери его, только если в нужной семье нет опытного.', ''];
  const lines = [...intro];
  for (const [family, title] of FAMILIES) {
    const members = styles.filter(style => style.meta && style.meta.family === family)
      .sort((a, b) => (a.meta.status === b.meta.status ? a.slug.localeCompare(b.slug) : a.meta.status === 'sourced' ? -1 : 1));
    if (!members.length) continue;
    lines.push(`## ${title}`, '', '| Стиль | Механизм | Оси | Hero · носитель | Нужно | Страницы | Сосед и отличие |', '| --- | --- | --- | --- | --- | --- | --- |');
    for (const style of members) {
      const meta = style.meta;
      const status = meta.status === 'sourced' ? 'опытный' : 'эксперимент';
      const axes = AXES.map(axis => meta.axes && meta.axes[axis]).join(' · ');
      const href = scope === 'private' ? `${style.slug}.md` : `styles/${style.slug}.md`;
      lines.push(`| [${oneLine(meta.name)}](${href}) \`${style.slug}\` · ${status} | ${tagline(style)} | ${axes} | ${meta.hero} · ${oneLine(meta.carrier)} | ${oneLine(meta.needs)} | ${(meta.pages || []).join(', ')} | ${oneLine(meta.neighbors)} |`);
    }
    lines.push('');
  }
  const empty = FAMILIES.filter(([family]) => !styles.some(style => style.meta && style.meta.family === family)).map(([, title]) => title);
  if (empty.length && scope !== 'private') lines.push(`Семьи без стилей (пополнить импортом): ${empty.join(', ')}.`, '');
  return lines.join('\n');
}

function libraryIndexes(root) {
  const files = new Map();
  files.set(`${LIBRARY}/index.md`, renderIndex(loadStyles(root, 'public'), 'public'));
  const privateStyles = loadStyles(root, 'private');
  if (privateStyles.length) files.set(`${DIRS.private}/index.md`, renderIndex(privateStyles, 'private'));
  return files;
}

module.exports = {
  FAMILIES, FAMILY_IDS, HEROES, PAGES, AXES, SOURCED_SECTIONS, DIRS,
  parseFrontmatter, loadStyles, checkStyle, checkLibrary, boilerplate, renderIndex, libraryIndexes, fontAllowed
};
