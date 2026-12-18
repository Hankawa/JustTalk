// Where updates come from (0.4.13): R2 first, our own server when R2 fails (src/main/updater.ts, docs/research/22-china-downloads.md). The packaged
// "JustChat Lab" of this version is given two feeds; the first one is broken on purpose, once while checking and once while downloading.
//   node scripts/dist.mjs --lab && node test/e2e/feeds.mjs
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { launch, LAB, sleep } from './lib.mjs';
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
const version = JSON.parse(fs.readFileSync('package.json', 'utf8')).version,
  exe = path.join(LAB, 'lab-release', version, 'win-unpacked', 'JustChat Lab.exe');
if (!fs.existsSync(exe)) throw new Error(exe + ' is missing: node scripts/dist.mjs --lab');
// a "new version" that is only downloaded, never installed
const file = 'JustChat-Setup-9.9.9.exe',
  body = Buffer.alloc(3_000_000, 1),
  yml = `version: 9.9.9\nfiles:\n  - url: ${file}\n    sha512: ${createHash('sha512').update(body).digest('base64')}\n    size: ${body.length}\npath: ${file}\nsha512: ${createHash('sha512').update(body).digest('base64')}\nreleaseDate: '2026-12-18T10:00:00.000Z'\n`;
const server = () => {
  const s = { mode: 'good', hits: [] };
  s.http = http.createServer((q, r) => {
    const name = decodeURIComponent(q.url.split('?')[0].replace(/^\/+/, ''));
    s.hits.push(name);
    if (s.mode === 'down') return void q.socket.destroy();
    if (name === 'latest.yml') return void r.writeHead(200, { 'content-type': 'text/yaml' }).end(yml);
    if (name === file && s.mode === 'good') return void r.writeHead(200, { 'content-length': body.length }).end(body);
    r.writeHead(404).end();
  });
  return s;
};
const first = server(),
  second = server();
for (const s of [first, second]) await new Promise(f => s.http.listen(0, '127.0.0.1', f));
const at = s => `http://127.0.0.1:${s.http.address().port}/`;
const pending = path.join(process.env.LOCALAPPDATA, 'justtalk-lab-updater', 'pending');
let c;
const run = async name => {
  fs.rmSync(pending, { recursive: true, force: true });
  c = await launch(name, {
    exe,
    models: path.join(LAB, 'nothing'),
    args: ['--mute-audio', `--update-feed=${at(first)},${at(second)}`],
    db: { onboarded: true, name: '小林', hears: ['zh'], settings: { ui: 'zh', sounds: false, autoUpdate: false } },
  });
  await c.page.locator('.mebar .anchor .icon').click();
  await c.page.locator('.settings nav button').last().click();
  await c.page.getByRole('button', { name: '检查更新' }).click();
};
try {
  // R2 does not answer at all
  first.mode = 'down';
  await run('feeds-a');
  await c.wait(s => s.update.state === 'available', 60000);
  ok('when the first place does not answer, the second one is asked', second.hits.includes('latest.yml'));
  await c.close();
  c = undefined;

  // R2 has the feed but the installer breaks off
  first.mode = 'feed only';
  first.hits = [];
  second.hits = [];
  await run('feeds-b');
  await c.wait(s => s.update.state === 'available', 60000);
  ok('the first place gives the feed', first.hits.includes('latest.yml') && !second.hits.length);
  await c.page.locator('.about .btn.main').click();
  await c.wait(s => s.update.state === 'ready' || s.update.state === 'error', 120000);
  const u = await c.state(s => s.update);
  ok('a download that fails there is fetched from the second place', u.state === 'ready', JSON.stringify(u));
  ok('from the second place indeed', second.hits.includes(file));
  const log = fs.readFileSync(path.join(c.data, 'logs', 'update.log'), 'utf8');
  ok('the switch is written down', /failed .*trying/.test(log));
} catch (e) {
  fail++;
  console.log('ABORT', e.message.slice(0, 400));
  await c?.shot('fail-feeds').catch(() => {});
}
await c?.close();
for (const s of [first, second]) s.http.close();
fs.rmSync(pending, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
