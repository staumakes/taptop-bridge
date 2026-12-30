// Read-only check of the meaning stage of a page: content/<page>/00…05 stage
// files with their front matter, the wireframes, and which stage comes next.
// The front matter of the stage files is the one source of truth; this check
// never writes anything.
const fs = require('node:fs');
const path = require('node:path');

const STAGES = [
  { id: '00', file: '00-brief.md', decision: false },
  { id: '01', file: '01-facts.md', decision: false },
  { id: '02', file: '02-research.md', decision: false },
  { id: '03', file: '03-messages.md', decision: true },
  { id: '04', file: '04-structure.md', decision: false },
  { id: '05', file: '05-texts.md', decision: true }
];
const INPUTS = { '01': ['00'], '02': ['00', '01'], '03': ['00', '01', '02'], '04': ['03'], '05': ['04'] };
const STATUSES = ['draft', 'ready', 'proposed', 'approved', 'stale'];
const DECISION_STATUSES = ['draft', 'proposed', 'approved', 'stale'];
const PAGE_NAME = /^[a-z0-9][a-z0-9-]*$/;
const ALLOWED_ENTRIES = new Set([...STAGES.map(stage => stage.file), '06-design.md', 'wireframes', 'archive']);
const QUESTION_LIMIT = 40;

function unquote(value) {
  const trimmed = value.trim();
  return /^(["']).*\1$/.test(trimmed) ? trimmed.slice(1, -1) : trimmed;
}

// Front matter is a flat `key: value` block between the first two `---` lines.
function parseFrontMatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!match) return null;
  const fields = {};
  for (const line of match[1].split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const pair = /^([a-z_]+):\s*(.*)$/.exec(line);
    if (pair) fields[pair[1]] = unquote(pair[2].replace(/\s+#.*$/, ''));
  }
  return { fields, body: text.slice(match[0].length) };
}

function parseDependencies(value) {
  const result = {};
  if (!value) return result;
  for (const part of value.split(',').map(item => item.trim()).filter(Boolean)) {
    const pair = /^(\d{2}):(\d+)$/.exec(part);
    if (!pair) return null;
    result[pair[1]] = Number(pair[2]);
  }
  return result;
}

// Numbers as a reader sees them: «1 490», «30–90», «18». Digits glued to letters
// (A1, H1, route-a2) and leading list markers are not claims.
function numbersIn(text) {
  const found = new Set();
  const cleaned = text
    .replace(/^---[\s\S]*?\n---\n/, '')
    .replace(/^\s*(?:#+\s*)?(?:[-*]\s+)?(?:\d+[.)]\s+)?/gm, ' ')
    .replace(/[  ]/g, ' ');
  for (const match of cleaned.matchAll(/(?<![\p{L}\d_-])\d{1,3}(?:[ ]\d{3})+(?![\p{L}\d])|(?<![\p{L}\d_-])\d+(?:[.,]\d+)?(?![\p{L}\d])/gu)) {
    found.add(match[0].replace(/ /g, '').replace(',', '.'));
  }
  return found;
}

// Page copy of 05: service sections, button lines and microcopy are left out,
// because a CTA line may repeat on purpose.
const SERVICE_SECTION = /^##\s+(?:Голос|SEO|Было|Что я добавил|Вопросы к вам)/;
function pageCopy(body) {
  const kept = [];
  let skipping = false;
  for (const line of body.split(/\r?\n/)) {
    if (/^##\s/.test(line)) skipping = SERVICE_SECTION.test(line);
    if (skipping || /^\s*\*?\*?Тест незнакомца/.test(line) || /^\s*\*\*\[/.test(line) || /^\s*\*[^*].*\*\s*$/.test(line) || /^\*\*Утверждено/.test(line)) continue;
    kept.push(line);
  }
  return kept.join('\n');
}

const STOP_WORDS = new Set('и в во на с со к ко по о об от до за из у не ни а но да же ли что как это для при без под над про то так все всё вы мы он она они его её их ваш ваша ваше ваши наш наша наше наши или'.split(' '));

// Three-word phrases repeated three times or more in the page copy.
function repeatedPhrases(text, minimum = 3) {
  const words = text.toLowerCase().replace(/ё/g, 'е').match(/[\p{L}\d]+/gu) || [];
  const counts = new Map();
  for (let index = 0; index + 2 < words.length; index++) {
    const gram = words.slice(index, index + 3);
    if (gram.every(word => STOP_WORDS.has(word)) || !gram.some(word => word.length >= 5)) continue;
    const key = gram.join(' ');
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts].filter(([, count]) => count >= minimum).sort((left, right) => right[1] - left[1]);
}

// Plain-language checks on the 05 page copy: cheap hints the agent fixes
// before the user reads the texts. They name the exact lines, so the fix pass
// touches only those.
const LONG_SENTENCE_WORDS = 25;
const LONG_HEADLINE_WORDS = 12;
const JARGON = [
  'cta', 'конверси', 'оффер', 'лидогенерац', 'сегмент', 'клиентоориентирован', 'синерги', 'экосистем',
  'инновацион', 'уникальн', 'индивидуальный подход', 'широкий спектр', 'высококачествен', 'комплексн',
  'оптимальн', 'в рамках', 'осуществля', 'является', 'являются', 'данный', 'данная', 'данное', 'посредством'
];

function plain(line) {
  return line.replace(/^\s*(?:#+|[-*]|\d+\.)\s+/, '').replace(/\*\*|__|`/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').trim();
}

function wordCount(text) {
  return (text.match(/[\p{L}\d]+/gu) || []).length;
}

function short(text) {
  return text.length > 70 ? `${text.slice(0, 67)}…` : text;
}

function clarityIssues(copy) {
  const lines = copy.split(/\r?\n/);
  const headlines = lines.filter(line => /^#\s/.test(line) && !/^#\s+05\./.test(line)).map(plain);
  const firstHeadline = headlines[0];
  const longHeadlines = headlines.filter(line => wordCount(line) > LONG_HEADLINE_WORDS);
  const longSentences = [];
  const jargon = new Map();
  for (const raw of lines) {
    if (/^\s*\|?\s*-{3}/.test(raw) || /^---/.test(raw) || /^#\s/.test(raw)) continue;
    const cells = raw.includes('|') ? raw.split('|') : [raw];
    for (const cell of cells) {
      const text = plain(cell);
      if (!text) continue;
      for (const sentence of text.split(/(?<=[.!?…])\s+/)) if (wordCount(sentence) > LONG_SENTENCE_WORDS) longSentences.push(sentence);
      const lower = ` ${text.toLowerCase().replace(/ё/g, 'е')}`;
      for (const word of JARGON) if (new RegExp(`[^\\p{L}]${word}`, 'u').test(lower)) jargon.set(word, (jargon.get(word) || 0) + 1);
    }
  }
  return { firstHeadline, longHeadlines, longSentences, jargon: [...jargon.keys()] };
}

function isGray(hex) {
  const value = hex.length === 4 ? hex.slice(1).split('').map(c => c + c) : [hex.slice(1, 3), hex.slice(3, 5), hex.slice(5, 7)];
  return value[0].toLowerCase() === value[1].toLowerCase() && value[1].toLowerCase() === value[2].toLowerCase();
}

function wireframeIssues(file, relative, add) {
  const html = fs.readFileSync(file, 'utf8');
  if (/(?:src|href)\s*=\s*["']?\s*(?:https?:)?\/\//i.test(html) || /@import\s+(?:url\()?["']?(?:https?:)?\/\//i.test(html) || /url\(\s*["']?(?:https?:)?\/\//i.test(html)) {
    add('error', 'CONTENT_WIREFRAME_EXTERNAL', relative, 'The wireframe loads an external file; keep everything embedded and use labelled image slots.');
  }
  const colors = [];
  for (const match of html.matchAll(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g)) if (!isGray(match[0])) colors.push(match[0]);
  for (const match of html.matchAll(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/g)) if (!(match[1] === match[2] && match[2] === match[3])) colors.push(match[0]);
  for (const match of html.matchAll(/hsla?\(\s*[\d.]+(?:deg)?\s*,\s*([\d.]+)%/g)) if (Number(match[1]) !== 0) colors.push(match[0]);
  if (colors.length) add('warning', 'CONTENT_WIREFRAME_COLOR', relative, `Colours outside the gray scale: ${[...new Set(colors)].slice(0, 5).join(', ')}. Colour is decided at the design stage.`);
}

function contentCheck(projectRoot, page) {
  const issues = [];
  const add = (level, code, file, message) => issues.push({ level, code, path: file, message });
  if (!page || !PAGE_NAME.test(page)) throw new Error('--page must be a page name such as home or pricing');
  const relativePage = `content/${page}`;
  const pageDir = path.join(projectRoot, 'content', page);
  if (!fs.existsSync(pageDir) || !fs.statSync(pageDir).isDirectory()) {
    add('error', 'CONTENT_PAGE_MISSING', relativePage, 'The page has no meaning-stage folder yet; start with 00-brief.md.');
    return { ok: false, page, stages: [], current: { stage: '00', action: 'write', message: 'Start the brief (00-brief.md).' }, issues };
  }

  for (const entry of fs.readdirSync(pageDir)) {
    if (entry.startsWith('.') || ALLOWED_ENTRIES.has(entry)) continue;
    add('warning', 'CONTENT_EXTRA_FILE', `${relativePage}/${entry}`, 'Only the six stage files, 06-design.md, wireframes/ and archive/ belong here; move superseded files to archive/.');
  }

  const stages = {};
  for (const stage of STAGES) {
    const file = path.join(pageDir, stage.file);
    const relative = `${relativePage}/${stage.file}`;
    if (!fs.existsSync(file)) continue;
    const parsed = parseFrontMatter(fs.readFileSync(file, 'utf8'));
    const record = { stage: stage.id, file: relative, status: null, revision: null, dependsOn: {}, body: parsed ? parsed.body : '' };
    stages[stage.id] = record;
    if (!parsed) { add('error', 'CONTENT_FRONTMATTER_INVALID', relative, 'The stage file has no front matter.'); continue; }
    const { fields } = parsed;
    const problems = [];
    if (fields.stage !== stage.id) problems.push(`stage must be ${stage.id}`);
    if (!STATUSES.includes(fields.status)) problems.push(`status must be one of ${STATUSES.join(', ')}`);
    if (!/^[1-9]\d*$/.test(fields.revision || '')) problems.push('revision must be a positive whole number');
    const dependsOn = parseDependencies(fields.depends_on);
    if (dependsOn === null) problems.push('depends_on must look like "00:1, 01:2"');
    if (problems.length) { add('error', 'CONTENT_FRONTMATTER_INVALID', relative, problems.join('; ')); }
    record.status = STATUSES.includes(fields.status) ? fields.status : null;
    record.revision = /^[1-9]\d*$/.test(fields.revision || '') ? Number(fields.revision) : null;
    record.dependsOn = dependsOn || {};
    record.fields = fields;
    if (stage.decision && record.status && !DECISION_STATUSES.includes(record.status)) {
      add('error', 'CONTENT_STATUS_INVALID', relative, `Stage ${stage.id} needs the user's decision: draft, proposed, approved or stale, never ready.`);
    }
    if (record.status === 'approved' && (!fields.approved || !['user', 'delegated'].includes(fields.approved_by) || !fields.approval_quote)) {
      add('error', 'CONTENT_APPROVAL_UNQUOTED', relative, 'approved needs approved (date), approved_by (user or delegated) and approval_quote (the user\'s words); otherwise keep it proposed.');
    }
    if (stage.id === '00' && fields.questions_asked && Number(fields.questions_asked) > QUESTION_LIMIT) {
      add('warning', 'CONTENT_QUESTIONS_OVER_LIMIT', relative, `${fields.questions_asked} questions asked; the brief allows ${QUESTION_LIMIT}. Continue with explicit hypotheses.`);
    }
  }

  const skipped = new Set((stages['00']?.fields?.skipped || '').split(',').map(item => item.trim()).filter(Boolean));
  for (const stage of STAGES) {
    const record = stages[stage.id];
    if (!record) continue;
    for (const earlier of STAGES.filter(item => item.id < stage.id)) {
      if (!stages[earlier.id] && !skipped.has(earlier.id)) {
        add('warning', 'CONTENT_STAGE_SKIPPED', record.file, `Stage ${earlier.id} is missing and not listed in skipped of 00-brief.md.`);
      }
    }
    for (const input of INPUTS[stage.id] || []) {
      if (!stages[input]) continue;
      if (!(input in record.dependsOn)) {
        add('warning', 'CONTENT_DEPENDENCY_MISSING', record.file, `depends_on does not name the revision of stage ${input}.`);
      } else if (stages[input].revision && record.dependsOn[input] < stages[input].revision && record.status !== 'stale' && record.status !== 'draft') {
        add('error', 'CONTENT_STAGE_STALE', record.file, `Built on revision ${record.dependsOn[input]} of stage ${input}, which is now revision ${stages[input].revision}. Review the stage, update depends_on, or mark it stale.`);
        record.outdated = true;
      }
    }
  }

  const routeChosen = stages['03']?.status === 'approved';
  for (const id of ['04', '05']) {
    const record = stages[id];
    if (record && record.status && record.status !== 'draft' && record.status !== 'stale' && !routeChosen) {
      add('error', 'CONTENT_ROUTE_NOT_CHOSEN', record.file, 'The user has not chosen a route in 03-messages.md; 04 and 05 stay draft until then.');
    }
  }

  const wireframeDir = path.join(pageDir, 'wireframes');
  const wireframes = fs.existsSync(wireframeDir) ? fs.readdirSync(wireframeDir).filter(name => name.endsWith('.html')) : [];
  for (const name of wireframes) wireframeIssues(path.join(wireframeDir, name), `${relativePage}/wireframes/${name}`, add);
  if (['proposed', 'approved'].includes(stages['03']?.status) && !wireframes.some(name => /^route-[a-z0-9-]+\.html$/.test(name))) {
    add('warning', 'CONTENT_WIREFRAME_MISSING', `${relativePage}/wireframes/`, 'Stage 03 is shown to the user without wireframes/route-<id>.html.');
  }
  if (['proposed', 'approved'].includes(stages['05']?.status) && !wireframes.includes('page.html')) {
    add('warning', 'CONTENT_WIREFRAME_MISSING', `${relativePage}/wireframes/`, 'Stage 05 is shown to the user without wireframes/page.html.');
  }

  if (stages['05']) {
    const known = new Set();
    for (const id of ['00', '01', '02', '03', '04']) if (stages[id]) for (const value of numbersIn(stages[id].body)) known.add(value);
    const fresh = [...numbersIn(stages['05'].body)].filter(value => !known.has(value));
    if (fresh.length) add('warning', 'CONTENT_NEW_NUMBER', stages['05'].file, `Numbers in the copy that appear nowhere in 00–04: ${fresh.slice(0, 10).join(', ')}. Remove them or confirm their source with the user.`);
  }

  if (stages['05']) {
    const repeats = repeatedPhrases(pageCopy(stages['05'].body));
    if (repeats.length) add('warning', 'CONTENT_REPEATED_PHRASE', stages['05'].file, `Phrases repeated across the page: ${repeats.slice(0, 5).map(([phrase, count]) => `«${phrase}» ×${count}`).join(', ')}. Say each key fact fully once.`);
  }

  if (stages['05']) {
    const file = stages['05'].file;
    const clarity = clarityIssues(pageCopy(stages['05'].body));
    if (clarity.firstHeadline && /\?\s*$/.test(clarity.firstHeadline)) {
      add('warning', 'CONTENT_FIRST_SCREEN_UNCLEAR', file, `The first-screen headline is a question: «${short(clarity.firstHeadline)}». Name what is offered; the problem goes to the subheading.`);
    }
    if (clarity.firstHeadline && !/Это сайт/.test(stages['05'].body)) {
      add('warning', 'CONTENT_FIRST_SCREEN_UNCLEAR', file, 'No stranger test under the first screen: write «Тест незнакомца: Это сайт ___, здесь можно ___» from the headline, subheading and button alone.');
    }
    if (clarity.longHeadlines.length) add('warning', 'CONTENT_LONG_HEADLINE', file, `Headlines over ${LONG_HEADLINE_WORDS} words: ${clarity.longHeadlines.slice(0, 5).map(line => `«${short(line)}»`).join(', ')}. Shorten to one plain thought.`);
    if (clarity.longSentences.length) add('warning', 'CONTENT_LONG_SENTENCE', file, `Sentences over ${LONG_SENTENCE_WORDS} words: ${clarity.longSentences.slice(0, 5).map(line => `«${short(line)}»`).join(', ')}. Split them.`);
    if (clarity.jargon.length) add('warning', 'CONTENT_JARGON', file, `Jargon or bureaucratic words in the copy: ${clarity.jargon.slice(0, 8).join(', ')}. Say what they stand for in the reader's words.`);
  }

  let current = null;
  for (const stage of STAGES) {
    if (skipped.has(stage.id) && !stages[stage.id]) continue;
    const record = stages[stage.id];
    if (!record) { current = { stage: stage.id, action: 'write', message: `Write ${stage.file}.` }; break; }
    if (record.status === 'stale' || record.outdated) { current = { stage: stage.id, action: 'rework', message: `Review ${stage.file}: an input changed.` }; break; }
    if (!record.status || record.status === 'draft') { current = { stage: stage.id, action: 'continue', message: `Finish ${stage.file}.` }; break; }
    if (record.status === 'proposed') {
      current = { stage: stage.id, action: 'await-user', message: stage.id === '03' ? 'Waiting for the user to choose one route.' : 'Waiting for the user to approve or edit the texts.' };
      break;
    }
  }
  if (!current) current = { stage: 'design', action: 'handoff', message: 'Meaning and copy are approved: continue with taptop-site-design, or stop if the user wanted meaning only.' };

  return {
    ok: !issues.some(issue => issue.level === 'error'),
    page,
    stages: STAGES.filter(stage => stages[stage.id]).map(stage => ({ stage: stage.id, file: stages[stage.id].file, status: stages[stage.id].status, revision: stages[stage.id].revision })),
    current,
    issues
  };
}

const SITE_STATUSES = ['ready', 'proposed', 'approved', 'stale'];

// Site summary: the site map in planning/site.md, every page folder under
// content/, and the page to continue with.
function siteCheck(projectRoot) {
  const issues = [];
  const add = (level, code, file, message, page) => issues.push({ level, code, path: file, message, ...(page ? { page } : {}) });
  const mapFile = path.join(projectRoot, 'planning', 'site.md');
  let siteMap = null;
  if (fs.existsSync(mapFile)) {
    const parsed = parseFrontMatter(fs.readFileSync(mapFile, 'utf8'));
    if (!parsed) {
      add('warning', 'CONTENT_SITE_MAP_UNVERSIONED', 'planning/site.md', 'The site map has no front matter; add stage: site, status and revision so its approval and changes are tracked.');
    } else {
      const { fields, body } = parsed;
      const problems = [];
      if (fields.stage !== 'site') problems.push('stage must be site');
      if (!SITE_STATUSES.includes(fields.status)) problems.push(`status must be one of ${SITE_STATUSES.join(', ')}`);
      if (!/^[1-9]\d*$/.test(fields.revision || '')) problems.push('revision must be a positive whole number');
      if (problems.length) add('error', 'CONTENT_FRONTMATTER_INVALID', 'planning/site.md', problems.join('; '));
      if (fields.status === 'approved' && (!fields.approved || !['user', 'delegated'].includes(fields.approved_by) || !fields.approval_quote)) {
        add('error', 'CONTENT_APPROVAL_UNQUOTED', 'planning/site.md', 'An approved site map needs approved (date), approved_by and approval_quote (the user\'s words).');
      }
      const pages = [];
      for (const line of body.split(/\r?\n/)) {
        const row = /^\|\s*`([a-z0-9][a-z0-9-]*)`\s*\|/.exec(line);
        if (row && !pages.some(item => item.page === row[1])) pages.push({ page: row[1], when: /\|\s*потом\s*\|?\s*$/i.test(line) ? 'later' : 'now' });
      }
      siteMap = { file: 'planning/site.md', status: SITE_STATUSES.includes(fields.status) ? fields.status : null, revision: /^[1-9]\d*$/.test(fields.revision || '') ? Number(fields.revision) : null, pages };
    }
  }

  const contentDir = path.join(projectRoot, 'content');
  const folders = fs.existsSync(contentDir) ? fs.readdirSync(contentDir, { withFileTypes: true }).filter(entry => entry.isDirectory() && PAGE_NAME.test(entry.name)).map(entry => entry.name) : [];
  const reports = {};
  for (const page of folders) {
    const report = contentCheck(projectRoot, page);
    reports[page] = report;
    for (const issue of report.issues) issues.push({ ...issue, path: `content/${page}/${issue.path.split('/').slice(2).join('/')}`.replace(/\/$/, ''), page });
  }
  const mapped = siteMap ? siteMap.pages.map(item => item.page) : [];
  if (siteMap && mapped.length) {
    for (const page of folders) if (!mapped.includes(page)) add('warning', 'CONTENT_PAGE_NOT_IN_SITE_MAP', `content/${page}`, 'This page is not in the site map; add it to planning/site.md or archive the folder.', page);
  }
  const multiPage = siteMap && siteMap.pages.filter(item => item.when === 'now').length > 1;
  if (multiPage && siteMap.status !== 'approved') {
    for (const page of folders) {
      const stage03 = reports[page].stages.find(stage => stage.stage === '03');
      if (stage03 && stage03.status && stage03.status !== 'draft') add('error', 'CONTENT_SITE_MAP_NOT_APPROVED', `content/${page}/03-messages.md`, 'Page routes were shown before the user agreed to the site map.', page);
    }
  }

  let next;
  if (multiPage && siteMap.status === 'proposed') next = { page: null, stage: 'site', action: 'await-user', message: 'Waiting for the user to agree to the site map.' };
  else if (siteMap && (siteMap.status === 'stale')) next = { page: null, stage: 'site', action: 'rework', message: 'Review the site map: something it depends on changed.' };
  else {
    const order = [...mapped.filter(page => siteMap.pages.find(item => item.page === page).when === 'now'), ...folders.filter(page => !mapped.includes(page))];
    for (const page of order) {
      const current = reports[page] ? reports[page].current : { stage: '00', action: 'write', message: 'Start the brief (00-brief.md).' };
      if (current.action !== 'handoff') { next = { page, ...current }; break; }
    }
    if (!next) {
      const later = siteMap ? siteMap.pages.find(item => item.when === 'later' && !reports[item.page]) : null;
      next = later
        ? { page: later.page, stage: '00', action: 'offer', message: `Every current page has approved copy; offer the next page from the map: ${later.page}.` }
        : { page: null, stage: 'design', action: 'handoff', message: 'Every page has approved copy: continue with design and transfer, or offer a new page.' };
    }
  }

  return {
    ok: !issues.some(issue => issue.level === 'error'),
    siteMap,
    pages: folders.map(page => ({ page, current: reports[page].current, ok: reports[page].ok })),
    next,
    issues
  };
}

module.exports = { contentCheck, siteCheck, parseFrontMatter, numbersIn, repeatedPhrases, pageCopy, clarityIssues };
