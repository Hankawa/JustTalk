// Where the graphics memory is, every two seconds: the whole card's use (every program, games included) and, per model server, how much of it
// is really on the card and how much Windows has moved to main memory. Windows' own counters, the same for every make of card, read by one
// small typeperf process (about 5 MB) that runs while the engine has a graphics card. docs/research/37-games.md
import { spawn, type ChildProcess } from 'node:child_process';
export interface GpuSample {
  at: number;
  /** graphics memory in use on the card, by everybody, in MB; NaN if the card could not be found */
  usedMB: number;
  /** per process id: on the card / moved out to main memory, in MB */
  procs: Map<number, { dedicatedMB: number; sharedMB: number }>;
}
const MB = 2 ** 20;
/** Splits one line of typeperf's CSV. */
const cells = (l: string) => [...l.matchAll(/"([^"]*)"/g)].map(m => m[1]);
/** `\\HOST\GPU Process Memory(pid_123_luid_0x0_0x1_phys_0)\Dedicated Usage` → { pid, luid, kind } */
export function column(h: string) {
  const p = h.match(
    /GPU Process Memory\(pid_(\d+)_(luid_0x[0-9a-f]+_0x[0-9a-f]+)_phys_\d+\)\\(Dedicated|Shared) Usage/i,
  );
  if (p) return { pid: +p[1], luid: p[2].toLowerCase(), kind: p[3].toLowerCase() as 'dedicated' | 'shared' };
  const a = h.match(/GPU Adapter Memory\((luid_0x[0-9a-f]+_0x[0-9a-f]+)_phys_\d+\)\\Dedicated Usage/i);
  if (a) return { pid: 0, luid: a[1].toLowerCase(), kind: 'adapter' as const };
  return undefined;
}
/** One sample from a header and a line of values. The card is the one on which our servers hold most; without any, `luid` from before, else the
 *  adapter with the most in use (the graphics card a game runs on). */
export function parse(
  header: string[],
  values: string[],
  at: number,
  luid?: string,
): { sample: GpuSample; luid?: string } {
  const cols = header.map(column),
    held = new Map<string, number>(),
    adapters = new Map<string, number>();
  values.forEach((v, i) => {
    const c = cols[i],
      x = parseFloat(v);
    if (!c || !Number.isFinite(x)) return;
    if (c.kind === 'adapter') adapters.set(c.luid, x);
    else if (c.kind === 'dedicated') held.set(c.luid, (held.get(c.luid) ?? 0) + x);
  });
  const ours = [...held].sort((a, b) => b[1] - a[1])[0];
  const card =
    ours && ours[1] > 64 * MB
      ? ours[0]
      : luid && adapters.has(luid)
        ? luid
        : [...adapters].sort((a, b) => b[1] - a[1])[0]?.[0];
  const procs = new Map<number, { dedicatedMB: number; sharedMB: number }>();
  values.forEach((v, i) => {
    const c = cols[i],
      x = parseFloat(v);
    if (!c || c.kind === 'adapter' || c.luid !== card || !Number.isFinite(x)) return;
    const p = procs.get(c.pid) ?? { dedicatedMB: 0, sharedMB: 0 };
    if (c.kind === 'dedicated') p.dedicatedMB += x / MB;
    else p.sharedMB += x / MB;
    procs.set(c.pid, p);
  });
  return { sample: { at, usedMB: card && adapters.has(card) ? adapters.get(card)! / MB : NaN, procs }, luid: card };
}
/** Samples until stopped. `pids` are the servers that use the graphics card now; call `watch` again when they change. */
export class GpuWatch {
  private p?: ChildProcess;
  private pids: number[] = [];
  private luid?: string;
  private bad = 0;
  failed = false;
  private onSample: (s: GpuSample) => void;
  constructor(onSample: (s: GpuSample) => void) {
    this.onSample = onSample;
  }
  watch(pids: number[]) {
    if (process.platform !== 'win32' || this.failed) return;
    const want = [...new Set(pids)].sort((a, b) => a - b);
    if (this.p && want.join() === this.pids.join()) return;
    this.stop();
    this.pids = want;
    const counters = [
      '\\GPU Adapter Memory(*)\\Dedicated Usage',
      ...want.flatMap(p => [
        `\\GPU Process Memory(pid_${p}_*)\\Dedicated Usage`,
        `\\GPU Process Memory(pid_${p}_*)\\Shared Usage`,
      ]),
    ];
    const p = (this.p = spawn('typeperf', [...counters, '-si', '2'], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    }));
    let header: string[] | undefined,
      rest = '',
      good = false;
    p.stdout!.setEncoding('utf8');
    p.stdout!.on('data', (d: string) => {
      const lines = (rest + d).split(/\r?\n/);
      rest = lines.pop() ?? '';
      for (const l of lines) {
        const c = cells(l);
        if (c.length < 2) continue;
        if (!header) {
          if (/PDH-CSV/i.test(c[0])) header = c;
          continue;
        }
        const r = parse(header, c, Date.now(), this.luid);
        this.luid = r.luid;
        good = true;
        this.onSample(r.sample);
      }
    });
    p.once('exit', () => {
      if (this.p !== p) return;
      this.p = undefined;
      // started again by the next `watch`; without these counters (an old Windows) three tries are enough
      if (!good && ++this.bad >= 3) this.failed = true;
    });
    p.once('error', () => {
      if (this.p === p) this.p = undefined;
      this.failed = true;
    });
  }
  stop() {
    const p = this.p;
    this.p = undefined;
    p?.kill();
  }
}
