// Screen sharing when a connection does not come up, and after everything people normally do with it: stop watching and watch again, stop
// sharing and share again, switch to something else while somebody watches. The first attempt's addresses are thrown away, as when a network
// between two countries lets the first connection fail (docs/research/18-screens-real.md); before 0.4.8 that connection waited forever.
//   node test/e2e/screenagain.mjs [--exe=<JustTalk.exe>]
// Needs `npm run build` and `npm run build:web`. All on one computer: this proves that the program recovers, not how long a real network takes.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { launch, LAB, mute, ROOT, sleep } from './lib.mjs';
import { browse, joined, serve, start } from './browser.mjs';
import { startRelay } from '../../relay/server.mjs';
const exe = process.argv.find(a => a.startsWith('--exe='))?.slice(6);
const relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  url = `ws://127.0.0.1:${relay.port}`,
  srv = await serve({ relays: [url] }),
  silent = path.join(LAB, 'silence.wav');
const scene = spawn(
  path.join(ROOT, 'node_modules/electron/dist/electron.exe'),
  ['bench/scene.cjs', '1', '30', '1280', '720'],
  { cwd: ROOT },
);
let ok = 0,
  bad = 0;
const check = (c, what) => {
  console.log(`${c ? 'ok  ' : 'FAIL'} ${what}`);
  c ? ok++ : bad++;
};
/** Throws away the addresses of the attempts in `lose` (numbered by the sharer), in both directions. */
const lossy = (c, lose) =>
  c.page.evaluate(lose => {
    const sc = window.__jt.screens,
      h = sc.handle.bind(sc),
      send = sc.io.send;
    window.__lose = new Set(lose);
    window.__lost = 0;
    sc.handle = (f, m) => (m?.t === 'sice' && window.__lose.has(m.n) ? (window.__lost++, true) : h(f, m));
    sc.io.send = (to, m) => (m?.t === 'sice' && window.__lose.has(m.n) ? window.__lost++ : send.call(sc.io, to, m));
  }, lose);
/** Clicks "watch" (or not, when it is already watched) and waits until the browser really shows a picture: from the click to the first frame. */
const picture = async (a, click = true, ms = 40000) => {
  const t0 = Date.now();
  if (click) await a.page.locator('.showcard .btn.main').first().click();
  for (;;) {
    const s = await a.page.evaluate(() => {
      const v = [...document.querySelectorAll('video')].find(v => v.srcObject && v.videoWidth > 0 && !v.paused);
      return v ? { w: v.videoWidth, waiting: !!v.parentElement?.querySelector('.waiting') } : null;
    });
    if (s && !s.waiting) return Date.now() - t0;
    if (Date.now() - t0 > ms) return -1;
    await sleep(50);
  }
};
const share = async d => {
  await d.page.locator('.bar .ctl', { hasText: '共享' }).click();
  const tile = d.page.locator('.sources button', { hasText: 'JustTalk test scene' });
  await tile.waitFor({ timeout: 20000 });
  await tile.click();
  await d.wait(s => s.call.show, 20000);
};
let d, a;
try {
  [d, a] = await Promise.all([
    launch('sa-desk', {
      exe,
      real: true,
      models: path.join(LAB, 'nomodels'),
      db: {
        onboarded: true,
        name: '小林',
        hears: ['zh'],
        settings: { publicRelays: false, relays: [url], sounds: false, learnTold: true, ui: 'zh', volume: 0 },
      },
    }),
    browse('sa-a', srv.url, { wav: silent, locale: 'en-US' }),
  ]);
  await mute(d);
  await start(a, 'Ana');
  for (const c of [d, a]) await c.page.evaluate(`window.__jt.join('screenagainscreenag','x','room')`);
  await Promise.all([d, a].map(c => joined(c, 1)));
  const dpk = await d.state(s => s.me.pk);
  // 1. the first two attempts fail: the one made ahead, and the next
  await lossy(d, [1, 2]);
  await lossy(a, [1, 2]);
  await share(d);
  await a.wait(s => s.call.shows.length === 1, 10000);
  await sleep(500);
  const c1 = Date.now();
  await a.page.locator('.showcard .btn.main').first().click();
  await sleep(5000);
  const spun = await a.page.evaluate(() => document.querySelector('.waiting small')?.textContent ?? '');
  const t1 = (await picture(a, false)) + (Date.now() - c1 - 0) * 0;
  const first = Date.now() - c1;
  const lost = await a.page.evaluate('window.__lost');
  check(
    t1 >= 0 && first < 15000,
    `first attempts lost (${lost} address batches thrown away): picture ${first} ms after the click`,
  );
  check(spun === 'Connecting…', `while waiting it says so: ${JSON.stringify(spun)}`);
  await d.page.evaluate('window.__lose.clear()');
  await a.page.evaluate('window.__lose.clear()');
  // 2. stop watching, watch again
  await a.page.evaluate(who => window.__jt.screens.leave(who), dpk);
  await sleep(2500);
  const t2 = await picture(a);
  check(t2 > 0 && t2 < 4000, `watched again: picture after ${t2} ms`);
  // 3. switched to something else while watched: the picture comes back without a click
  const was = await a.state(s => s.call.shows[0].live),
    c3 = Date.now();
  await d.page.evaluate(async () => {
    const l = await window.__jt.sources(true);
    return window.__jt.startShow(l.find(x => /JustTalk test scene/.test(x.title)));
  });
  await sleep(300);
  for (let i = 0; i < 100 && (await a.state(s => s.call.shows[0]?.live)) === was; i++) await sleep(50);
  const t3 = await picture(a, false);
  const now = await a.state(s => s.call.shows[0]?.live);
  check(
    t3 >= 0 && now && now !== was,
    `switched while watched: a new picture ${Date.now() - c3} ms after the switch, without a click`,
  );
  // 4. stopped and shared again
  await d.page.evaluate(() => window.__jt.stopShow());
  await a.wait(s => s.call.shows.length === 0, 10000);
  await share(d);
  await a.wait(s => s.call.shows.length === 1, 10000);
  await sleep(1500);
  const t4 = await picture(a);
  check(t4 > 0 && t4 < 4000, `stopped and shared again: picture after ${t4} ms`);
  // 5. the sharer's attempts are explained in its log
  const log = fs.readFileSync(path.join(d.data, 'logs', 'call.log'), 'utf8');
  check(/screen out .* slow: own /.test(log), 'the log says which attempt failed and what was tried');
  check(
    /screen out .* connected after \d+ ms/.test(log) && /via host\/udp > host\/udp/.test(log),
    'and how the one that worked goes',
  );
  check(/voice Ana direct/.test(log), 'the voice connection is written down beside it');
  console.log(
    log
      .split('\n')
      .filter(l => / (screen|voice) /.test(l))
      .slice(0, 14)
      .map(l => '     ' + l.slice(11, 23) + l.slice(24))
      .join('\n'),
  );
  const errs = [...d.errors, ...a.errors].filter(e => !/favicon|Autofill/.test(e));
  check(!errs.length, `no errors in either page${errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''}`);
} catch (e) {
  console.log('ABORT', e.message.slice(0, 500));
  bad++;
}
console.log(`${ok} ok, ${bad} failed`);
scene.kill();
await Promise.all([d, a].map(x => x?.close()));
await srv.close();
await relay.close();
process.exit(bad ? 1 : 0);
