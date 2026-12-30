const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { designCheck, placeholdersIn, findChrome, DESIGN_SKILLS, REVIEW_WIDTHS } = require('../lib/design-check');

// Synthetic pages of a fictional bicycle workshop; no client values.
function project(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'design-check-'));
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  return root;
}
const codes = report => report.issues.filter(issue => issue.level === 'error').map(issue => issue.code);
const NOTES = '## Прочитанные скилы\n\nfrontend-design — план из токенов.\n\n## Проверка глазами дизайнера\n\nНа 375 кнопка уходила под сгиб — подняли форму.\n';
const PAGE = '<!doctype html><style>body{font-family:"Unbounded",sans-serif}</style><h1>Чиним велосипеды за один день</h1>';
const THREE = { 'design/directions/a.html': PAGE, 'design/directions/b.html': PAGE, 'design/directions/c/index.html': PAGE, 'design/directions/index.html': '<a href="a.html">a</a>' };

function shots(root, name, when) {
  for (const { width } of REVIEW_WIDTHS) {
    const shot = path.join(root, 'design', 'review', `${name}-${width}-01.png`);
    fs.mkdirSync(path.dirname(shot), { recursive: true });
    fs.writeFileSync(shot, 'png');
    fs.utimesSync(shot, when, when);
  }
}
const later = () => new Date(Date.now() + 5000);

test('a page with directions, fresh screens and notes passes', async () => {
  const root = project({ ...THREE, 'design/prototype/home.html': PAGE, 'content/home/06-design.md': NOTES });
  for (const name of ['directions--a', 'directions--b', 'directions--c', 'prototype--home']) shots(root, name, later());
  const report = await designCheck(root, 'home');
  assert.deepEqual(codes(report), []);
  assert.equal(report.ok, true);
  assert.deepEqual(report.files.map(file => file.file), ['design/directions/a.html', 'design/directions/b.html', 'design/directions/c/index.html', 'design/prototype/home.html']);
});

test('taste is not judged: caps labels, arrows and card grids are not findings', async () => {
  const templated = `<!doctype html><style>.e{text-transform:uppercase;letter-spacing:.1em}.c{border-radius:16px;box-shadow:0 4px 20px rgba(0,0,0,.1)}</style>
    <p class="e">Новое</p><p class="e">Цены</p><p class="e">Как</p><p class="e">Отзывы</p><h1>Ремонт, который <em>радует</em></h1><a href="#">Записаться →</a>
    <div><div class="c">01</div><div class="c">02</div><div class="c">03</div></div>`;
  const root = project({ 'design/prototype/home.html': templated, 'content/home/06-design.md': `${NOTES}\nНаправления: пропущены — владелец выбрал стиль сам\n` });
  shots(root, 'prototype--home', later());
  assert.deepEqual(codes(await designCheck(root, 'home')), []);
});

test('the first page needs three directions unless the owner skipped them', async () => {
  const one = project({ 'design/prototype/home.html': PAGE, 'content/home/06-design.md': NOTES });
  assert.ok(codes(await designCheck(one, 'home')).includes('DESIGN_DIRECTIONS_MISSING'));
  const skipped = project({ 'design/prototype/home.html': PAGE, 'content/home/06-design.md': `${NOTES}\nНаправления: пропущены — владелец прислал референс\n` });
  assert.ok(!codes(await designCheck(skipped, 'home')).includes('DESIGN_DIRECTIONS_MISSING'));
  const nextPage = project({ 'design/prototype/home.html': PAGE, 'design/prototype/prices.html': PAGE, 'content/prices/06-design.md': NOTES });
  assert.ok(!codes(await designCheck(nextPage, 'prices')).includes('DESIGN_DIRECTIONS_MISSING'));
});

test('screens older than the page, or missing at a width, are not a review', async () => {
  const root = project({ ...THREE, 'content/home/06-design.md': NOTES });
  for (const name of ['directions--a', 'directions--b', 'directions--c']) shots(root, name, new Date(Date.now() - 60000));
  assert.ok(codes(await designCheck(root, 'home')).includes('DESIGN_REVIEW_MISSING'));
  const partial = project({ ...THREE, 'content/home/06-design.md': NOTES });
  for (const name of ['directions--a', 'directions--b', 'directions--c']) shots(partial, name, later());
  fs.rmSync(path.join(partial, 'design/review/directions--b-320-01.png'));
  const issue = (await designCheck(partial, 'home')).issues.find(item => item.code === 'DESIGN_REVIEW_MISSING');
  assert.deepEqual(issue.shots, ['design/review/directions--b-320-01.png']);
});

test('notes must name the skills read and the review; placeholders stop the page', async () => {
  const root = project({ ...THREE, 'content/home/06-design.md': '## Проверка глазами дизайнера\n\nСняли.\n' });
  assert.ok(codes(await designCheck(root, 'home')).includes('DESIGN_SKILLS_NOT_READ'));
  const noReview = project({ ...THREE, 'content/home/06-design.md': '## Прочитанные скилы\n\nfrontend-design\n\n## Проверка глазами дизайнера\n\n' });
  assert.ok(codes(await designCheck(noReview, 'home')).includes('DESIGN_REVIEW_NOTES_MISSING'));
  assert.ok(codes(await designCheck(project(THREE), 'home')).includes('DESIGN_NOTES_MISSING'));
  assert.deepEqual(placeholdersIn('<p>Lorem ipsum</p><img src="https://picsum.photos/400">'), ['lorem ipsum', 'picsum.photos/400']);
  assert.deepEqual(placeholdersIn(PAGE), []);
  assert.ok(codes(await designCheck(project({}), 'home')).includes('DESIGN_FILES_MISSING'));
  await assert.rejects(designCheck(root, '../x'), /DESIGN_PAGE_INVALID/);
});

test('the design skills must be in place', async () => {
  const root = project({ ...THREE, 'content/home/06-design.md': NOTES });
  const emptyBridge = fs.mkdtempSync(path.join(os.tmpdir(), 'design-check-bridge-'));
  assert.ok(codes(await designCheck(root, 'home', { toolkitRoot: emptyBridge })).includes('DESIGN_SKILLS_MISSING'));
});

test('the shipped design skills are complete, licensed and placed for both clients', () => {
  const root = path.resolve(__dirname, '../..');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'system/vendor-skills/manifest.json'), 'utf8'));
  const shipped = manifest.sources.flatMap(source => source.skills);
  assert.deepEqual([...shipped].sort(), [...DESIGN_SKILLS].sort());
  for (const source of manifest.sources) {
    assert.match(source.commit, /^[0-9a-f]{40}$/);
    for (const name of source.skills) {
      const dir = path.join(root, 'system/vendor-skills', name);
      assert.ok(fs.existsSync(path.join(dir, path.basename(source.licenseFile))), `${name} licence`);
      assert.match(fs.readFileSync(path.join(dir, 'SOURCE.md'), 'utf8'), new RegExp(source.commit));
      for (const client of ['.claude/skills', '.agents/skills']) {
        assert.equal(fs.readFileSync(path.join(root, client, name, 'SKILL.md'), 'utf8'), fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8'), `${client}/${name}`);
      }
    }
  }
});

// Runs only where a Chrome is installed; elsewhere the shots are covered by
// the DESIGN_SHOOT_UNAVAILABLE path.
test('--shoot captures exact-width screens and finds sideways scrolling', { skip: !findChrome() && 'no local Chrome' }, async () => {
  const wide = '<!doctype html><meta name="viewport" content="width=device-width"><style>body{margin:0}.w{width:600px;height:50px;background:#c33}</style><h1>Мастерская</h1><div class="w"></div>' + '<p>Строка</p>'.repeat(80);
  const root = project({ 'design/prototype/home.html': wide, 'content/home/06-design.md': `${NOTES}\nНаправления: пропущены — тест\n` });
  const report = await designCheck(root, 'home', { shoot: true });
  const scroll = report.issues.filter(issue => issue.code === 'DESIGN_HORIZONTAL_SCROLL').map(issue => issue.width).sort((a, b) => a - b);
  assert.deepEqual(scroll, [320, 375]);
  assert.ok(!codes(report).includes('DESIGN_REVIEW_MISSING'));
  const first = fs.readFileSync(path.join(root, 'design/review/prototype--home-375-01.png'));
  assert.equal(first.readUInt32BE(16), 375, 'the phone screen is exactly 375 px wide');
  assert.ok(report.files[0].shots.find(shot => shot.width === 320).screens > 1, 'a long page is sliced into screens');
});
