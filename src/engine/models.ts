// Model files on this computer: what is there, and getting what is missing.
//
// A file is fetched in pieces from several places at once. Every piece is checked against a hash that ships with the app, so it does not matter who
// delivered it: a public site, another site, or a friend. Places that turn out slow are left for faster ones; a place that delivers wrong data is dropped.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { CATALOG, RETIRED, type ModelFile } from '../shared/catalog.ts';
import { PIECE, PIECES } from '../shared/pieces.ts';

export interface ModelState {
  id: string;
  have: number;
  bytes: number;
  status: 'missing' | 'partial' | 'downloading' | 'verifying' | 'ready' | 'error';
  error?: string;
  bps?: number;
  /** who is delivering, fastest first */
  from?: string[];
}
type Fetch = (url: string, o: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;
/** Somewhere a stretch of a file can come from. */
export interface Source {
  name: string;
  read(m: ModelFile, from: number, to: number, signal: AbortSignal): AsyncIterable<Uint8Array>;
  /** how many stretches it may deliver at the same time */ max: number;
}
interface Place extends Source {
  busy: number;
  /** bytes per second of one connection, smoothed */ rate: number;
  tried: boolean;
  fails: number;
  until: number;
  got: number;
  wrong: number;
  dead?: boolean;
}
const CONNS = 16; // shared by the files that download at the moment
const STALL_MS = 20_000;
const GIVE_UP_MS = 90_000; // long enough for a friend to be asked, to agree, and to connect
export const pieceCount = (m: { bytes: number }) => Math.ceil(m.bytes / PIECE);
const pieceHash = (m: ModelFile, i: number) => (PIECES[m.id] ?? '').slice(i * 22, i * 22 + 22);
const sum = (b: Uint8Array | ReturnType<typeof createHash>) =>
  (b instanceof Uint8Array ? createHash('sha256').update(b) : b).digest().subarray(0, 16).toString('base64url');

/** A public site. Sites answer with a redirect to their storage; remembering it saves a round trip for every further piece. */
export function site(url: string, get: Fetch = fetch as Fetch, tag = ''): Source {
  let direct = '';
  return {
    name: new URL(url).hostname.replace(/^www\./, '') + tag,
    max: CONNS,
    async *read(_m, from, to, signal) {
      const ask = (u: string) => get(u, { headers: { range: `bytes=${from}-${to - 1}` }, signal });
      let r = await ask(direct || url);
      if (!r.ok && direct) {
        direct = '';
        r = await ask(url);
      }
      if (!r.body || (r.status !== 206 && !(r.status === 200 && from === 0))) throw new Error('HTTP ' + r.status);
      if (r.url.startsWith('http')) direct = r.url;
      const b = r.body.getReader();
      try {
        for (let x; !(x = await b.read()).done;) yield x.value;
      } finally {
        void b.cancel().catch(() => {});
      }
    },
  };
}

interface Opts {
  catalog?: ModelFile[];
  /** further ways to reach the same sites, such as through the system's proxy */ via?: { tag: string; get: Fetch }[];
}
/** A file under its final name is always complete and checked. */
export class ModelStore {
  readonly dir: string;
  private live = new Map<string, { state: ModelState; ac: AbortController; done: Promise<void>; places: Place[] }>();
  private friends = new Map<string, Source & { ids: string[] }>();
  private onChange: (s: ModelState) => void;
  private catalog: ModelFile[];
  private via: { tag: string; get: Fetch }[];
  constructor(dir: string, onChange: (s: ModelState) => void = () => {}, o: Opts = {}) {
    this.dir = dir;
    this.onChange = onChange;
    this.catalog = o.catalog ?? CATALOG;
    this.via = o.via ?? [];
    fs.mkdirSync(dir, { recursive: true });
  }
  private model(id: string) {
    return this.catalog.find(m => m.id === id)!;
  }
  path(id: string) {
    return path.join(this.dir, this.model(id).file);
  }
  state(id: string): ModelState {
    const l = this.live.get(id);
    if (l) return l.state;
    const m = this.model(id),
      f = this.path(id);
    const size = (p: string) => {
      try {
        return fs.statSync(p).size;
      } catch {
        return -1;
      }
    };
    if (size(f) === m.bytes) return { id, have: m.bytes, bytes: m.bytes, status: 'ready' };
    const p = new Progress(f + '.part', m),
      have = p.known ? p.have() : Math.min(m.bytes, Math.max(0, size(f + '.part')));
    return { id, have, bytes: m.bytes, status: have > 0 ? 'partial' : 'missing' };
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
  private clear(f: string) {
    for (const x of ['', '.part', '.part.json', '.import']) fs.rmSync(f + x, { force: true });
  }
  /** Frees the space of models an earlier version downloaded and this one replaced. */
  retire() {
    for (const f of RETIRED) this.clear(path.join(this.dir, f));
  }
  cancel(id: string) {
    this.live.get(id)?.ac.abort();
  }
  async remove(id: string) {
    this.cancel(id);
    await this.live.get(id)?.done.catch(() => {});
    this.clear(this.path(id));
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

  // ---- friends ------------------------------------------------------------------------------------------------------------
  /** Contents I can pass on, named by their hash: the same whatever version of the app either side runs. */
  shareable(): string[] {
    return this.catalog.filter(m => this.state(m.id).status === 'ready').map(m => m.sha256);
  }
  /** A stretch of a finished model, for a friend. Only files from the catalogue can be named, and only by content. */
  async readShared(sha256: string, from: number, to: number): Promise<Uint8Array | undefined> {
    const m = this.catalog.find(x => x.sha256 === sha256);
    if (!m || !(from >= 0 && to > from && to <= m.bytes && to - from <= 1 << 20) || this.state(m.id).status !== 'ready')
      return undefined;
    const h = await fs.promises.open(this.path(m.id), 'r');
    try {
      const b = Buffer.allocUnsafe(to - from);
      const { bytesRead } = await h.read(b, 0, b.length, from);
      return bytesRead === b.length ? b : undefined;
    } finally {
      await h.close();
    }
  }
  addFriend(id: string, sha256: string[], s: Source) {
    const f = { ...s, ids: this.catalog.filter(m => sha256.includes(m.sha256)).map(m => m.id) };
    this.friends.set(id, f);
    for (const [m, l] of this.live) if (f.ids.includes(m)) l.places.push(place(s));
  }
  dropFriend(id: string) {
    const f = this.friends.get(id);
    this.friends.delete(id);
    for (const l of this.live.values()) for (const p of l.places) if (p.name === f?.name) p.dead = true;
  }

  // ---- downloading --------------------------------------------------------------------------------------------------------
  download(id: string): Promise<void> {
    const l = this.live.get(id);
    if (l) return l.done;
    const now = this.state(id);
    if (now.status === 'ready') return Promise.resolve();
    const m = this.model(id);
    const state: ModelState = { id, have: now.have, bytes: m.bytes, status: 'downloading' },
      ac = new AbortController(),
      places = [
        ...m.urls.map(u => site(u)),
        ...this.via.flatMap(v => m.urls.map(u => site(u, v.get, v.tag))),
        ...[...this.friends.values()].filter(f => f.ids.includes(id)),
      ].map(place);
    const done = this.run(m, state, ac.signal, places).then(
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
    this.live.set(id, { state, ac, done, places });
    this.onChange(state);
    return done;
  }
  private async run(m: ModelFile, st: ModelState, signal: AbortSignal, places: Place[]) {
    const f = this.path(m.id),
      part = f + '.part';
    if (this.freeBytes() < m.bytes - st.have + 200e6)
      throw new Error(`disk-full:${Math.ceil((m.bytes - st.have) / 1e6)}`);
    for (let round = 0; ; round++) {
      const p = new Progress(part, m);
      if (!p.known) await p.adopt(); // left by an earlier version: keep every piece of it that is right
      const h = await fs.promises.open(part, fs.existsSync(part) ? 'r+' : 'w+');
      try {
        await this.fill(m, st, p, h, signal, places);
      } finally {
        p.save();
        await h.close();
      }
      st.status = 'verifying';
      st.have = m.bytes;
      st.bps = st.from = undefined;
      this.onChange({ ...st });
      if ((await this.hash(part)) === m.sha256) break;
      // the disk lost something after it was written; start over once
      fs.rmSync(part + '.json', { force: true });
      if (round) {
        this.clear(f);
        throw new Error('checksum mismatch');
      }
      st.status = 'downloading';
    }
    fs.rmSync(part + '.json', { force: true });
    fs.renameSync(part, f);
  }
  /** Workers take the next open piece and the best place for it, until nothing is open. */
  private async fill(
    m: ModelFile,
    st: ModelState,
    p: Progress,
    h: fs.promises.FileHandle,
    signal: AbortSignal,
    places: Place[],
  ) {
    const taken = new Map<number, { place: Place; ac: AbortController; t: number; n: number }>();
    let moved = Date.now(),
      last = '',
      failed: Error | undefined;
    const bells = new Set<() => void>(),
      wake = () => bells.forEach(f => f()),
      rest = () =>
        new Promise<void>(r => {
          const f = () => (bells.delete(f), clearTimeout(i), r()),
            i = setTimeout(f, 400);
          bells.add(f);
        });
    const log: [number, number][] = [];
    let total = 0;
    const timer = setInterval(() => {
      const now = Date.now();
      log.push([now, total]);
      while (log.length > 2 && now - log[0][0] > 5000) log.shift();
      st.have = p.have();
      st.bps = log.length > 1 ? ((total - log[0][1]) / (now - log[0][0])) * 1000 : undefined;
      st.from = places
        .filter(x => x.busy && x.got)
        .sort((a, b) => b.rate * b.busy - a.rate * a.busy)
        .map(x => x.name);
      this.onChange({ ...st });
      if (now - last0 > 2000) {
        last0 = now;
        p.save();
      }
      // a connection that crawls while others run hands its piece over; what it has delivered stays
      const best = Math.max(0, ...places.filter(x => !x.dead && x.until < now).map(x => x.rate)),
        open = p.open(i => !taken.has(i)) >= 0;
      for (const [i, w] of taken) {
        const sec = (now - w.t) / 1000,
          rate = w.n / sec,
          left = p.size(i) - p.at[i];
        if (sec > 4 && rate < best / (open ? 5 : 2) && left / Math.max(1, rate) > 3) {
          w.place.rate = w.place.rate ? w.place.rate * 0.5 + rate * 0.5 : rate;
          w.place.tried = true;
          w.ac.abort();
        }
      }
    }, 300);
    let last0 = Date.now();
    const pick = () => {
      const now = Date.now(),
        ok = places.filter(x => !x.dead && x.until <= now && x.busy < x.max);
      return (
        ok.find(x => !x.tried && !x.busy) ?? // everybody gets one chance first
        ok.sort((a, b) => b.rate - a.rate || a.fails - b.fails || a.busy - b.busy)[0]
      );
    };
    const work = async () => {
      while (!signal.aborted && !failed) {
        if (taken.size >= Math.ceil(CONNS / Math.max(1, this.live.size))) {
          await rest();
          continue;
        }
        const i = p.open(x => !taken.has(x));
        if (i < 0) {
          if (!taken.size) return;
          await rest();
          continue;
        }
        const s = pick();
        if (!s) {
          if (Date.now() - moved > GIVE_UP_MS) failed = new Error(last || 'no source');
          else await rest();
          continue;
        }
        const ac = new AbortController(),
          w = { place: s, ac, t: Date.now(), n: 0 },
          from = i * PIECE;
        taken.set(i, w);
        s.busy++;
        let stall = setTimeout(() => ac.abort(new Error('stalled')), STALL_MS);
        try {
          const sha = createHash('sha256');
          if (p.at[i]) {
            const b = Buffer.allocUnsafe(p.at[i]);
            await h.read(b, 0, b.length, from);
            sha.update(b);
          }
          for await (const c of s.read(m, from + p.at[i], from + p.size(i), AbortSignal.any([signal, ac.signal]))) {
            clearTimeout(stall);
            stall = setTimeout(() => ac.abort(new Error('stalled')), STALL_MS);
            const b = c.subarray(0, p.size(i) - p.at[i]);
            await h.write(b, 0, b.length, from + p.at[i]);
            sha.update(b);
            p.at[i] += b.length;
            w.n += b.length;
            s.got += b.length;
            total += b.length;
            moved = Date.now();
            if (p.at[i] >= p.size(i)) break;
          }
          if (p.at[i] < p.size(i)) throw new Error('incomplete');
          if (sum(sha) !== pieceHash(m, i)) {
            p.at[i] = 0;
            if (w.n === p.size(i) && ++s.wrong > 1) s.dead = true; // all of it came from here, and not for the first time
            throw new Error('damaged');
          }
          p.done[i] = true;
          s.fails = 0;
          const rate = (w.n / Math.max(50, Date.now() - w.t)) * 1000;
          s.rate = s.rate ? s.rate * 0.6 + rate * 0.4 : rate;
        } catch (e) {
          const full = (e as any)?.code === 'ENOSPC';
          if (full) failed = new Error('disk-full:' + Math.ceil((m.bytes - p.have()) / 1e6));
          else if (!signal.aborted && !(ac.signal.aborted && (ac.signal.reason as Error)?.message !== 'stalled')) {
            last = `${s.name}: ${(e as any)?.cause?.code ?? (e as Error)?.message ?? e}`;
            s.fails++;
            s.until = Date.now() + Math.min(20_000, 600 * 2 ** s.fails);
          }
        } finally {
          clearTimeout(stall);
          s.tried = true;
          s.busy--;
          taken.delete(i);
          wake();
        }
      }
    };
    try {
      await Promise.all(Array.from({ length: CONNS }, work));
    } finally {
      clearInterval(timer);
    }
    if (signal.aborted) throw new Error('aborted');
    if (failed) throw failed;
  }
}
const place = (s: Source): Place => ({
  name: s.name,
  max: s.max,
  read: s.read.bind(s),
  busy: 0,
  rate: 0,
  tried: false,
  fails: 0,
  until: 0,
  got: 0,
  wrong: 0,
});

/** Which pieces of an unfinished file are there. */
class Progress {
  at: number[];
  done: boolean[];
  known = false;
  private part: string;
  private m: ModelFile;
  constructor(part: string, m: ModelFile) {
    const n = pieceCount(m);
    this.part = part;
    this.m = m;
    this.at = Array(n).fill(0);
    this.done = Array(n).fill(false);
    try {
      const j = JSON.parse(fs.readFileSync(part + '.json', 'utf8'));
      if (j.sha256 !== m.sha256 || j.piece !== PIECE || !fs.existsSync(part)) return;
      this.known = true;
      for (let i = 0; i < n; i++) {
        this.at[i] = Math.min(this.size(i), Math.max(0, j.at[i] | 0));
        this.done[i] = !!j.done[i] && this.at[i] === this.size(i);
        if (!this.done[i] && this.at[i] === this.size(i)) this.at[i] = 0;
      }
    } catch {
      /* fresh */
    }
  }
  size(i: number) {
    return Math.min(PIECE, this.m.bytes - i * PIECE);
  }
  have() {
    return this.at.reduce((a, b) => a + b, 0);
  }
  open(free: (i: number) => boolean) {
    return this.done.findIndex((d, i) => !d && free(i));
  }
  save() {
    const tmp = this.part + '.json';
    fs.writeFileSync(
      tmp,
      JSON.stringify({ sha256: this.m.sha256, piece: PIECE, at: this.at, done: this.done.map(Number) }),
    );
  }
  async adopt() {
    this.known = true;
    let h: fs.promises.FileHandle;
    try {
      h = await fs.promises.open(this.part, 'r');
    } catch {
      return;
    }
    try {
      const b = Buffer.allocUnsafe(PIECE);
      for (let i = 0; i < this.done.length; i++) {
        const { bytesRead } = await h.read(b, 0, this.size(i), i * PIECE);
        if (bytesRead < this.size(i)) break;
        if (sum(b.subarray(0, bytesRead)) !== pieceHash(this.m, i)) continue;
        this.done[i] = true;
        this.at[i] = bytesRead;
      }
    } finally {
      await h.close();
    }
  }
}
