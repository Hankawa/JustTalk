// After a build, before anything is published: does the packaged program hold everything it needs, and does it start?
// 0.7.3 and 0.7.4 shipped without electron-updater's own dependencies and could not start ("Cannot find module 'fs-extra'"): the release
// tree's node_modules is a link, and once npm stopped trusting its hidden lockfile it reported those dependencies missing, so
// electron-builder left them out. Unit tests, end-to-end tests and the lab build all ran from the source tree and never noticed.
//   node scripts/check-package.mjs <build output folder>      (scripts/dist.mjs runs it for the real and the lab build)
// 1. Every production dependency (the whole tree, read from the installed package.json files, not from npm) is inside app.asar.
// 2. The packaged program itself starts with a fresh data folder of its own (--smoke=1), loads its window and quits.
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { listPackage, extractFile } = require('@electron/asar');
const semver = require('semver');

const out = path.resolve(process.argv[2] ?? 'release');
const unpacked = path.join(out, 'win-unpacked');
const asar = path.join(unpacked, 'resources', 'app.asar');
const fail = m => {
  console.error(`\ncheck-package: ${m}\n`);
  process.exit(1);
};
if (!fs.existsSync(asar)) fail(`no ${asar}`);

// ---- 1. the dependency tree against the archive ----------------------------------------------------------------------------
const root = process.cwd(),
  pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const inAsar = new Set(listPackage(asar, {}).map(p => p.replace(/\\/g, '/').replace(/^\//, '')));
/** where Node would find `name` from a package folder: its own node_modules, then each parent's */
function find(name, from) {
  for (let d = from; ; d = path.dirname(d)) {
    const c = path.join(d, 'node_modules', name);
    if (fs.existsSync(path.join(c, 'package.json'))) return c;
    if (d === root || path.dirname(d) === d) return null;
  }
}
/** where Node finds `name` inside the archive, starting from the package at `fromRel` (electron-builder may hoist packages) */
function findInAsar(name, fromRel) {
  for (let d = fromRel; ; d = d.includes('/node_modules/') ? d.slice(0, d.lastIndexOf('/node_modules/')) : '') {
    const c = `${d ? d + '/' : ''}node_modules/${name}/package.json`;
    if (inAsar.has(c)) return c;
    if (!d) return null;
  }
}
const missing = [],
  seen = new Set();
const walk = (deps, from, fromRel, optional = {}) => {
  for (const [name, range] of [...Object.entries(deps ?? {}), ...Object.entries(optional ?? {})]) {
    const dir = find(name, from);
    if (!dir) {
      if (!(name in (optional ?? {})))
        missing.push(`${name} (not installed, needed from ${path.relative(root, from) || '.'})`);
      continue;
    }
    const hit = findInAsar(name, fromRel);
    if (!hit) missing.push(`${name} (needed by ${fromRel || 'the program'})`);
    else {
      const v = JSON.parse(extractFile(asar, hit.split('/').join(path.sep)).toString('utf8')).version;
      if (semver.validRange(range) && !semver.satisfies(v, range))
        missing.push(`${name}@${range} (needed by ${fromRel || 'the program'}; the archive has ${v} at ${hit})`);
    }
    const rel = path.relative(root, dir).replace(/\\/g, '/');
    if (seen.has(rel)) continue;
    seen.add(rel);
    const p = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    walk(p.dependencies, dir, hit ? hit.replace(/\/package\.json$/, '') : rel, p.optionalDependencies);
  }
};
walk(pkg.dependencies, root, '', pkg.optionalDependencies);
if (missing.length)
  fail(`app.asar lacks ${missing.length} production dependencies:\n  ${missing.slice(0, 30).join('\n  ')}`);
console.log(`check-package: all ${seen.size} production dependencies are in app.asar`);

// ---- 2. the packaged program starts ---------------------------------------------------------------------------------------
const exe = fs.readdirSync(unpacked).find(f => f.endsWith('.exe') && !/uninstall/i.test(f));
if (!exe) fail(`no program in ${unpacked}`);
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-smoke-'));
const child = spawn(path.join(unpacked, exe), [`--data-dir=${data}`, '--e2e=1', '--smoke=1'], {
  stdio: 'ignore',
  windowsHide: true,
});
const smoke = path.join(data, 'smoke.json');
const until = Date.now() + 90_000;
while (Date.now() < until && !fs.existsSync(smoke) && child.exitCode === null)
  await new Promise(r => setTimeout(r, 500));
await new Promise(r => setTimeout(r, 1000));
const result = fs.existsSync(smoke) ? JSON.parse(fs.readFileSync(smoke, 'utf8')) : null;
if (child.exitCode === null)
  try {
    execSync(`taskkill /PID ${child.pid} /T /F`, { stdio: 'ignore' });
  } catch {
    /* gone */
  }
await new Promise(r => setTimeout(r, 1500));
try {
  fs.rmSync(data, { recursive: true, force: true });
} catch {
  /* a process may still hold a file */
}
if (!result)
  fail(`the packaged ${exe} did not start (no window within 90 s; a main-process error shows a dialog and waits)`);
if (!result.packaged) fail('the smoke run was not the packaged program');
if (result.errors?.length) fail(`the packaged program started with errors:\n  ${result.errors.join('\n  ')}`);
console.log(`check-package: the packaged ${exe} ${result.version} starts and loads its window`);
