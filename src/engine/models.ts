import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { CATALOG, RETIRED, type ModelFile } from '../shared/catalog.ts';
export interface ModelState {
  id: string;
  have: number;
  bytes: number;
  status: 'missing' | 'partial' | 'downloading' | 'verifying' | 'ready' | 'error';
  error?: string;
  bps?: number;
}
/** Resumable downloader with mirrors, SHA-256 verification and atomic publish. A file under its final name is always complete. */
export class ModelStore {
  readonly dir: string;
  private live = new Map<string, { state: ModelState; ac: AbortController; done: Promise<void> }>();
  private onChange: (s: ModelState) => void;
  private catalog: ModelFile[];
  constructor(dir: string, onChange: (s: ModelState) => void = () => {}, catalog = CATALOG) {
    this.dir = dir;
    this.onChange = onChange;
    this.catalog = catalog;
    fs.mkdirSync(dir, { recursive: true });
  }
  path(id: string) {
    return path.join(this.dir, this.catalog.find(m => m.id === id)!.file);
  }
  state(id: string): ModelState {
    const l = this.live.get(id);
    if (l) return l.state;
    const m = this.catalog.find(x => x.id === id)!,
      f = this.path(id);
    const size = (p: string) => {
      try {
        return fs.statSync(p).size;
      } catch {
        return -1;
      }
    };
    if (size(f) === m.bytes) return { id, have: m.bytes, bytes: m.bytes, status: 'ready' };
    const part = size(f + '.part');
    return { id, have: Math.max(0, part), bytes: m.bytes, status: part > 0 ? 'partial' : 'missing' };
  }
  all() {
    return this.catalog.map(m => this.state(m.id));
  }
  ready(ids: string[]) {
    return ids.every(i => this.state(i).status === 'ready');
  }
  freeBytes() {
    const s = fs.statfsSync(this.dir);
    return s.bavail * s.bsize;
  }
  /** Frees the space of models an earlier version downloaded and this one replaced. */
  retire() {
    for (const f of RETIRED) for (const p of [f, f + '.part']) fs.rmSync(path.join(this.dir, p), { force: true });
  }
  cancel(id: string) {
    this.live.get(id)?.ac.abort();
  }
  async remove(id: string) {
    this.cancel(id);
    await this.live.get(id)?.done.catch(() => {});
    for (const f of [this.path(id), this.path(id) + '.part']) fs.rmSync(f, { force: true });
    this.onChange(this.state(id));
  }
  /** Accepts a file the user already has (another PC, a USB stick) after checking it is exactly the expected model. */
  async importFile(src: string): Promise<string | undefined> {
    const size = fs.statSync(src).size,
      m = this.catalog.find(x => x.bytes === size);
    if (!m || (await this.hash(src)) !== m.sha256) return undefined;
    const tmp = this.path(m.id) + '.import';
    fs.copyFileSync(src, tmp);
    fs.renameSync(tmp, this.path(m.id));
    this.onChange(this.state(m.id));
    return m.id;
  }
  private async hash(f: string) {
    const h = createHash('sha256');
    for await (const c of fs.createReadStream(f, { highWaterMark: 1 << 22 })) h.update(c as Buffer);
    return h.digest('hex');
  }
  download(id: string): Promise<void> {
    const l = this.live.get(id);
    if (l) return l.done;
    const now = this.state(id);
    if (now.status === 'ready') return Promise.resolve();
    const m = this.catalog.find(x => x.id === id)!;
    const state: ModelState = { id, have: now.have, bytes: m.bytes, status: 'downloading' },
      ac = new AbortController();
    const done = this.run(m, state, ac.signal).then(
      () => {
        this.live.delete(id);
        this.onChange(this.state(id));
      },
      e => {
        this.live.delete(id);
        const aborted = ac.signal.aborted;
        this.onChange(aborted ? this.state(id) : { ...this.state(id), status: 'error', error: String(e.message ?? e) });
        if (!aborted) throw e;
      },
    );
    this.live.set(id, { state, ac, done });
    this.onChange(state);
    return done;
  }
  private async run(m: ModelFile, st: ModelState, signal: AbortSignal) {
    const f = this.path(m.id),
      part = f + '.part';
    const need = m.bytes - st.have;
    if (this.freeBytes() < need + 200e6) throw new Error(`disk-full:${Math.ceil(need / 1e6)}`);
    let last: Error = new Error('no source');
    for (let attempt = 0; attempt < m.urls.length * 3; attempt++) {
      if (signal.aborted) throw new Error('aborted');
      const url = m.urls[attempt % m.urls.length];
      try {
        let have = 0;
        try {
          have = fs.statSync(part).size;
        } catch {
          /* fresh */
        }
        if (have > m.bytes) {
          fs.rmSync(part);
          have = 0;
        }
        if (have < m.bytes) {
          const stall = new AbortController();
          let timer = setTimeout(() => stall.abort(), 30000);
          try {
            const r = await fetch(url, {
              headers: have ? { range: `bytes=${have}-` } : {},
              signal: AbortSignal.any([signal, stall.signal]),
              redirect: 'follow',
            });
            if (!r.ok || !r.body) throw new Error('HTTP ' + r.status);
            if (have && r.status !== 206) have = 0;
            const out = fs.createWriteStream(part, { flags: have ? 'a' : 'w' });
            let t0 = Date.now(),
              n0 = have,
              shown = 0;
            try {
              for await (const c of Readable.fromWeb(r.body as any)) {
                clearTimeout(timer);
                timer = setTimeout(() => stall.abort(), 30000);
                if (!out.write(c)) await new Promise(r => out.once('drain', r));
                have += (c as Buffer).length;
                const t = Date.now();
                if (t - shown > 250) {
                  st.have = have;
                  if (t - t0 > 1000) {
                    st.bps = ((have - n0) / (t - t0)) * 1000;
                    t0 = t;
                    n0 = have;
                  }
                  shown = t;
                  this.onChange({ ...st });
                }
              }
            } finally {
              await new Promise<void>(r => out.end(() => r()));
            }
          } finally {
            clearTimeout(timer);
          }
        }
        if (fs.statSync(part).size !== m.bytes) throw new Error('incomplete');
        st.have = m.bytes;
        st.status = 'verifying';
        st.bps = undefined;
        this.onChange({ ...st });
        if ((await this.hash(part)) !== m.sha256) {
          fs.rmSync(part);
          st.have = 0;
          st.status = 'downloading';
          throw new Error('checksum mismatch');
        }
        fs.renameSync(part, f);
        return;
      } catch (e) {
        if (signal.aborted) throw e;
        last = e as Error;
        st.status = 'downloading';
        await new Promise(r => setTimeout(r, 800 * (attempt + 1)));
      }
    }
    throw last;
  }
}
