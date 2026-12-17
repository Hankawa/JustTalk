// Installing, upgrading and updating for real, with a "JustChat Lab" that shares nothing with a normal JustChat. Before 0.4.0 it was called JustTalk Lab.
//   node scripts/dist.mjs --lab
//   node test/e2e/install.mjs        needs .lab/lab-release/{0.2.1,0.2.2,0.3.0}; older ones are built from their tags the same way
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { launch, LAB, sleep } from './lib.mjs';
// the oldest is installed first, the second over it, and the newest arrives as an update from inside the app
const [OLD, MID, NEW] = (process.argv.find(a => /^--versions=/.test(a))?.slice(11) ?? '0.2.1,0.2.2,0.3.0').split(',');
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
const R = path.join(LAB, 'lab-release'),
  dir = path.join(LAB, 'lab-app'),
  // the program and its installer took the name JustChat in 0.4.0; whatever is installed decides which one is there
  named = v => (v >= '0.4.0' ? 'JustChat' : 'JustTalk'),
  exes = ['JustChat', 'JustTalk'].map(n => path.join(dir, n + ' Lab.exe')),
  exeNow = () => exes.find(f => fs.existsSync(f)) ?? exes[0],
  models = path.join(LAB, 'e2e', 'lab-models');
fs.rmSync(dir, { recursive: true, force: true });
// an update left over from the last run would be used without downloading anything
fs.rmSync(path.join(process.env.LOCALAPPDATA, 'justtalk-lab-updater', 'pending'), { recursive: true, force: true });
fs.rmSync(models, { recursive: true, force: true });
fs.mkdirSync(models, { recursive: true });
for (const f of fs.readdirSync(path.join(LAB, 'appmodels')))
  if (!/voxcpm|0\.6B\.(Q4|mm)/.test(f)) fs.linkSync(path.join(LAB, 'appmodels', f), path.join(models, f));
const stamp = () =>
  fs
    .readdirSync(models)
    .map(f => f + fs.statSync(path.join(models, f)).mtimeMs)
    .join();
const before = stamp();
const version = () =>
  execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Item '${exeNow()}').VersionInfo.ProductVersion`])
    .toString()
    .trim();
const install = v =>
  spawnSync(path.join(R, v, `${named(v)}-Lab-${v}.exe`), ['/S', `/D=${dir}`], { windowsVerbatimArguments: true });

// a small web server in the place of GitHub, which can be broken on purpose
let mode = 'good',
  served = 0;
const feed = http.createServer((q, r) => {
  const name = decodeURIComponent(q.url.split('?')[0].slice(1)),
    f = path.join(R, NEW, path.basename(name));
  if (mode === 'down') return void q.socket.destroy();
  if (!fs.existsSync(f)) return void r.writeHead(404).end();
  let b = fs.readFileSync(f);
  if (mode === 'damaged' && name.endsWith('.exe')) ((b = Buffer.from(b)), b.fill(0, 5e6, 5.1e6));
  const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? '');
  if (m && !/,/.test(q.headers.range)) {
    const z = m[2] ? +m[2] : b.length - 1;
    served += z - +m[1] + 1;
    r.writeHead(206, { 'content-range': `bytes ${m[1]}-${z}/${b.length}`, 'content-length': z - +m[1] + 1 });
    return void r.end(b.subarray(+m[1], z + 1));
  }
  served += b.length;
  r.writeHead(200, { 'content-length': b.length });
  r.end(b);
});
await new Promise(f => feed.listen(0, '127.0.0.1', f));
const url = `http://127.0.0.1:${feed.address().port}`;
const start = (o = {}) =>
  launch('installed', {
    get exe() {
      return exeNow();
    },
    models,
    fresh: !!o.db,
    wav: path.join(LAB, 'silence.wav'),
    args: ['--mute-audio', `--update-feed=${url}`],
    db: o.db,
  });
const voice = {
  v: 2,
  id: 'vold1234',
  spk: JSON.parse(fs.readFileSync(path.join(LAB, '../demo/friends.json'), 'utf8'))[0].voice.spk,
};
const friend = 'a'.repeat(64);
let c;
try {
  install(OLD);
  ok(`${OLD} is installed`, version().startsWith(OLD), version());
  c = await start({
    db: {
      onboarded: true,
      name: '老用户',
      hue: 200,
      hears: ['zh'],
      aka: ['阿老'],
      voice,
      friends: [
        {
          pk: friend,
          name: '旧友',
          hue: 10,
          hears: ['ja'],
          state: 'friend',
          lore: { about: '大学同学', words: [{ w: '团子', aka: [] }], at: 5 },
        },
      ],
      groups: [
        {
          secret: 'abcdefghjkmnpqrstuvw',
          name: '老群',
          members: [{ pk: friend, name: '旧友', lang: 'ja' }],
          at: 1,
          lore: { about: '周末开黑', words: [], at: 6 },
        },
      ],
      dms: { [friend]: [{ id: 'm1', mine: false, text: 'おはよう', out: '早上好', at: Date.now() - 1e6 }] },
      settings: { ui: 'zh', theme: 'dark', volume: 0.8 },
    },
  });
  await c.wait(s => s.engine?.speak === 'ready' && !s.busy, 120000);
  const id = await c.state(s => s.me.pk),
    probe = await c.state(s => s.engine.probe?.at);
  await c.close();
  await sleep(2500);

  install(MID);
  ok(`the ${MID} installer replaces it in the same folder`, version().startsWith(MID), version());
  c = await start();
  ok('same identity', (await c.state(s => s.me.pk)) === id);
  ok(
    'name, other names, voice, friends, groups, background, chats and settings are kept',
    await c.state(
      s =>
        s.me.name === '老用户' &&
        s.me.aka[0] === '阿老' &&
        !!s.voice &&
        s.friends[0].name === '旧友' &&
        s.friends[0].lore.about === '大学同学' &&
        s.groups[0].name === '老群' &&
        s.groups[0].lore.about === '周末开黑' &&
        Object.values(s.dms)[0][0].out === '早上好' &&
        s.set.theme === 'dark' &&
        s.set.volume === 0.8,
    ),
  );
  await c.wait(s => s.engine?.speak === 'ready' && !s.busy, 120000);
  ok(
    'models are reused without a download',
    stamp() === before && !(await c.state(s => s.models.some(m => m.status === 'downloading'))),
  );
  void probe;
  ok(
    'a copy of the old data is kept',
    fs.existsSync(path.join(c.data, 'backups')) && fs.readdirSync(path.join(c.data, 'backups')).length > 0,
  );
  await c.shot('upgraded');

  // ---- updating from inside -------------------------------------------------------------------------------------------------
  const up = () => c.state(s => s.update);
  await c.page.locator('.mebar .anchor .icon').click();
  await c.page.locator('.settings nav button').last().click();
  mode = 'down';
  await c.page.getByRole('button', { name: '检查更新' }).click();
  await c.wait(s => s.update.state === 'error', 30000);
  ok('no connection: said plainly, nothing else happens', (await up()).reason === 'offline', J(await up()));
  mode = 'good';
  await c.page.getByRole('button', { name: '检查更新' }).click();
  await c.wait(s => s.update.state === 'available', 30000);
  ok(
    'the new version is found, with its notes',
    (await c.page.locator('.notes').innerText()).length > 20,
    (await up()).version,
  );
  await sleep(1500);
  ok('nothing is downloaded by itself', (await up()).state === 'available');
  await c.shot('update-available');
  mode = 'damaged';
  await c.page.locator('.about .btn.main').click();
  await c.wait(s => s.update.state === 'error', 120000);
  ok('a damaged download is thrown away', (await up()).reason === 'damaged', J(await up()));
  mode = 'good';
  served = 0;
  await c.page.getByRole('button', { name: '检查更新' }).click();
  await c.wait(s => s.update.state === 'available', 30000);
  await c.page.locator('.about .btn.main').click();
  await c.wait(s => s.update.state === 'ready', 120000);
  ok('and can be fetched again', true, `${(served / 1e6).toFixed(1)} MB transferred`);
  await c.page.evaluate(`window.__jt.newRoom('x')`);
  await sleep(1500);
  ok('it cannot be installed during a call', await c.page.locator('.about .btn.main').isDisabled());
  ok('no notice in front of a call', (await c.page.locator('.view > .strip').count()) === 0);
  await c.page.evaluate('window.__jt.hangup()');
  await sleep(500);
  const pids = await c.state(s => s.engine.pids);
  await c.page.locator('.about .btn.main').click();
  for (let i = 0; i < 90 && !(fs.existsSync(path.join(dir, named(NEW) + ' Lab.exe')) && version().startsWith(NEW)); i++)
    await sleep(1000);
  ok(`${NEW} is installed`, version().startsWith(NEW), version());
  await sleep(4000);
  const alive = pids.filter(p => {
    try {
      process.kill(p, 0);
      return true;
    } catch {
      return false;
    }
  });
  ok('the models’ processes were ended first', !alive.length);
  c = await start();
  ok(
    'and everything is still there',
    await c.state(`s => s.me.name === '老用户' && s.friends.length === 1 && s.info.version === '${NEW}'`),
  );
  ok('it says once that voices are learned now', await c.page.getByText('逐步学习你的声音').isVisible());
  await c.shot('updated');
  await c.wait(s => s.engine?.speak === 'ready' && !s.busy, 120000);
  ok('models untouched again', stamp() === before);
  ok('no page errors', !c.errors.length, c.errors.slice(0, 2).join(' ').slice(0, 200));
} catch (e) {
  fail++;
  console.log('ABORT', e.message.slice(0, 400), J(await c?.state(s => s.update).catch(() => '')));
  await c?.shot('fail-install').catch(() => {});
}
function J(x) {
  return JSON.stringify(x);
}
await c?.close();
await sleep(1500);
const un = path.join(dir, `Uninstall ${named(NEW)} Lab.exe`);
if (fs.existsSync(un)) spawnSync(un, ['/S']);
for (let i = 0; i < 30 && exes.some(f => fs.existsSync(f)); i++) await sleep(500);
ok('uninstalling removes the program', !exes.some(f => fs.existsSync(f)));
ok('but not the data', fs.existsSync(path.join(LAB, 'e2e', 'installed', 'justtalk.json')));
feed.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
