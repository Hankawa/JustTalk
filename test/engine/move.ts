// Moving stages between the graphics card and the processor while the engine is busy: the voice speaks sentence after sentence and translation
// runs beside it; the voice and translation are sent to the processor by hand, and the engine brings them back by itself once it sees room.
// Every sentence must finish, no request may fail, and no gap inside a sentence may come from a move. Graphics memory: about 3 GB.
//   node --experimental-strip-types test/engine/move.ts
import { execFileSync } from 'node:child_process';
import { makeEngine, sleep } from './harness.ts';
import type { GpuSample } from '../../src/engine/gpumem.ts';
const e = makeEngine('auto', 'move');
const pws = (pids: number[]) =>
  Math.round(
    +execFileSync('powershell', [
      '-NoProfile',
      '-Command',
      `(Get-CimInstance Win32_PerfRawData_PerfProc_Process | ? { @(${pids.join(',')}) -contains $_.IDProcess } | Measure-Object WorkingSetPrivate -Sum).Sum`,
    ]) /
      2 ** 20,
  );
const alive = (pids: number[]) =>
  execFileSync('powershell', [
    '-NoProfile',
    '-Command',
    `@(Get-Process -Id ${pids.join(',')} -ErrorAction SilentlyContinue).Count`,
  ])
    .toString()
    .trim();
const samples: GpuSample[] = [];
const og = (e as any).onGpu.bind(e);
(e as any).onGpu = (s: GpuSample) => {
  samples.push(s);
  og(s);
};
const t0 = performance.now();
const now = () => ((performance.now() - t0) / 1000).toFixed(1).padStart(6);
await e.start(['translate', 'speak']);
console.log(now(), 'started', JSON.stringify({ cpu: e.status().cpuStages, pids: e.status().pids }));
let phase = 'gpu';
const stats = new Map<string, { said: number; failed: number; gap: number; rtf: number[] }>();
const st = () => {
  let s = stats.get(phase);
  if (!s) stats.set(phase, (s = { said: 0, failed: 0, gap: 0, rtf: [] }));
  return s;
};
let run = true,
  tr = 0,
  trFailed = 0;
const lines = [
  'Do you want to try the new map after dinner, or should we wait for the others?',
  'I think the boss has a second phase, so keep your shield ready when its health gets low.',
  'It was great talking with you today, see you tomorrow.',
];
const voice = (async () => {
  for (let i = 0; run; i++) {
    // what a listener would hear with playback starting 50 ms after the first sound, as the mixer does without waiting: silence inserted
    let start = 0,
      have = 0,
      gap = 0;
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
      });
      const s = st();
      s.said++;
      s.gap += gap;
      s.rtf.push(m.totalMs / 1000 / m.seconds);
    } catch (x) {
      st().failed++;
      console.log(now(), 'speak failed', (x as Error).message);
    }
  }
})();
const text = (async () => {
  for (let i = 0; run; i++)
    try {
      await e.translate(
        ['今天聊得很开心，我们明天见。', '你晚上有空吗？一起吃饭吧。', '这个周末我想去爬山。'][i % 3] +
          ' '.repeat(i % 7) +
          '#'.repeat(Math.floor(i / 7) % 9),
        'en',
      );
      tr++;
      await sleep(50); // answers from the cache come back at once; let the rest of the program run
    } catch (x) {
      trFailed++;
      console.log(now(), 'translate failed', (x as Error).message);
    }
})();
const show = () => {
  const s = samples.at(-1);
  const procs = s
    ? [...s.procs].map(([p, x]) => `${p}:${Math.round(x.dedicatedMB)}/${Math.round(x.sharedMB)}`).join(' ')
    : '';
  console.log(
    now(),
    phase.padEnd(10),
    `card ${s ? Math.round(s.usedMB) : '?'} MB, per server on card/out ${procs}; cpu ${JSON.stringify(e.status().cpuStages)}; working set ${pws(e.status().pids)} MB`,
  );
};
await sleep(12000);
show();
const pids0 = e.status().pids;
phase = 'voice-cpu';
await (e as any).move({ stage: 'speak', to: 'cpu', why: 'test' });
show();
await sleep(12000);
phase = 'both-cpu';
await (e as any).move({ stage: 'translate', to: 'cpu', why: 'test' });
show();
console.log(now(), 'old servers still running:', alive(pids0.filter(p => !e.status().pids.includes(p))) || 0);
// the engine itself should bring them back: there is room on the card
const tBack = performance.now();
while (e.status().cpuStages?.length && performance.now() - tBack < 240e3) {
  await sleep(5000);
  const c = e.status().cpuStages ?? [];
  const p = c.length === 2 ? 'both-cpu' : c.length === 1 ? 'one-back' : 'back';
  if (p !== phase) {
    phase = p;
    show();
  }
}
phase = 'back';
await sleep(12000);
show();
run = false;
await Promise.all([voice, text]);
await sleep(1500);
const left = pids0.filter(p => !e.status().pids.includes(p));
console.log(now(), 'replaced servers still running:', left.length ? alive(left) : 0);
for (const [k, s] of stats)
  console.log(
    k.padEnd(10),
    `sentences ${s.said}, failed ${s.failed}, silence from waiting inside sentences ${Math.round(s.gap)} ms in all, real-time factor ${Math.min(...s.rtf).toFixed(2)}-${Math.max(...s.rtf).toFixed(2)}`,
  );
console.log(`translations ${tr}, failed ${trFailed}`);
const iv = samples.slice(1).map((x, i) => x.at - samples[i].at);
console.log(
  `samples ${samples.length}, longest interval ${Math.max(...iv)} ms; NaN ${samples.filter(x => !Number.isFinite(x.usedMB)).length}`,
);
if (process.env.SHOW)
  for (const x of samples)
    console.log(((x.at - samples[0].at) / 1000).toFixed(0), Math.round(x.usedMB), [...x.procs.keys()].join(','));
console.log('moves', JSON.stringify(e.status().moves));
await e.stop();
process.exit(0);
