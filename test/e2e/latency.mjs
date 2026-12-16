// How long until a friend hears the translation, with packaged programs? One computer has the models and does everything, the other only listens.
//   node test/e2e/latency.mjs <JustTalk.exe> [game: none|90] [sentences=24]     GAME_MB=4000 lets the stand-in game hold graphics memory too
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { launch, LAB, ROOT, sleep } from './lib.mjs';
import { startRelay } from '../../relay/server.mjs';
const [exe, load = 'none', count = 24] = process.argv.slice(2),
  RATE = 16000;
const clips = [];
for (const f of fs.readdirSync(path.join(LAB, 'data/conv/mdzh')).filter(f => /^A.*wav$/.test(f))) {
  const b = fs.readFileSync(path.join(LAB, 'data/conv/mdzh', f)),
    who = f.slice(-9, -4);
  for (const l of fs.readFileSync(path.join(LAB, 'data/conv/mdzh', f.replace('wav', 'txt')), 'utf8').split('\n')) {
    const m = l.match(/^\[([\d.]+),([\d.]+)\]\s+(\S+)\s+\S+\s*(.*)/);
    if (!m || m[3] !== who || m[2] - m[1] < 1.2 || m[2] - m[1] > 3.5 || /\[/.test(m[4]) || m[4].trim().length < 6)
      continue;
    const x = new Int16Array(
      b.buffer.slice(b.byteOffset + 44 + Math.round(m[1] * RATE) * 2, b.byteOffset + 44 + Math.round(m[2] * RATE) * 2),
    );
    const loud = Math.max(...x.map(Math.abs)) * 0.04;
    let z = x.length;
    while (z > 0 && Math.abs(x[z - 1]) < loud) z--;
    clips.push(Buffer.from(x.buffer, 0, z * 2).toString('base64'));
  }
}
const step = clips.length / +count,
  use = Array.from({ length: Math.min(+count, clips.length) }, (_, i) => clips[Math.floor(i * step)]);
let game;
const fps = [];
if (load !== 'none') {
  game = spawn(path.join(ROOT, 'node_modules/electron/dist/electron.exe'), ['bench/game.cjs', '9', load], {
    cwd: ROOT,
  });
  game.stdout.on('data', b => {
    for (const l of String(b).split('\n')) if (l.includes('"fps"')) fps.push(JSON.parse(l));
  });
  await sleep(10000);
}
const relay = await startRelay({ port: 0, host: '127.0.0.1' });
const make = (k, name, lang, models) =>
  launch('lat-' + k, {
    exe,
    models,
    wav: path.join(LAB, 'silence.wav'),
    args: ['--mute-audio'],
    db: {
      onboarded: true,
      name,
      hears: [lang],
      settings: { publicRelays: false, relays: [`ws://127.0.0.1:${relay.port}`], ui: 'en', sounds: false },
    },
  });
const a = await make('a', 'Lin', 'zh'),
  b = await make('b', 'Sam', 'en', path.join(LAB, 'nothing'));
await a.wait(s => s.engine?.speak === 'ready' && !s.busy, 180000);
for (const c of [a, b]) await c.wait(s => s.relays.some(r => r.up), 20000);
for (const c of [a, b]) await c.page.evaluate(`window.__jt.join('latencylatencylaten12','x','room')`);
await Promise.all(
  [a, b].map(c => c.wait(s => s.call?.people[0]?.ready && s.call.people[0].stats?.state === 'direct', 60000)),
);
await b.page.evaluate(() => {
  const m = window.__jt.mixer,
    play = m.play.bind(m),
    seen = new Set();
  window.__heard = [];
  m.play = (i, c, p) => {
    play(i, c, p);
    if (p && !seen.has(c)) {
      seen.add(c);
      window.__heard.push(Date.now());
    }
  };
});
await sleep(2000);
const wait = [];
let missed = 0;
for (const [i, s] of use.entries()) {
  await b.page.evaluate('window.__heard.length = 0');
  const end = await a.page.evaluate(
    ([s, rate]) => {
      const f = Float32Array.from(
          new Int16Array(Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer),
          v => v / 32768,
        ),
        m = window.__jt.mixer,
        k = m.ctx.createBuffer(1, f.length, rate),
        n = m.ctx.createBufferSource();
      k.copyToChannel(f, 0);
      n.buffer = k;
      n.connect(m.mic.gain);
      n.start();
      return Date.now() + k.duration * 1000;
    },
    [s, RATE],
  );
  let h;
  for (const t = Date.now(); !h && Date.now() - t < 15000; await sleep(40))
    h = await b.page.evaluate('window.__heard[0]');
  if (h && i > 1) wait.push(h - end);
  else if (!h) missed++;
  await sleep(3500);
}
wait.sort((x, y) => x - y);
const q = p => Math.round(wait[Math.min(wait.length - 1, Math.floor(wait.length * p))]);
const mem = execFileSync('powershell', [
  '-NoProfile',
  '-ExecutionPolicy',
  'Bypass',
  '-File',
  path.join(LAB, 'gpumem.ps1'),
])
  .toString()
  .split('\n')
  .filter(
    l => l.includes(path.dirname(exe).replaceAll('/', '\\').split('\\').slice(-2).join('\\')) && /llama|tts/.test(l),
  )
  .map(l =>
    l
      .match(/dedicated\s+([\d,]+) MB\s+shared\s+([\d,]+)/)
      .slice(1)
      .join('+'),
  );
const f = fps.map(x => x.fps).sort((x, y) => x - y);
console.log(
  `${(await a.state(s => s.info.version)).padEnd(6)} game ${load}: heard after median ${q(0.5)} ms, slowest tenth ${q(0.9)} ms (n=${wait.length}, nothing heard ${missed}) | dedicated+shared ${mem.join('  ')}${f.length ? ` | game ${f[f.length >> 1]} fps` : ''}`,
);
await Promise.all([a.close(), b.close()]);
await relay.close();
if (game) execFileSync('taskkill', ['/PID', String(game.pid), '/T', '/F'], { stdio: 'ignore' });
process.exit();
