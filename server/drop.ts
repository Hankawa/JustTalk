// Files that wait for somebody who is offline (net/files.ts). Only ever encrypted bytes: the key travels inside the end-to-end encrypted message, the
// server knows a size and a time, nothing about name, sender, recipient or contents. A file goes after DAYS, or earlier when all of them together
// would be more than the cap. Uploads come in pieces of at most PIECE bytes, because the proxy in front takes no larger bodies (nginx.conf).
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, createHash } from 'node:crypto';
import type http from 'node:http';
import { limiter, log } from './util.ts';

export const PIECE = 56 * 1024;
/** net/files.ts MAX_DROP, sealed: 12 bytes of nonce and 16 of tag more */
export const MAX = 100 * 1024 * 1024 + 28;
export const DAYS = 14;
const UNFINISHED_MS = 3600e3;
const isId = (s: string) => /^[0-9A-Za-z_-]{24}$/.test(s);

interface Meta {
  s: number;
  n: number;
  at: number;
  /** hash of the token that may write it */ w: string;
  done?: boolean;
}
export class Drop {
  private dir: string;
  private cap: number;
  private open = new Map<string, Meta & { got: Set<number> }>();
  private made = limiter(40, 864e5);
  private bytes = new Map<string, { n: number; t: number }>();
  private timer: NodeJS.Timeout;
  constructor(dir: string, capBytes = 5 * 1024 ** 3) {
    this.dir = dir;
    this.cap = capBytes;
    fs.mkdirSync(dir, { recursive: true });
    this.sweep();
    this.timer = setInterval(() => this.sweep(), 3600e3);
    this.timer.unref?.();
  }
  private file = (id: string) => path.join(this.dir, id);
  private meta(id: string): Meta | undefined {
    try {
      return JSON.parse(fs.readFileSync(this.file(id) + '.json', 'utf8'));
    } catch {
      return undefined;
    }
  }
  /** Old ones go, unfinished ones after an hour, and the oldest while all together are over the cap. */
  sweep(now = Date.now()) {
    const all: { id: string; at: number; s: number }[] = [];
    for (const f of fs.readdirSync(this.dir)) {
      if (!f.endsWith('.json')) continue;
      const id = f.slice(0, -5),
        m = this.meta(id);
      const gone = !m || now - m.at > DAYS * 864e5 || (!m.done && !this.open.has(id) && now - m.at > UNFINISHED_MS);
      if (gone) this.remove(id);
      else all.push({ id, at: m.at, s: m.s });
    }
    for (const [id, m] of this.open) if (now - m.at > UNFINISHED_MS) this.remove(id);
    let sum = all.reduce((a, x) => a + x.s, 0);
    for (const x of all.sort((a, b) => a.at - b.at)) {
      if (sum <= this.cap) break;
      this.remove(x.id);
      sum -= x.s;
    }
  }
  private remove(id: string) {
    this.open.delete(id);
    fs.rmSync(this.file(id), { force: true });
    fs.rmSync(this.file(id) + '.json', { force: true });
  }
  get size() {
    return fs.readdirSync(this.dir).filter(f => f.endsWith('.json')).length;
  }
  /** Room for a file of `s` bytes: its id, and the token that lets the same person write its pieces. */
  create(s: number, who: string): { id: string; w: string } | { error: string } {
    if (!Number.isSafeInteger(s) || s < 29 || s > MAX) return { error: 'size' };
    if (!this.made(who)) return { error: 'slow-down' };
    const now = Date.now(),
      b = this.bytes.get(who);
    if (!b || now - b.t > 864e5) this.bytes.set(who, { n: s, t: now });
    else if ((b.n += s) > 1024 * 1024 * 1024) return { error: 'slow-down' };
    const id = randomBytes(18).toString('base64url'),
      w = randomBytes(18).toString('base64url'),
      m: Meta = { s, n: Math.ceil(s / PIECE), at: now, w: createHash('sha256').update(w).digest('hex') };
    fs.writeFileSync(this.file(id) + '.json', JSON.stringify(m));
    fs.writeFileSync(this.file(id), '');
    fs.truncateSync(this.file(id), s);
    this.open.set(id, { ...m, got: new Set() });
    log('drop', { s });
    return { id, w };
  }
  /** One piece, in any order; the file counts once all of them are there. */
  put(id: string, i: number, w: string, b: Buffer): 'ok' | 'done' | string {
    const m = isId(id) ? this.open.get(id) : undefined;
    if (!m || createHash('sha256').update(w).digest('hex') !== m.w) return 'unknown';
    if (!Number.isInteger(i) || i < 0 || i >= m.n) return 'piece';
    const want = i === m.n - 1 ? m.s - i * PIECE : PIECE;
    if (b.length !== want) return 'piece';
    const fd = fs.openSync(this.file(id), 'r+');
    try {
      fs.writeSync(fd, b, 0, b.length, i * PIECE);
    } finally {
      fs.closeSync(fd);
    }
    m.got.add(i);
    if (m.got.size < m.n) return 'ok';
    this.open.delete(id);
    const { got: _g, ...done } = m;
    fs.writeFileSync(this.file(id) + '.json', JSON.stringify({ ...done, done: true }));
    return 'done';
  }
  /** GET /api/drop/<id>: the sealed bytes, once complete. */
  serve(id: string, r: http.ServerResponse) {
    const m = isId(id) ? this.meta(id) : undefined;
    if (!m?.done) {
      r.writeHead(404, { 'access-control-allow-origin': '*' });
      return r.end();
    }
    r.writeHead(200, {
      'content-type': 'application/octet-stream',
      'content-length': String(m.s),
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
    });
    fs.createReadStream(this.file(id)).pipe(r);
  }
  close() {
    clearInterval(this.timer);
  }
}
/** The routes, for server/main.ts. Returns false when the request is not one of them. */
export async function dropRoutes(
  d: Drop | undefined,
  q: http.IncomingMessage,
  r: http.ServerResponse,
  p: string,
  who: string,
): Promise<boolean> {
  if (!p.startsWith('/api/drop')) return false;
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, POST',
    'access-control-allow-headers': 'content-type, x-drop',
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
  if (!d) {
    json(404, { error: 'off' });
    return true;
  }
  const parts = p.split('/').filter(Boolean); // api, drop, id?, piece?
  if (q.method === 'GET' && parts.length === 3) {
    d.serve(parts[2], r);
    return true;
  }
  if (q.method !== 'POST') {
    json(405, { error: 'method' });
    return true;
  }
  if (parts.length === 2) {
    const s = Number(new URL(q.url ?? '/', 'http://x').searchParams.get('s'));
    const res = d.create(s, who);
    json('error' in res ? (res.error === 'size' ? 413 : 429) : 200, res);
    return true;
  }
  if (parts.length !== 4) {
    json(404, { error: 'unknown' });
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
  const res = d.put(parts[2], Number(parts[3]), String(q.headers['x-drop'] ?? ''), Buffer.concat(chunks));
  json(res === 'ok' || res === 'done' ? 200 : 400, { res });
  return true;
}
