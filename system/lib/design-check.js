// Check of the design stage of a page before it is shown to the owner: the
// rendered directions in design/directions/ and the full page
// design/prototype/<page>.html. It does not judge taste: it makes sure the
// design skills shipped with Bridge are in place and were read, that every
// file was looked at on fresh screenshots at 1440/768/375/320 (sliced into
// screens), that no width scrolls sideways, that no placeholder is left and
// that the first page went through three directions. --shoot takes the
// screenshots with a local Chrome; nothing else is written.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const PAGE_NAME = /^[a-z0-9][a-z0-9-]*$/;
// Canvas widths with the screen height used to slice a page into screens.
const REVIEW_WIDTHS = [
  { width: 1440, height: 900 },
  { width: 768, height: 1024 },
  { width: 375, height: 812 },
  { width: 320, height: 640 }
];
const MAX_SCREENS = 30;
const REVIEW_HEADING = /^##\s+Проверка глазами дизайнера\s*$/m;
const SKILLS_HEADING = /^##\s+Прочитанные скилы\s*$/m;
const DIRECTIONS_SKIPPED = /^Направления:\s*пропущены\s*[—–:-]\s*\S/im;
const TOOLKIT_ROOT = path.resolve(__dirname, '../..');
// Design skills shipped in system/vendor-skills/ that the design stage needs.
const DESIGN_SKILLS = ['frontend-design', 'emil-design-eng', 'apple-design', 'improve-animations', 'choreograph', 'animation-performance', 'review-animations'];

const section = (notes, heading) => (heading.test(notes) ? notes.split(heading)[1].split(/^##\s/m)[0].trim() : '');

// Lorem ipsum and placeholder services: a page with them is not shown.
function placeholdersIn(html) {
  const found = [];
  if (/lorem ipsum/i.test(html)) found.push('lorem ipsum');
  if (/image placeholder|placeholder image|изображение-заглушка|место для (фото|картинки)/i.test(html)) found.push('placeholder caption');
  for (const match of html.matchAll(/(?:placehold\.co|placeholder\.com|placehold\.it|via\.placeholder|picsum\.photos|dummyimage\.com|source\.unsplash\.com)[^"')\s]*/gi)) found.push(match[0].slice(0, 60));
  return [...new Set(found)];
}

function findChrome() {
  const candidates = [process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'].filter(Boolean);
  return candidates.find(candidate => fs.existsSync(candidate)) || null;
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// A headless Chrome driven over the DevTools protocol: the page is emulated
// at the exact canvas width (phones as mobile devices), measured, checked for
// sideways scrolling and captured screen by screen.
async function openBrowser(chrome) {
  if (typeof WebSocket !== 'function') throw new Error('this Node has no WebSocket; use Node 22.4 or newer');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-shot-'));
  const child = spawn(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  const close = () => {
    try { child.kill(); } catch { /* already gone */ }
    setTimeout(() => fs.rmSync(profile, { recursive: true, force: true }), 500).unref();
  };
  const portFile = path.join(profile, 'DevToolsActivePort');
  let port;
  for (let attempt = 0; attempt < 100 && !port; attempt += 1) {
    if (fs.existsSync(portFile)) port = Number(fs.readFileSync(portFile, 'utf8').split('\n')[0]) || undefined;
    if (!port) await sleep(100);
  }
  if (!port) { close(); throw new Error('Chrome did not open its DevTools port'); }
  try {
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const page = targets.find(target => target.type === 'page');
    const socket = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    let nextId = 0;
    const pending = new Map();
    const listeners = [];
    socket.onmessage = event => {
      const message = JSON.parse(event.data);
      if (message.id && pending.has(message.id)) {
        const { resolve, reject } = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) reject(new Error(message.error.message)); else resolve(message.result);
      } else if (message.method) for (const listener of listeners) listener(message);
    };
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
    const once = (method, timeout) => new Promise(resolve => {
      const timer = setTimeout(resolve, timeout);
      listeners.push(message => { if (message.method === method) { clearTimeout(timer); resolve(); } });
    });
    await send('Page.enable');
    return { send, once, close: () => { try { socket.close(); } catch { /* closed */ } close(); } };
  } catch (error) {
    close();
    throw error;
  }
}

async function shootFile(browser, htmlFile, outPrefix) {
  const results = [];
  for (const { width, height } of REVIEW_WIDTHS) {
    const mobile = width < 768;
    await browser.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    await browser.send('Emulation.setTouchEmulationEnabled', { enabled: mobile });
    const loaded = browser.once('Page.loadEventFired', 15000);
    await browser.send('Page.navigate', { url: pathToFileURL(htmlFile).href });
    await loaded;
    await sleep(1200);
    // Content that appears on scroll is shown as it is after scrolling.
    await browser.send('Runtime.evaluate', { expression: 'document.querySelectorAll("[data-taptop-behavior=reveal]").forEach(el=>{el.style.opacity="1";el.style.transform="none"})' });
    const measured = await browser.send('Runtime.evaluate', { expression: 'JSON.stringify({w: document.documentElement.scrollWidth, h: Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0)})', returnByValue: true });
    const { w, h } = JSON.parse(measured.result.value);
    const prefix = `${path.basename(outPrefix)}-${width}-`;
    for (const old of fs.readdirSync(path.dirname(outPrefix)).filter(name => name.startsWith(prefix))) fs.rmSync(path.join(path.dirname(outPrefix), old));
    const screens = Math.min(Math.ceil(h / height), MAX_SCREENS);
    for (let index = 0; index < screens; index += 1) {
      const clip = { x: 0, y: index * height, width, height: Math.min(height, h - index * height), scale: 1 };
      const shot = await browser.send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true });
      fs.writeFileSync(`${outPrefix}-${width}-${String(index + 1).padStart(2, '0')}.png`, Buffer.from(shot.data, 'base64'));
    }
    results.push({ width, scrollWidth: w, height: h, screens, truncated: Math.ceil(h / height) > MAX_SCREENS });
  }
  return results;
}

async function designCheck(projectRoot, page, { shoot: takeShots = false, toolkitRoot = TOOLKIT_ROOT } = {}) {
  if (!PAGE_NAME.test(page || '')) throw new Error('DESIGN_PAGE_INVALID: --page must be a page name like home');
  const issues = [];
  const add = (level, code, file, message, extra = {}) => issues.push({ level, code, path: file, message, ...extra });
  const rel = file => path.relative(projectRoot, file).split(path.sep).join('/');

  const missingSkills = [];
  for (const name of DESIGN_SKILLS) for (const client of ['.claude/skills', '.agents/skills']) {
    if (!fs.existsSync(path.join(toolkitRoot, client, name, 'SKILL.md'))) missingSkills.push(`${client}/${name}`);
  }
  if (missingSkills.length) add('error', 'DESIGN_SKILLS_MISSING', missingSkills[0], `Design skills are missing from this Bridge: ${missingSkills.join(', ')}. Run npm run docs:sync; if system/vendor-skills/ is incomplete, take a complete Bridge package.`);

  const directionsDir = path.join(projectRoot, 'design', 'directions');
  const directions = [];
  if (fs.existsSync(directionsDir)) {
    for (const entry of fs.readdirSync(directionsDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.html') && !/^(index|overview|README)\.html$/i.test(entry.name)) directions.push(path.join(directionsDir, entry.name));
      if (entry.isDirectory() && fs.existsSync(path.join(directionsDir, entry.name, 'index.html'))) directions.push(path.join(directionsDir, entry.name, 'index.html'));
    }
  }
  const prototypeDir = path.join(projectRoot, 'design', 'prototype');
  const prototype = path.join(prototypeDir, `${page}.html`);
  const files = [...directions.sort(), ...(fs.existsSync(prototype) ? [prototype] : [])];
  if (!files.length) add('error', 'DESIGN_FILES_MISSING', 'design/', 'No design files: directions go to design/directions/<style-id>.html, the full page to design/prototype/<page>.html.');

  const notesFile = path.join(projectRoot, 'content', page, '06-design.md');
  const notes = fs.existsSync(notesFile) ? fs.readFileSync(notesFile, 'utf8') : '';

  // The first designed page of a site is chosen from three directions.
  const otherPages = fs.existsSync(prototypeDir) ? fs.readdirSync(prototypeDir).filter(name => name.endsWith('.html') && name !== `${page}.html`) : [];
  if (files.length && directions.length < 3 && !otherPages.length && !DIRECTIONS_SKIPPED.test(notes)) {
    add('error', 'DESIGN_DIRECTIONS_MISSING', 'design/directions/', `Only ${directions.length} rendered direction(s): the first page of a site is chosen from three directions of different families. If the owner chose to skip them, write «Направления: пропущены — <причина>» in 06-design.md.`);
  }

  let browser = null;
  if (takeShots && files.length) {
    const chrome = findChrome();
    if (!chrome) add('error', 'DESIGN_SHOOT_UNAVAILABLE', 'design/review/', 'No local Chrome, Chromium or Edge found (set CHROME_PATH). Take screen-sized screenshots at 1440, 768, 375 and 320 with your own browser and save them as design/review/<file>-<width>-01.png, -02.png …');
    else {
      try { browser = await openBrowser(chrome); } catch (error) { add('error', 'DESIGN_SHOOT_UNAVAILABLE', 'design/review/', `Chrome could not be driven (${error.message}). Take the screenshots with your own browser as design/review/<file>-<width>-01.png …`); }
    }
  }

  const reports = [];
  try {
    for (const file of files) {
      const html = fs.readFileSync(file, 'utf8');
      const name = rel(file).replace(/^design\//, '').replace(/\.html$/, '').replace(/\/index$/, '').replace(/[\\/]/g, '--');
      const reviewDir = path.join(projectRoot, 'design', 'review');
      let measured = [];
      if (browser) {
        fs.mkdirSync(reviewDir, { recursive: true });
        try { measured = await shootFile(browser, file, path.join(reviewDir, name)); } catch (error) { add('error', 'DESIGN_SHOOT_UNAVAILABLE', rel(file), `Screenshots failed: ${error.message}`); }
      }
      const shots = REVIEW_WIDTHS.map(({ width }) => {
        const first = path.join(reviewDir, `${name}-${width}-01.png`);
        const fresh = fs.existsSync(first) && fs.statSync(first).mtimeMs >= fs.statSync(file).mtimeMs;
        const screens = fs.existsSync(reviewDir) ? fs.readdirSync(reviewDir).filter(item => item.startsWith(`${name}-${width}-`) && item.endsWith('.png')).length : 0;
        return { width, first: rel(first), screens, fresh };
      });
      for (const item of measured) {
        if (item.scrollWidth > item.width) add('error', 'DESIGN_HORIZONTAL_SCROLL', rel(file), `At ${item.width} px the page is ${item.scrollWidth} px wide and scrolls sideways; find the element that sticks out and fix it.`, { width: item.width, scrollWidth: item.scrollWidth });
        if (item.truncated) add('info', 'DESIGN_SHOTS_TRUNCATED', rel(file), `At ${item.width} px only the first ${MAX_SCREENS} screens were captured.`);
      }
      const placeholders = placeholdersIn(html);
      if (placeholders.length) add('error', 'DESIGN_PLACEHOLDER', rel(file), 'Placeholder text or images (lorem ipsum, placeholder services, «место для фото»): put in real copy and assets, or a signed slot, before showing.', { examples: placeholders });
      const stale = shots.filter(shot => !shot.fresh);
      if (stale.length) add('error', 'DESIGN_REVIEW_MISSING', rel(file), `No screenshots newer than the file at ${stale.map(shot => shot.width).join(', ')} px: run design-check with --shoot, open every screen in design/review/ and look at it as a designer, fix, shoot again.`, { shots: stale.map(shot => shot.first) });
      reports.push({ file: rel(file), shots });
    }
  } finally {
    if (browser) browser.close();
  }

  if (files.length) {
    if (!notes) add('error', 'DESIGN_NOTES_MISSING', `content/${page}/06-design.md`, 'Write the design notes: the plan, the block journal, «## Прочитанные скилы» and «## Проверка глазами дизайнера».');
    if (notes && !/frontend-design/.test(section(notes, SKILLS_HEADING))) add('error', 'DESIGN_SKILLS_NOT_READ', `content/${page}/06-design.md`, 'Read system/vendor-skills/frontend-design/SKILL.md (and emil-design-eng for motion) before the plan; list what you read and applied under «## Прочитанные скилы».');
    if (notes && !section(notes, REVIEW_HEADING)) add('error', 'DESIGN_REVIEW_NOTES_MISSING', `content/${page}/06-design.md`, 'Add «## Проверка глазами дизайнера»: what you found on the screenshots and what you fixed.');
  }

  const errors = issues.filter(issue => issue.level === 'error');
  return {
    ok: !errors.length,
    page,
    files: reports,
    issues,
    next: errors.length
      ? 'Fix what is listed, shoot again (--shoot), open every screen in design/review/, fix what a designer would, and run design-check again before showing.'
      : 'Fresh screenshots, notes and skills are in place: show the design to the owner with what you found and fixed.'
  };
}

module.exports = { DESIGN_SKILLS, REVIEW_WIDTHS, designCheck, placeholdersIn, findChrome };
