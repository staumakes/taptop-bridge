const vm = require('node:vm');

const CLASS_NAME = /^-?[_a-zA-Z]+[_a-zA-Z0-9-]*$/;
const SCRIPT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
// Taptop keeps at most 50 000 characters per Embed; the wrapper needs some too.
const CUSTOM_CODE_LIMIT = 45000;
const CDN_HOSTS = new Set(['cdn.jsdelivr.net', 'unpkg.com', 'cdnjs.cloudflare.com']);

// A library is loaded by link. On an open CDN the exact version is required:
// "latest" could change the published page without anyone touching it.
function libraryProblem(value) {
  let url;
  try { url = new URL(value); } catch { return `${value} is not a URL`; }
  if (url.protocol !== 'https:') return `${value} must start with https://`;
  if (CDN_HOSTS.has(url.hostname) && !/\d+\.\d+\.\d+/.test(url.pathname)) return `${value} needs an exact version, for example gsap@3.13.0`;
  return null;
}

// Problems of one script that can be seen without the page.
function customCodeProblems({ code, libraries = [] }) {
  const problems = [];
  if (typeof code !== 'string' || !code.trim()) return ['the script is empty'];
  if (code.length > CUSTOM_CODE_LIMIT) problems.push(`the script is ${code.length} characters; at most ${CUSTOM_CODE_LIMIT} fit into one Taptop Embed`);
  if (/<\/?script|<!--/i.test(code)) problems.push('the file must contain JavaScript only, without <script> tags or HTML comments');
  // Strict like the embed: sloppy-only code would stop the whole script there.
  try { new vm.Script(`'use strict';(function (root, reducedMotion) {\n${code}\n})`); }
  catch (error) { problems.push(`JavaScript syntax: ${error.message}`); }
  for (const library of Array.isArray(libraries) ? libraries : [libraries]) {
    const problem = libraryProblem(library);
    if (problem) problems.push(problem);
  }
  return problems;
}

// Code written for one page (a filter, a calculator, a GSAP scene, a map). The
// file is the body of a function called once for every element of the root
// class with `root` and `reducedMotion`; the layers stay editable, and when the
// script or a library fails they stay as they look in the editor.
function buildCustomEmbedCode(config) {
  if (!config || typeof config !== 'object' || !CLASS_NAME.test(config.rootClass || '') || !SCRIPT_ID.test(config.id || '')
    || customCodeProblems(config).length) throw new TypeError('CUSTOM_CODE_CONFIG_INVALID');
  const runtimeConfig = { id: config.id, rootSelector: `.${config.rootClass}`, libraries: config.libraries || [] };
  return `<style>
.toolkit-behavior { display: none; }
</style>
<script>
(function () {
  'use strict';
  const config = ${JSON.stringify(runtimeConfig).replace(/</g, '\\u003c')};
  const run = function (root, reducedMotion) {
${config.code.trimEnd()}
  };
  // Several scripts of a page may ask for one library: it is loaded once.
  const loaded = window.toolkitLibraries = window.toolkitLibraries || {};
  const load = (src) => loaded[src] = loaded[src] || new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.onload = resolve;
    script.onerror = () => reject(new Error('Not loaded: ' + src));
    document.head.appendChild(script);
  });
  const init = async () => {
    const roots = Array.from(document.querySelectorAll(config.rootSelector));
    if (!roots.length) return;
    for (const src of config.libraries) await load(src);
    const reduced = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    for (const root of roots) {
      // The page may be imported twice; one element is bound once.
      const bound = root.toolkitCustom = root.toolkitCustom || {};
      if (bound[config.id]) continue;
      bound[config.id] = true;
      try { run(root, reduced); } catch (error) { console.error('[' + config.id + ']', error); }
    }
  };
  const start = () => init().catch((error) => console.error('[' + config.id + ']', error));
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
</script>`;
}

module.exports = { buildCustomEmbedCode, customCodeProblems, libraryProblem, CUSTOM_CODE_LIMIT };
