// A long call with two browsers and a desktop: memory, lost connections, missing translations. Every minute a few sentences, a cut network now and then.
//   node test/e2e/soak.mjs <JustTalk.exe> [minutes=15] [--built]
import path from 'node:path';
import { launch, LAB, sleep } from './lib.mjs';
import { browse, joined, say, serve, start } from './browser.mjs';
import { startRelay } from '../../relay/server.mjs';
const [exe, minutes = 15] = process.argv.slice(2).filter(a => !a.startsWith('--')),
  relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  url = `ws://127.0.0.1:${relay.port}`,
  srv = await serve({ relays: [url] }),
  silent = path.join(LAB, 'silence.wav');
const d = await launch('soak-d', {
    exe,
    wav: silent,
    args: ['--mute-audio'],
    db: {
      onboarded: true,
      name: 'Lin',
      hears: ['zh'],
      settings: { publicRelays: false, relays: [url], ui: 'en', sounds: false, learnTold: true },
    },
  }),
  a = await browse('soak-a', srv.url, { wav: silent, locale: 'en-US' }),
  b = await browse('soak-b', srv.url, { wav: silent, locale: 'ja-JP' }),
  all = [d, a, b];
await start(a, 'Ana');
await start(b, 'ゆい');
await d.wait(s => s.engine?.speak === 'ready' && !s.busy, 180000);
const clips = {};
for (const [l, x] of [
  ['zh', '我刚刚做好晚饭，你们那边现在几点了？'],
  ['en', "It's almost midnight here, but I'm not tired at all."],
  ['ja', 'こっちは朝だよ。今から犬の散歩に行くところ。'],
])
  clips[l] = await d.page.evaluate(
    `(async()=>{const p=[];await window.__jt.ai.speak({id:'c',text:${JSON.stringify(x)},lang:'${l}'},c=>p.push(...c));return p})()`,
  );
for (const c of all) {
  await c.page.evaluate(`window.__clip=${JSON.stringify(clips)}`);
  await c.page.evaluate(`window.__jt.join('soaksoaksoaksoaksoak','x','room')`);
}
await Promise.all(all.map(c => joined(c, 2)));
const heap = async c => {
  const s = await c.ctx.newCDPSession(c.page);
  await s.send('HeapProfiler.collectGarbage');
  const { usedSize } = await s.send('Runtime.getHeapUsage');
  await s.detach();
  return Math.round(usedSize / 1e6);
};
const seen = new Set(),
  first = [await heap(a), await heap(b)],
  t0 = Date.now();
let said = 0,
  got = 0,
  cuts = 0;
while (Date.now() - t0 < minutes * 60e3) {
  for (const [c, l] of [
    [d, 'zh'],
    [a, 'en'],
    [b, 'ja'],
  ]) {
    const before = await Promise.all(all.map(x => x.state(s => s.call.lines.filter(l => l.out).length)));
    await say(c, l);
    said += 2; // two people have to understand it
    await sleep(7500);
    for (const [i, x] of all.entries()) {
      if (x === c) continue;
      const n = await x.state(s => s.call.lines.filter(l => l.out).length);
      // the list keeps 200 lines, so it stops growing at some point
      if (n > before[i] || n >= 130) got++;
    }
  }
  if ((Date.now() - t0) / 60e3 > (cuts + 1) * 3) {
    cuts++;
    await a.page.evaluate(() => window.__jt.mesh._breakLinks());
    await sleep(6000);
    await Promise.all(all.map(c => joined(c, 2, 30000)));
  }
}
const last = [await heap(a), await heap(b)],
  errors = all.flatMap(c => c.errors.filter(e => !seen.has(e)));
console.log(
  `${minutes} min: understood ${got}/${said}, connections renewed ${cuts} times, memory of the pages ${first.join('/')} -> ${last.join('/')} MB, errors ${errors.length} ${errors.slice(0, 2).join(' | ')}`,
);
await Promise.all(all.map(c => c.close()));
await srv.close();
await relay.close();
process.exit(0);
