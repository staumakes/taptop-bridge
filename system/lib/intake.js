const { isSafeRelativePath } = require('./html-ir-contract');
const { libraryProblem } = require('./custom-embed-code');

const MODES = new Set(['figma-with-kit', 'figma-without-kit', 'ai-generated', 'html']);
const EVIDENCE = ['foundations', 'components', 'responsive-variants', 'assets', 'states'];
const INTERACTION_BEHAVIORS = new Set(['accordion', 'tabs', 'menu', 'compare', 'swiper', 'reveal', 'form', 'custom', 'unsupported']);

function issue(code, message) { return { code, message }; }
function isFigmaUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && (url.hostname === 'figma.com' || url.hostname.endsWith('.figma.com'));
  } catch { return false; }
}

function validateIntake(intake) {
  const errors = [];
  const warnings = [];
  const mode = intake?.sourceType;
  if (intake?.schemaVersion !== 1) errors.push(issue('UNSUPPORTED_INTAKE_SCHEMA', 'Поддерживается только intake schemaVersion 1.'));
  if (!MODES.has(mode)) errors.push(issue('INVALID_SOURCE_TYPE', 'sourceType должен быть figma-with-kit, figma-without-kit, ai-generated или html.'));

  if (mode === 'ai-generated') {
    const ai = intake?.ai || {};
    if (typeof ai.brief !== 'string' || !ai.brief.trim()) errors.push(issue('MISSING_BRIEF', 'Для AI-дизайна нужен краткий brief.'));
    if (typeof ai.visualDirection !== 'string' || !ai.visualDirection.trim() || ai.approved !== true) {
      errors.push(issue('MISSING_APPROVED_DIRECTION', 'Для AI-дизайна нужно подтверждённое визуальное направление.'));
    }
    // The design prototype and its interactive pieces: every slider, before/after,
    // accordion, tabs, menu or scroll animation must reach Taptop as a generated
    // behavior, or be named UNSUPPORTED. The build checks the list against the page.
    if (ai.prototype !== undefined && (typeof ai.prototype !== 'string' || !isSafeRelativePath(ai.prototype) || !ai.prototype.endsWith('.html'))) {
      errors.push(issue('INVALID_AI_PROTOTYPE', 'ai.prototype — безопасный относительный путь от папки проекта к .html прототипа с этапа дизайна.'));
    }
    if (ai.prototype === undefined) warnings.push(issue('MISSING_AI_PROTOTYPE', 'Укажите ai.prototype — HTML прототипа с этапа дизайна: сборка сверит, что его интерактив не потерян.'));
    if (ai.interactions !== undefined) {
      const list = Array.isArray(ai.interactions) ? ai.interactions : [null];
      if (list.some(item => !item || typeof item !== 'object' || Array.isArray(item)
        || !/^\.[_a-zA-Z-][_a-zA-Z0-9-]*$/.test(item.selector || '')
        || !INTERACTION_BEHAVIORS.has(item.behavior)
        || typeof item.what !== 'string' || !item.what.trim())) {
        errors.push(issue('INVALID_AI_INTERACTIONS', `ai.interactions — массив { selector: ".класс", what: "что делает", behavior: ${[...INTERACTION_BEHAVIORS].join(' | ')} }.`));
      }
    }
  }

  if (mode === 'figma-with-kit' || mode === 'figma-without-kit') {
    const figma = intake?.figma || {};
    if (!isFigmaUrl(figma.fileUrl)) errors.push(issue('MISSING_FIGMA_FILE', 'Укажите HTTPS-ссылку на Figma-файл в figma.fileUrl.'));
    if (!Array.isArray(figma.screens) || figma.screens.length === 0 || figma.screens.some(item => typeof item !== 'string' || !item.trim())) {
      errors.push(issue('MISSING_SCREENS', 'Укажите хотя бы один экран в figma.screens.'));
    }
    if (mode === 'figma-with-kit') {
      if (!['same-file', 'separate-file'].includes(figma.uiKit?.location)) {
        errors.push(issue('MISSING_UI_KIT_LOCATION', 'Для Figma с UI kit укажите figma.uiKit.location: same-file или separate-file.'));
      }
      if (figma.uiKit?.location === 'separate-file' && !isFigmaUrl(figma.uiKit?.fileUrl)) {
        errors.push(issue('MISSING_UI_KIT_FILE', 'Для отдельного UI kit укажите HTTPS-ссылку figma.uiKit.fileUrl.'));
      }
    }
    if (mode === 'figma-without-kit') {
      if (intake?.foundationStrategy !== 'extract-from-screens') {
        errors.push(issue('MISSING_FOUNDATION_STRATEGY', 'Для Figma без UI kit укажите foundationStrategy: extract-from-screens.'));
      }
      warnings.push(issue('MISSING_UI_KIT', 'UI kit не найден: foundations и компоненты нужно извлечь из экранов и отметить недостающие значения.'));
    }
  }

  if (mode === 'html') {
    const html = intake?.html || {};
    if (typeof html.entry !== 'string' || !isSafeRelativePath(html.entry) || !html.entry.endsWith('.html')) {
      errors.push(issue('INVALID_HTML_ENTRY', 'html.entry должен быть безопасным относительным путём к .html-файлу.'));
    }
    if (!Array.isArray(html.stylesheets) || html.stylesheets.length === 0 || html.stylesheets.some(file => typeof file !== 'string' || !isSafeRelativePath(file) || !file.endsWith('.css'))) {
      errors.push(issue('MISSING_STYLESHEETS', 'html.stylesheets должен содержать хотя бы один безопасный относительный путь к .css-файлу.'));
    }
  }

  // Swiper options from the source script (Swiper's option names); the
  // normalizer checks which of them the generated slider reproduces.
  if ((mode === 'html' || mode === 'ai-generated') && intake?.html?.sliders !== undefined) {
    const html = intake.html;
    const sliders = Array.isArray(html.sliders) ? html.sliders : [null];
    const bad = sliders.some(item => !item || typeof item !== 'object' || Array.isArray(item)
      || !/^\.[_a-zA-Z-][_a-zA-Z0-9-]*$/.test(item.selector || '')
      || (item.source !== undefined && (typeof item.source !== 'string' || !isSafeRelativePath(item.source)))
      || ['spaceBetween', 'initialSlide', 'speed'].some(key => item[key] !== undefined && !(typeof item[key] === 'number' && item[key] >= 0))
      || (item.breakpoints !== undefined && (!item.breakpoints || typeof item.breakpoints !== 'object' || Array.isArray(item.breakpoints))));
    const selectors = sliders.map(item => item?.selector);
    if (bad || new Set(selectors).size !== selectors.length) {
      errors.push(issue('INVALID_SLIDER_OPTIONS', 'html.sliders — массив { selector: ".класс-swiper", …опции Swiper } с уникальными селекторами из одного класса и неотрицательными числами.'));
    }
  }

  // Scripts written for this page: whatever has no ready Bridge behavior (a
  // filter, a calculator, GSAP, a map). Any source may have them.
  if (intake?.customCode !== undefined) {
    const list = Array.isArray(intake.customCode) ? intake.customCode : [null];
    const seen = new Set();
    for (const item of list) {
      const key = `${item?.selector} ${item?.script}`;
      if (!item || typeof item !== 'object' || Array.isArray(item) || seen.has(key)
        || !/^\.[_a-zA-Z-][_a-zA-Z0-9-]*$/.test(item.selector || '')
        || typeof item.what !== 'string' || !item.what.trim()
        || typeof item.script !== 'string' || !isSafeRelativePath(item.script) || !item.script.endsWith('.js')
        || (item.libraries !== undefined && (!Array.isArray(item.libraries) || item.libraries.some(url => typeof url !== 'string' || libraryProblem(url))))) {
        errors.push(issue('INVALID_CUSTOM_CODE', 'customCode — массив { selector: ".класс", what: "что делает", script: "input/<имя>/custom/<файл>.js", libraries: ["https://…"] } без повторов; библиотеки по https, с CDN — с точной версией.'));
        break;
      }
      seen.add(key);
    }
  }

  return { valid: errors.length === 0, mode: MODES.has(mode) ? mode : null, requiredEvidence: MODES.has(mode) ? EVIDENCE : [], errors, warnings };
}

module.exports = { validateIntake, INTERACTION_BEHAVIORS };
