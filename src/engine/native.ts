// Lifecycle of the native inference servers: start, health, restart with back-off, and cleanup of leftovers from a crashed run.
import { spawn, execFile, type ChildProcess } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { randomBytes } from 'node:crypto';
import { request } from './http.ts';
const run = promisify(execFile);
export interface Gpu {
  index: number;
  name: string;
  totalMB: number;
  freeMB: number;
  integrated: boolean;
}
const freePort = () =>
  new Promise<number>((res, rej) => {
    const s = net.createServer();
    s.once('error', rej);
    s.listen(0, '127.0.0.1', () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => res(p));
    });
  });
export const isIntegrated = (name: string) =>
  /Radeon\(TM\) (Graphics|\d+M)\b|Intel\(R\) (UHD|HD|Iris|Graphics)|Vega \d+ Graphics|Adreno/i.test(name) &&
  !/\bArc\(TM\) [AB]\d/i.test(name);
export async function listGpus(llamaDir: string): Promise<Gpu[]> {
  try {
    const { stdout, stderr } = await run(path.join(llamaDir, 'llama-server.exe'), ['--list-devices'], {
      cwd: llamaDir,
      timeout: 20000,
      windowsHide: true,
    });
    const gpus = [...(stdout + stderr).matchAll(/Vulkan(\d+):\s*(.+?)\s*\((\d+) MiB, (\d+) MiB free\)/g)].map(m => ({
      index: +m[1],
      name: m[2],
      totalMB: +m[3],
      freeMB: +m[4],
      integrated: isIntegrated(m[2]),
    }));
    // Vulkan's "free" leaves out what other programs hold through Direct3D, a game for example (15 GB "free" beside a game holding 11).
    // NVIDIA's driver tool counts everybody; other cards keep Vulkan's number. docs/research/24-small-and-light.md
    if (gpus.some(g => /NVIDIA/i.test(g.name)))
      try {
        const { stdout: q } = await run(
          'nvidia-smi',
          ['--query-gpu=name,memory.total,memory.used', '--format=csv,noheader,nounits'],
          {
            timeout: 8000,
            windowsHide: true,
          },
        );
        for (const l of q.trim().split(/\r?\n/)) {
          const [name, total, used] = l.split(',').map(x => x.trim());
          const g = gpus.find(x => x.name.includes(name) || name.includes(x.name.replace(/^NVIDIA\s+/, '')));
          if (g && +total > 0) g.freeMB = Math.min(g.freeMB, +total - +used);
        }
      } catch {
        /* no nvidia-smi: keep Vulkan's number */
      }
    return gpus;
  } catch {
    return [];
  }
}
export interface ServerSpec {
  name: string;
  exe: string;
  cwd: string;
  args: (port: number) => string[];
  env?: Record<string, string>;
  health?: string;
}
export class NativeServer {
  port = 0;
  token = randomBytes(16).toString('hex');
  state: 'stopped' | 'starting' | 'ready' | 'failed' = 'stopped';
  restarts = 0;
  lastError = '';
  private proc?: ChildProcess;
  private stopping = false;
  private crashes: number[] = [];
  private starting?: Promise<void>;
  private spec: ServerSpec;
  private logDir: string;
  private onState: () => void;
  constructor(spec: ServerSpec, logDir: string, onState: () => void) {
    this.spec = spec;
    this.logDir = logDir;
    this.onState = onState;
  }
  get base() {
    return `http://127.0.0.1:${this.port}`;
  }
  get pid() {
    return this.proc?.pid;
  }
  private set(s: NativeServer['state']) {
    this.state = s;
    this.onState();
  }
  /** Test rigs only (JT_ATTACH): use servers somebody else started. */
  attach(a: { port: number; token: string }) {
    this.port = a.port;
    this.token = a.token;
    this.set('ready');
    return Promise.resolve();
  }
  start(): Promise<void> {
    return (this.starting ??= this.launch().finally(() => {
      this.starting = undefined;
    }));
  }
  private async launch(): Promise<void> {
    this.stopping = false;
    this.set('starting');
    this.port = await freePort();
    fs.mkdirSync(this.logDir, { recursive: true });
    const logFile = path.join(this.logDir, this.spec.name + '.log');
    const log = fs.openSync(logFile, 'w');
    const p = spawn(this.spec.exe, this.spec.args(this.port), {
      cwd: this.spec.cwd,
      env: {
        ...process.env,
        // Weights belong in plain graphics memory. The part of it that the processor can reach as well (the default) is moved to main memory by the
        // driver as soon as a game needs room, and every token then takes ten times as long: docs/research/4-latency.md.
        GGML_VK_DISABLE_HOST_VISIBLE_VIDMEM: process.env.JT_OLDMEM ? undefined : '1',
        JUSTTALK_TOKEN: this.token,
        LLAMA_API_KEY: this.token,
        ...this.spec.env,
      },
      stdio: ['ignore', log, log],
      windowsHide: true,
    });
    fs.closeSync(log);
    this.proc = p;
    this.notePid(p.pid);
    let exited = false;
    p.once('error', e => {
      exited = true;
      this.lastError = e.message;
    });
    p.once('exit', code => {
      exited = true;
      this.forgetPid(p.pid);
      if (this.proc === p) this.proc = undefined;
      if (this.stopping || this.state !== 'ready') return;
      this.lastError = `${this.spec.name} exited (${code})`;
      void this.recover();
    });
    const t = Date.now();
    while (Date.now() - t < 240_000) {
      if (exited) {
        const tail = fs.existsSync(logFile)
          ? fs.readFileSync(logFile, 'utf8').trim().split('\n').slice(-2).join(' ').slice(0, 300)
          : '';
        this.lastError = tail || this.lastError || 'exited during start';
        this.set('failed');
        throw new Error(`${this.spec.name}: ${this.lastError}`);
      }
      try {
        const r = await request(this.base + (this.spec.health ?? '/health'), { timeoutMs: 2000 });
        await r.text();
        if (r.ok) {
          this.set('ready');
          return;
        }
      } catch {
        /* not listening yet */
      }
      await new Promise(r => setTimeout(r, 120));
    }
    p.kill();
    this.set('failed');
    throw new Error(`${this.spec.name}: start timeout`);
  }
  private async recover() {
    const now = Date.now();
    this.crashes = this.crashes.filter(t => now - t < 120_000);
    this.crashes.push(now);
    if (this.crashes.length > 3) {
      this.set('failed');
      return;
    }
    this.restarts++;
    this.set('starting');
    await new Promise(r => setTimeout(r, 300 * this.crashes.length));
    if (!this.stopping) await this.start().catch(() => {});
  }
  async stop() {
    this.stopping = true;
    const p = this.proc;
    if (p && p.exitCode === null)
      await new Promise<void>(r => {
        p.once('exit', () => r());
        p.kill();
        setTimeout(r, 3000);
      });
    this.set('stopped');
  }
  private pidFile(pid?: number) {
    return path.join(this.logDir, `pid-${pid}`);
  }
  private notePid(pid?: number) {
    if (pid) fs.writeFileSync(this.pidFile(pid), this.spec.exe);
  }
  private forgetPid(pid?: number) {
    try {
      fs.unlinkSync(this.pidFile(pid));
    } catch {
      /* already gone */
    }
  }
}
/** Servers outlive a hard crash of the app on Windows; end only those we recorded ourselves and whose image path still matches. */
export async function reapStale(logDir: string) {
  if (!fs.existsSync(logDir)) return;
  for (const f of fs.readdirSync(logDir).filter(f => /^pid-\d+$/.test(f))) {
    const pid = f.slice(4),
      exe = fs.readFileSync(path.join(logDir, f), 'utf8');
    try {
      const { stdout } = await run(
        'powershell.exe',
        ['-NoProfile', '-Command', `(Get-Process -Id ${pid} -ErrorAction Stop).Path`],
        { windowsHide: true },
      );
      if (stdout.trim().toLowerCase() === exe.toLowerCase()) process.kill(+pid);
    } catch {
      /* not running */
    }
    try {
      fs.unlinkSync(path.join(logDir, f));
    } catch {
      /* ignore */
    }
  }
}
