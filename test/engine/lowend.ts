// Approximates weaker processors by pinning the inference servers to fewer cores of this one. Not a substitute for real laptops.
import { makeEngine } from './harness.ts';
import { execFileSync } from 'node:child_process';
const [, , cores, smt] = process.argv;
process.env.JT_THREADS = cores;
const mask = 2 ** (+cores * 2) - 1;
void smt;
const e = makeEngine('cpu', 'low' + cores);
await e.start();
for (const p of e.status().pids)
  execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${p}).ProcessorAffinity=${mask}`]);
await e.probe();
const r = await e.probe();
console.log(`${cores} cores`, JSON.stringify(r));
await e.stop();
process.exit(0);
