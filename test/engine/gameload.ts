// What a game does to the engine: real-time factor of the voice, recognition and translation times, and memory, first alone, then beside a
// stand-in game that keeps processor cores busy (and, with GAME=1, the graphics card through bench/game.cjs), then alone again.
//   node --experimental-strip-types test/engine/gameload.ts [auto|cpu] [busy threads] [rounds]
// BURN_DUTY=0.8 share of each 11 ms frame a busy thread works; PRIO=BelowNormal sets the model servers' priority; JT_THREADS as in the engine.
// GAME=1 GAME_MB=… also starts the stand-in game on the graphics card (only in a GPU window: see AGENTS.md, Traps).
import { Worker } from 'node:worker_threads';
import { execFileSync, spawn } from 'node:child_process';
import path from 'node:path';
import { makeEngine, med, ROOT, sleep } from './harness.ts';
const [, , dev = 'cpu', burn = '8', rounds = '3'] = process.argv;
const duty = +(process.env.BURN_DUTY ?? 0.8);
const e = makeEngine(dev === 'cpu' ? 'cpu' : 'auto', 'gameload-' + dev);
const ws = (pids: number[]) =>
  pids.length
    ? Math.round(
        +execFileSync('powershell', [
          '-NoProfile',
          '-Command',
          `(Get-Process -Id ${pids.join(',')} | Measure-Object PrivateMemorySize64 -Sum).Sum`,
        ]) /
          2 ** 20,
      )
    : 0;
/** Task Manager's "memory" column: the private working set */
const pws = (pids: number[]) =>
  pids.length
    ? Math.round(
        +execFileSync('powershell', [
          '-NoProfile',
          '-Command',
          `(Get-CimInstance Win32_PerfRawData_PerfProc_Process | ? { @(${pids.join(',')}) -contains $_.IDProcess } | Measure-Object WorkingSetPrivate -Sum).Sum`,
        ]) /
          2 ** 20,
      )
    : 0;
const t0 = performance.now();
await e.start();
console.log(
  `started in ${Math.round(performance.now() - t0)} ms`,
  JSON.stringify(e.status().cpuStages),
  e.status().device,
);
const pids = e.status().pids;
if (process.env.PRIO)
  for (const p of pids)
    execFileSync('powershell', [
      '-NoProfile',
      '-Command',
      `(Get-Process -Id ${p}).PriorityClass='${process.env.PRIO}'`,
    ]);
const lines = [
  'It was great talking with you today, see you tomorrow.',
  'Do you want to try the new map after dinner, or should we wait for the others?',
  'I think the boss has a second phase, so keep your shield ready when its health gets low.',
];
const zh = ['今天聊得很开心，我们明天见。', '你晚上有空吗？一起吃饭吧。', '这个周末我想去爬山。'];
let clip = new Float32Array(0);
async function round() {
  const rtf: number[] = [],
    first: number[] = [],
    asr: number[] = [],
    mt: number[] = [];
  for (const t of lines) {
    const p: Int16Array[] = [];
    const m = await e.speak({ id: 'm' + Math.random(), text: t, lang: 'en' }, c => p.push(c));
    rtf.push(m.totalMs / 1000 / m.seconds);
    first.push(m.firstMs);
    if (!clip.length) {
      const all = Int16Array.from(p.flatMap(c => [...c]));
      clip = Float32Array.from({ length: Math.floor(all.length / 1.5) }, (_, i) => all[Math.floor(i * 1.5)] / 32768);
    }
  }
  for (let i = 0; i < 3; i++) {
    const a = performance.now();
    await e.transcribe(clip, ['en']);
    asr.push(performance.now() - a);
  }
  for (const q of zh) {
    const a = performance.now();
    await e.translate(q + ' '.repeat(Math.floor(Math.random() * 9)), 'en');
    mt.push(performance.now() - a);
  }
  return {
    rtf: +Math.max(...rtf).toFixed(2),
    rtfMed: +med(rtf).toFixed(2),
    firstMs: Math.round(med(first)),
    asrMs: Math.round(med(asr)),
    mtMs: Math.round(med(mt)),
  };
}
async function phase(name: string) {
  for (let i = 0; i < +rounds; i++) {
    const r = await round();
    console.log(name.padEnd(6), JSON.stringify(r), `private ${ws(pids)} MB, private working set ${pws(pids)} MB`);
  }
}
await round(); // warm
await phase('alone');
const burners: Worker[] = [];
for (let i = 0; i < +burn; i++)
  burners.push(
    new Worker(
      `const { workerData: d } = require('node:worker_threads'); const sab = new Int32Array(new SharedArrayBuffer(4));
       for (;;) { const t = performance.now(); while (performance.now() - t < 11 * d) Math.sqrt(Math.random()); Atomics.wait(sab, 0, 0, 11 * (1 - d)); }`,
      { eval: true, workerData: duty },
    ),
  );
const game = process.env.GAME
  ? spawn(path.join(ROOT, 'node_modules/.bin/electron.cmd'), [path.join(ROOT, 'bench/game.cjs'), '6', '90'], {
      shell: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
  : undefined;
game?.stdout?.on('data', d => process.env.FPS && process.stdout.write('  game ' + d));
await sleep(3000);
await phase(`game${burn}`);
for (const b of burners) await b.terminate();
game?.kill();
await sleep(3000);
await phase('after');
await e.stop();
process.exit(0);
