// What each part of the engine costs: graphics memory, memory and time, started one stage after another.
//   node test/engine/budget.ts [auto|cpu] [name]
// Graphics memory is the whole card's use (nvidia-smi) minus what was there before, so close other programs first.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { makeEngine, LAB } from './harness.ts';
const [, , dev = 'auto', name = 'budget-' + dev] = process.argv;
const vram = () => {
  try {
    return +execFileSync('nvidia-smi', ['--query-gpu=memory.used', '--format=csv,noheader,nounits'])
      .toString()
      .split('\n')[0];
  } catch {
    return 0;
  }
};
/** committed memory, and what is resident (the working set, which Task Manager shows), in MB */
const ram = (pids: number[]) => {
  if (!pids.length) return '0';
  const [c, w] = execFileSync('powershell', [
    '-NoProfile',
    '-Command',
    `$p = Get-Process -Id ${pids.join(',')}; "$(($p | Measure-Object PrivateMemorySize64 -Sum).Sum) $(($p | Measure-Object WorkingSet64 -Sum).Sum)"`,
  ])
    .toString()
    .trim()
    .split(' ')
    .map(x => Math.round(+x / 2 ** 20));
  return `${w} resident (${c} committed)`;
};
const e = makeEngine(dev === 'cpu' ? 'cpu' : 'auto', name);
const base = vram();
let before = base,
  pids: number[] = [];
const rows: string[] = [];
for (const st of [['hear'], ['hear', 'translate'], ['hear', 'translate', 'speak']] as const) {
  const t = performance.now();
  await e.start([...st]);
  await new Promise(r => setTimeout(r, 3000));
  const now = vram(),
    all = e.status().pids,
    fresh = all.filter(p => !pids.includes(p));
  rows.push(
    `${st.at(-1)!.padEnd(10)} +${now - before} MB graphics, ${ram(fresh)} MB memory, started in ${Math.round(performance.now() - t)} ms`,
  );
  before = now;
  pids = all;
}
await e.probe();
const p = await e.probe();
rows.push(`total ${before - base} MB graphics, ${ram(pids)} MB memory`, 'probe ' + JSON.stringify(p));
// llama.cpp says where its memory goes
for (const f of ['ear', 'mind', 'mouth']) {
  const log = path.join(LAB, 'logs-' + name, f + '.log');
  if (!fs.existsSync(log)) continue;
  const lines = fs
    .readFileSync(log, 'utf8')
    .split('\n')
    .filter(l => /buffer size|KV self size|compute buffer|model size|weights/i.test(l))
    .map(l => l.replace(/^.*?(\w+_\w+: |load_tensors: )/, '$1').trim());
  rows.push(f + ':', ...[...new Set(lines)].slice(0, 14).map(l => '   ' + l));
}
console.log(rows.join('\n'));
await e.stop();
process.exit(0);
