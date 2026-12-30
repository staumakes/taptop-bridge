const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { contentCheck, siteCheck, numbersIn, repeatedPhrases, pageCopy, clarityIssues } = require('../lib/content-check');

// Synthetic page of a fictional furniture studio; no client values.
function page(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'content-check-'));
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(root, 'content', 'home', name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  return root;
}
const head = fields => `---\n${Object.entries(fields).map(([key, value]) => `${key}: ${value}`).join('\n')}\n---\n`;
const approved = { approved: '2026-11-27', approved_by: 'user', approval_quote: '"берём первый вариант"' };
const codes = report => report.issues.map(issue => issue.code);
const GRAY = '<!doctype html><style>body{color:#151515;background:#fafafa}</style><h1>Прототип</h1>';

test('a missing page starts with the brief', () => {
  const report = contentCheck(page({}), 'home');
  assert.equal(report.ok, false);
  assert.deepEqual(codes(report), ['CONTENT_PAGE_MISSING']);
  assert.deepEqual(report.current, { stage: '00', action: 'write', message: 'Start the brief (00-brief.md).' });
});

test('a proposed route waits for the user and an approval needs the user\'s words', () => {
  const root = page({
    '00-brief.md': head({ stage: '00', status: 'ready', revision: 1, questions_asked: 12 }) + 'Цена от 18 000 ₽, 7–10 дней.',
    '01-facts.md': head({ stage: '01', status: 'ready', revision: 1, depends_on: '00:1' }),
    '02-research.md': head({ stage: '02', status: 'ready', revision: 1, depends_on: '00:1, 01:1' }),
    '03-messages.md': head({ stage: '03', status: 'proposed', revision: 1, depends_on: '00:1, 01:1, 02:1' }),
    'wireframes/route-a.html': GRAY
  });
  const report = contentCheck(root, 'home');
  assert.equal(report.ok, true, JSON.stringify(report.issues));
  assert.equal(report.current.action, 'await-user');
  assert.equal(report.current.stage, '03');

  fs.writeFileSync(path.join(root, 'content/home/03-messages.md'), head({ stage: '03', status: 'approved', revision: 1, depends_on: '00:1, 01:1, 02:1', approved: '2026-11-27', approved_by: 'user' }));
  assert.ok(codes(contentCheck(root, 'home')).includes('CONTENT_APPROVAL_UNQUOTED'));
});

test('03 and 05 cannot be ready, and 04/05 wait for the chosen route', () => {
  const root = page({
    '00-brief.md': head({ stage: '00', status: 'ready', revision: 1 }),
    '01-facts.md': head({ stage: '01', status: 'ready', revision: 1, depends_on: '00:1' }),
    '02-research.md': head({ stage: '02', status: 'ready', revision: 1, depends_on: '00:1, 01:1' }),
    '03-messages.md': head({ stage: '03', status: 'ready', revision: 1, depends_on: '00:1, 01:1, 02:1' }),
    '04-structure.md': head({ stage: '04', status: 'ready', revision: 1, depends_on: '03:1' })
  });
  const found = codes(contentCheck(root, 'home'));
  assert.ok(found.includes('CONTENT_STATUS_INVALID'));
  assert.ok(found.includes('CONTENT_ROUTE_NOT_CHOSEN'));
});

test('a changed input makes dependent stages stale and the resume point moves back', () => {
  const root = page({
    '00-brief.md': head({ stage: '00', status: 'ready', revision: 1 }),
    '01-facts.md': head({ stage: '01', status: 'ready', revision: 2, depends_on: '00:1' }),
    '02-research.md': head({ stage: '02', status: 'ready', revision: 1, depends_on: '00:1, 01:1' }),
    '03-messages.md': head({ stage: '03', status: 'approved', revision: 1, depends_on: '00:1, 01:1, 02:1', ...approved }),
    'wireframes/route-a.html': GRAY
  });
  const report = contentCheck(root, 'home');
  assert.ok(codes(report).includes('CONTENT_STAGE_STALE'));
  assert.deepEqual([report.current.stage, report.current.action], ['02', 'rework']);
});

test('invalid front matter, extra files, skipped stages and the question limit are reported', () => {
  const root = page({
    '00-brief.md': head({ stage: '00', status: 'ready', revision: 1, questions_asked: 45 }),
    '02-research.md': head({ stage: '2', status: 'done', revision: 'one' }),
    'copy-v2.md': 'old draft'
  });
  const found = codes(contentCheck(root, 'home'));
  for (const code of ['CONTENT_QUESTIONS_OVER_LIMIT', 'CONTENT_FRONTMATTER_INVALID', 'CONTENT_EXTRA_FILE', 'CONTENT_STAGE_SKIPPED']) assert.ok(found.includes(code), code);
});

test('a skipped stage listed in the brief is not reported and dependencies are named', () => {
  const root = page({
    '00-brief.md': head({ stage: '00', status: 'ready', revision: 1, skipped: '01, 02' }),
    '03-messages.md': head({ stage: '03', status: 'draft', revision: 1 })
  });
  const report = contentCheck(root, 'home');
  assert.ok(!codes(report).includes('CONTENT_STAGE_SKIPPED'));
  assert.ok(codes(report).includes('CONTENT_DEPENDENCY_MISSING'));
  assert.equal(report.current.stage, '03');
});

test('copy numbers must come from the earlier stages, and approved copy hands off to design', () => {
  const files = {
    '00-brief.md': head({ stage: '00', status: 'ready', revision: 1 }) + 'Перетяжка от 18 000 ₽ за 7–10 дней.',
    '01-facts.md': head({ stage: '01', status: 'ready', revision: 1, depends_on: '00:1' }),
    '02-research.md': head({ stage: '02', status: 'ready', revision: 1, depends_on: '00:1, 01:1' }),
    '03-messages.md': head({ stage: '03', status: 'approved', revision: 1, depends_on: '00:1, 01:1, 02:1', ...approved }),
    '04-structure.md': head({ stage: '04', status: 'ready', revision: 1, depends_on: '03:1' }) + '| 1 | Первый экран |',
    '05-texts.md': head({ stage: '05', status: 'approved', revision: 1, depends_on: '04:1', ...approved }) + '## A1\nОт 18 000 ₽, 7–10 дней. Уже 500 довольных клиентов.',
    'wireframes/route-a.html': GRAY,
    'wireframes/page.html': GRAY
  };
  const report = contentCheck(page(files), 'home');
  const issue = report.issues.find(item => item.code === 'CONTENT_NEW_NUMBER');
  assert.ok(issue, JSON.stringify(report.issues));
  assert.match(issue.message, /500/);
  assert.doesNotMatch(issue.message, /18000/);
  assert.deepEqual([report.current.stage, report.current.action], ['design', 'handoff']);
});

test('wireframes stay gray and self-contained', () => {
  const root = page({
    '00-brief.md': head({ stage: '00', status: 'ready', revision: 1 }),
    'wireframes/route-a.html': '<link rel="stylesheet" href="https://fonts.example/x.css"><style>a{color:#e63946}</style>'
  });
  const found = codes(contentCheck(root, 'home'));
  assert.ok(found.includes('CONTENT_WIREFRAME_EXTERNAL'));
  assert.ok(found.includes('CONTENT_WIREFRAME_COLOR'));
});

test('the skill wireframe template passes the wireframe checks', () => {
  const template = fs.readFileSync(path.join(__dirname, '../skills/taptop-site-content/assets/wireframe.html'), 'utf8');
  const root = page({ '00-brief.md': head({ stage: '00', status: 'ready', revision: 1 }), 'wireframes/route-a.html': template });
  assert.deepEqual(codes(contentCheck(root, 'home')), []);
});

test('numbers are read as a reader sees them', () => {
  assert.deepEqual([...numbersIn('1 490 ₽ и 1 490 ₽, 30–90 секунд, блок A1, H1')].sort(), ['1490', '30', '90']);
  assert.deepEqual([...numbersIn('# 05. Тексты\n1. Шаг\n- 2. пункт\n| 7 дней |')].sort(), ['7']);
  assert.throws(() => contentCheck(page({}), '../other'), /--page/);
});

test('phrases repeated across the page copy are reported, button lines and service sections are not', () => {
  const body = [
    '## Первый экран', '# Тренер стоит в воде рядом с малышом', '**[Записаться на пробное занятие]** → форма', '*Перезвоним в течение дня.*',
    '## Как проходит', 'Тренер стоит в воде и не торопит.', '**[Записаться на пробное занятие]** → форма', '*Перезвоним в течение дня.*',
    '## Финал', 'Тренер стоит в воде всё занятие.', '**[Записаться на пробное занятие]** → форма', '*Перезвоним в течение дня.*',
    '## Вопросы к вам', '- Тренер стоит в воде? Тренер стоит в воде? Тренер стоит в воде?'
  ].join('\n');
  const copy = pageCopy(body);
  assert.doesNotMatch(copy, /Записаться|Перезвоним|Вопросы к вам/);
  const repeats = repeatedPhrases(copy).map(([phrase, count]) => `${phrase}×${count}`);
  assert.ok(repeats.includes('тренер стоит в×3'), repeats.join(', '));
  assert.ok(!repeats.some(item => item.startsWith('записаться')));
  const root = page({
    '00-brief.md': head({ stage: '00', status: 'ready', revision: 1 }),
    '05-texts.md': head({ stage: '05', status: 'draft', revision: 1, depends_on: '04:1' }) + body
  });
  assert.ok(codes(contentCheck(root, 'home')).includes('CONTENT_REPEATED_PHRASE'));
});

test('unclear copy is pointed out line by line: question hero, long lines, jargon, no stranger test', () => {
  const long = 'Мы приедем к вам домой в удобное время, посмотрим мебель, покажем образцы ткани, обсудим цвет и фактуру, посчитаем стоимость на месте и сразу скажем срок готовности заказа.';
  const body = [
    '# 05. Тексты — главная',
    '## Первый экран', '# Любимый диван потерял вид?', 'Комплексный подход и уникальные ткани.', '**[Записаться на замер]** → форма',
    '## Как проходит', '# Мастер приезжает с образцами ткани, всё показывает на месте и сразу считает стоимость вашей мебели', long
  ].join('\n');
  const clarity = clarityIssues(pageCopy(body));
  assert.equal(clarity.firstHeadline, 'Любимый диван потерял вид?');
  assert.equal(clarity.longHeadlines.length, 1);
  assert.equal(clarity.longSentences.length, 1);
  assert.deepEqual(clarity.jargon.sort(), ['комплексн', 'уникальн']);
  const root = page({
    '00-brief.md': head({ stage: '00', status: 'ready', revision: 1 }),
    '05-texts.md': head({ stage: '05', status: 'draft', revision: 1, depends_on: '04:1' }) + body
  });
  const found = codes(contentCheck(root, 'home'));
  for (const code of ['CONTENT_FIRST_SCREEN_UNCLEAR', 'CONTENT_LONG_HEADLINE', 'CONTENT_LONG_SENTENCE', 'CONTENT_JARGON']) assert.ok(found.includes(code), code);
  assert.equal(found.filter(code => code === 'CONTENT_FIRST_SCREEN_UNCLEAR').length, 2);

  const clear = [
    '## Первый экран', '# Перетянем ваш диван за 7–10 дней', 'Приедем с образцами ткани и посчитаем на месте.',
    '*Тест незнакомца: Это сайт студии перетяжки мебели, здесь можно записаться на замер.*', '**[Записаться на замер]** → форма'
  ].join('\n');
  const fine = page({
    '00-brief.md': head({ stage: '00', status: 'ready', revision: 1 }),
    '05-texts.md': head({ stage: '05', status: 'draft', revision: 1, depends_on: '04:1' }) + clear
  });
  const none = codes(contentCheck(fine, 'home'));
  for (const code of ['CONTENT_FIRST_SCREEN_UNCLEAR', 'CONTENT_LONG_HEADLINE', 'CONTENT_LONG_SENTENCE', 'CONTENT_JARGON']) assert.ok(!none.includes(code), code);
});

function site(map, pages) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'site-check-'));
  if (map !== null) { fs.mkdirSync(path.join(root, 'planning')); fs.writeFileSync(path.join(root, 'planning/site.md'), map); }
  for (const [name, text] of Object.entries(pages)) {
    const file = path.join(root, 'content', name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  return root;
}
const MAP_ROWS = '\n## Страницы\n| Страница | Адрес | Когда |\n| --- | --- | --- |\n| `home` | / | сейчас |\n| `trainers` | /trainers | сейчас |\n| `articles` | /articles | потом |\n';
const approvedPage = {
  'home/00-brief.md': head({ stage: '00', status: 'ready', revision: 1 }),
  'home/01-facts.md': head({ stage: '01', status: 'ready', revision: 1, depends_on: '00:1' }),
  'home/02-research.md': head({ stage: '02', status: 'ready', revision: 1, depends_on: '00:1, 01:1' }),
  'home/03-messages.md': head({ stage: '03', status: 'approved', revision: 1, depends_on: '00:1, 01:1, 02:1', ...approved }),
  'home/04-structure.md': head({ stage: '04', status: 'ready', revision: 1, depends_on: '03:1' }),
  'home/05-texts.md': head({ stage: '05', status: 'approved', revision: 1, depends_on: '04:1', ...approved }),
  'home/wireframes/route-a.html': GRAY,
  'home/wireframes/page.html': GRAY
};

test('a proposed multi-page site map waits for the user and blocks page routes', () => {
  const report = siteCheck(site(head({ stage: 'site', status: 'proposed', revision: 1 }) + MAP_ROWS, {
    'home/00-brief.md': head({ stage: '00', status: 'ready', revision: 1 }),
    'home/03-messages.md': head({ stage: '03', status: 'proposed', revision: 1 }),
    'home/wireframes/route-a.html': GRAY
  }));
  assert.deepEqual([report.next.stage, report.next.action], ['site', 'await-user']);
  assert.ok(report.issues.some(issue => issue.code === 'CONTENT_SITE_MAP_NOT_APPROVED'));
  assert.deepEqual(report.siteMap.pages, [{ page: 'home', when: 'now' }, { page: 'trainers', when: 'now' }, { page: 'articles', when: 'later' }]);
});

test('an approved map continues with the next current page, then offers a later one', () => {
  const map = head({ stage: 'site', status: 'approved', revision: 1, ...approved }) + MAP_ROWS;
  const report = siteCheck(site(map, approvedPage));
  assert.equal(report.ok, true, JSON.stringify(report.issues));
  assert.deepEqual([report.next.page, report.next.action], ['trainers', 'write']);
  const done = { ...approvedPage };
  for (const [name, text] of Object.entries(approvedPage)) done[name.replace('home/', 'trainers/')] = text;
  assert.deepEqual([siteCheck(site(map, done)).next.page, siteCheck(site(map, done)).next.action], ['articles', 'offer']);
});

test('a landing page needs no approved map, and stray pages and unquoted maps are reported', () => {
  const landing = siteCheck(site(head({ stage: 'site', status: 'ready', revision: 1 }) + '\n| `home` | / | сейчас |\n', { 'home/00-brief.md': head({ stage: '00', status: 'ready', revision: 1 }) }));
  assert.equal(landing.ok, true, JSON.stringify(landing.issues));
  assert.equal(landing.next.page, 'home');
  const stray = siteCheck(site(head({ stage: 'site', status: 'approved', revision: 1, approved: '2026-11-30', approved_by: 'user' }) + MAP_ROWS, { 'promo/00-brief.md': head({ stage: '00', status: 'ready', revision: 1 }) }));
  const found = stray.issues.map(issue => issue.code);
  assert.ok(found.includes('CONTENT_PAGE_NOT_IN_SITE_MAP'));
  assert.ok(found.includes('CONTENT_APPROVAL_UNQUOTED'));
  assert.ok(siteCheck(site('# Карта без шапки', {})).issues.some(issue => issue.code === 'CONTENT_SITE_MAP_UNVERSIONED'));
});

test('the design notes 06-design.md belong in the page folder', () => {
  const report = contentCheck(page({ '06-design.md': '# Дизайн\n' }), 'home');
  assert.ok(!codes(report).includes('CONTENT_EXTRA_FILE'));
});
