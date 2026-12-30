#!/usr/bin/env node
// Refresh the third-party design skills in system/vendor-skills/ from their
// public repositories (manifest.json). Without --latest the pinned commits are
// fetched again; with --latest the default branch is taken and the manifest
// records the new commit. Each skill folder gets the source's licence file and
// a SOURCE.md naming the repository, commit and licence. Needs git and network;
// users never run this: the skills ship inside Bridge.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '../..');
const VENDOR = path.join(ROOT, 'system/vendor-skills');
const MANIFEST = path.join(VENDOR, 'manifest.json');

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function copyTree(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const source = path.join(from, entry.name);
    const target = path.join(to, entry.name);
    if (entry.isDirectory()) copyTree(source, target);
    else if (entry.isFile()) fs.copyFileSync(source, target);
  }
}

function updateVendorSkills({ latest = false } = {}) {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-vendor-'));
  const updated = [];
  try {
    for (const source of manifest.sources) {
      const dir = path.join(temp, source.id);
      git(['init', '-q', dir]);
      git(['remote', 'add', 'origin', source.repo], dir);
      git(['fetch', '-q', '--depth', '1', 'origin', latest ? 'HEAD' : source.commit], dir);
      git(['checkout', '-q', 'FETCH_HEAD'], dir);
      source.commit = git(['rev-parse', 'HEAD'], dir);
      const licence = fs.readFileSync(path.join(dir, source.licenseFile));
      for (const name of source.skills) {
        const from = path.join(dir, source.path, name);
        if (!fs.existsSync(path.join(from, 'SKILL.md'))) throw new Error(`VENDOR_SKILL_MISSING: ${name} not found in ${source.repo}`);
        const to = path.join(VENDOR, name);
        fs.rmSync(to, { recursive: true, force: true });
        copyTree(from, to);
        const licenceName = path.basename(source.licenseFile);
        if (!fs.existsSync(path.join(to, licenceName))) fs.writeFileSync(path.join(to, licenceName), licence);
        fs.writeFileSync(path.join(to, 'SOURCE.md'), `# Source\n\nThird-party skill shipped with Taptop Bridge without changes.\n\n- Repository: ${source.repo}\n- Path: ${source.path}/${name}\n- Commit: ${source.commit}\n- Licence: ${source.license} (see ${licenceName} in this folder)\n`);
        updated.push(name);
      }
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
  fs.writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
  return updated;
}

if (require.main === module) {
  const updated = updateVendorSkills({ latest: process.argv.includes('--latest') });
  console.log(`Vendor skills: ${updated.join(', ')}. Now run: npm run docs:sync && npm test`);
}

module.exports = { updateVendorSkills };
