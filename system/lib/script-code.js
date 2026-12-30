// Reads page scripts without running them: which classes a script looks for,
// which it gives to elements, which elements it creates.

// The string literals of a script with their position and the code before them.
// Comments and regular expressions are skipped; a template literal gives one
// piece per text between ${…}. The extension has the same reader (class-conflicts.js).
function codeStrings(code) {
  const strings = [];
  const templates = []; // open ${…}: nested braces and the code before the literal
  let masked = '';
  let index = 0;
  const push = (start, end, before, extra) => {
    const text = code.slice(start, end);
    strings.push({ start, end, text, before, after: code.slice(end + 1, end + 8), partialStart: false, partialEnd: false, ...extra });
    masked += `"${/^[\w-]+$/.test(text) ? text : ''}"`;
  };
  const template = (start, before, partialStart) => {
    let end = start;
    while (end < code.length && code[end] !== '`' && !(code[end] === '$' && code[end + 1] === '{')) end += code[end] === '\\' ? 2 : 1;
    const partialEnd = code[end] === '$';
    push(start, Math.min(end, code.length), before, { partialStart, partialEnd });
    if (partialEnd) templates.push({ depth: 0, before });
    index = end + (partialEnd ? 2 : 1);
  };
  while (index < code.length) {
    const char = code[index];
    if (char === '/' && code[index + 1] === '/') {
      while (index < code.length && code[index] !== '\n') index += 1;
    } else if (char === '/' && code[index + 1] === '*') {
      const end = code.indexOf('*/', index + 2);
      index = end < 0 ? code.length : end + 2;
      masked += ' ';
    } else if (char === '/' && /(?:^|[(,=:[!&|?{};+\-*%<>~^]|\b(?:return|typeof|case|in|of))\s*$/.test(masked.trimEnd().slice(-20))) {
      let inClass = false;
      index += 1;
      while (index < code.length && code[index] !== '\n' && (inClass || code[index] !== '/')) {
        if (code[index] === '\\') index += 1;
        else if (code[index] === '[') inClass = true;
        else if (code[index] === ']') inClass = false;
        index += 1;
      }
      index += 1;
      masked += '0';
    } else if (char === '"' || char === "'") {
      let end = index + 1;
      while (end < code.length && code[end] !== char && code[end] !== '\n') end += code[end] === '\\' ? 2 : 1;
      push(index + 1, Math.min(end, code.length), masked.slice(-300));
      index = end + 1;
    } else if (char === '`') template(index + 1, masked.slice(-300), false);
    else if (char === '}' && templates.length && !templates.at(-1).depth) {
      template(index + 1, templates.pop().before, true);
    } else {
      if (templates.length && char === '{') templates.at(-1).depth += 1;
      if (templates.length && char === '}') templates.at(-1).depth -= 1;
      masked += char;
      index += 1;
    }
  }
  return { strings, masked };
}

const DOM_SEARCH = /(?:querySelector(?:All)?|closest|matches)\s*\(\s*$/;
// Only the first argument of toggle is a class.
const CLASS_LIST = /classList\s*(?:\?\.|\.)\s*(?:(add|remove|replace|contains)\s*\((?:[^()]|\([^()]*\))*|(toggle)\s*\((?:[^(),]|\([^()]*\))*)$/;
const CLASS_VALUE = /(?:className\s*\+?=(?!=)(?:[^;,\n()]|\([^()]*\))*|setAttribute\s*\(\s*"class",(?:[^;,\n()]|\([^()]*\))*|(?:add|remove|toggle)Class\s*\(\s*|toggleClass\s*:\s*(?:\{[^}]*)?)$/;

// 'video' in kind === 'video' or map['video'] is a value, not a class.
const isCompared = ({ before, after }) => /(?:[=!]=|\bcase|[\w)\]]\s*\[)\s*$/.test(before) || /^\s*[=!]==?/.test(after);

// Class names of one string; a name cut by ${…} is not known and left out.
const tokensOf = ({ text, partialStart, partialEnd }) => {
  const list = text.split(/\s+/);
  if (partialStart) list[0] = '';
  if (partialEnd) list[list.length - 1] = '';
  return list.filter(name => /^-?[_a-zA-Z][\w-]*$/.test(name));
};

function analyseScript(code) {
  const { strings, masked } = codeStrings(String(code || ''));
  // states: classes that come and go on an element; given also has classes of created markup.
  const result = { states: new Set(), given: new Set(), read: new Set(), tags: new Set(), searches: [], mentions: new Set(), lookups: new Set() };
  // classList.toggle(NAME): the name may stand in any string of the script.
  const indirect = /classList\s*(?:\?\.|\.)\s*(?:add|remove|toggle|replace)\s*\(\s*[^"\s)]|className\s*\+?=\s*[A-Za-z_$]/.test(masked);
  for (const item of strings) {
    const tokens = tokensOf(item);
    const list = CLASS_LIST.exec(item.before);
    const compared = isCompared(item);
    if (list && !compared) for (const name of tokens) {
      if (list[1] !== 'contains') result.states.add(name);
      (list[1] === 'contains' ? result.read : result.given).add(name);
    }
    else if (CLASS_VALUE.test(item.before) && !compared) for (const name of tokens) {
      result.given.add(name);
      if (/^(?:is|has)-|--/.test(name) || !/className\s*=/.test(item.before)) result.states.add(name);
    }
    else if (/createElement(?:NS\s*\(\s*"[^"]*",)?\s*\(?\s*$/.test(item.before)) { for (const name of tokens) result.tags.add(name.toLowerCase()); }
    else if (/getElementById\s*\(\s*$/.test(item.before)) result.searches.push({ ...item, text: `#${item.text}` });
    else if (/getElementsByClassName\s*\(\s*$/.test(item.before)) result.searches.push({ ...item, text: tokens.map(name => `.${name}`).join('') });
    else if (/getElementsByTagName\s*\(\s*$/.test(item.before) || DOM_SEARCH.test(item.before)) result.searches.push(item);
    else if (/^\s*\.-?[_a-zA-Z]/.test(item.text)) {
      // gsap.to('.card'), { trigger: '.card' } look elements up; endsWith('.pdf') does not.
      const search = /(?:\(|\b(?:trigger|targets?|endTrigger)\s*:)\s*$/.test(item.before) && !/(?:With|includes|[iI]ndexOf|split|join|replace(?:All)?|push|log|warn|error)\s*\(\s*$/.test(item.before);
      for (const name of selectorParts(item).classes) { result.mentions.add(name); if (search) result.lookups.add(name); }
    }
    else if (tokens.length === 1 && item.text.trim() === tokens[0]) {
      if (/^(?:is|has)-/.test(tokens[0]) || (indirect && /[-_]/.test(tokens[0]))) { result.given.add(tokens[0]); result.states.add(tokens[0]); }
    }
    for (const [, tag] of item.text.matchAll(/<([a-z][a-z0-9-]*)/gi)) result.tags.add(tag.toLowerCase());
    for (const [, , value] of item.text.matchAll(/\bclass=\\?(["'])((?:(?!\\?\1).)*)/g)) for (const name of value.split(/\s+/)) if (/^-?[_a-zA-Z][\w-]*$/.test(name)) result.given.add(name);
  }
  result.setsId = /\.id\s*=(?!=)|setAttribute\s*\(\s*"id"/.test(masked) || strings.some(item => /\bid=/.test(item.text));
  result.setsData = /\.dataset\b/.test(masked) || strings.some(item => /\bdata-[\w-]+=/.test(item.text)) || /setAttribute\s*\(\s*"data-/.test(masked);
  return result;
}

// Names a CSS selector consists of; [href$=".pdf"] is an attribute, not a class.
function selectorParts({ text, partialStart = false, partialEnd = false }) {
  const attributes = [...text.matchAll(/\[\s*([\w-]+)/g)].map(match => match[1]);
  let plain = text.replace(/\[[^\]]*\]?/g, '');
  if (partialEnd) plain = plain.replace(/[\w-]+$/, '');
  if (partialStart) plain = plain.replace(/^[\w-]+/, '');
  return {
    classes: [...plain.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map(match => match[1]),
    ids: [...plain.matchAll(/#(-?[_a-zA-Z][\w-]*)/g)].map(match => match[1]),
    tags: [...plain.replace(/::?[\w-]+/g, '').matchAll(/(?:^|[\s>+~,(])([a-zA-Z][a-zA-Z0-9]*)/g)].map(match => match[1].toLowerCase()),
    attributes
  };
}

module.exports = { codeStrings, analyseScript, selectorParts };
