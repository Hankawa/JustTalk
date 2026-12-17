// What showing a game costs the person who plays it: frame rate and frame times of a stand-in game, delay of translations, load of the computer.
//   node test/e2e/screenload.mjs <JustTalk.exe> [sentences per phase=10] [--game="6 90 1600 900"] [--built]
// The viewers are browsers on the same computer, so decoding and drawing their pictures is paid for here as well: real players have less to carry.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { launch, LAB, mute, ROOT, sleep } from './lib.mjs';
import { browse, joined, serve, start } from './browser.mjs';
import { startRelay } from '../../relay/server.mjs';
const [exe, count = 10] = process.argv.slice(2).filter(a => !a.startsWith('--')),
  game = (process.argv.find(a => a.startsWith('--game='))?.slice(7) ?? '6 90 1600 900').split(' '),
  RATE = 16000,
  clips = [];
for (const f of fs.readdirSync(path.join(LAB, 'data/conv/mdzh')).filter(f => /^A.*wav$/.test(f))) {
  const b = fs.readFileSync(path.join(LAB, 'data/conv/mdzh', f)),
    who = f.slice(-9, -4);
  for (const l of fs.readFileSync(path.join(LAB, 'data/conv/mdzh', f.replace('wav', 'txt')), 'utf8').split('\n')) {
    const m = l.match(/^\[([\d.]+),([\d.]+)\]\s+(\S+)\s+\S+\s*(.*)/);
    if (!m || m[3] !== who || m[2] - m[1] < 1.2 || m[2] - m[1] > 3.5 || /\[/.test(m[4]) || m[4].trim().length < 6)
      continue;
    const a = b.byteOffset + 44,
      x = new Int16Array(b.buffer.slice(a + Math.round(m[1] * RATE) * 2, a + Math.round(m[2] * RATE) * 2)),
      loud = Math.max(...x.map(Math.abs)) * 0.04;
    let z = x.length;
    while (z > 0 && Math.abs(x[z - 1]) < loud) z--;
    clips.push(Array.from(x.subarray(0, z)));
  }
}
const use = Array.from({ length: +count }, (_, i) => clips[Math.floor((i * clips.length) / +count)]),
  q = (a, p) => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))],
  gpu = () =>
    execFileSync('nvidia-smi', [
      '--query-gpu=utilization.gpu,utilization.encoder,utilization.decoder,memory.used',
      '--format=csv,noheader,nounits',
    ])
      .toString()
      .split(',')
      .map(Number);
console.log('before anything starts (GPU %, encoder %, decoder %, MB):', gpu().join(' '));
const frames = [],
  scene = spawn(path.join(ROOT, 'node_modules/electron/dist/electron.exe'), ['bench/scene.cjs', ...game], {
    cwd: ROOT,
  });
scene.stdout.on('data', d => {
  for (const l of String(d).split('\n'))
    try {
      frames.push({ at: Date.now(), ...JSON.parse(l) });
    } catch {
      /* not a line of numbers */
    }
});
const relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  url = `ws://127.0.0.1:${relay.port}`,
  srv = await serve({ relays: [url] }),
  silent = path.join(LAB, 'silence.wav'),
  rows = [];
let d, a, b;
const say = async (from, to, x) => {
  await to.page.evaluate('window.__first=undefined');
  const end = await from.page.evaluate(
    `new Promise(ok=>{const m=window.__jt.mixer,f=Float32Array.from(${JSON.stringify(x)},v=>v/32768),c=m.ctx.createBuffer(1,f.length,16000);c.copyToChannel(f,0);const s=m.ctx.createBufferSource();s.buffer=c;s.connect(m.mic.gain);s.onended=()=>ok(at+c.duration*1000);const at=Date.now();s.start()})`,
  );
  const t = await to.wait(() => window.__first, 7000).catch(() => undefined);
  await sleep(1200);
  return t && t - end;
};
async function phase(name, talk = true) {
  await sleep(2500);
  const from = Date.now(),
    out = [],
    back = [],
    load = [],
    timer = setInterval(() => load.push(gpu()), 1500);
  if (talk) for (const [i, x] of use.entries()) (i % 2 ? back : out).push(await (i % 2 ? say(a, d, x) : say(d, a, x)));
  else await sleep(12000);
  clearInterval(timer);
  const f = frames.filter(x => x.at > from + 500),
    mean = (l, k) => (l.reduce((s, x) => s + x[k], 0) / Math.max(1, l.length)).toFixed(0),
    heard = [...out, ...back].filter(Boolean);
  let sent = '';
  if (d)
    for (const [who, c] of [
      ['A', a],
      ['B', b],
    ]) {
      const id = await c.state(s => s.me.pk),
        s = await d.page
          .evaluate(
            `(async()=>{const s=window.__jt.screens;if(!s)return;await s.stats('${id}');await new Promise(r=>setTimeout(r,2000));return (await s.stats('${id}')).out})()`,
          )
          .catch(() => undefined);
      if (s) sent += ` ${who}: ${s.w}x${s.h} ${s.fps} fps ${s.kbps} kbit/s ${s.codec} ${s.by}`;
    }
  const row = {
    name,
    fps: mean(f, 'fps'),
    ms: q(
      f.map(x => x.ms),
      0.5,
    ),
    p99: q(
      f.map(x => x.p99),
      0.5,
    ),
    worst: Math.max(...f.map(x => x.p99)),
    delay: heard.length ? `${q(heard, 0.5)} / ${q(heard, 0.9)} ms, ${heard.length}/${use.length}` : '-',
    gpu: mean(load, 0),
    enc: mean(load, 1),
    dec: mean(load, 2),
    sent,
  };
  rows.push(row);
  console.log(
    `${name.padEnd(44)} game ${row.fps} fps, frame ${row.ms} ms, p99 ${row.p99} (worst ${row.worst}) | translation ${row.delay} | GPU ${row.gpu}% enc ${row.enc}% dec ${row.dec}%${sent}`,
  );
}
try {
  await sleep(4000);
  await phase('the game alone', false);
  [d, a, b] = await Promise.all([
    launch('load-d', {
      exe,
      real: true,
      args: [],
      db: {
        onboarded: true,
        name: 'Lin',
        hears: ['en'],
        settings: { publicRelays: false, relays: [url], ui: 'en', sounds: false, learnTold: true },
      },
    }),
    browse('load-a', srv.url, { wav: silent, locale: 'en-US' }),
    browse('load-b', srv.url, { wav: silent, locale: 'en-US' }),
  ]);
  await mute(d);
  await start(a, 'Ana');
  await start(b, 'Ben');
  await d.wait(s => s.engine?.speak === 'ready' && !s.busy, 240000);
  for (const c of [d, a, b]) {
    await c.page.evaluate(`window.__jt.join('screenloadscreenload','x','room')`);
    await c.page.evaluate(
      `(()=>{const m=window.__jt.mixer,p=m.play.bind(m);m.play=(i,k,x)=>{if(x)window.__first??=Date.now();p(i,k,x)}})()`,
    );
  }
  await Promise.all([d, a, b].map(c => joined(c, 2)));
  const [dpk, apk] = await Promise.all([d, a].map(c => c.state(s => s.me.pk)));
  await phase('and a translated call');
  await d.page.evaluate(
    `(async()=>window.__jt.startShow((await window.jt.screens()).find(s=>s.title.includes('test scene'))))()`,
  );
  await d.wait(s => s.call.show, 20000);
  await phase('and the game is shown, nobody watches');
  await a.page.evaluate(`window.__jt.watch('${dpk}',true)`);
  await a.wait(s => s.call.shows[0]?.live, 20000);
  await a.page.evaluate(`window.__jt.screens.size('${dpk}',1280,720)`);
  await phase('one person watches at 1280x720');
  await b.page.evaluate(`window.__jt.watch('${dpk}',true)`);
  await b.wait(s => s.call.shows[0]?.live, 20000);
  await b.page.evaluate(`window.__jt.screens.size('${dpk}',1280,720)`);
  await phase('two people watch');
  await d.page.evaluate('window.__jt.stopShow()');
  await a.page.evaluate(() => {
    const c = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 }),
      g = c.getContext('2d');
    setInterval(() => {
      const n = Date.now();
      for (let i = 0; i < 40; i++) {
        g.fillStyle = `hsl(${(n / 20 + i * 9) % 360} 60% 50%)`;
        g.fillRect(i * 32, (Math.sin(n / 300 + i) + 1) * 200, 32, 400);
      }
    }, 16);
    navigator.mediaDevices.getDisplayMedia = async () => c.captureStream(60);
    void window.__jt.startShow();
  });
  await d.wait(s => s.call.shows.length === 1, 15000);
  await d.page.evaluate(`window.__jt.watch('${apk}',true)`);
  await d.wait(s => s.call.shows[0]?.live, 20000);
  await phase('not showing, watching somebody instead');
} catch (e) {
  console.log('ABORT', e.message.slice(0, 400));
}
scene.kill();
await Promise.all([d, a, b].map(c => c?.close()));
await srv.close();
await relay.close();
fs.mkdirSync(path.join(LAB, 'cap'), { recursive: true });
fs.writeFileSync(path.join(LAB, 'cap', `load-${Date.now()}.json`), JSON.stringify(rows, null, 1));
process.exit(0);
