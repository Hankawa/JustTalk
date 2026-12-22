// "Keep my account" (docs/research/35-first-join.md): a sealed copy of somebody's identity card, so that a browser that forgot it, or a new
// device, can have the person back. Only ever ciphertext: the key is in the person's passkey or in a link in their own mailbox, never here. The
// server knows a random id, a size and when it was written: no public key, no email, no address. Only the device that made a copy may replace or
// delete it (a token whose hash is kept). A copy nobody has written for DAYS goes. Uploads come in pieces of PIECE bytes, because the proxy in front
// takes no larger bodies (nginx.conf); a new version replaces the old one only once it is complete.
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, createHash } from 'node:crypto';
import type http from 'node:http';
import { limiter, log } from './util.ts';

export const PIECE = 56 * 1024;
export const MAX = 2 * 1024 * 1024;
export const DAYS = 400;
const UNFINISHED_MS = 3600e3;
const isId = (s: string) => /^[0-9A-Za-z_-]{24}$/.test(s);
const hash = (w: string) => createHash('sha256').update(w).digest('hex');

interface Meta {
  clean?: boolean;
  /** size of the complete copy, 0 before the first one */ s: number;
  /** when it was last written (or made) */ at: number;
  /** hash of the token that may write it */ w: string;
}
interface Upload {
  clean: boolean;
  s: number;
  n: number;
  at: number;
  got: Set<number>;
}
export class Keep {
  private dir: string;
  private cap: number;
  private open = new Map<string, Upload>();
  private made = limiter(10, 864e5);
  private writes = limiter(120, 864e5);
  private reads = limiter(120, 3600e3);
  private timer: NodeJS.Timeout;
  constructor(dir: string, capBytes = 4 * 1024 ** 3) {
    this.dir = dir;
    this.cap = capBytes;
    fs.mkdirSync(dir, { recursive: true });
    this.sweep();
    this.timer = setInterval(() => this.sweep(), 3600e3);
    this.timer.unref?.();
  }
  private file = (id: string) => path.join(this.dir, id);
  private meta(id: string): Meta | undefined {
    if (!isId(id)) return undefined;
    try {
      return JSON.parse(fs.readFileSync(this.file(id) + '.json', 'utf8'));
    } catch {
      return undefined;
    }
  }
  private may(id: string, w: string) {
    const m = this.meta(id);
    return m && typeof w === 'string' && hash(w) === m.w ? m : undefined;
  }
  /** Copies nobody wrote for DAYS go; so do uploads left unfinished for an hour. Nobody's copy is removed for room: new ones are refused instead. */
  sweep(now = Date.now()) {
    for (const f of fs.readdirSync(this.dir)) {
      if (!f.endsWith('.json')) continue;
      const id = f.slice(0, -5),
        m = this.meta(id);
      if (!m || now - m.at > DAYS * 864e5 || (!m.s && !this.open.has(id) && now - m.at > UNFINISHED_MS))
        this.remove(id);
    }
    for (const [id, u] of this.open)
      if (now - u.at > UNFINISHED_MS) {
        this.open.delete(id);
        fs.rmSync(this.file(id) + '.up', { force: true });
      }
  }
  private remove(id: string) {
    this.open.delete(id);
    for (const x of ['', '.json', '.up']) fs.rmSync(this.file(id) + x, { force: true });
  }
  private bytes() {
    let n = 0;
    for (const f of fs.readdirSync(this.dir)) if (!f.includes('.')) n += fs.statSync(this.file(f)).size;
    return n;
  }
  /** how many copies there are, for the operator's page */
  get size() {
    return fs.readdirSync(this.dir).filter(f => f.endsWith('.json')).length;
  }
  /** A new, empty place: its id, and the token that lets the same device write it. */
  create(who: string): { id: string; w: string } | { error: string } {
    if (!this.made(who)) return { error: 'slow-down' };
    if (this.bytes() > this.cap) return { error: 'full' };
    const id = randomBytes(18).toString('base64url'),
      w = randomBytes(24).toString('base64url');
    fs.writeFileSync(this.file(id) + '.json', JSON.stringify({ s: 0, at: Date.now(), w: hash(w) } satisfies Meta));
    log('keep', { k: 'made' });
    return { id, w };
  }
  /** A new version of `s` bytes begins; the old one stays until it is complete. */
  begin(id: string, w: string, s: number, who: string, clean = false): { n: number } | { error: string } {
    const meta = this.may(id, w);
    if (!meta) return { error: 'unknown' };
    if (meta.clean && !clean) return { error: 'update' };
    if (!Number.isSafeInteger(s) || s < 1 || s > MAX) return { error: 'size' };
    if (!this.writes(who)) return { error: 'slow-down' };
    const n = Math.ceil(s / PIECE);
    fs.writeFileSync(this.file(id) + '.up', '');
    fs.truncateSync(this.file(id) + '.up', s);
    this.open.set(id, { clean, s, n, at: Date.now(), got: new Set() });
    return { n };
  }
  /** One piece, in any order. */
  put(id: string, w: string, i: number, b: Buffer, clean = false): 'ok' | 'done' | string {
    const m = this.may(id, w),
      u = this.open.get(id);
    if (!m || !u) return 'unknown';
    if (clean !== u.clean) return 'piece';
    if (!Number.isInteger(i) || i < 0 || i >= u.n) return 'piece';
    if (b.length !== (i === u.n - 1 ? u.s - i * PIECE : PIECE)) return 'piece';
    const fd = fs.openSync(this.file(id) + '.up', 'r+');
    try {
      fs.writeSync(fd, b, 0, b.length, i * PIECE);
    } finally {
      fs.closeSync(fd);
    }
    u.got.add(i);
    if (u.got.size < u.n) return 'ok';
    this.open.delete(id);
    fs.renameSync(this.file(id) + '.up', this.file(id));
    fs.writeFileSync(
      this.file(id) + '.json',
      JSON.stringify({ ...m, ...(u.clean ? { clean: true } : {}), s: u.s, at: Date.now() } satisfies Meta),
    );
    log('keep', { k: 'write', s: u.s });
    return 'done';
  }
  /** Turned off by the person: the copy goes at once. */
  drop(id: string, w: string): boolean {
    if (!this.may(id, w)) return false;
    this.remove(id);
    log('keep', { k: 'gone' });
    return true;
  }
  /** GET /api/keep/<id>: the sealed copy. Anybody may ask; without its key it says nothing. */
  serve(id: string, who: string, r: http.ServerResponse, cors: Record<string, string>): boolean {
    const m = this.meta(id);
    if (!this.reads(who) || !m?.s) {
      r.writeHead(m?.s ? 429 : 404, cors);
      r.end();
      return false;
    }
    r.writeHead(200, {
      'content-type': 'application/octet-stream',
      'content-length': String(m.s),
      'cache-control': 'no-store',
      ...cors,
    });
    fs.createReadStream(this.file(id)).pipe(r);
    return true;
  }
  close() {
    clearInterval(this.timer);
  }
}
/** The routes, for server/main.ts. Returns false when the request is not one of them.
 *  POST /api/keep → {id, w}; POST /api/keep/<id>?s= (x-keep: w) → {n}; POST /api/keep/<id>/<i> (x-keep) a piece; POST /api/keep/<id>/del (x-keep);
 *  GET /api/keep/<id>. */
export async function keepRoutes(
  k: Keep | undefined,
  q: http.IncomingMessage,
  r: http.ServerResponse,
  p: string,
  who: string,
  /** counts for the operator (usage.ts), never with an id; the caller leaves out programs under test */ count: (
    k: string,
  ) => void = () => {},
): Promise<boolean> {
  if (p !== '/api/keep' && !p.startsWith('/api/keep/')) return false;
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, POST',
    'access-control-allow-headers': 'content-type, x-keep',
  };
  const json = (code: number, v: unknown) => {
    r.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors });
    r.end(JSON.stringify(v));
  };
  if (q.method === 'OPTIONS') {
    r.writeHead(204, cors);
    r.end();
    return true;
  }
  if (!k) {
    json(404, { error: 'off' });
    return true;
  }
  const parts = p.split('/').filter(Boolean), // api, keep, id?, piece|del?
    w = String(q.headers['x-keep'] ?? '');
  if (q.method === 'GET' && parts.length === 3) {
    if (k.serve(parts[2], who, r, cors)) count('keep.read');
    return true;
  }
  if (q.method !== 'POST') {
    json(405, { error: 'method' });
    return true;
  }
  if (parts.length === 2) {
    const res = k.create(who);
    if (!('error' in res)) count('keep.made');
    json('error' in res ? 429 : 200, res);
    return true;
  }
  if (parts.length === 3) {
    const s = Number(new URL(q.url ?? '/', 'http://x').searchParams.get('s'));
    const res = k.begin(parts[2], w, s, who, new URL(q.url ?? '/', 'http://x').searchParams.get('clean') === '1');
    json(
      'error' in res
        ? res.error === 'update'
          ? 409
          : res.error === 'size'
            ? 413
            : res.error === 'unknown'
              ? 404
              : 429
        : 200,
      res,
    );
    return true;
  }
  if (parts.length !== 4) {
    json(404, { error: 'unknown' });
    return true;
  }
  if (parts[3] === 'del') {
    const gone = k.drop(parts[2], w);
    if (gone) count('keep.gone');
    json(gone ? 200 : 404, {});
    return true;
  }
  const chunks: Buffer[] = [];
  let n = 0;
  for await (const c of q as AsyncIterable<Buffer>) {
    n += c.length;
    if (n > PIECE) {
      json(413, { error: 'too-large' });
      return true;
    }
    chunks.push(c);
  }
  const res = k.put(
    parts[2],
    w,
    Number(parts[3]),
    Buffer.concat(chunks),
    new URL(q.url ?? '/', 'http://x').searchParams.get('clean') === '1',
  );
  if (res === 'done') count('keep.write');
  json(res === 'ok' || res === 'done' ? 200 : 400, { res });
  return true;
}
