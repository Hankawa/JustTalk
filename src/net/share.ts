// Passing on model files between friends. Only a fallback for slow or unreachable download sites, see docs/research/3-sharing.md.
//
// What can be asked for is named by its SHA-256 and has to be in the receiver's own catalogue, so nothing but the standard models ever travels, and
// the receiver checks every piece itself (engine/models.ts). The transfer uses a connection of its own, direct only: it never costs anybody's relay
// server. The receiver asks for small blocks and slows down as soon as they take longer to arrive, which leaves room for games and calls on both sides.
const BLOCK = 64 << 10;
const PART = 16 << 10;
const QUEUE_MS = 60; // how much waiting in line the transfer may cause
// Beyond about half a megabyte under way, Chromium's data channels collapse to a few kilobytes per second on links with 30 ms and more (docs/research/3-sharing.md).
const MAX_WINDOW = 6;
const AHEAD = 12;

export interface ShareIo {
  send(to: string, m: any): void;
  ice(): RTCIceServer[];
  /** contents I could give */ have(): Promise<string[]>;
  read(sha256: string, from: number, to: number): Promise<Uint8Array | undefined>;
  /** may this person have them? `later` is called once the user has decided */
  allowed(from: string, later: () => void): boolean;
  /** in a call: the connection belongs to the voices */ busy(): boolean;
  found(id: string, ids: string[]): void;
  lost(id: string): void;
}
interface Want {
  from: number;
  to: number;
  sha: string;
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
}
const isSha = (x: unknown): x is string => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);

export class ModelShare {
  private io: ShareIo;
  private links = new Map<string, Link>();
  private asked = new Map<string, number>();
  private offered = new Map<string, number>();
  constructor(io: ShareIo) {
    this.io = io;
  }
  /** Who of these people has one of these files? */
  ask(people: string[], ids: string[]) {
    for (const p of people) {
      if (this.links.has(p)) continue;
      this.asked.set(p, Date.now());
      this.io.send(p, { t: 'mq', ids: ids.slice(0, 12) });
    }
  }
  handle(from: string, d: any, friend: boolean): boolean {
    if (d?.t !== 'mq' && d?.t !== 'mh' && d?.t !== 'mc') return false;
    if (!friend) return true;
    if (d.t === 'mq') void this.answer(from, Array.isArray(d.ids) ? d.ids.filter(isSha).slice(0, 12) : []);
    else if (d.t === 'mh') {
      const ids = Array.isArray(d.ids) ? d.ids.filter(isSha) : [];
      if (ids.length && Date.now() - (this.asked.get(from) ?? 0) < 600e3 && !this.links.has(from))
        void this.open(from, ids);
    } else void this.signal(from, d).catch(() => this.close(from));
    return true;
  }
  private async answer(to: string, ids: string[]) {
    if (this.io.busy()) return;
    const have = new Set(await this.io.have()),
      mine = ids.filter(i => have.has(i));
    if (!mine.length) return;
    const yes = () => {
      this.offered.set(to, Date.now());
      this.io.send(to, { t: 'mh', ids: mine });
    };
    if (this.io.allowed(to, yes)) yes();
  }
  private link(id: string, giving: boolean): Link {
    const pc = new RTCPeerConnection({ iceServers: this.io.ice() });
    const l: Link = { id, pc, early: [], giving, wants: new Map(), line: [], next: 1, window: 2, base: Infinity };
    this.links.set(id, l);
    const cands: RTCIceCandidateInit[] = [];
    let timer: any;
    pc.onicecandidate = e => {
      if (!e.candidate) return;
      cands.push(e.candidate.toJSON());
      timer ??= setTimeout(() => {
        timer = undefined;
        this.io.send(id, { t: 'mc', k: 'ice', c: cands.splice(0) });
      }, 120);
    };
    pc.onconnectionstatechange = () => {
      if (['failed', 'closed', 'disconnected'].includes(pc.connectionState)) this.close(id);
    };
    l.timer = setTimeout(() => {
      if (l.ch?.readyState !== 'open') this.close(id);
    }, 20_000);
    return l;
  }
  private async open(id: string, ids: string[]) {
    const l = this.link(id, false),
      ch = (l.ch = l.pc.createDataChannel('models', { ordered: false }));
    ch.binaryType = 'arraybuffer';
    ch.onopen = () => this.io.found(id, ids);
    ch.onclose = () => this.close(id);
    ch.onmessage = e => e.data instanceof ArrayBuffer && this.arrived(l, e.data);
    await l.pc.setLocalDescription(await l.pc.createOffer());
    this.io.send(id, { t: 'mc', k: 'offer', sdp: l.pc.localDescription!.sdp });
  }
  private async signal(id: string, d: any) {
    let l = this.links.get(id);
    if (d.k === 'offer') {
      if (Date.now() - (this.offered.get(id) ?? 0) > 600e3 || this.io.busy()) return;
      if (l) this.close(id);
      l = this.link(id, true);
      l.pc.ondatachannel = e => {
        l!.ch = e.channel;
        e.channel.binaryType = 'arraybuffer';
        e.channel.onmessage = m => void this.give(l!, m.data);
        e.channel.onclose = () => this.close(id);
      };
      await l.pc.setRemoteDescription({ type: 'offer', sdp: String(d.sdp) });
      await l.pc.setLocalDescription(await l.pc.createAnswer());
      this.io.send(id, { t: 'mc', k: 'answer', sdp: l.pc.localDescription!.sdp });
    } else if (!l) return;
    else if (d.k === 'answer' && !l.giving) await l.pc.setRemoteDescription({ type: 'answer', sdp: String(d.sdp) });
    else if (d.k === 'ice' && Array.isArray(d.c)) {
      for (const c of d.c.slice(0, 40))
        if (l.pc.remoteDescription) await l.pc.addIceCandidate(c).catch(() => {});
        else l.early.push(c);
      return;
    }
    for (const c of l.early.splice(0)) await l.pc.addIceCandidate(c).catch(() => {});
  }

  // ---- giving -------------------------------------------------------------------------------------------------------------
  private async give(l: Link, data: unknown) {
    if (this.io.busy()) return this.close(l.id);
    let q: any;
    try {
      q = JSON.parse(String(data));
    } catch {
      return;
    }
    const n = q?.n >>> 0,
      b =
        isSha(q?.h) && Number.isSafeInteger(q.a) && Number.isSafeInteger(q.b) && q.b - q.a <= BLOCK
          ? await this.io.read(q.h, q.a, q.b)
          : undefined;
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

  // ---- receiving ----------------------------------------------------------------------------------------------------------
  /** A stretch of a file from one friend, in order. */
  async *read(id: string, sha: string, from: number, to: number, signal: AbortSignal): AsyncGenerator<Uint8Array> {
    const l = this.links.get(id);
    if (!l) throw new Error('gone');
    const jobs: Promise<Uint8Array>[] = [];
    let at = from;
    try {
      while (at < to || jobs.length) {
        while (at < to && jobs.length < AHEAD) {
          const a = at,
            b = Math.min(to, at + BLOCK);
          at = b;
          const p = new Promise<Uint8Array>((ok, no) => {
            const w: Want = { from: a, to: b, sha, t: 0, buf: new Uint8Array(b - a), got: 0, ok, no };
            signal.addEventListener('abort', () => no(new Error('aborted')), { once: true });
            l.line.push(w);
          });
          p.catch(() => {});
          jobs.push(p);
          this.pump(l);
        }
        yield await jobs.shift()!;
        if (signal.aborted) throw new Error('aborted');
      }
    } finally {
      l.line = l.line.filter(w => w.sha !== sha || w.from < from || w.to > to);
    }
  }
  private pump(l: Link) {
    while (l.line.length && l.wants.size < Math.floor(l.window) && l.ch?.readyState === 'open') {
      const w = l.line.shift()!,
        n = l.next++;
      w.t = performance.now();
      l.wants.set(n, w);
      l.ch.send(JSON.stringify({ n, h: w.sha, a: w.from, b: w.to }));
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
      w.no(new Error('refused'));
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
        : Math.max(2, l.window * 0.97);
    w.ok(w.buf);
    this.pump(l);
  }
  close(id: string) {
    const l = this.links.get(id);
    if (!l) return;
    this.links.delete(id);
    clearTimeout(l.timer);
    for (const w of [...l.wants.values(), ...l.line]) w.no(new Error('gone'));
    l.pc.close();
    if (!l.giving) this.io.lost(id);
  }
  /** A call begins: stop giving at once. What has arrived at the other side stays there. */
  pause() {
    for (const l of [...this.links.values()]) if (l.giving) this.close(l.id);
  }
  stop() {
    for (const id of [...this.links.keys()]) this.close(id);
  }
  get giving() {
    return [...this.links.values()].filter(l => l.giving && l.ch?.readyState === 'open').map(l => l.id);
  }
}
