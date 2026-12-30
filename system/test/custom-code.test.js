const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { buildCustomEmbedCode } = require('../lib/custom-embed-code');
const { buildArtifact } = require('../lib/build-artifact');
const { normalizeHtmlSource } = require('../lib/html-normalizer');
const { validateIntake } = require('../lib/intake');
const { initProject } = require('../lib/project');
const { addArtifact } = require('../lib/project-artifacts');

const page = body => `<!doctype html><html><head><title>t</title></head><body>${body}</body></html>`;
const body = '<div class="goods"><div class="goods__tab">Oak</div><div class="goods__card goods__card--oak">A</div><div class="goods__card">B</div></div>';
const css = '.goods__card { color: #111111; } .goods__card.is-hidden { display: none; }';
const code = "const cards = root.querySelectorAll('.goods__card');\nroot.querySelector('.goods__tab').addEventListener('click', () => cards.forEach(card => card.classList.toggle('is-hidden', !card.matches('.goods__card--oak'))));";
const entry = { selector: '.goods', what: 'filter by wood', script: 'input/home/custom/filter.js', code };
const normalize = (customCode, options = {}) => normalizeHtmlSource({ htmlText: page(options.body || body), cssText: options.css || css, customCode, interactions: options.interactions });
const errorsOf = result => result.report.items.filter(item => item.level === 'error');

test('a page script becomes a behavior on editable layers and covers the declared interaction', async () => {
  const result = await normalize([entry], { interactions: [{ selector: '.goods', what: 'filter', behavior: 'custom' }] });
  assert.deepEqual(errorsOf(result), []);
  const [behavior] = result.behaviors.behaviors;
  assert.equal(behavior.adapter, 'taptop/embed-custom-v1');
  assert.deepEqual(behavior.config, { id: 'goods-filter', rootClass: 'goods', code, libraries: [] });
  assert.match(result.embedCss, /\.goods__card\.is-hidden/);
  const uncovered = await normalize([], { interactions: [{ selector: '.goods', what: 'filter', behavior: 'custom' }] });
  assert.equal(errorsOf(uncovered)[0].code, 'INTERACTION_NOT_COVERED');
});

test('a script that would not work in Taptop stops the build', async () => {
  const codeOf = async (change, options) => errorsOf(await normalize([{ ...entry, ...change }], options)).map(item => item.code);
  assert.deepEqual(await codeOf({ code: 'const = 1;' }), ['CUSTOM_CODE_INVALID']);
  assert.deepEqual(await codeOf({ code: '<script>alert(1)</script>' }), ['CUSTOM_CODE_INVALID']);
  assert.deepEqual(await codeOf({ code: `root.title = '${'x'.repeat(46000)}';` }), ['CUSTOM_CODE_INVALID']);
  assert.deepEqual(await codeOf({ libraries: ['https://cdn.jsdelivr.net/npm/gsap/dist/gsap.min.js'] }), ['CUSTOM_CODE_INVALID']);
  assert.deepEqual(await codeOf({ selector: '.shop' }), ['CUSTOM_CODE_UNMATCHED']);
  assert.deepEqual(await codeOf({ code: "root.querySelector('.goods__row');" }), ['CUSTOM_CODE_UNMATCHED']);
  // Elements the script creates and state classes are its own business.
  assert.deepEqual(await codeOf({ code: "const el = document.createElement('input'); el.className = 'goods__range'; root.append(el); root.querySelector('.goods__range'); root.querySelector('.is-on');" }), []);
});

test('styles of classes only the script gives out stay in the embed on every width', async () => {
  const result = await normalize([{ ...entry, code: "const el = document.createElement('input'); el.className = 'goods__range'; root.append(el); root.querySelector('.goods__card').classList.add('goods__card--picked');" }], { css: `${css} .goods__range { width: 260px; } .goods__card--picked { color: #ff0000; } .unused { color: #00ff00; } @media (max-width: 767px) { .goods__range { width: 100%; } }` });
  assert.match(result.embedCss, /\.goods__range \{ width: 260px; \}/);
  assert.match(result.embedCss, /\.goods__card--picked \{ color: #ff0000; \}/);
  assert.match(result.embedCss, /@media \(max-width: 767px\) \{\s*\.goods__range \{ width: 100%; \}/);
  assert.doesNotMatch(result.embedCss + result.css, /unused/);
});

test('a class the normalizer renamed is named in the error', async () => {
  const result = await normalize([{ ...entry, code: "root.querySelector('.col-1');" }], { body: '<div class="goods"><div class="col-1">A</div></div>' });
  assert.match(errorsOf(result)[0].reason, /\.col-1 \(now \.col_1\)/);
});

test('a renamed class is found wherever the script uses it, also under a variable of the same name', async () => {
  const shop = '<div class="goods"><div class="badge">new</div></div>'; // .badge is Taptop's own name
  for (const use of ["const badge = root.querySelector('.badge');", "root.getElementsByClassName('badge');", "gsap.to('.badge', { x: 1 });", "root.firstChild.classList.contains('badge');", "root.firstChild.classList.add('badge');"]) {
    const errors = errorsOf(await normalize([{ ...entry, code: use }], { body: shop }));
    assert.equal(errors[0]?.code, 'CUSTOM_CODE_UNMATCHED', use);
    assert.match(errors[0].reason, /now \.?u-badge/);
  }
  const typo = errorsOf(await normalize([{ ...entry, code: "const sum = root.querySelector('.sum');" }]));
  assert.equal(typo[0].code, 'CUSTOM_CODE_UNMATCHED');
});

test('ids, data attributes and tags that do not reach Taptop are refused, script-made ones are fine', async () => {
  for (const use of ["root.querySelector('#total');", "root.querySelector('[data-kind]');", "root.querySelectorAll('li');", "document.getElementById('total');"]) {
    assert.equal(errorsOf(await normalize([{ ...entry, code: use }]))[0]?.code, 'CUSTOM_CODE_INVALID', use);
  }
  const own = "const el = document.createElement('li'); el.id = 'total'; el.dataset.kind = 'a'; root.append(el); root.querySelector('#total'); root.querySelector('[data-kind]'); root.querySelectorAll('li'); root.querySelector('div.goods__card'); root.querySelector('.goods__card.goods__card--oak'); root.querySelectorAll('a[href$=\".pdf\"]'); // page.title\ndocument.title = 'x';";
  assert.deepEqual(errorsOf(await normalize([{ ...entry, code: own }], { body: body.replace('goods__tab', 'goods__tab title') })), []);
});

test('classes of a library are reported, not refused', async () => {
  const result = await normalize([{ ...entry, code: "root.querySelector('.leaflet-pane');", libraries: ['https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'] }]);
  assert.deepEqual(errorsOf(result), []);
  assert.ok(result.report.items.some(item => item.code === 'CUSTOM_CODE_CLASS_UNKNOWN'));
});

test('a state name Taptop styles itself is refused', async () => {
  for (const html of [body, body.replace('"goods__tab"', '"goods__tab is-current"')]) {
    const errors = errorsOf(await normalize([{ ...entry, code: "root.querySelector('.goods__tab').classList.toggle('is-current');" }], { body: html }));
    assert.match(errors[0].reason, /is-current/);
  }
});

test('the start state a script toggles is not pinned to the element', async () => {
  const tabs = '<div class="goods"><div class="tab is-chosen tab--on">A</div><div class="tab">B</div></div>';
  const styles = '.tab { color: #111111; } .is-chosen { color: #ff0000; } .tab.tab--on { font-weight: 700; } .is-hidden { display: none !important; } @media (max-width: 1199px) { .tab { display: grid; } }';
  const result = await normalize([{ ...entry, code: "root.querySelectorAll('.tab').forEach(tab => { tab.classList.toggle('is-chosen'); tab.classList.toggle('tab--on'); tab.classList.add('is-hidden'); });" }], { body: tabs, css: styles });
  assert.deepEqual(errorsOf(result), []);
  assert.doesNotMatch(result.html, /--order-|--sel-/);
  assert.doesNotMatch(result.css, /is-chosen|tab--on/);
  assert.match(result.embedCss, /\.is-chosen \{ color: #ff0000; \}/);
  assert.match(result.embedCss, /\.tab\.tab--on \{ font-weight: 700; \}/);
  assert.match(result.embedCss, /\.is-hidden \{ display: none !important; \}/);
});

test('elements the script creates keep styles written by tag', async () => {
  const result = await normalize([{ ...entry, code: "const frame = document.createElement('iframe'); root.querySelector('.goods__tab').append(frame); root.querySelector('.goods__card').innerHTML = '<input type=\"range\">';" }], { css: `${css} .goods__tab iframe { width: 100%; aspect-ratio: 16 / 9; } .goods__card input::-webkit-slider-thumb { -webkit-appearance: none; } .goods video { width: 100%; }` });
  assert.match(result.embedCss, /\.goods__tab iframe \{ width: 100%; aspect-ratio: 16 \/ 9; \}/);
  assert.match(result.embedCss, /\.goods__card input::-webkit-slider-thumb \{ -webkit-appearance: none; \}/);
  assert.doesNotMatch(result.embedCss, /video/);
});

test('a pop-up the script opens is not turned into a scroll reveal', async () => {
  const result = await normalize([{ ...entry, code: "root.querySelector('.goods__card').classList.add('is-visible');" }], { css: '.goods__card { opacity: 0; } .goods__card.is-visible { opacity: 1; }' });
  assert.ok(!result.behaviors.behaviors.some(item => item.adapter === 'taptop/embed-reveal-v1'));
  assert.match(result.embedCss, /\.goods__card\.is-visible \{ opacity: 1; \}/);
  assert.ok(result.report.items.some(item => item.code === 'CUSTOM_CODE_SHOWS_HIDDEN'));
  const other = await normalize([{ ...entry, code: "root.querySelector('.goods__tab').classList.add('is-visible');" }], { css: '.goods__card { opacity: 0; } .goods__card.is-visible { opacity: 1; }' });
  assert.ok(other.behaviors.behaviors.some(item => item.adapter === 'taptop/embed-reveal-v1'), 'the script shows another element');
});

test('code that only sloppy mode accepts is refused, the embed is strict', async () => {
  for (const use of ['const n = 010;', 'function f(a, a) { return a; }']) assert.equal(errorsOf(await normalize([{ ...entry, code: use }]))[0]?.code, 'CUSTOM_CODE_INVALID');
});

test('file names in another alphabet stay apart', async () => {
  const result = await normalize([{ ...entry, script: 'input/home/custom/фильтр.js' }, { ...entry, script: 'input/home/custom/корзина.js' }]);
  assert.deepEqual(errorsOf(result), []);
  assert.equal(new Set(result.behaviors.behaviors.map(item => item.key)).size, 2);
});

test('the reader tells strings from comments, regular expressions and template parts', () => {
  const { codeStrings } = require('../lib/script-code');
  const texts = codeStrings("// it's\nconst r = /[\"'/]/g; const a = b / c; f('one', `two ${x ? 'three' : `four`} five`); /* 'six' */").strings.map(item => item.text);
  assert.deepEqual(texts, ['one', 'two ', 'three', 'four', ' five']);
});

test('a script and a scroll reveal can share one element', async () => {
  const result = await normalize([entry], { css: `${css} .goods { opacity: 0; transition: opacity 0.3s; } .goods.is-visible { opacity: 1; }` });
  assert.deepEqual(errorsOf(result), []);
  const keys = result.behaviors.behaviors.flatMap(item => item.nodeKeys);
  assert.equal(new Set(keys).size, keys.length);
});

const run = async (config, { fail = false } = {}) => {
  const log = [];
  const root = {};
  const scripts = [];
  const window = { matchMedia: () => ({ matches: true }), log };
  const document = {
    readyState: 'complete', querySelectorAll: selector => (selector === `.${config.rootClass}` ? [root] : []),
    createElement: () => ({}), head: { appendChild: script => { scripts.push(script.src); setImmediate(() => (fail ? script.onerror() : script.onload())); } }
  };
  const source = /<script>([\s\S]*)<\/script>/.exec(buildCustomEmbedCode(config))[1];
  const context = vm.createContext({ window, document, console: { error: () => log.push('error') } });
  vm.runInContext(source, context);
  vm.runInContext(source, context); // the page imported twice
  await new Promise(resolve => setTimeout(resolve, 20));
  return { log, scripts };
};

test('the embed loads a library once, passes reduced motion and binds an element once', async () => {
  const config = { id: 'hero-scene', rootClass: 'hero', code: "window.log.push(['run', reducedMotion]);", libraries: ['https://cdn.jsdelivr.net/npm/gsap@3.13.0/dist/gsap.min.js'] };
  const good = await run(config);
  assert.equal(JSON.stringify(good.log), '[["run",true]]');
  assert.equal(good.scripts.length, 1);
  assert.ok(!(await run(config, { fail: true })).log.some(item => Array.isArray(item)), 'without the library the layers stay as they are');
});

test('the intake checks page scripts for every source', () => {
  const base = { schemaVersion: 1, sourceType: 'html', html: { entry: 'input/a/index.html', stylesheets: ['input/a/a.css'] } };
  const valid = customCode => validateIntake({ ...base, customCode }).errors.map(item => item.code);
  const item = { selector: '.goods', what: 'filter', script: 'input/a/custom/filter.js' };
  assert.deepEqual(valid([item]), []);
  for (const bad of [{ ...item, script: '../x.js' }, { ...item, selector: '#a' }, { ...item, libraries: ['http://a.b/c.js'] }]) assert.deepEqual(valid([bad]), ['INVALID_CUSTOM_CODE']);
  assert.deepEqual(valid([item, item]), ['INVALID_CUSTOM_CODE']);
});

test('build puts the script into the package and the live page, and a changed script makes the result stale', async () => {
  const root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-custom-')), 'demo');
  initProject(root, 'demo');
  const write = (file, text) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); };
  write('input/home/index.html', page(body));
  write('input/home/home.css', css);
  write('input/home/custom/filter.js', code);
  write('input/home/intake.json', JSON.stringify({ schemaVersion: 1, sourceType: 'html', html: { entry: 'input/home/index.html', stylesheets: ['input/home/home.css'] }, customCode: [{ selector: '.goods', what: 'filter', script: 'input/home/custom/filter.js' }] }));
  addArtifact(root, { key: 'pages/home', html: 'input/home/index.html', stylesheets: ['input/home/home.css'], intake: 'input/home/intake.json' });
  const first = await buildArtifact({ projectRoot: root, artifactKey: 'pages/home' });
  const pkg = JSON.parse(fs.readFileSync(path.join(root, first.jsonPath), 'utf8'));
  assert.ok(pkg.behaviorPackages.some(item => item.adapter === 'taptop/embed-custom-v1' && JSON.stringify(item).includes('goods__card--oak')));
  assert.match(fs.readFileSync(path.join(root, path.dirname(first.htmlPath), 'page.live.html'), 'utf8'), /goods-filter[\s\S]*<\/body>/);
  assert.equal((await buildArtifact({ projectRoot: root, artifactKey: 'pages/home' })).status, 'up-to-date');
  write('input/home/custom/filter.js', `${code}\nroot.title = 'x';`);
  assert.equal((await buildArtifact({ projectRoot: root, artifactKey: 'pages/home' })).status, 'built');
  fs.rmSync(path.dirname(root), { recursive: true, force: true });
});

function project(t) {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-custom-'));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const root = path.join(parent, 'demo');
  initProject(root, 'demo');
  return { root };
}

test('a page may put a kit button only in its form, and a script may toggle a kit class', async t => {
  const { writeUiKit } = require('../lib/ui-kit/write');
  const { root } = project(t);
  fs.mkdirSync(path.join(root, 'design-system'), { recursive: true });
  fs.writeFileSync(path.join(root, 'design-system/roles.css'), '.btn { display: inline-flex; background-color: #3461a2; color: #ffffff; } .btn--chosen { background-color: #426e51; } .pill { color: #111111; } .is-lit { color: #ff0000; }');
  fs.writeFileSync(path.join(root, 'design-system/kit.json'), JSON.stringify({ projectName: 'Synthetic', fonts: { primary: 'Inter' }, css: 'roles.css', components: [{ id: 'buttons', title: 'Buttons', panels: [{ label: 'Actions', rows: [[
    { tag: 'button', classes: ['btn'], text: 'Go' }, { tag: 'button', classes: ['btn', 'btn--chosen'], text: 'On' }, { tag: 'span', classes: ['pill'], text: 'Pill' }, { tag: 'span', classes: ['is-lit'], text: 'Lit' }]] }] }] }));
  writeUiKit(root, { data: 'design-system/kit.json' });
  await buildArtifact({ projectRoot: root, artifactKey: 'ui-kit' });
  const page = async (name, html, code) => {
    fs.mkdirSync(path.join(root, `input/${name}/custom`), { recursive: true });
    fs.writeFileSync(path.join(root, `input/${name}/page.html`), `<!doctype html><html><head><title>t</title></head><body>${html}</body></html>`);
    fs.writeFileSync(path.join(root, `input/${name}/page.css`), '.goods { display: flex; }');
    fs.writeFileSync(path.join(root, `input/${name}/custom/f.js`), code);
    fs.writeFileSync(path.join(root, `input/${name}/intake.json`), JSON.stringify({ schemaVersion: 1, sourceType: 'html', html: { entry: `input/${name}/page.html`, stylesheets: ['design-system/roles.css', `input/${name}/page.css`] }, customCode: [{ selector: '.goods', what: 'synthetic', script: `input/${name}/custom/f.js` }] }));
    addArtifact(root, { key: `pages/${name}`, html: `input/${name}/page.html`, stylesheets: ['design-system/roles.css', `input/${name}/page.css`], intake: `input/${name}/intake.json`, dependsOn: ['ui-kit'] });
    const built = await buildArtifact({ projectRoot: root, artifactKey: `pages/${name}` });
    const pkg = JSON.parse(fs.readFileSync(path.join(root, built.jsonPath), 'utf8'));
    return { rules: Object.fromEntries(pkg.syncPackage.classes.map(item => [item.name, item.ownedRules.main?.[`screen/.${item.name}`]])), text: JSON.stringify(pkg.behaviorPackages) };
  };
  const form = await page('form', '<div class="goods"><form class="lead"><label class="lead__label" for="n">Name</label><input class="lead__input" id="n" type="text" name="name" required><button class="btn" type="submit">Go</button></form></div>', "root.querySelector('.lead');");
  assert.equal(form.rules.btn.background.value, form.rules.btn['background-color'].value);
  const filter = await page('filter', '<div class="goods"><button class="btn btn--chosen" type="button">A</button><button class="btn" type="button">B</button><span class="pill is-lit">C</span></div>', "root.querySelector('.btn').classList.toggle('btn--chosen'); root.querySelector('.pill').classList.toggle('is-lit');");
  assert.ok(filter.rules['btn--chosen'], 'the kit class stays a class');
  assert.doesNotMatch(filter.text, /\.btn--chosen \{/);
  assert.ok(!Object.keys(filter.rules).some(name => name.includes('--order-')));
  assert.match(filter.text, /\.is-lit \{ color: #ff0000; \}/); // sorts before .pill, so the script's state needs the Embed
});

test('a missing script file is named', async t => {
  const { root } = project(t);
  fs.mkdirSync(path.join(root, 'input/home'), { recursive: true });
  fs.writeFileSync(path.join(root, 'input/home/page.html'), `<!doctype html><html><head><title>t</title></head><body>${body}</body></html>`);
  fs.writeFileSync(path.join(root, 'input/home/page.css'), css);
  fs.writeFileSync(path.join(root, 'input/home/intake.json'), JSON.stringify({ schemaVersion: 1, sourceType: 'html', html: { entry: 'input/home/page.html', stylesheets: ['input/home/page.css'] }, customCode: [{ selector: '.goods', what: 'x', script: 'input/home/custom/gone.js' }] }));
  addArtifact(root, { key: 'pages/home', html: 'input/home/page.html', stylesheets: ['input/home/page.css'], intake: 'input/home/intake.json' });
  await assert.rejects(buildArtifact({ projectRoot: root, artifactKey: 'pages/home' }), /INVALID_CUSTOM_CODE.*gone\.js/);
});

test('rules that override a script state in the source still override it in the embed', async () => {
  const tabs = '<div class="goods"><div class="tab tab--on">A</div><div class="tab tab--big">B</div><p class="note">C</p></div>';
  const styles = '.tab { padding-top: 16px; color: #222222; } .tab--on { padding-top: 20px; color: #ff0000; } .goods .tab--big { padding-top: 30px; } .note { padding-top: 1px; } .outside { padding-top: 2px; } @media (max-width: 767px) { .tab { padding-top: 8px; } } .goods.is-on p { color: #0000ff; }';
  const result = await normalize([{ ...entry, code: "root.classList.add('is-on'); root.querySelectorAll('.tab').forEach(tab => tab.classList.toggle('tab--on', tab.title !== 'video'));" }], { body: tabs, css: styles });
  assert.deepEqual(errorsOf(result), []);
  const embed = result.embedCss.replace(/\s+/g, ' ');
  assert.match(embed, /\.tab--on \{ padding-top: 20px; color: #ff0000; \}.*@media \(max-width: 767px\) \{ \.tab--on:where\(\.tab\) \{ padding-top: 8px; \} \}/);
  assert.match(embed, /\.tab--on:where\(\.tab--sel-[a-z]+\) \{ padding-top: 30px; \}/);
  assert.doesNotMatch(embed, /where\(\.tab\) \{ [^}]*(16px|222222)|outside/);
  assert.match(embed, /\.goods\.is-on :is\(p, \.u-bridge-tag-p\) \{ color: #0000ff; \}/);
  assert.match(result.html, /class="note[^"]* u-bridge-tag-p"/);
});

test('a class of the page that a script only gives to created elements stays native', async () => {
  const result = await normalize([{ ...entry, code: "const card = document.createElement('div'); card.className = 'goods__card'; root.append(card);" }], { css: '.goods__card { color: #111111; } .goods__card--oak { color: #ff0000; }' });
  assert.match(result.css, /\.goods__card \{[^}]*color: #111111/);
  assert.equal(result.embedCss.trim(), '');
});

test('values compared in a class call are not classes', async () => {
  const use = "const el = root.querySelector('.goods__card'); el.classList.toggle('is-hidden', el.title !== 'video'); el.className = el.title === 'menu' ? 'goods__card is-on' : 'goods__card'; el.className = 'goods__card',el.rel = 'link';";
  assert.deepEqual(errorsOf(await normalize([{ ...entry, code: use }])), []);
});

test('styles of a library class are kept', async () => {
  const result = await normalize([{ ...entry, code: 'L.map(root);', libraries: ['https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'] }], { css: `${css} .goods .leaflet-popup { color: #ff0000; }` });
  assert.match(result.embedCss, /\.goods \.leaflet-popup \{ color: #ff0000; \}/);
});
