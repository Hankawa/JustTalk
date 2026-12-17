// How long until a translation is heard when browsers are in the call and a friend's computer does the work? Measured like latency.mjs: real short
// sentences, from the moment the sound stops to the first translated sound at the listener. Everything runs on one computer, so networks add to this.
//   node test/e2e/weblatency.mjs <JustTalk.exe> [sentences=20] [--built] [--net=latency ms,loss %]
// --net: what the first browser's connection is like, as far as Chromium can imitate it for calls
import fs from 'node:fs';
import path from 'node:path';
import { launch, LAB, sleep } from './lib.mjs';
import { browse, joined, serve, start } from './browser.mjs';
import { startRelay } from '../../relay/server.mjs';
const [exe, count = 20] = process.argv.slice(2).filter(a => !a.startsWith('--')),
  RATE = 16000,
  clips = [];
for (const f of fs.readdirSync(path.join(LAB, 'data/conv/mdzh')).filter(f => /^A.*wav$/.test(f))) {
  const b = fs.readFileSync(path.join(LAB, 'data/conv/mdzh', f)),
    who = f.slice(-9, -4);
  for (const l of fs.readFileSync(path.join(LAB, 'data/conv/mdzh', f.replace('wav', 'txt')), 'utf8').split('\n')) {
    const m = l.match(/^\[([\d.]+),([\d.]+)\]\s+(\S+)\s+\S+\s*(.*)/);
    if (!m || m[3] !== who || m[2] - m[1] < 1.2 || m[2] - m[1] > 3.5 || /\[/.test(m[4]) || m[4].trim().length < 6)
      continue;
    const x = new Int16Array(
        b.buffer.slice(
          b.byteOffset + 44 + Math.round(m[1] * RATE) * 2,
          b.byteOffset + 44 + Math.round(m[2] * RATE) * 2,
        ),
      ),
      loud = Math.max(...x.map(Math.abs)) * 0.04;
    let z = x.length;
    while (z > 0 && Math.abs(x[z - 1]) < loud) z--;
    clips.push(Array.from(x.subarray(0, z)));
  }
}
const step = clips.length / +count,
  use = Array.from({ length: +count }, (_, i) => clips[Math.floor(i * step)]),
  relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  url = `ws://127.0.0.1:${relay.port}`,
  srv = await serve({ relays: [url] }),
  silent = path.join(LAB, 'silence.wav'),
  med = a => a.slice().sort((x, y) => x - y)[a.length >> 1],
  p90 = a => a.slice().sort((x, y) => x - y)[Math.floor(a.length * 0.9)];
const desk = await launch('wlat-d', {
  exe,
  wav: silent,
  args: ['--mute-audio'],
  db: {
    onboarded: true,
    name: 'Lin',
    hears: ['en'],
    settings: { publicRelays: false, relays: [url], ui: 'en', sounds: false, learnTold: true },
  },
});
const a = await browse('wlat-a', srv.url, { wav: silent, locale: 'en-US' }),
  b = await browse('wlat-b', srv.url, { wav: silent, locale: 'en-US' });
await start(a, 'Ana');
await start(b, 'Ben');
await desk.wait(s => s.engine?.speak === 'ready' && !s.busy, 180000);
for (const c of [desk, a, b]) {
  await c.page.evaluate(`window.__jt.join('weblatencyweblatency','x','room')`);
  await c.page.evaluate(
    `(()=>{const m=window.__jt.mixer,p=m.play.bind(m);m.play=(i,k,x)=>{if(x)window.__first??=Date.now();p(i,k,x)}})()`,
  );
}
await Promise.all([desk, a, b].map(c => joined(c, 2)));
await sleep(1500);
const net = process.argv
  .find(x => x.startsWith('--net='))
  ?.slice(6)
  .split(',')
  .map(Number);
if (net) {
  const cdp = await a.ctx.newCDPSession(a.page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: net[0],
    downloadThroughput: -1,
    uploadThroughput: -1,
    packetLoss: net[1],
    packetQueueLength: 0,
    packetReordering: true,
  });
  await sleep(4000);
}
const wait = { 'browser -> desktop': [], 'browser -> browser': [], 'desktop -> browser': [] };
for (const [from, to] of [
  [a, { 'browser -> desktop': desk, 'browser -> browser': b }],
  [desk, { 'desktop -> browser': b }],
])
  for (const x of use) {
    for (const c of Object.values(to)) await c.page.evaluate('window.__first=undefined');
    const end = await from.page.evaluate(
      `new Promise(ok=>{const m=window.__jt.mixer,f=Float32Array.from(${JSON.stringify(x)},v=>v/32768),c=m.ctx.createBuffer(1,f.length,16000);c.copyToChannel(f,0);const s=m.ctx.createBufferSource();s.buffer=c;s.connect(m.mic.gain);s.onended=()=>ok(at+c.duration*1000);const at=Date.now();s.start()})`,
    );
    for (const [k, c] of Object.entries(to)) {
      const t = await c.wait(() => window.__first, 7000).catch(() => undefined);
      if (t) wait[k].push(t - end);
    }
    await sleep(2500);
  }
for (const [k, v] of Object.entries(wait))
  console.log(`${k.padEnd(20)} median ${med(v)} ms, slowest tenth ${p90(v)} ms, ${v.length}/${use.length} sentences`);
if (net)
  console.log(
    'as the desktop sees it:',
    JSON.stringify(await desk.state(s => s.call.people.map(p => [p.name, p.stats.rttMs, p.stats.lossPct]))),
  );
console.log('understood:', JSON.stringify(await desk.state(s => s.call.lines.filter(l => l.out).length)));
await Promise.all([desk, a, b].map(c => c.close()));
await srv.close();
await relay.close();
process.exit(0);
