const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const postcss = require('postcss');

const { normalizeHtmlSource } = require('../lib/html-normalizer');
const { addArtifact } = require('../lib/project-artifacts');
const { buildArtifact } = require('../lib/build-artifact');
const { initProject } = require('../lib/project');
const { tempWorkspace, write } = require('../test-support/managed-project');

// Synthetic lead form: neutral copy and made-up styles only.
const page = body => `<!doctype html><html><head><title>t</title></head><body>${body}</body></html>`;
const FORM = `<section class="contact"><h2 class="contact__title">Write to us</h2>
<form class="lead-form" action="/send" method="post">
  <input type="hidden" name="source" value="x">
  <label class="field"><span class="field__label">Name</span><input class="field__input" name="name" placeholder="Your name" required></label>
  <label class="field"><span class="field__label">Phone</span><input class="field__input" type="tel" name="phone" placeholder="+7 (___) ___-__-__" required></label>
  <label class="field"><span class="field__label">Plan</span><select class="field__select" name="plan"><option>Basic</option><option selected>Extended</option></select></label>
  <fieldset class="choice"><legend class="choice__title">Format</legend><div class="choice__list">
    <label class="choice__item"><input type="radio" name="format" value="Online"> Online</label>
    <label class="choice__item"><input type="radio" name="format" value="Offline"> Offline</label>
  </div></fieldset>
  <textarea class="lead-form__comment" name="comment" placeholder="Comment"></textarea>
  <label class="consent"><input type="checkbox" name="agree" required><span class="consent__text">I accept the <a href="/terms">terms</a></span></label>
  <button class="send" type="submit">Send</button>
  <div class="lead-form__success">Thank you</div>
</form></section>`;
const CSS = `.contact { display: flex; column-gap: 40px; }
.lead-form { display: grid; row-gap: 16px; max-width: 520px; margin: 0 auto; padding: 24px; background-color: #ffffff; flex: 1; }
.field { display: grid; row-gap: 6px; }
.field__label { font-size: 14px; color: #555555; }
.field__input { width: 100%; padding: 12px 14px; border: 1px solid #dddddd; background-color: #fafafa; }
.field__select { width: 100%; padding: 12px 14px; }
.choice__list { display: flex; column-gap: 16px; }
.consent { display: flex; column-gap: 8px; font-size: 13px; }
.send { display: inline-flex; padding: 14px 22px; border: 0; background-color: #2a6644; color: #ffffff; }
.lead-form__success { display: none; }
@media (max-width: 767px) { .lead-form { max-width: none; padding: 16px; } }`;

const rulesOf = css => {
  const out = {};
  postcss.parse(css).walkRules(rule => {
    const media = rule.parent.type === 'atrule' ? rule.parent.params : 'screen';
    out[`${media} ${rule.selector}`] = { ...out[`${media} ${rule.selector}`], ...Object.fromEntries(rule.nodes.filter(node => node.type === 'decl').map(decl => [decl.prop, decl.value])) };
  });
  return out;
};
const codes = report => report.items.map(item => item.code);
const specs = html => [...html.matchAll(/data-taptop-form="([^"]*)"/g)].map(match => JSON.parse(match[1].replace(/&quot;/g, '"')));

test('a source form becomes native form kinds with field settings', async () => {
  const result = await normalizeHtmlSource({ htmlText: page(FORM), cssText: CSS });
  assert.equal(result.report.ok, true);
  const found = codes(result.report);
  for (const code of ['FORM_NATIVE', 'FORM_RECIPIENT_REQUIRED', 'FORM_ACTION_DROPPED', 'FORM_HIDDEN_FIELD_DROPPED', 'FORM_STATE_GENERATED', 'FORM_CONSENT_TEXT', 'FORM_PLACEMENT_MOVED', 'FORM_STATE_SHOWN']) assert.ok(found.includes(code), code);
  assert.equal(result.report.items.find(item => item.code === 'FORM_RECIPIENT_REQUIRED').level, 'warning');
  assert.doesNotMatch(result.html, /type="hidden"|action=/);
  const [box, ...fields] = specs(result.html);
  assert.equal(box.name, 'Заявка с сайта', 'a heading outside the form does not name it');
  // `name` is the field title Taptop shows in applications: the label text.
  const [name, phone, plan, format, comment, agree] = fields;
  assert.deepEqual([name.widget, name.name, name.required], ['tt_form_input', 'Name', true]);
  assert.deepEqual([phone.type_code, phone.validator, phone.htmlType], ['phone', '__phone__', 'tel']);
  assert.ok(phone.mask);
  assert.equal(plan.widget, 'tt_form_select');
  assert.deepEqual(plan.options, ['Basic', 'Extended']);
  assert.equal(plan.selected, 1);
  assert.equal(format.widget, 'tt_form_radio_group');
  assert.equal(format.name, 'Format');
  assert.deepEqual(format.options, ['Online', 'Offline']);
  assert.deepEqual([comment.widget, comment.name], ['tt_form_textarea', 'Comment']);
  assert.deepEqual([agree.widget, agree.required], ['tt_form_checkbox_group', true]);
  assert.deepEqual(agree.options, ['I accept the terms']);
  for (const kind of ['form', 'form-state', 'form-success', 'form-failure', 'form-field', 'form-label', 'form-error', 'form-options', 'form-option', 'form-option-copy', 'form-check', 'form-check-mark', 'form-option-text', 'form-submit']) {
    assert.match(result.html, new RegExp(`data-taptop-kind="${kind}"`), kind);
  }
  // A state that holds bare text gets its own text element.
  assert.match(result.html, /data-taptop-kind="form-success"[^>]*><p class="lead-form__success-text"[^>]*>Thank you<\/p>/);
});

test('form placement moves to the widget wrapper and Taptop form defaults are undone', async () => {
  const result = await normalizeHtmlSource({ htmlText: page(FORM), cssText: CSS });
  const rules = rulesOf(result.css);
  assert.equal(rules['screen .lead-form-box']['max-width'], '520px');
  assert.equal(rules['screen .lead-form-box'].flex, '1');
  assert.equal(rules['screen .lead-form__success'], undefined, 'the widget shows its success state itself');
  assert.equal(rules['screen .lead-form-box']['padding-top'], '0');
  assert.equal(rules['(max-width: 767px) .lead-form-box']['max-width'], 'none');
  assert.equal(rules['screen .lead-form'].display, 'grid');
  assert.equal(rules['screen .lead-form']['max-width'], undefined);
  // `margin: 0 auto` keeps centering through the Embed: Taptop stores auto as 0px.
  assert.match(result.embedCss, /\.lead-form-box \{[^}]*margin-left: auto/);
  assert.ok(codes(result.report).includes('MARGIN_AUTO_TO_EMBED'));
  // The legend is not bold in the browser; Taptop's label is.
  assert.equal(rules['screen .choice__title']['font-weight'], '400');
  // A flex submit starts its text; Taptop centers it.
  const submit = Object.entries(rules).find(([key, value]) => /submit/.test(key) && value['justify-content'])?.[1];
  assert.equal(submit['justify-content'], 'flex-start');
  // Taptop's gap control holds no keyword: no reset writes `normal` (live import 2026-12-07).
  assert.doesNotMatch(result.css, /gap: normal/);
  // The consent list takes the item's row layout, so box and linked text share a line.
  const row = Object.entries(rules).find(([key]) => /--row$/.test(key))?.[1];
  assert.equal(row.display, 'flex');
  assert.equal(row['font-size'], '13px');
  // A browser checkbox of the source stays visible; Taptop's blue mark is hidden (live import 2026-12-07).
  assert.ok(codes(result.report).includes('FORM_BROWSER_CHECK_KEPT'));
  const shown = Object.entries(rules).filter(([key]) => /--shown$/.test(key)).map(([, value]) => value);
  assert.ok(shown.length >= 3);
  assert.ok(shown.every(value => value.display === 'inline-block' && value['margin-top'] === '3px'));
  const marks = Object.entries(rules).filter(([key]) => /__mark$/.test(key)).map(([, value]) => value.display);
  assert.ok(marks.length && marks.every(value => value === 'none'));
});

test('a checkbox the source draws itself keeps its look and hides Taptop\'s mark', async () => {
  const html = page('<form class="f"><label class="opt"><input class="opt__box" type="checkbox" name="a" value="A"><span class="opt__text">A</span></label><button type="submit" class="go">Go</button></form>');
  const result = await normalizeHtmlSource({ htmlText: html, cssText: '.opt__box { appearance: none; width: 18px; height: 18px; border: 1px solid #333333; }' });
  assert.equal(result.report.ok, true);
  const css = result.css + result.embedCss;
  assert.match(css, /__mark[^{]*\{\s*display: none/);
  assert.match(css, /opt__box--shown[^{]*\{\s*display: inline-block/);
});

// Found 2026-12-08 on the default UI kit: a field styled with border-width,
// border-style and border-color got the browser's 2px inset border back, and a
// modifier class (input--select) overrode the base class's border with it.
test('a field border set by border-width/-style/-color is kept, also under a modifier class', async () => {
  const html = page('<form class="f"><label class="row"><span class="row__label">Plan</span><select class="ctl ctl--select" name="plan"><option>A</option></select></label><label class="row"><span class="row__label">Name</span><input class="ctl" name="name"></label><button type="submit" class="go">Go</button></form>');
  const result = await normalizeHtmlSource({ htmlText: html, cssText: '.ctl { border-width: 1px; border-style: solid; border-color: #cccccc; }\n.ctl--select { appearance: none; }' });
  assert.equal(result.report.ok, true);
  assert.doesNotMatch(result.css, /border-[a-z]+-(width|style|color): (2px|inset|#767676)/);
});

// Found 2026-12-10 on a switch-style checkbox: the source track had no border,
// and Taptop's mark base (1px solid #333) drew one around it.
test('a source mark without a border or radius gets none from Taptop\'s mark', async () => {
  const html = page('<form class="f"><label class="sw"><input class="sw__in" type="checkbox" name="a" value="A"><span class="sw__track"></span><span class="sw__text">A</span></label><button type="submit" class="go">Go</button></form>');
  const result = await normalizeHtmlSource({ htmlText: html, cssText: '.sw__in { position: absolute; opacity: 0; }\n.sw__track { width: 40px; height: 24px; background-color: #cccccc; }' });
  assert.equal(result.report.ok, true);
  const rules = rulesOf(result.css);
  const track = rules['screen .sw__track'];
  assert.equal(track['border-top-style'], 'none');
  assert.equal(track['border-radius'], '0');
  assert.equal(track.width, '40px');
});

test('forms Taptop cannot represent stop the build with a named error', async () => {
  const cases = [
    ['<form class="f"><input type="file" name="doc"><button type="submit">Go</button></form>', 'FORM_FIELD_UNSUPPORTED'],
    ['<form class="f"><input name="a"></form>', 'FORM_SUBMIT_MISSING'],
    ['<form class="f"><input name="a"><button type="submit">A</button><button type="submit">B</button></form>', 'FORM_SUBMIT_MULTIPLE']
  ];
  for (const [body, code] of cases) {
    const result = await normalizeHtmlSource({ htmlText: page(body), cssText: '' });
    assert.equal(result.report.ok, false, code);
    assert.ok(result.report.items.some(item => item.level === 'error' && item.code === code), code);
  }
});

test('a page with a form builds into the native Taptop Form widget', async t => {
  const workspace = tempWorkspace(t);
  const root = path.join(workspace, 'projects', 'synthetic-form');
  initProject(root, 'synthetic-form');
  write(root, 'input/home/index.html', page(FORM));
  write(root, 'input/home/styles.css', CSS);
  addArtifact(root, { key: 'pages/home', html: 'input/home/index.html', stylesheets: ['input/home/styles.css'], dependsOn: [] });
  const built = await buildArtifact({ projectRoot: root, artifactKey: 'pages/home' });
  assert.equal(built.status, 'built');
  assert.ok(built.warnings.some(item => item.code === 'FORM_RECIPIENT_REQUIRED'));
  const pkg = JSON.parse(fs.readFileSync(path.join(root, built.jsonPath), 'utf8'));
  const tree = pkg.clipboardData.copiedLayout.tree;
  const tags = tree.tags;
  const form = Object.values(tags).find(tag => tag.widgetName === 'tt_form');
  assert.equal(form.widgetSettings.screen.anketa_id, 0);
  assert.equal(form.widgetSettings.screen.name, 'Заявка с сайта');
  assert.deepEqual(form.children.map(id => tags[id].alias), ['Default State', 'Success State', 'Error State']);
  assert.equal(tags[form.children[0]].tagName, 'form');
  const widgets = Object.values(tags).map(tag => tag.widgetName).filter(name => /^tt_form_/.test(name)).sort();
  assert.deepEqual(widgets, ['tt_form_checkbox_group', 'tt_form_input', 'tt_form_input', 'tt_form_radio_group', 'tt_form_select', 'tt_form_textarea']);
  const phone = Object.values(tags).find(tag => tag.attr?.['data-do-mask']);
  assert.equal(phone.attr.type, 'tel');
  // Options live in the data collection and repeat one template item.
  const collections = Object.values(tree.dataCollection.map);
  assert.ok(collections.some(item => JSON.stringify(item.data.options) === JSON.stringify([{ option: 'Basic' }, { option: 'Extended' }])));
  assert.equal(Object.values(tags).filter(tag => tag.alias === 'Radio Item').length, 1);
  const submit = Object.values(tags).find(tag => tag.className === 'submit_button' || tag.alias === 'Button');
  assert.equal(submit.attr.type, 'submit');
});

test('a mark the source draws keeps its design and checked look over Taptop\'s blue one', async () => {
  const html = page('<form class="f"><div class="opts"><label class="opt"><input class="opt__input" type="checkbox" name="a" value="A"><span class="opt__box"></span>A</label><label class="opt"><input class="opt__input" type="checkbox" name="a" value="B"><span class="opt__box"></span>B</label></div><button type="submit" class="go">Go</button></form>');
  const css = '.opt { display: flex; column-gap: 8px; } .opt__input { position: absolute; opacity: 0; } .opt__box { width: 20px; height: 20px; border: 1px solid #cccccc; border-radius: 6px; background-color: #fafafa; } .opt__input:checked + .opt__box { background-color: #aa5533; border-color: #aa5533; }';
  const result = await normalizeHtmlSource({ htmlText: html, cssText: css });
  assert.equal(result.report.ok, true);
  assert.ok(codes(result.report).includes('FORM_MARK_KEPT'));
  assert.ok(!codes(result.report).includes('FORM_BROWSER_CHECK_KEPT'));
  // Same specificity as Taptop's `.form__widget-item:has(:checked) .form__checkbox-styled`,
  // written before the source's checked rule so that rule still wins.
  const neutral = result.embedCss.indexOf('.opt:has(:checked) .opt__box {');
  const checked = result.embedCss.indexOf('.opt__input:checked + .opt__box');
  assert.ok(neutral >= 0 && checked > neutral, result.embedCss);
  assert.match(result.embedCss, /\.opt:has\(:checked\) \.opt__box \{[^}]*background-image: none[^}]*background-color: #fafafa/);
  assert.match(result.html, /class="opt__box"[^>]*data-taptop-kind="form-check-mark"/);
});

test('a mark with elements inside stops the build: Taptop\'s mark layer holds no children', async () => {
  const html = page('<form class="f"><label class="opt"><input type="checkbox" name="a" value="A"><span class="opt__box"><svg viewBox="0 0 1 1"><path d="M0 0"/></svg></span>A</label><button type="submit">Go</button></form>');
  const result = await normalizeHtmlSource({ htmlText: html, cssText: '' });
  assert.equal(result.report.ok, false);
  assert.ok(result.report.items.some(item => item.code === 'FORM_LAYOUT' && /background-image/.test(item.reason)));
});

// Synthetic kit form: the same fields a page uses, so both normalize alike.
const KIT_FORM_CSS = [
  '.type-body { font-family: Inter; font-size: 16px; line-height: 24px; display: block; }',
  '.lead { display: flex; flex-direction: column; row-gap: 16px; padding: 24px; background-color: #ffffff; box-sizing: border-box; }',
  '.lead__field { display: flex; flex-direction: column; row-gap: 6px; }',
  '.lead__label { font-family: Inter; font-size: 14px; line-height: 20px; color: #555555; display: block; }',
  '.lead__input { height: 44px; padding: 0 12px; border: 1px solid #cccccc; border-radius: 8px; background-color: #fafafa; box-sizing: border-box; width: 100%; }',
  '.lead__send { display: flex; justify-content: center; align-items: center; height: 48px; border: 0; border-radius: 8px; background-color: #335577; color: #ffffff; font-family: Inter; font-size: 16px; box-sizing: border-box; }'
].join('\n');
const kitForm = { tag: 'form', classes: ['lead'], attrs: { name: 'Заявка' }, children: [
  { tag: 'label', classes: ['lead__field'], children: [{ tag: 'span', classes: ['lead__label'], text: 'Name' }, { tag: 'input', classes: ['lead__input'], attrs: { name: 'name', placeholder: 'Your name', required: true } }] },
  { tag: 'label', classes: ['lead__field'], children: [{ tag: 'span', classes: ['lead__label'], text: 'Plan' }, { tag: 'select', classes: ['lead__input'], attrs: { name: 'plan' }, children: [{ text: 'Basic' }, { text: 'Extended' }] }] },
  { tag: 'button', classes: ['lead__send'], attrs: { type: 'submit' }, text: 'Send' }
] };

test('a UI kit shows a real form, and a page with the same form reuses its classes', async t => {
  const { writeUiKit } = require('../lib/ui-kit/write');
  const workspace = tempWorkspace(t);
  const root = path.join(workspace, 'projects', 'synthetic-kit-form');
  initProject(root, 'synthetic-kit-form');
  write(root, 'design-system/kit.json', JSON.stringify({ projectName: 'Synthetic', fonts: { primary: 'Inter' }, css: 'roles.css',
    typography: [{ className: 'type-body', spec: '16 / 400', sample: 'Body' }],
    components: [{ id: 'forms', title: 'Forms', panels: [{ label: 'Lead form', rows: [[kitForm]] }] }] }));
  write(root, 'design-system/roles.css', KIT_FORM_CSS);
  writeUiKit(root, { data: 'design-system/kit.json' });
  const kit = await buildArtifact({ projectRoot: root, artifactKey: 'ui-kit' });
  assert.equal(kit.status, 'built');
  const kitPkg = JSON.parse(fs.readFileSync(path.join(root, kit.jsonPath), 'utf8'));
  assert.ok(Object.values(kitPkg.clipboardData.copiedLayout.tree.tags).some(tag => tag.widgetName === 'tt_form'), 'the kit form is a native Form widget');

  write(root, 'input/home/index.html', page(`<section class="home"><p class="type-body">Leave a request</p><form class="lead" name="Заявка">
    <label class="lead__field"><span class="lead__label">Name</span><input class="lead__input" name="name" placeholder="Your name" required></label>
    <label class="lead__field"><span class="lead__label">Plan</span><select class="lead__input" name="plan"><option>Basic</option><option>Extended</option></select></label>
    <button class="lead__send" type="submit">Send</button></form></section>`));
  write(root, 'input/home/styles.css', '.home { display: flex; flex-direction: column; row-gap: 24px; padding: 40px; }');
  addArtifact(root, { key: 'pages/home', html: 'input/home/index.html', stylesheets: ['design-system/roles.css', 'input/home/styles.css'], dependsOn: ['ui-kit'] });
  const home = await buildArtifact({ projectRoot: root, artifactKey: 'pages/home' });
  assert.equal(home.status, 'built');
  assert.ok(!home.warnings.some(item => item.code === 'NO_UI_KIT_ROLES_USED'));
});

test('a form drawn with blocks is reported, a real form and ordinary classes are not', async () => {
  const fake = page('<section class="cta"><div class="cta__form"><div class="text-field">Your name</div><div class="checkbox-row"><span class="checkbox"></span>I agree</div><a class="btn" href="#">Send</a></div></section>');
  const reported = await normalizeHtmlSource({ htmlText: fake, cssText: '' });
  const item = reported.report.items.find(entry => entry.code === 'FORM_LOOKALIKE');
  assert.equal(item?.level, 'warning');
  assert.match(item.source, /cta__form/);
  assert.match(item.source, /text-field/);
  const clean = await normalizeHtmlSource({ htmlText: page(`<section class="platform"><p class="uniform">A</p></section>${FORM}`), cssText: CSS });
  assert.ok(!codes(clean.report).includes('FORM_LOOKALIKE'));
});
