// Keeping the transcript of a call: switched on in the call, everybody is told, it is still there after leaving and after a restart, it can be
// read with its translations, saved and deleted. The desktop program and the browser each keep one.
//   node test/e2e/records.mjs        (needs `npm run build` and `npm run build:web`)
import path from 'node:path';
import fs from 'node:fs';
import { launch, LAB, sleep } from './lib.mjs';
import { browse, joined, serve, start } from './browser.mjs';
import { startRelay } from '../../relay/server.mjs';
const relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  url = `ws://127.0.0.1:${relay.port}`,
  srv = await serve({ relays: [url] }),
  shots = path.join(LAB, 'shots');
fs.mkdirSync(shots, { recursive: true });
let ok = 0,
  bad = 0;
const check = (c, what) => {
  console.log(`${c ? 'ok  ' : 'FAIL'} ${what}`);
  c ? ok++ : bad++;
};
const desk = fresh =>
  launch('rec-desk', {
    fresh,
    models: path.join(LAB, 'nomodels'),
    db: fresh
      ? {
          onboarded: true,
          name: '小林',
          hears: ['zh'],
          settings: { publicRelays: false, relays: [url], sounds: false, learnTold: true, ui: 'zh', volume: 0 },
        }
      : undefined,
  });
let d, a;
try {
  [d, a] = await Promise.all([desk(true), browse('rec-a', srv.url, { locale: 'en-US' })]);
  await start(a, 'Ana');
  for (const c of [d, a]) await c.page.evaluate(`window.__jt.join('recordsrecordsrecor','Room','room')`);
  await Promise.all([d, a].map(c => joined(c, 1)));
  const [dpk, apk] = [await d.state(s => s.me.pk), await a.state(s => s.me.pk)];
  // a line said before, still on the screen: it is kept too
  await d.page.evaluate(
    who =>
      window.__jt.putLine({
        key: 'x1',
        who,
        uid: 1,
        seq: 0,
        at: Date.now(),
        text: 'Hello, can you hear me?',
        lang: 'en',
        out: '你好，听得到吗？',
        outLang: 'zh',
        live: false,
        sec: 1,
      }),
    apk,
  );
  await d.page.locator('.bar .ctl.rec').click();
  await d.wait(s => s.call.rec, 5000);
  await a.wait(s => s.call.people.some(p => p.keeps), 8000);
  const told = await a.page.locator('.strip.keeps').textContent();
  check(/Keeping a transcript of this call: 小林/.test(told ?? ''), `the other one is told: ${JSON.stringify(told)}`);
  const sys = await a.state(s => s.call.chat.filter(m => m.system).map(m => m.text));
  check(sys.includes('rec.on'), 'and it is said in the conversation');
  const mine = await d.page.locator('.strip.keeps').textContent();
  check(/你/.test(mine ?? ''), `the one who keeps it sees it too: ${JSON.stringify(mine)}`);
  // what is said and written after
  await d.page.evaluate(
    who =>
      window.__jt.putLine({
        key: 'x2',
        who,
        uid: 2,
        seq: 0,
        at: Date.now(),
        text: 'Shall we play tonight?',
        lang: 'en',
        out: '今晚一起玩吗？',
        outLang: 'zh',
        live: false,
        sec: 1,
      }),
    apk,
  );
  await d.page.evaluate(
    who =>
      window.__jt.putLine({
        key: 'x3',
        who,
        uid: 3,
        seq: 0,
        at: Date.now(),
        text: '好啊，九点见',
        lang: 'zh',
        live: false,
        sec: 1,
      }),
    dpk,
  );
  await a.page.evaluate(() => window.__jt.sendChat('see you at nine'));
  await d.wait(s => s.call.chat.some(m => m.text === 'see you at nine'), 8000);
  // the browser keeps one as well
  await a.page.locator('.bar .ctl.rec').click();
  await d.wait(s => s.call.people.some(p => p.keeps), 8000);
  const both = await d.page.locator('.strip.keeps').textContent();
  check(/你.*Ana|Ana.*你/.test(both ?? ''), `both who keep it are named: ${JSON.stringify(both)}`);
  await sleep(800);
  await d.page.screenshot({ path: path.join(shots, 'records-call.png') });
  await a.page.evaluate(() => window.__jt.sendChat('one more'));
  await sleep(500);
  await d.page.evaluate(() => window.__jt.hangup());
  await a.page.evaluate(() => window.__jt.hangup());
  await d.wait(s => s.kept && s.records.length === 1, 8000);
  check(true, 'after leaving, the desktop program says it was saved');
  await d.page.locator('.strip button', { hasText: '查看' }).click();
  await d.page.locator('.reclines p').first().waitFor({ timeout: 5000 });
  const lines = await d.page.locator('.reclines p').allTextContents();
  console.log('     ' + lines.join('\n     '));
  check(lines.length === 5, `5 lines kept (${lines.length}): the one on screen before, two said, two written`);
  check(
    lines.some(l => /Shall we play tonight\?.*今晚一起玩吗？/.test(l)),
    'what was said with its translation',
  );
  check(
    lines.some(l => /see you at nine/.test(l) && /打字/.test(l)),
    'what was written, marked as written',
  );
  await sleep(800);
  await d.page.screenshot({ path: path.join(shots, 'records-view.png') });
  // the browser's, in IndexedDB
  const web = await a.page.evaluate(async () => {
    await window.__jt.loadRecords();
    const h = window.__jt.state.records[0];
    return h && (await window.jt.records.get(h.id));
  });
  check(
    web?.lines.length >= 2 && web.lines.some(l => l.text === 'one more'),
    `the browser kept its own: ${web?.lines.length} lines`,
  );
  // still there after a restart, then deleted
  await d.close();
  d = await desk(false);
  const after = await d.state(s => s.records.length);
  check(after === 1, 'still there after a restart');
  await d.page.evaluate(() => window.__jt.ask('records'));
  await d.page.locator('.reclist .card').first().click();
  await d.page.locator('.recacts .btn.text', { hasText: '删除' }).click();
  await d.page.locator('.recacts .btn.bad', { hasText: '删除' }).click();
  await d.wait(s => s.records.length === 0, 5000);
  check(
    !fs.existsSync(path.join(d.data, 'records')) || !fs.readdirSync(path.join(d.data, 'records')).length,
    'deleted from disk',
  );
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
