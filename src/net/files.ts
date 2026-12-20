// Ordinary files between people (documents, sound, video, archives), in direct messages and groups. 0.6.1.
//
// A message carries only a description of the file (FileRef): its SHA-256, name, size and type. The bytes stay with whoever has them and go straight from
// one computer to the other when somebody opens the file, over a connection of their own, as model files do between friends (net/share.ts): blocks of
// 64 KB, at most six under way, fewer as soon as they take longer, because more than about half a megabyte in flight collapses a data channel on links
// with 30 ms and more. During a call at most two, so that voices go first.
//
// When nobody who has the file is online, or two computers cannot reach each other directly, the file can wait on our server (`drop`), encrypted with a
// key that only travels inside the end-to-end encrypted message: the server sees size and time, never the name or the contents (server/drop.ts). That is
// an addition, not a condition: without a server of ours files still go directly (AGENTS.md, principle 1).
import { sha256 } from '@noble/hashes/sha2.js';
import { serversFor } from './ice.ts';
import { bytesToHex } from '@noble/hashes/utils.js';

/** largest file that is sent at all; a browser keeps it in its own storage */
export const MAX_FILE = 100 * 1024 * 1024;
/** largest file that waits on the server for somebody who is offline; a report of a long call comes in parts of this size (renderer/diag.ts) */
export const MAX_DROP = 100 * 1024 * 1024;
/** how long it waits there, the same days as the drop on the server */
export const DROP_DAYS = 14;
const BLOCK = 64 << 10;
const PART = 16 << 10;
const QUEUE_MS = 60;
const MAX_WINDOW = 6;
const CALL_WINDOW = 2;
const AHEAD = 12;
const OPEN_MS = 15_000;

export interface FileRef {
  /** SHA-256 of the bytes, hex */ h: string;
  /** name as the sender had it */ n: string;
  /** bytes */ s: number;
  /** type, e.g. application/pdf */ m?: string;
  /** waiting on the server: its id there, and the AES-GCM key (hex) the bytes are sealed with */ u?: string;
  k?: string;
}
export const isSha = (x: unknown): x is string => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);
const isDrop = (x: unknown): x is string => typeof x === 'string' && /^[0-9a-zA-Z_-]{20,40}$/.test(x);
const isKey = (x: unknown): x is string => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);
/** A name that is safe to show and to save under: no folders, no control or direction characters, not too long. */
export function cleanName(s: unknown): string {
  const n = String(s ?? '')
    .replace(/[\p{Cc}\p{Cf}\\/:*?"<>|]/gu, '_')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .slice(-120);
  return n || 'file';
}
/** What arrives is checked; anything wrong and the file is left out. */
export function readFileRef(x: any): FileRef | undefined {
  if (!x || typeof x !== 'object' || !isSha(x.h) || !Number.isSafeInteger(x.s) || x.s < 0 || x.s > MAX_FILE)
    return undefined;
  const u = isDrop(x.u) && isKey(x.k);
  return {
    h: x.h,
    n: cleanName(x.n),
    s: x.s,
    ...(typeof x.m === 'string' && /^[\w.+-]+\/[\w.+-]{1,60}$/.test(x.m) ? { m: x.m } : {}),
    ...(u ? { u: x.u, k: x.k } : {}),
  };
}
/** The form that is signed in a group message: always the same order of fields, whatever order they arrived in. */
export const fileTag = (f: FileRef) =>
  JSON.stringify({ h: f.h, n: f.n, s: f.s, ...(f.m ? { m: f.m } : {}), ...(f.u ? { u: f.u, k: f.k } : {}) });

/** Hash of something picked or received, in pieces, without holding two copies of it. */
export async function hashBlob(b: Blob): Promise<string> {
  const h = sha256.create();
  for (let i = 0; i < b.size; i += 4 << 20) h.update(new Uint8Array(await b.slice(i, i + (4 << 20)).arrayBuffer()));
  return bytesToHex(h.digest());
}
export const hashBytes = (b: Uint8Array) => bytesToHex(sha256(b));

// ---- sealing for the server: AES-256-GCM, a new key for every file -----------------------------------------------------------------
const hex = (b: Uint8Array) => bytesToHex(b);
const unhex = (s: string) => Uint8Array.from(s.match(/../g)!.map(x => parseInt(x, 16))) as Uint8Array<ArrayBuffer>;
export async function seal(b: Uint8Array): Promise<{ data: Uint8Array; key: string }> {
  const raw = crypto.getRandomValues(new Uint8Array(32)),
    iv = crypto.getRandomValues(new Uint8Array(12)),
    k = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']),
    c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, b as Uint8Array<ArrayBuffer>)),
    out = new Uint8Array(12 + c.length);
  out.set(iv);
  out.set(c, 12);
  return { data: out, key: hex(raw) };
}
export async function unseal(b: Uint8Array, key: string): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', unhex(key), 'AES-GCM', false, ['decrypt']);
  return new Uint8Array(
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: b.subarray(0, 12) as Uint8Array<ArrayBuffer> },
      k,
      b.subarray(12) as Uint8Array<ArrayBuffer>,
    ),
  );
}

// ---- passing files on directly ------------------------------------------------------------------------------------------------------
export interface FileIo {
  /** encrypted signalling to one person */ send(to: string, m: any): void;
  ice(): RTCIceServer[];
  /** may this person have this file: it was offered to them, or to a group we share */ offers(
    from: string,
    h: string,
    proof?: unknown,
  ): boolean;
  /** bytes [a, b) of a file that is complete here */ read(
    h: string,
    a: number,
    b: number,
  ): Promise<Uint8Array | undefined>;
  /** a call is going on: leave room for the voices */ calling(): boolean;
  /** asked to put it on the server: where it went, if it could */ drop?(
    h: string,
  ): Promise<{ u: string; k: string } | undefined>;
}
interface Want {
  from: number;
  to: number;
  h: string;
  t: number;
  buf: Uint8Array;
  got: number;
  ok: (b: Uint8Array) => void;
  no: (e: Error) => void;
}
interface Link {
  id: string;
  pc: RTCPeerConnection;
  ch?: RTCDataChannel;
  early: RTCIceCandidateInit[];
  giving: boolean;
  wants: Map<number, Want>;
  line: Want[];
  next: number;
  window: number;
  base: number;
  timer?: any;
  ready: Promise<boolean>;
  open?: (ok: boolean) => void;
}
/** Why a file did not arrive directly. */
export class FileError extends Error {}

export class FileShare {
  private io: FileIo;
  private links = new Map<string, Link>();
  /** what I offered to whom, and when (giving side): only those may open a link to me */
  private granted = new Map<string, { at: number; hs: Set<string> }>();
  /** answers I am waiting for: person + file -> resolve */
  private waits = new Map<string, (r: { ok: boolean; u?: string; k?: string }) => void>();
  constructor(io: FileIo) {
    this.io = io;
  }
  handle(from: string, d: any): boolean {
    const t = d?.t;
    if (t !== 'fq' && t !== 'fh' && t !== 'fc' && t !== 'fu' && t !== 'fd') return false;
    if (t === 'fq') {
      // may I have it? Yes only for a file that was offered to them
      if (isSha(d.h)) {
        const ok = this.io.offers(from, d.h, d.g);
        if (ok) {
          const g = this.granted.get(from) ?? { at: 0, hs: new Set<string>() };
          g.at = Date.now();
          g.hs.add(d.h);
          this.granted.set(from, g);
        }
        this.io.send(from, { t: 'fh', h: d.h, ok: ok ? 1 : 0 });
      }
    } else if (t === 'fh' || t === 'fd') {
      const w = this.waits.get(from + d.h);
      if (w) {
        this.waits.delete(from + d.h);
        w(t === 'fh' ? { ok: !!d.ok } : { ok: isDrop(d.u) && isKey(d.k), u: d.u, k: d.k });
      }
    } else if (t === 'fu') {
      if (isSha(d.h) && this.io.drop && this.io.offers(from, d.h, d.g))
        void this.io
          .drop(d.h)
          .catch(() => undefined)
          .then(r => this.io.send(from, { t: 'fd', h: d.h, ...(r ?? {}) }));
      else if (isSha(d.h)) this.io.send(from, { t: 'fd', h: d.h });
    } else void this.signal(from, d).catch(() => this.close(from + (d.by === 'g' ? '<' : '>')));
    return true;
  }
  private ask(to: string, m: any, ms: number) {
    return new Promise<{ ok: boolean; u?: string; k?: string }>(ok => {
      const k = to + m.h;
      this.waits.get(k)?.({ ok: false });
      this.waits.set(k, ok);
      this.io.send(to, m);
      setTimeout(() => {
        if (this.waits.get(k) === ok) {
          this.waits.delete(k);
          ok({ ok: false });
        }
      }, ms);
    });
  }
  /** Asks this person for the file and reads it directly, block by block. `proof`: of the group it was offered in. */
  async *fetch(from: string, f: FileRef, signal: AbortSignal, proof?: string): AsyncGenerator<Uint8Array> {
    const a = await this.ask(from, { t: 'fq', h: f.h, ...(proof ? { g: proof } : {}) }, 12_000);
    if (!a.ok) throw new FileError('not-offered');
    const l = this.links.get(from + '<') ?? (await this.open(from));
    if (!(await l.ready)) throw new FileError('no-link');
    yield* this.read(l, f.h, 0, f.s, signal);
  }
  /** The file could not come directly: please put it on the server. */
  async viaServer(from: string, h: string, proof?: string) {
    const a = await this.ask(from, { t: 'fu', h, ...(proof ? { g: proof } : {}) }, 120_000);
    return a.ok ? { u: a.u!, k: a.k! } : undefined;
  }
  private link(id: string, giving: boolean): Link {
    // direct first; a relay only for somebody the voices could reach no other way (net/ice.ts). Files that cannot come directly go through the server.
    const pc = new RTCPeerConnection({ iceServers: serversFor(id, this.io.ice()) });
    let open!: (ok: boolean) => void;
    const ready = new Promise<boolean>(ok => (open = ok));
    const l: Link = {
      id,
      pc,
      early: [],
      giving,
      wants: new Map(),
      line: [],
      next: 1,
      window: 2,
      base: Infinity,
      ready,
      open,
    };
    const key = id + (giving ? '>' : '<'),
      by = giving ? 'g' : 't';
    this.links.set(key, l);
    const cands: RTCIceCandidateInit[] = [];
    let timer: any;
    pc.onicecandidate = e => {
      if (!e.candidate) return;
      cands.push(e.candidate.toJSON());
      timer ??= setTimeout(() => {
        timer = undefined;
        this.io.send(id, { t: 'fc', by, k: 'ice', c: cands.splice(0) });
      }, 120);
    };
    pc.onconnectionstatechange = () => {
      if (['failed', 'closed', 'disconnected'].includes(pc.connectionState)) this.close(key);
    };
    l.timer = setTimeout(() => {
      if (l.ch?.readyState !== 'open') this.close(key);
    }, OPEN_MS);
    return l;
  }
  private async open(id: string) {
    const l = this.link(id, false),
      ch = (l.ch = l.pc.createDataChannel('files', { ordered: false }));
    ch.binaryType = 'arraybuffer';
    ch.onopen = () => l.open?.(true);
    ch.onclose = () => this.close(id + '<');
    ch.onmessage = e => e.data instanceof ArrayBuffer && this.arrived(l, e.data);
    await l.pc.setLocalDescription(await l.pc.createOffer());
    this.io.send(id, { t: 'fc', by: 't', k: 'offer', sdp: l.pc.localDescription!.sdp });
    return l;
  }
  private async signal(id: string, d: any) {
    // what the other side's giving link says is for my taking link, and the other way round
    const key = id + (d.by === 'g' ? '<' : '>');
    let l = this.links.get(key);
    if (d.k === 'offer') {
      // only somebody I just said yes to may connect
      if (Date.now() - (this.granted.get(id)?.at ?? 0) > 120e3 || typeof d.sdp !== 'string' || d.sdp.length > 20000)
        return;
      if (l) this.close(key);
      l = this.link(id, true);
      l.pc.ondatachannel = e => {
        l!.ch = e.channel;
        e.channel.binaryType = 'arraybuffer';
        e.channel.onopen = () => l!.open?.(true);
        e.channel.onmessage = m => void this.give(l!, m.data);
        e.channel.onclose = () => this.close(key);
      };
      await l.pc.setRemoteDescription({ type: 'offer', sdp: d.sdp });
      await l.pc.setLocalDescription(await l.pc.createAnswer());
      this.io.send(id, { t: 'fc', by: 'g', k: 'answer', sdp: l.pc.localDescription!.sdp });
    } else if (!l) return;
    else if (d.k === 'answer' && !l.giving && typeof d.sdp === 'string')
      await l.pc.setRemoteDescription({ type: 'answer', sdp: d.sdp });
    else if (d.k === 'ice' && Array.isArray(d.c)) {
      for (const c of d.c.slice(0, 40))
        if (l.pc.remoteDescription) await l.pc.addIceCandidate(c).catch(() => {});
        else l.early.push(c);
      return;
    }
    for (const c of l.early.splice(0)) await l.pc.addIceCandidate(c).catch(() => {});
  }
  // ---- giving ---------------------------------------------------------------------------------------------------------------
  private async give(l: Link, data: unknown) {
    let q: any;
    try {
      q = JSON.parse(String(data));
    } catch {
      return;
    }
    const n = q?.n >>> 0,
      ok =
        isSha(q?.h) &&
        Number.isSafeInteger(q.a) &&
        Number.isSafeInteger(q.b) &&
        q.a >= 0 &&
        q.b > q.a &&
        q.b - q.a <= BLOCK &&
        !!this.granted.get(l.id)?.hs.has(q.h),
      b = ok ? await this.io.read(q.h, q.a, q.b) : undefined;
    const part = (at: number, x: Uint8Array) => {
      const m = new Uint8Array(8 + x.length),
        v = new DataView(m.buffer);
      v.setUint32(0, n);
      v.setUint32(4, at);
      m.set(x, 8);
      if (l.ch?.readyState === 'open') l.ch.send(m);
    };
    if (!b) return part(0xffffffff, new Uint8Array());
    for (let i = 0; i < b.length; i += PART) part(i, b.subarray(i, i + PART));
  }
  // ---- receiving ------------------------------------------------------------------------------------------------------------
  private async *read(l: Link, h: string, from: number, to: number, signal: AbortSignal): AsyncGenerator<Uint8Array> {
    const jobs: Promise<Uint8Array>[] = [];
    let at = from;
    try {
      while (at < to || jobs.length) {
        while (at < to && jobs.length < AHEAD) {
          const a = at,
            b = Math.min(to, at + BLOCK);
          at = b;
          const p = new Promise<Uint8Array>((ok, no) => {
            const w: Want = { from: a, to: b, h, t: 0, buf: new Uint8Array(b - a), got: 0, ok, no };
            signal.addEventListener('abort', () => no(new FileError('aborted')), { once: true });
            l.line.push(w);
          });
          p.catch(() => {});
          jobs.push(p);
          this.pump(l);
        }
        yield await jobs.shift()!;
        if (signal.aborted) throw new FileError('aborted');
      }
    } finally {
      l.line = l.line.filter(w => w.h !== h);
    }
  }
  private pump(l: Link) {
    const max = this.io.calling() ? CALL_WINDOW : MAX_WINDOW;
    while (l.line.length && l.wants.size < Math.min(max, Math.floor(l.window)) && l.ch?.readyState === 'open') {
      const w = l.line.shift()!,
        n = l.next++;
      w.t = performance.now();
      l.wants.set(n, w);
      l.ch.send(JSON.stringify({ n, h: w.h, a: w.from, b: w.to }));
    }
  }
  private arrived(l: Link, m: ArrayBuffer) {
    if (m.byteLength < 8) return;
    const v = new DataView(m),
      n = v.getUint32(0),
      at = v.getUint32(4),
      w = l.wants.get(n),
      x = new Uint8Array(m, 8);
    if (!w) return;
    if (at + x.length > w.buf.length) {
      l.wants.delete(n);
      w.no(new FileError('refused'));
      return this.pump(l);
    }
    w.buf.set(x, at);
    w.got += x.length;
    if (w.got < w.buf.length) return;
    l.wants.delete(n);
    const ms = performance.now() - w.t;
    l.base = Math.min(l.base * 1.002, ms);
    l.window =
      ms < l.base + QUEUE_MS
        ? Math.min(MAX_WINDOW, l.window + Math.max(0.25, 2 / l.window))
        : Math.max(1, l.window * 0.97);
    w.ok(w.buf);
    this.pump(l);
  }
  /** `key`: the person and '<' for what I take from them, '>' for what I give */
  close(key: string) {
    const l = this.links.get(key);
    if (!l) return;
    this.links.delete(key);
    clearTimeout(l.timer);
    l.open?.(false);
    for (const w of [...l.wants.values(), ...l.line]) w.no(new FileError('gone'));
    l.pc.close();
  }
  stop() {
    for (const id of [...this.links.keys()]) this.close(id);
  }
}
