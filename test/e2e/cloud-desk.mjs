// The desktop program choosing the community cloud instead of its own engine: no models on this computer at all, the production gateway
// (justchat.party, codes only for now) and our engine on Modal. Its partner is a browser on a local server with the same kind of cloud.
// Sound is FLEURS read speech. Spends a few cents of the Modal account.
//   node test/e2e/cloud-desk.mjs <invitation code> [--built]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { LAB, ROOT, launch, sleep } from './lib.mjs';
import { browse, ears, heard, joined, outs, say, serve, start } from './browser.mjs';
import { startRelay } from '../../relay/server.mjs';

const CODE = process.argv[2],
  J = JSON.stringify;
if (!CODE || CODE.startsWith('--')) throw new Error('usage: node test/e2e/cloud-desk.mjs <invitation code>');
const env = Object.fromEntries(
  fs
    .readFileSync(path.join(ROOT, 'cloud.env.local'), 'utf8')
    .split(/\r?\n/)
    .filter(l => /^[A-Z_]+=/.test(l))
    .map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]),
);
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
const clip = (set, n) =>
  Array.from(
    new Int16Array(
      execFileSync(
        'ffmpeg',
        [
          '-v',
          'error',
          '-i',
          path.join(
            LAB,
            'data/fleurs',
            set,
            'dev',
            fs
              .readFileSync(path.join(LAB, 'data/fleurs', set + '.tsv'), 'utf8')
              .split('\n')
              [n].split('\t')[1],
          ),
          '-ac',
          '1',
          '-ar',
          '24000',
          '-f',
          's16le',
          '-',
        ],
        { maxBuffer: 1 << 26 },
      ).buffer,
    ),
  );
if (!process.argv.includes('--built')) {
  execFileSync(process.execPath, ['scripts/build.mjs'], { cwd: ROOT, stdio: 'inherit' });
  execFileSync(process.execPath, ['scripts/build-web.mjs'], { cwd: ROOT });
}
const relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  url = `ws://127.0.0.1:${relay.port}`,
  silent = path.join(LAB, 'silence.wav'),
  none = path.join(LAB, 'e2e', 'no-models');
fs.mkdirSync(none, { recursive: true });
const S = await import(pathToFileURL(path.join(ROOT, 'dist-server/server.mjs')).href);
const purseFile = path.join(LAB, 'e2e', 'purse-desk.db');
for (const x of ['', '-wal', '-shm']) fs.rmSync(purseFile + x, { force: true });
const own = { url: env.JT_CLOUD_URL, token: env.JT_CLOUD_TOKEN, usdPerSec: 0.78 / 3600 },
  g = new S.Gateway(new S.Purse(purseFile, { day: 1, month: 0, personDay: 0.5, free: 30, extra: 0, open: true }), {
    ear: () => new S.OwnEar(own),
    minds: [new S.OwnMind(own)],
    mouth: new S.OwnMouth(own),
    names: 'JustChat community cloud',
  }),
  srv = await serve({ relays: [url], cloud: g });
let a, b;
try {
  a = await launch('cloud-desk-a', {
    wav: silent,
    models: none,
    args: ['--mute-audio'],
    db: {
      onboarded: true,
      name: '小林',
      hears: ['zh'],
      settings: { publicRelays: false, relays: [url], sounds: false, learnTold: true, ui: 'zh', cloudSelf: true },
    },
  });
  await a.wait(s => s.cloud?.up, 30000);
  ok(
    'the choice made before is kept: the cloud stands in, no model of this computer is started',
    await a.state((s, jt) => jt.ai.onCloud && !s.engine?.device),
  );
  await a.page.evaluate(`window.__jt.redeem('${CODE}')`);
  await a.wait(s => s.cloud?.up && !s.cloud.no, 20000);
  await a.page.evaluate(() => window.__jt.setSetting({ ui: 'zh' }));
  ok('an invitation code lets this computer in while the pool is closed', true);
  b = await browse('desk-b', srv.url, { wav: silent, locale: 'en-US' });
  await start(b, 'Sam');
  const zh = clip('cmn_hans_cn', 3),
    en = clip('en_us', 3);
  for (const c of [a, b]) await c.page.evaluate(`window.__clip=${J({ zh, en })}`);
  const secret = await a.page.evaluate(() => window.__jt.newRoom('Cloud').then(() => window.__jt.state.call.secret));
  await b.page.evaluate(`window.__jt.join('${secret}','Cloud','room')`);
  await Promise.all([joined(a, 1), joined(b, 1)]);
  await b.wait(s => s.call.lost, 15000);
  await b.page.locator('.strip.lost .btn').last().click();
  await b.page.locator('dialog .switch input').click();
  await b.wait(s => s.cloud?.up && !s.cloud.no, 20000);
  await b.page.keyboard.press('Escape');
  await a.wait(s => s.cloud?.busy, 20000);
  await b.wait(s => !s.call.lost && s.cloud.busy, 20000);
  await ears(a);
  await ears(b);
  await sleep(1500);
  await say(a, 'zh');
  await b.wait(s => s.call.lines.some(l => l.out), 90000);
  await sleep(5000);
  ok(
    'the browser hears the desktop through the cloud',
    (await heard(b)) > 1,
    `${(await heard(b)).toFixed(1)} s: ${await outs(b)}`,
  );
  await say(b, 'en');
  await a.wait(s => s.call.lines.some(l => l.out), 30000);
  await sleep(5000);
  ok('and the desktop hears the browser', (await heard(a)) > 1, `${(await heard(a)).toFixed(1)} s: ${await outs(a)}`);
  await a.page
    .locator('nav button, .side button')
    .first()
    .waitFor({ timeout: 2000 })
    .catch(() => {});
  await a.shot('cloud-desk-call');
  await a.page.evaluate(() => window.__jt.setSetting({ cloudSelf: false }));
  await a.wait((s, jt) => !jt.ai.onCloud, 15000);
  ok('turned off, the computer has its own engine again', true);
  const errs = a.errors.filter(e => !/favicon|ERR_|net::/.test(e));
  ok('no errors in the desktop window', !errs.length, errs.slice(0, 3).join(' | '));
} catch (e) {
  fail++;
  console.log('  FAIL', e.message);
  for (const c of [a, b].filter(Boolean)) await c.shot('desk-fail-' + c.name).catch(() => {});
} finally {
  await a?.close();
  await b?.close();
  await srv.close?.();
  relay.close?.();
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
