// Research recordings: only where allowed, everybody is told, somebody can keep their voice out, and afterwards the folder holds every
// voice on its own track, what was played, and every event with its time.
//   node test/e2e/research.mjs        (needs `npm run build` and `npm run build:web`)
// The test identity is not the owner's, so the test lets this one record (app.mayResearch).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { launch, LAB, sleep } from './lib.mjs';
import { browse, joined, serve, start } from './browser.mjs';
import { startRelay } from '../../relay/server.mjs';
const relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  url = `ws://127.0.0.1:${relay.port}`,
  srv = await serve({ relays: [url] });
let ok = 0,
  bad = 0;
const check = (c, what) => {
  console.log(`${c ? 'ok  ' : 'FAIL'} ${what}`);
  c ? ok++ : bad++;
};
let d, a;
try {
  [d, a] = await Promise.all([
    launch('res-desk', {
      models: path.join(LAB, 'nomodels'),
      db: {
        onboarded: true,
        name: '小林',
        hears: ['zh'],
        settings: { publicRelays: false, relays: [url], sounds: false, learnTold: true, ui: 'zh', volume: 0 },
      },
    }),
    browse('res-a', srv.url, { locale: 'en-US' }),
  ]);
  await start(a, 'Ana');
  check(!(await d.page.evaluate(() => window.__jt.mayResearch)), 'not offered to an identity that is not the owner’s');
  for (const c of [d, a]) await c.page.evaluate(`window.__jt.join('researchresearchres','Room','room')`);
  await Promise.all([d, a].map(c => joined(c, 1)));
  const apk = await a.state(s => s.me.pk);
  check(!(await d.page.locator('.bar .rec[aria-expanded]').count()), 'no button without permission');
  await d.page.evaluate(() => {
    Object.defineProperty(window.__jt, 'mayResearch', { get: () => true });
    window.__jt.setSetting({ research: true });
  });
  await d.page.locator('.bar .ctl.rec').click();
  await d.page.locator('.bar .res').click();
  await d.page.locator('dialog[open] .btn.main').click();
  await d.wait(s => s.call.research && s.call.rec, 5000);
  await a.wait(s => s.call.people.some(p => p.researching), 8000);
  const told = await a.page.locator('.strip.bad').first().textContent();
  check(/小林 is recording this call/.test(told ?? ''), `the other one is told: ${JSON.stringify(told)}`);
  await d.page.evaluate(
    who =>
      window.__jt.putLine({
        key: 'r1',
        who,
        uid: 1,
        seq: 0,
        at: Date.now(),
        text: 'Can you hear me?',
        lang: 'en',
        out: '听得到吗？',
        outLang: 'zh',
        live: false,
        sec: 1,
      }),
    apk,
  );
  // a line of mine as it reached the other one: sent back to the one who records (0.4.10)
  const dpk = await d.state(s => s.me.pk);
  await a.page.evaluate(
    who =>
      window.__jt.putLine({
        key: 'r2',
        who,
        uid: 2,
        seq: 0,
        at: Date.now(),
        text: '你好',
        lang: 'zh',
        live: false,
        sec: 1,
      }),
    dpk,
  );
  await a.page.evaluate(
    who =>
      window.__jt.putLine({
        key: 'r2',
        who,
        uid: 2,
        seq: 0,
        at: Date.now(),
        text: '你好',
        lang: 'zh',
        out: 'Hello',
        outLang: 'en',
        state: 'done',
        live: false,
        sec: 1,
      }),
    dpk,
  );
  await sleep(9500);
  // keeps their voice out, then lets it in again
  await a.page.locator('.strip.bad .btn', { hasText: "Don't record me" }).click();
  await d.wait(s => s.call.people.some(p => p.noRec), 5000);
  const mine = await d.page.locator('.strip.bad').first().textContent();
  check(/不录：Ana/.test(mine ?? ''), `the one who records sees who is left out: ${JSON.stringify(mine)}`);
  await sleep(2500);
  await a.page.locator('.strip.bad .btn', { hasText: 'You may record me' }).click();
  await d.wait(s => !s.call.people.some(p => p.noRec), 5000);
  await sleep(3000);
  await d.page.evaluate(() => window.__jt.hangup());
  await sleep(1500);
  const root = path.join(d.data, 'research'),
    dir = fs.existsSync(root) ? path.join(root, fs.readdirSync(root)[0] ?? '') : '';
  const files = dir && fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  console.log('     ' + files.join(' '));
  check(
    files.includes('meta.json') && files.includes('events.jsonl') && files.includes('end.json'),
    'meta, events and end written',
  );
  const ev = fs
    .readFileSync(path.join(dir, 'events.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map(l => JSON.parse(l));
  const kinds = ev.reduce((m, e) => ((m[e.ev] = (m[e.ev] ?? 0) + 1), m), {});
  console.log('     events', JSON.stringify(kinds));
  check(
    ev.some(e => e.ev === 'line' && e.text === 'Can you hear me?' && e.out === '听得到吗？'),
    'lines with their translation and time',
  );
  check(
    ev.some(e => e.ev === 'rx' && e.k === 'r2' && e.out === 'Hello' && e.from === apk && e.tOut >= 0),
    'what reached the other one comes back, with its time',
  );
  check(
    ev.every(e => typeof e.now === 'number'),
    'every event has the time it happened',
  );
  const ana = files.filter(f => f.includes(apk.slice(0, 8)));
  check(ana.length === 2, `Ana's voice in two files, before and after she asked to be left out: ${ana.join(', ')}`);
  check(
    files.some(f => /-me\.webm$/.test(f)) && files.some(f => /-heard\.webm$/.test(f)),
    'my microphone and what was played, apart',
  );
  const secs = files
    .filter(f => f.endsWith('.webm'))
    .map(f => {
      try {
        // MediaRecorder writes no duration into WebM: decode it and count
        const pcm = execFileSync(
          'ffmpeg',
          ['-v', 'error', '-i', path.join(dir, f), '-ac', '1', '-ar', '16000', '-f', 's16le', '-'],
          {
            maxBuffer: 1 << 28,
          },
        );
        return pcm.length / 32000;
      } catch {
        return NaN;
      }
    });
  console.log('     seconds', secs.map(x => (Number.isFinite(x) ? x.toFixed(1) : String(x))).join(' '));
  check(secs.length >= 4 && secs.every(x => x > 0.5), 'the audio files can be read and have sound in time');
  const rec = await d.state(s => s.records.length);
  check(rec === 1, 'the transcript is kept as well');
  const errs = [...d.errors, ...a.errors].filter(e => !/favicon|Autofill/.test(e));
  check(!errs.length, `no errors${errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''}`);
} catch (e) {
  console.log('ABORT', e.message.slice(0, 600));
  bad++;
}
console.log(`${ok} ok, ${bad} failed`);
await Promise.all([d, a].map(x => x?.close()));
await srv.close();
await relay.close();
process.exit(bad ? 1 : 0);
