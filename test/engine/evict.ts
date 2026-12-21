// A game that takes more graphics memory than is left: what Windows does to the engine's weights, what the engine does about it, and what a
// listener would hear. The engine speaks, recognises and translates the whole time; the stand-in game (bench/game.cjs, 6 ms of drawing per frame
// at 90 frames) starts holding GAME_MB, runs for a while and quits. Every 10 s one line: the card, each server on the card / in main memory, the
// voice's real-time factor, silence a listener would hear, recognition and translation times, the game's frame rate.
//   GAME_MB=11000 node --experimental-strip-types test/engine/evict.ts [seconds before] [seconds with the game] [seconds after]
// JT_GOVERN=0 for the engine as it was (nothing moves). Only in a GPU window (AGENTS.md, Traps).
import { spawn } from 'node:child_process';
import path from 'node:path';
import { makeEngine, ROOT, sleep } from './harness.ts';
import type { GpuSample } from '../../src/engine/gpumem.ts';
const [, , before = '60', during = '240', after = '240'] = process.argv;
const e = makeEngine('auto', 'evict');
let last: GpuSample | undefined;
const og = (e as any).onGpu.bind(e);
(e as any).onGpu = (s: GpuSample) => {
  last = s;
  og(s);
};
const t0 = performance.now();
const now = () => Math.round((performance.now() - t0) / 1000);
await e.start();
console.log(now(), 'started', JSON.stringify({ cpu: e.status().cpuStages, govern: process.env.JT_GOVERN !== '0' }));
let run = true;
const win = {
  rtf: [] as number[],
  silence: 0,
  said: 0,
  failed: 0,
  asr: [] as number[],
  mt: [] as number[],
  fps: [] as number[],
  p99: [] as number[],
};
const lines = [
  'Do you want to try the new map after dinner, or should we wait for the others?',
  'I think the boss has a second phase, so keep your shield ready when its health gets low.',
  'It was great talking with you today, see you tomorrow.',
];
let clip = new Float32Array(0);
const voice = (async () => {
  for (let i = 0; run; i++) {
    let start = 0,
      have = 0,
      gap = 0;
    const got: Int16Array[] = [];
    try {
      const m = await e.speak({ id: 'v' + i, text: lines[i % 3], lang: 'en' }, c => {
        const t = performance.now();
        if (!start) start = t + 50;
        const short = (t - start) / 1000 - have;
        if (short > 0) {
          gap += short * 1000;
          start += short * 1000;
        }
        have += c.length / 24000;
        if (!clip.length) got.push(c);
      });
      if (!clip.length) {
        const all = Int16Array.from(got.flatMap(c => [...c]));
        clip = Float32Array.from({ length: Math.floor(all.length / 1.5) }, (_, k) => all[Math.floor(k * 1.5)] / 32768);
      }
      win.said++;
      win.silence += gap;
      win.rtf.push(m.totalMs / 1000 / m.seconds);
    } catch (x) {
      win.failed++;
      console.log(now(), 'speak failed', (x as Error).message);
    }
    await sleep(300); // somebody talks, then a short pause, then the next sentence
  }
})();
const ear = (async () => {
  while (run) {
    if (clip.length) {
      const a = performance.now();
      try {
        await e.transcribe(clip, ['en']);
        win.asr.push(performance.now() - a);
      } catch {
        win.failed++;
      }
    }
    await sleep(450); // about as often as while somebody speaks
  }
})();
const mind = (async () => {
  for (let i = 0; run; i++) {
    const a = performance.now();
    try {
      await e.translate(
        ['今天聊得很开心，我们明天见。', '你晚上有空吗？一起吃饭吧。', '这个周末我想去爬山。'][i % 3] +
          ' '.repeat(i % 7) +
          '!'.repeat(Math.floor(i / 7) % 5),
        'en',
      );
      win.mt.push(performance.now() - a);
    } catch {
      win.failed++;
    }
    await sleep(1500);
  }
})();
const med = (x: number[]) => (x.length ? [...x].sort((a, b) => a - b)[x.length >> 1] : NaN);
let phase = 'before';
const tick = setInterval(() => {
  const s = last;
  const servers = (['hear', 'translate', 'speak'] as const)
    .map(st => {
      const srv = (e as any).server(st);
      const p = srv?.pid && s?.procs.get(srv.pid);
      const on = e.status().cpuStages?.includes(st) ? 'cpu' : 'gpu';
      return `${st[0]}:${on}${p ? ` ${Math.round(p.dedicatedMB)}/${Math.round(p.sharedMB)}` : ''}`;
    })
    .join(' ');
  console.log(
    String(now()).padStart(4),
    phase.padEnd(6),
    `card ${s ? Math.round(s.usedMB) : '?'} MB | ${servers} | voice rtf ${win.rtf.length ? Math.max(...win.rtf).toFixed(2) : '-'} silence ${Math.round(win.silence)} ms in ${win.said} | asr ${Math.round(med(win.asr))} mt ${Math.round(med(win.mt))} ms | fail ${win.failed}` +
      (win.fps.length ? ` | game ${Math.round(med(win.fps))} fps p99 ${med(win.p99).toFixed(1)} ms` : ''),
  );
  Object.assign(win, { rtf: [], silence: 0, said: 0, failed: 0, asr: [], mt: [], fps: [], p99: [] });
}, 10000);
await sleep(+before * 1000);
phase = 'game';
// GAMES=5500:90,5500:30 starts several stand-ins (graphics memory : frames per second); otherwise one with GAME_MB at 90 frames
const games = (process.env.GAMES ?? `${process.env.GAME_MB ?? 0}:90`).split(',').map((g, k) => {
  const [mb, fps] = g.split(':');
  const p = spawn(path.join(ROOT, 'node_modules/.bin/electron.cmd'), [path.join(ROOT, 'bench/game.cjs'), '6', fps], {
    shell: true,
    env: { ...process.env, GAME_MB: mb },
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  p.stdout!.setEncoding('utf8');
  p.stdout!.on('data', (d: string) => {
    for (const l of d.split('\n'))
      try {
        const j = JSON.parse(l);
        if (k === 0 && j.fps) win.fps.push(j.fps);
        if (k === 0 && j.p99) win.p99.push(j.p99);
        if (j.error) console.log(now(), 'game', k, j.error);
      } catch {
        /* not a frame line */
      }
  });
  return p;
});
await sleep(+during * 1000);
phase = 'after';
for (const g of games) spawn('taskkill', ['/pid', String(g.pid), '/t', '/f']);
await sleep(+after * 1000);
run = false;
clearInterval(tick);
await Promise.all([voice, ear, mind]);
console.log('moves', JSON.stringify(e.status().moves ?? []));
await e.stop();
process.exit(0);
