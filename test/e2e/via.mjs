// Why another computer translates for me (0.4.7): the desktop program without models says so and leads to the setting; who does what is written down.
//   node test/e2e/via.mjs [--built]
import fs from 'node:fs';
import path from 'node:path';
import { joined } from './browser.mjs';
import { launch, LAB, mute } from './lib.mjs';
import { startRelay } from '../../relay/server.mjs';
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
const relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  url = `ws://127.0.0.1:${relay.port}`,
  db = (name, hears) => ({
    onboarded: true,
    name,
    hears: [hears],
    settings: { publicRelays: false, relays: [url], ui: 'zh', sounds: false, learnTold: true, volume: 0 },
  });
let a, b;
try {
  [a, b] = await Promise.all([
    launch('via-a', { db: db('小林', 'zh') }),
    launch('via-b', { models: path.join(LAB, 'nothing'), db: db('Maya', 'en') }),
  ]);
  await Promise.all([a, b].map(c => mute(c)));
  await a.wait(s => s.engine?.translate === 'ready' && s.engine?.hear === 'ready', 240000);
  for (const c of [a, b]) await c.page.evaluate(`window.__jt.join('viaviaviaviaviaviavi','x','room')`);
  await Promise.all([a, b].map(c => joined(c, 1)));
  await b.wait(s => s.call?.people.some(x => x.ready), 30000);
  ok('no activity from a plan alone', await b.state(s => !s.call.via?.length));
  await a.page.evaluate(() => {
    const j = window.__jt;
    j.talk.piece(j.state.me.pk, { uid: 1, seq: 0, text: '明天我们去看海。', lang: 'zh', sec: 2, mood: 0 });
  });
  await b.wait(s => s.call?.via?.length, 30000);
  const why = await b.page.locator('.seat .via.why').innerText({ timeout: 10000 });
  ok(
    'the one without models is told why, and where to change it',
    why.includes('模型') && why.includes('去设置'),
    why.replace(/\n/g, ' '),
  );
  await b.shot('via-seat');
  await b.page.locator('.seat .via.why .btn').click();
  await b.page.locator('dialog[open]').waitFor({ timeout: 5000 });
  ok('the button opens the settings of the translation engine', true);
  await b.shot('via-settings');
  const log = fs.readFileSync(path.join(LAB, 'e2e', 'via-b', 'logs', 'call.log'), 'utf8');
  ok(
    'who translates for whom is written down here',
    /plan me=Maya .*Maya\[en -{3} p\d\].*小林>Maya:小林/.test(log),
    log.trim().split('\n').at(-1).slice(0, 300),
  );
  const errs = [a, b].flatMap(x => x.errors);
  ok('no page errors', !errs.length, errs.slice(0, 2).join(' ').slice(0, 300));
} catch (e) {
  fail++;
  console.log('ABORT', e.message.slice(0, 500));
  await b?.shot('fail-via').catch(() => {});
}
await Promise.all([a, b].map(x => x?.close()));
await relay.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
