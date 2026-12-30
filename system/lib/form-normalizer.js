// A source <form> becomes Taptop's native Form widget (tt_form). The pass
// reshapes the form subtree into the widget's fixed layout and marks every part
// with data-taptop-kind; the compiler builds the native tags from those marks.
//
//   <div kind=form class="<form>-box">            tt_form (placement of the source form)
//     <form kind=form-state class=<form classes>>  Default State (look and layout of the source form)
//       <… kind=form-field data-taptop-form=…>     tt_form_input / _textarea / _select / _radio_group / _checkbox_group
//         <… kind=form-label>                      Field Label
//         <input|textarea|select kind=form-…>      Input / Textarea / Select
//         <… kind=form-options>                    Radio list / Checkbox List
//           <label kind=form-option>               repeated item: form-check, form-check-mark, form-option-text
//         <… kind=form-error>                      Error Message (hidden until the field is invalid)
//       <button kind=form-submit>                  submit button
//     <div kind=form-success> / <div kind=form-failure>   Success / Error State
//
// Native structure read from a Taptop Clipboard export of working forms
// (2026-11-02): tag types, aliases, field type ids, validators,
// option repeaters in dataCollection. Base CSS from tt_default_styles.css of a
// published Taptop site (2026-12-07).
const postcss = require('postcss');

const isElement = node => node && typeof node.tagName === 'string';
const children = node => (node.childNodes || []).filter(isElement);
const attr = (node, name) => node.attrs?.find(item => item.name === name)?.value;
const classList = node => (attr(node, 'class') || '').split(/\s+/).filter(Boolean);
const kindOf = node => attr(node, 'data-taptop-kind');
function setAttr(node, name, value) {
  const existing = node.attrs.find(item => item.name === name);
  if (existing) existing.value = value;
  else node.attrs.push({ name, value });
}
function walk(node, visit) {
  visit(node);
  for (const child of children(node)) walk(child, visit);
}
const textOf = node => (node.nodeName === '#text' ? node.value : (node.childNodes || []).map(textOf).join(''));
const clean = value => String(value || '').replace(/\s+/g, ' ').trim();
const describe = node => `<${node.tagName}${classList(node)[0] ? ` class="${classList(node)[0]}"` : ''}>`;
const contains = (outer, inner) => { for (let node = inner; node; node = node.parentNode) if (node === outer) return true; return false; };
const letters = index => (index < 25 ? '' : letters(Math.floor(index / 25) - 1)) + String.fromCharCode(98 + (index % 25));

function makeElement(tagName, className, attrs = []) {
  return { nodeName: tagName, tagName, attrs: [{ name: 'class', value: className }, ...attrs], childNodes: [], parentNode: null, namespaceURI: 'http://www.w3.org/1999/xhtml' };
}
function detach(node) {
  const parent = node.parentNode;
  if (parent) parent.childNodes = parent.childNodes.filter(child => child !== node);
  node.parentNode = null;
}
function insertBefore(parent, node, reference) {
  detach(node);
  node.parentNode = parent;
  const index = parent.childNodes.indexOf(reference);
  parent.childNodes.splice(index < 0 ? parent.childNodes.length : index, 0, node);
}
function append(parent, node) { detach(node); node.parentNode = parent; parent.childNodes.push(node); }
function wrap(nodes, wrapper) {
  insertBefore(nodes[0].parentNode, wrapper, nodes[0]);
  for (const node of nodes) append(wrapper, node);
  return wrapper;
}
function lowestCommonAncestor(nodes) {
  let candidate = nodes[0].parentNode;
  while (candidate && !nodes.every(node => contains(candidate, node))) candidate = candidate.parentNode;
  return candidate;
}

// Field types of the native widgets (type_id, type_code and validator as Taptop stores them).
const INPUT_TYPES = {
  text: { widget: 'tt_form_input', type_id: 1, type_code: 'text', validator: '', htmlType: 'text' },
  email: { widget: 'tt_form_input', type_id: 13, type_code: 'email', validator: '__email__', htmlType: 'email' },
  tel: { widget: 'tt_form_input', type_id: 15, type_code: 'phone', validator: '__phone__', htmlType: 'tel' },
  number: { widget: 'tt_form_input', type_id: 1, type_code: 'number', validator: '', htmlType: 'number' },
  date: { widget: 'tt_form_input', type_id: 10, type_code: 'date', validator: '' }
};
INPUT_TYPES.search = INPUT_TYPES.text;
INPUT_TYPES.url = INPUT_TYPES.text;
const DEFAULT_NAMES = { text: 'Имя', email: 'Email', phone: 'Телефон', number: 'Число', date: 'Дата', textarea: 'Комментарий', select: 'Выбор', radio: 'Вариант', checkbox: 'Согласие' };
const DEFAULT_ERROR = 'Это поле обязательно для заполнения';
const DEFAULT_SUCCESS = 'Спасибо! Заявка отправлена. Мы скоро свяжемся с вами.';
const DEFAULT_FAILURE = 'Не удалось отправить заявку. Попробуйте ещё раз.';
const CONTROL_TAGS = new Set(['input', 'textarea', 'select']);
const HEADINGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
// Box placement of the form in its parent goes to the widget wrapper; the look
// and the inner layout stay on the form element (the Default State).
const OUTER_PROPERTIES = /^(margin(-.*)?|width|min-width|max-width|flex(-grow|-shrink|-basis)?|align-self|justify-self|place-self|order|grid-(column|row|area)(-.*)?|position|top|right|bottom|left|inset|z-index)$/;

// Field kinds whose content is markup inside one layer, not layers.
const FORM_LEAF_KINDS = new Set(['form-label', 'form-select', 'form-option-text', 'form-error', 'form-submit-text']);

function prepareForms(document, cssText, report) {
  const forms = [];
  walk(document, node => { if (node.tagName === 'form') forms.push(node); });
  if (!forms.length) return { cssText };
  const taken = new Set();
  walk(document, node => { for (const name of classList(node)) taken.add(name); });
  try { postcss.parse(cssText).walkRules(rule => { for (const match of rule.selector.matchAll(/\.(-?[_a-zA-Z][_a-zA-Z0-9-]*)/g)) taken.add(match[1]); }); } catch { /* reported by the normalizer */ }
  const fresh = base => {
    let name = base;
    for (let index = 0; taken.has(name); index += 1) name = `${base}-${letters(index)}`;
    taken.add(name);
    return name;
  };
  const usedOutside = new Set();
  walk(document, node => { if (!forms.some(form => contains(form, node))) for (const name of classList(node)) usedOutside.add(name); });
  // Inputs the source draws itself (appearance: none on the radio or checkbox).
  const drawn = [];
  try {
    postcss.parse(cssText).walkRules(rule => {
      const decls = (rule.nodes || []).filter(node => node.type === 'decl');
      if (!decls.some(decl => /^(-webkit-|-moz-)?appearance$/.test(decl.prop) && /^none\b/.test(decl.value))) return;
      for (const selector of rule.selectors) drawn.push({ last: selector.trim().split(/[\s>+~]+/).pop(), display: decls.some(decl => decl.prop === 'display') });
    });
  } catch { /* reported by the normalizer */ }
  // The last compound of a selector targets this input: its class, or
  // input[type=…] of its type; state and pseudo-element rules do not count.
  const styledInput = input => {
    const type = (attr(input, 'type') || '').toLowerCase();
    return drawn.find(({ last }) => {
      if (/:/.test(last)) return false;
      const classes = [...last.matchAll(/\.(-?[_a-zA-Z][_a-zA-Z0-9-]*)/g)].map(match => match[1]);
      if (classes.length) return classes.every(name => classList(input).includes(name));
      return /^input/.test(last) && new RegExp(`type=["']?${type}["']?\\]`).test(last);
    }) || null;
  };
  const boxes = [];
  const extraCss = [];
  const itemLayouts = [];
  const hiddenStates = [];
  const markResets = [];
  let fieldTotal = 0;
  for (const form of forms) {
    if (forms.some(other => other !== form && contains(other, form))) {
      report.add('error', 'FORM_NESTED', 'blocked', 'A form inside another form is not valid HTML; keep one form.', describe(form));
      continue;
    }
    const result = prepareForm(form, { report, fresh, extraCss, styledInput, itemLayouts, hiddenStates, markResets });
    if (!result) continue;
    fieldTotal += result.fields;
    const exclusive = classList(form).filter(name => !usedOutside.has(name));
    boxes.push({ classes: exclusive, box: result.boxClass });
  }
  if (!boxes.length) return { cssText };
  if (fieldTotal) {
    report.add('info', 'FORM_NATIVE', `${boxes.length} form(s), ${fieldTotal} field(s)`, 'Each form becomes Taptop\'s native Form widget: fields, labels, required marks, validators, options, the submit button and the success and error states are set up in it.', '');
    report.add('warning', 'FORM_RECIPIENT_REQUIRED', 'set after import', 'Taptop sends the applications itself. After import open each form\'s settings in the editor and choose where applications go; until then they are not delivered.', '');
  }
  const stateNames = hiddenStates.filter(name => !usedOutside.has(name));
  return { cssText: neutralMarks(cssText, markResets, report) + showStates(copyItemLayout(splitBoxCss(cssText, boxes, report), itemLayouts), stateNames, report) + extraCss.join('\n') };
}

// The source hides its success and error messages until sending; in Taptop the
// Form widget shows its states itself, and a display: none on the state class
// would keep the message hidden for good.
function showStates(cssText, names, report) {
  if (!names.length) return cssText;
  let ast;
  try { ast = postcss.parse(cssText); } catch { return cssText; }
  let dropped = 0;
  ast.walkRules(rule => {
    const owns = rule.selectors.every(selector => { const match = /^\.(-?[_a-zA-Z][_a-zA-Z0-9-]*)$/.exec(selector.trim()); return match && names.includes(match[1]); });
    if (!owns) return;
    rule.walkDecls(/^display$/, decl => { if (/^none\b/.test(decl.value)) { decl.remove(); dropped += 1; } });
    if (!(rule.nodes || []).length) rule.remove();
  });
  if (dropped) report.count('info', 'FORM_STATE_SHOWN', 'Taptop shows it', 'The source hid its success or error message until sending; the Form widget shows its states itself, so the hiding rule was dropped.', names.join(', '));
  return ast.toString();
}

// Taptop paints a checked mark itself: `.form__widget-item:has(:checked)
// .form__checkbox-styled` (and the radio one) set its accent blue background,
// a tick image and a blue border. A mark the source draws gets a rule of the
// same specificity that restores its own background and border; it goes before
// the source rules, so the source's own checked rule (`input:checked + .mark`
// or `.item:has(:checked) .mark`) still wins after it.
function neutralMarks(cssText, pairs, report) {
  if (!pairs.length) return '';
  let ast;
  try { ast = postcss.parse(cssText); } catch { return ''; }
  const out = [];
  for (const { item, mark } of pairs) {
    const own = [];
    ast.each(node => {
      if (node.type !== 'rule' || !node.selectors.every(selector => selector.trim() === `.${mark}`)) return;
      node.walkDecls(/^(background|border)/, decl => { if (!/radius|width|style$/.test(decl.prop)) own.push(`${decl.prop}: ${decl.value}`); });
    });
    out.push(`.${item}:has(:checked) .${mark} { background-color: transparent; background-image: none; background-position: 0% 0%; background-repeat: repeat; border-color: currentcolor;${own.map(text => ` ${text};`).join('')} }`);
  }
  report.count('info', 'FORM_MARK_KEPT', 'source design', 'The source draws its own radio or checkbox mark; Taptop\'s blue checked look is overridden, so the mark and its checked state look as in the source.', pairs.map(pair => pair.mark).join(', '));
  return `${out.join('\n')}\n`;
}

// Row layout and type of a consent item, copied rule by rule (media included)
// to the list that now holds the box and its text side by side.
const ITEM_LAYOUT_PROPERTIES = /^(display|flex-direction|flex-wrap|align-items|justify-content|gap|row-gap|column-gap|font|font-.*|line-height|letter-spacing|color|text-transform)$/;
function copyItemLayout(cssText, copies) {
  if (!copies.length) return cssText;
  let ast;
  try { ast = postcss.parse(cssText); } catch { return cssText; }
  ast.walkRules(rule => {
    for (const { classes, target } of copies) {
      const owns = rule.selectors.every(selector => { const match = /^\.(-?[_a-zA-Z][_a-zA-Z0-9-]*)$/.exec(selector.trim()); return match && classes.includes(match[1]); });
      if (!owns) continue;
      const decls = (rule.nodes || []).filter(node => node.type === 'decl' && ITEM_LAYOUT_PROPERTIES.test(node.prop));
      if (!decls.length) continue;
      const copy = postcss.rule({ selector: `.${target}` });
      for (const decl of decls) copy.append(decl.clone());
      rule.after(copy);
    }
  });
  return ast.toString();
}

function prepareForm(form, { report, fresh, extraCss, styledInput, itemLayouts, hiddenStates, markResets }) {
  if (!classList(form).length) setAttr(form, 'class', fresh('lead-form'));
  const first = classList(form)[0];
  if (attr(form, 'action') || attr(form, 'method')) {
    report.count('info', 'FORM_ACTION_DROPPED', 'Taptop sends it', 'The source handler address and method are not transferred: the native form sends applications through Taptop.', describe(form));
  }

  // Hidden inputs and input submit buttons.
  walk(form, node => {
    if (node.tagName !== 'input') return;
    const type = (attr(node, 'type') || 'text').toLowerCase();
    if (type === 'hidden') {
      node.__dropped = true;
      report.count('info', 'FORM_HIDDEN_FIELD_DROPPED', 'removed', 'Hidden fields carry handler data of the source; the native form has no hidden values.', attr(node, 'name') || describe(node));
    } else if (type === 'submit' || type === 'image') {
      const button = makeElement('button', classList(node).join(' ') || fresh(`${first}-submit`), [{ name: 'type', value: 'submit' }]);
      button.childNodes = [{ nodeName: '#text', value: attr(node, 'value') || attr(node, 'alt') || 'Отправить', parentNode: button }];
      button.__sourceIndex = node.__sourceIndex;
      insertBefore(node.parentNode, button, node);
      node.__dropped = true;
    }
  });
  const dropped = [];
  walk(form, node => { if (node.__dropped) dropped.push(node); });
  for (const node of dropped) detach(node);

  // Fields.
  const controls = [];
  walk(form, node => { if (node !== form && CONTROL_TAGS.has(node.tagName)) controls.push(node); });
  const fields = [];
  const optionGroups = new Map();
  for (const control of controls) {
    if (control.tagName === 'textarea') { fields.push({ type: 'textarea', controls: [control] }); continue; }
    if (control.tagName === 'select') {
      if (attr(control, 'multiple') !== undefined) { report.add('error', 'FORM_FIELD_UNSUPPORTED', 'blocked', 'A multiple select has no native Taptop field; use a checkbox group.', describe(control)); continue; }
      fields.push({ type: 'select', controls: [control] });
      continue;
    }
    const type = (attr(control, 'type') || 'text').toLowerCase();
    if (type === 'radio' || type === 'checkbox') {
      const name = attr(control, 'name');
      const key = name ? `${type}|${name}` : `${type}|#${controls.indexOf(control)}`;
      if (!optionGroups.has(key)) { const field = { type, controls: [] }; optionGroups.set(key, field); fields.push(field); }
      optionGroups.get(key).controls.push(control);
      continue;
    }
    if (!INPUT_TYPES[type]) {
      report.add('error', 'FORM_FIELD_UNSUPPORTED', 'blocked', `An <input type="${type}"> has no native Taptop form field (supported: text, email, tel, number, date, textarea, select, radio, checkbox).`, describe(control));
      continue;
    }
    fields.push({ type: INPUT_TYPES[type].type_code, inputType: type, controls: [control] });
  }

  // Submit button.
  const buttons = [];
  walk(form, node => { if (node.tagName === 'button') buttons.push(node); });
  const submits = buttons.filter(button => !['button', 'reset'].includes((attr(button, 'type') || 'submit').toLowerCase()));
  if (!submits.length) {
    report.add('error', 'FORM_SUBMIT_MISSING', 'blocked', 'The form has no submit button; add <button type="submit"> so the native form can send.', describe(form));
    return null;
  }
  if (submits.length > 1) report.add('error', 'FORM_SUBMIT_MULTIPLE', 'blocked', 'A native Taptop form has one submit button; keep one and make the others type="button".', describe(form));
  prepareSubmit(submits[0], { first, fresh, report });

  const otherControls = field => controls.filter(control => !field.controls.includes(control));
  const qualifies = (node, field) => node && node !== form && contains(form, node)
    && !otherControls(field).some(control => contains(node, control))
    && !submits.some(button => contains(node, button))
    && !(() => { let heading = false; walk(node, inner => { if (HEADINGS.has(inner.tagName)) heading = true; }); return heading; })();
  const labelsFor = new Map();
  walk(form, node => { if (node.tagName === 'label' && attr(node, 'for')) labelsFor.set(attr(node, 'for'), node); });

  for (const field of fields) {
    try {
      if (field.type === 'radio' || field.type === 'checkbox') prepareOptionsField(field, { qualifies, labelsFor, fresh, report, extraCss, styledInput, itemLayouts, markResets });
      else prepareSingleField(field, { qualifies, labelsFor, fresh, report });
    } catch (error) {
      if (error.code !== 'FORM_LAYOUT') throw error;
      report.add('error', 'FORM_LAYOUT', 'blocked', error.message, describe(field.controls[0]));
    }
  }

  // Other elements inside the form keep their own layers.
  walk(form, node => {
    if (node === form || kindOf(node)) return;
    if (node.tagName === 'fieldset' || (node.tagName === 'label' && children(node).length)) setAttr(node, 'data-taptop-kind', 'container');
    else if (node.tagName === 'legend' || node.tagName === 'label') setAttr(node, 'data-taptop-kind', 'text');
  });

  // Success and error states: marked children of the form, or generated.
  const stateOf = node => {
    const marked = (attr(node, 'data-form-state') || '').toLowerCase();
    if (marked === 'success' || marked === 'error') return marked;
    if (kindOf(node) || controls.some(control => contains(node, control)) || submits.some(button => contains(node, button))) return null;
    const names = classList(node).join(' ');
    if (/(^|[-_\s])(success|thanks?|thank-you|done|sent)($|[-_\s])/i.test(names)) return 'success';
    if (/(^|[-_\s])(error|fail|failure)($|[-_\s])/i.test(names)) return 'error';
    return null;
  };
  const states = { success: null, error: null };
  for (const child of children(form)) {
    const state = stateOf(child);
    if (state && !states[state]) states[state] = child;
  }
  const box = makeElement('div', fresh(`${first}-box`));
  const name = clean(attr(form, 'name') || attr(form, 'aria-label') || attr(form, 'data-form-name'))
    || (() => { let heading = ''; walk(form, node => { if (!heading && HEADINGS.has(node.tagName)) heading = clean(textOf(node)); }); return heading; })()
    || 'Заявка с сайта';
  setAttr(box, 'data-taptop-kind', 'form');
  setAttr(box, 'data-taptop-form', JSON.stringify({ name: name.slice(0, 80) }));
  insertBefore(form.parentNode, box, form);
  append(box, form);
  setAttr(form, 'data-taptop-kind', 'form-state');
  for (const [state, kind, text] of [['success', 'form-success', DEFAULT_SUCCESS], ['error', 'form-failure', DEFAULT_FAILURE]]) {
    let node = states[state];
    if (!node) {
      node = makeElement('div', fresh(`${first}__${state}`));
      const paragraph = makeElement('p', fresh(`${first}__${state}-text`));
      paragraph.childNodes = [{ nodeName: '#text', value: text, parentNode: paragraph }];
      append(node, paragraph);
      report.count('info', 'FORM_STATE_GENERATED', 'default text', 'The source shows no message after sending; the form got Taptop\'s success and error states with a default text, editable in the editor.', `${first}: ${state}`);
    }
    else {
      // A state holding bare text gets a text element: a Taptop state is a container.
      node.childNodes = node.childNodes.map(child => {
        if (child.nodeName !== '#text' || !child.value.trim()) return child;
        const paragraph = makeElement('p', fresh(`${classList(node)[0] || `${first}__${state}`}-text`));
        paragraph.childNodes = [{ nodeName: '#text', value: child.value.trim(), parentNode: paragraph }];
        paragraph.parentNode = node;
        return paragraph;
      });
    }
    setAttr(node, 'data-taptop-kind', kind);
    hiddenStates.push(...classList(node));
    append(box, node);
  }
  return { boxClass: classList(box)[0], fields: fields.length };
}

function prepareSubmit(button, { first, fresh, report }) {
  setAttr(button, 'data-taptop-kind', 'form-submit');
  setAttr(button, 'type', 'submit');
  setAttr(button, 'class', [...classList(button), fresh(`${first}-submit`)].join(' '));
  if (!children(button).length) return;
  // Text runs beside an icon become their own text element.
  button.childNodes = button.childNodes.map(child => {
    if (child.nodeName !== '#text' || !child.value.trim()) return child;
    const span = makeElement('span', fresh(`${classList(button)[0]}__text`));
    span.childNodes = [{ nodeName: '#text', value: child.value.trim(), parentNode: span }];
    span.parentNode = button;
    return span;
  });
  const texts = children(button).filter(child => child.tagName !== 'svg' && clean(textOf(child)));
  if (texts.length !== 1 || children(button).some(child => child.tagName !== 'svg' && !texts.includes(child))) {
    report.add('error', 'FORM_SUBMIT_CONTENT', 'blocked', 'The submit button holds one text and, optionally, SVG icons.', describe(button));
    return;
  }
  setAttr(texts[0], 'data-taptop-kind', 'form-submit-text');
}

function fieldSpec(field, name, extra = {}) {
  const control = field.controls[0];
  const required = field.controls.some(item => attr(item, 'required') !== undefined);
  const fallback = DEFAULT_NAMES[field.type] || 'Поле';
  const title = (clean(name) || clean(attr(control, 'placeholder')) || clean(attr(control, 'aria-label')) || fallback).slice(0, 80);
  if (field.type === 'textarea') return { widget: 'tt_form_textarea', type_id: 2, type_field: 'textarea', name: title, required };
  if (field.type === 'select') return { widget: 'tt_form_select', type_id: 3, name: title, required, ...extra };
  if (field.type === 'radio') return { widget: 'tt_form_radio_group', type_id: 8, name: title, required, ...extra };
  if (field.type === 'checkbox') return { widget: 'tt_form_checkbox_group', type_id: 5, name: title, required, ...extra };
  const type = INPUT_TYPES[field.inputType];
  const spec = { widget: type.widget, type_id: type.type_id, type_code: type.type_code, validator: type.validator, name: title, required, maxlength: Number(attr(control, 'maxlength')) || 256 };
  if (type.htmlType) spec.htmlType = type.htmlType;
  // A phone placeholder written as a mask (+7 (___) ___-__-__) becomes Taptop's input mask.
  const placeholder = attr(control, 'placeholder') || '';
  if (type.type_code === 'phone' && /_/.test(placeholder) && /^[+\d\s()_-]+$/.test(placeholder)) spec.mask = placeholder;
  return spec;
}

function layoutError(message) {
  const error = new Error(message);
  error.code = 'FORM_LAYOUT';
  return error;
}

function markError(group, fresh) {
  let error = null;
  walk(group, node => {
    if (!error && node !== group && !kindOf(node) && !CONTROL_TAGS.has(node.tagName) && /(^|[-_])(error|invalid)/i.test(classList(node).join(' ')) && !children(node).length) error = node;
  });
  if (!error) {
    error = makeElement('div', fresh(`${classList(group)[0]}__error`));
    error.childNodes = [{ nodeName: '#text', value: DEFAULT_ERROR, parentNode: error }];
    append(group, error);
  } else if (!clean(textOf(error))) {
    error.childNodes = [{ nodeName: '#text', value: DEFAULT_ERROR, parentNode: error }];
  }
  setAttr(error, 'data-taptop-kind', 'form-error');
}

// A run of text directly inside an element becomes its own span.
function wrapDirectText(node, className) {
  let wrapped = null;
  node.childNodes = node.childNodes.map(child => {
    if (child.nodeName !== '#text' || !child.value.trim()) return child;
    const span = makeElement('span', className);
    span.childNodes = [{ nodeName: '#text', value: child.value.trim(), parentNode: span }];
    span.parentNode = node;
    wrapped = wrapped || span;
    return span;
  });
  return wrapped;
}

function prepareSingleField(field, { qualifies, labelsFor, fresh }) {
  const control = field.controls[0];
  const controlKind = { textarea: 'form-textarea', select: 'form-select' }[field.type] || 'form-input';
  if (!classList(control).length) setAttr(control, 'class', fresh(`${classList(control.parentNode)[0] || 'form'}__${control.tagName}`));
  let group = null;
  let label = null;
  const wrapping = (() => { for (let node = control.parentNode; node && node.tagName !== 'form'; node = node.parentNode) if (node.tagName === 'label') return node; return null; })();
  if (wrapping && qualifies(wrapping, field)) {
    group = wrapping;
    label = wrapDirectText(wrapping, fresh(`${classList(wrapping)[0] || 'field'}__label`));
    if (!label) label = children(wrapping).find(child => !contains(child, control) && clean(textOf(child)));
  } else {
    const forLabel = attr(control, 'id') ? labelsFor.get(attr(control, 'id')) : null;
    if (forLabel) {
      const common = lowestCommonAncestor([forLabel, control]);
      if (qualifies(common, field)) { group = common; label = forLabel; }
      else if (forLabel.parentNode === control.parentNode) { group = wrap([forLabel, control], makeElement('div', fresh(`${classList(control)[0]}-field`))); label = forLabel; }
    }
    if (!group && qualifies(control.parentNode, field)) {
      group = control.parentNode;
      label = children(group).find(child => child !== control && !CONTROL_TAGS.has(child.tagName) && clean(textOf(child)) && !children(child).some(inner => CONTROL_TAGS.has(inner.tagName)));
    }
    if (!group) group = wrap([control], makeElement('div', fresh(`${classList(control)[0]}-field`)));
  }
  if (!classList(group).length) setAttr(group, 'class', fresh(`${classList(control)[0]}-field`));
  if (label && !contains(group, label)) label = null;
  if (label && label.tagName === 'label' && !classList(label).length) setAttr(label, 'class', fresh(`${classList(group)[0]}__label`));
  if (label) setAttr(label, 'data-taptop-kind', 'form-label');
  setAttr(control, 'data-taptop-kind', controlKind);
  const extra = {};
  if (field.type === 'select') {
    const options = children(control).flatMap(child => (child.tagName === 'optgroup' ? children(child) : [child])).filter(child => child.tagName === 'option');
    extra.options = options.map(option => clean(textOf(option)) || clean(attr(option, 'value')) || '—');
    extra.selected = Math.max(0, options.findIndex(option => attr(option, 'selected') !== undefined));
  }
  setAttr(group, 'data-taptop-kind', 'form-field');
  setAttr(group, 'data-taptop-form', JSON.stringify(fieldSpec(field, label ? textOf(label) : '', extra)));
  markError(group, fresh);
}

function prepareOptionsField(field, { qualifies, labelsFor, fresh, report, extraCss, styledInput, itemLayouts, markResets }) {
  const items = field.controls.map(input => {
    for (let node = input.parentNode; node && node.tagName !== 'form'; node = node.parentNode) if (node.tagName === 'label') return node;
    const forLabel = attr(input, 'id') ? labelsFor.get(attr(input, 'id')) : null;
    if (forLabel && forLabel.parentNode === input.parentNode) {
      const item = wrap([input, forLabel], makeElement('label', fresh(`${classList(forLabel)[0] || 'option'}-item`)));
      forLabel.tagName = 'span';
      forLabel.nodeName = 'span';
      forLabel.attrs = forLabel.attrs.filter(item => item.name !== 'for');
      if (!classList(forLabel).length) setAttr(forLabel, 'class', fresh(`${classList(item)[0]}__text`));
      return item;
    }
    const item = wrap([input], makeElement('label', fresh(`${classList(input)[0] || 'option'}-item`)));
    const span = makeElement('span', fresh(`${classList(item)[0]}__text`));
    span.childNodes = [{ nodeName: '#text', value: attr(input, 'value') || DEFAULT_NAMES[field.type], parentNode: span }];
    append(item, span);
    return item;
  });
  if (new Set(items).size !== items.length) throw layoutError('Every radio button or checkbox needs its own <label>.');
  for (const item of items) if (!classList(item).length) setAttr(item, 'class', fresh(`${classList(item.parentNode)[0] || 'form'}__option`));

  // The list of items: their common parent, or a new wrapper around siblings.
  let list = items.length > 1 ? lowestCommonAncestor(items) : items[0].parentNode;
  const listHasOther = node => children(node).some(child => !items.includes(child));
  if (!qualifies(list, field) || (items.length > 1 && items.some(item => item.parentNode !== list)) || listHasOther(list)) {
    if (!items.every(item => item.parentNode === items[0].parentNode)) throw layoutError('The options of one radio or checkbox group must sit side by side in one container.');
    list = wrap(items, makeElement('div', fresh(`${classList(items[0])[0]}-list`)));
    report.count('info', 'FORM_OPTIONS_WRAPPED', 'list added', 'Taptop keeps the options of a group in their own list layer; a neutral wrapper was added around them.', classList(list)[0]);
  }
  // The field group: the list's parent when it holds only this field, or a new wrapper.
  let group = list.parentNode;
  let title = null;
  if (qualifies(group, field)) {
    title = children(group).find(child => child !== list && clean(textOf(child)) && !children(child).some(inner => CONTROL_TAGS.has(inner.tagName)));
  } else {
    group = wrap([list], makeElement('div', fresh(`${classList(list)[0]}-field`)));
  }
  if (!classList(group).length) setAttr(group, 'class', fresh(`${classList(list)[0]}-field`));
  if (title) {
    if (!classList(title).length) setAttr(title, 'class', fresh(`${classList(group)[0]}__label`));
    setAttr(title, 'data-taptop-kind', 'form-label');
  }
  setAttr(list, 'data-taptop-kind', 'form-options');

  // Items: the first is the template, its parts get their fixed roles.
  const options = [];
  items.forEach((item, index) => {
    const input = field.controls[index];
    const text = wrapDirectText(item, fresh(`${classList(item)[0]}__text`))
      || children(item).find(child => child !== input && clean(textOf(child)));
    options.push(clean(text ? textOf(text) : attr(input, 'value')) || `${DEFAULT_NAMES[field.type]} ${index + 1}`);
    if (!text) throw layoutError('An option needs its visible text.');
    // Every item gets the parts of the native item, so the preview shows each
    // like Taptop; the compiler builds only the first one and repeats it from data.
    setAttr(item, 'data-taptop-kind', index ? 'form-option-copy' : 'form-option');
    if (!classList(input).length) setAttr(input, 'class', fresh(`${classList(item)[0]}__input`));
    setAttr(input, 'data-taptop-kind', 'form-check');
    let mark = children(item).find(child => child !== input && child !== text && !clean(textOf(child)) && !CONTROL_TAGS.has(child.tagName));
    if (mark) {
      // The source draws its own box. Taptop's mark layer has no children, so
      // an icon goes in CSS (a background image of the checked state).
      if (children(mark).length) throw layoutError('A radio or checkbox mark must be one empty element; draw its icon with CSS (background-image), not with elements inside.');
      if (!classList(mark).length) setAttr(mark, 'class', fresh(`${classList(item)[0]}__mark`));
      if (!markResets.some(pair => pair.mark === classList(mark)[0] && pair.item === classList(item)[0])) markResets.push({ item: classList(item)[0], mark: classList(mark)[0] });
    }
    if (!mark) {
      mark = makeElement('span', fresh(`${classList(item)[0]}__mark`));
      insertBefore(item, mark, children(item)[children(item).indexOf(input) + 1] || null);
      const own = styledInput(input);
      if (own) {
        // The source draws the box on the input itself (appearance: none): keep
        // it visible and hide Taptop's own mark.
        extraCss.push(`.${classList(mark)[0]} { display: none; }`);
        if (!own.display) {
          const shown = fresh(`${classList(input)[0]}--shown`);
          setAttr(input, 'class', [...classList(input), shown].join(' '));
          extraCss.push(`.${shown} { display: inline-block; }`);
        }
      } else {
        // The source shows the browser's own control. Taptop hides it and draws
        // a 14 px mark that turns its accent blue when checked; the source look
        // is the browser control, so it stays visible with the browser margins
        // and Taptop's mark is hidden (live import 2026-12-07).
        extraCss.push(`.${classList(mark)[0]} { display: none; }`);
        const shown = fresh(`${classList(input)[0]}--shown`);
        setAttr(input, 'class', [...classList(input), shown].join(' '));
        const margin = field.type === 'radio' ? '3px 3px 0 5px' : '3px 3px 3px 4px';
        extraCss.push(`.${shown} { display: inline-block; margin: ${margin}; }`);
        if (!index) report.count('info', 'FORM_BROWSER_CHECK_KEPT', 'browser control', 'The source shows the browser radio button or checkbox; it stays visible and Taptop\'s own mark is hidden, so the box looks as in the source.', classList(input)[0]);
      }
    }
    setAttr(mark, 'data-taptop-kind', 'form-check-mark');
    if (!classList(text).length) setAttr(text, 'class', fresh(`${classList(item)[0]}__text`));
    setAttr(text, 'data-taptop-kind', 'form-option-text');
    if (index) return;
    // A label with a link (consent to the privacy policy) cannot be an option
    // text: Taptop fills it from the option value. The visible text with its link
    // becomes a rich text beside the item and the bound text is hidden, as the
    // native consent checkboxes do.
    if (children(text).length && field.controls.length === 1) {
      const visible = makeElement('div', fresh(`${classList(text)[0]}-rich`));
      visible.childNodes = text.childNodes;
      for (const child of visible.childNodes) child.parentNode = visible;
      setAttr(visible, 'data-taptop-kind', 'rich-text');
      text.childNodes = [{ nodeName: '#text', value: options[0], parentNode: text }];
      const hidden = fresh(`${classList(text)[0]}--bound`);
      setAttr(text, 'class', [...classList(text), hidden].join(' '));
      extraCss.push(`.${hidden} { display: none; }`);
      insertBefore(list, visible, children(list)[children(list).indexOf(item) + 1] || null);
      // The text now sits beside the item in the list: the list takes the
      // item's row layout and type, so box and text stay on one line.
      if (classList(item).length) {
        const layout = fresh(`${classList(list)[0]}--row`);
        setAttr(list, 'class', [...classList(list), layout].join(' '));
        itemLayouts.push({ classes: classList(item).filter(name => name !== layout), target: layout });
      }
      report.count('info', 'FORM_CONSENT_TEXT', 'text beside the box', 'A checkbox label with a link became a rich text beside the box; clicking the text no longer toggles the box.', classList(visible)[0]);
    } else if (children(text).length) {
      report.add('warning', 'FORM_OPTION_MARKUP', 'plain text', 'Option texts are plain values in Taptop; formatting and links inside them are dropped.', describe(text));
    }
  });
  if (field.controls.some(input => attr(input, 'checked') !== undefined)) {
    report.count('info', 'FORM_DEFAULT_CHECK_DROPPED', 'unchecked', 'Options of a native group start unchecked; a pre-selected option of the source is not kept.', classList(items[0])[0]);
  }
  setAttr(group, 'data-taptop-kind', 'form-field');
  setAttr(group, 'data-taptop-form', JSON.stringify(fieldSpec(field, title ? textOf(title) : '', { options })));
  markError(group, fresh);
}

// The form's placement (margin, width, flex and grid item values, position)
// moves from its own classes to the widget wrapper class, media by media.
function splitBoxCss(cssText, boxes, report) {
  let ast;
  try { ast = postcss.parse(cssText); } catch { return cssText; }
  let moved = 0;
  ast.walkRules(rule => {
    for (const { classes, box } of boxes) {
      const owns = rule.selectors.every(selector => { const match = /^(?:form)?\.(-?[_a-zA-Z][_a-zA-Z0-9-]*)$/.exec(selector.trim()); return match && classes.includes(match[1]); });
      if (!owns) continue;
      const outer = (rule.nodes || []).filter(node => node.type === 'decl' && OUTER_PROPERTIES.test(node.prop));
      if (!outer.length) continue;
      const target = postcss.rule({ selector: `.${box}` });
      for (const decl of outer) { decl.remove(); target.append(decl); }
      rule.after(target);
      if (!(rule.nodes || []).length) rule.remove();
      moved += outer.length;
      break;
    }
  });
  if (moved) report.count('info', 'FORM_PLACEMENT_MOVED', 'on the widget', 'The form\'s size and placement in its parent moved to the Form widget wrapper; its look and inner layout stay on the form itself.', boxes.map(item => item.box).join(', '));
  return ast.toString();
}

module.exports = { prepareForms, FORM_LEAF_KINDS, INPUT_TYPES };
