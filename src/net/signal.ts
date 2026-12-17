// End-to-end encrypted signalling over several untrusted relays at once. A message needs only one relay in common to arrive.
import {
  finalizeEvent,
  getPublicKey,
  isPk,
  open,
  pairKey,
  roomKey,
  seal,
  tagHash,
  verifyEvent,
  type Event,
} from './crypto.ts';
export const KIND = 25050;
export const DEFAULT_RELAYS = [
  // ours, on the same address as the page: reachable wherever the page is, also where public relays are not
  'wss://justchat.party/relay',
  'wss://nos.lol',
  'wss://nostr.mom',
  'wss://relay.snort.social',
  'wss://relay.ditto.pub',
  'wss://nostr.bitcoiner.social',
  'wss://relay.primal.net',
];
export interface Envelope {
  from: string;
  data: any;
  room?: string;
}
export type RelayState = { url: string; up: boolean; ms?: number };
export class Signal {
  readonly pk: string;
  private sk: Uint8Array;
  private socks = new Map<
    string,
    { ws?: WebSocket; up: boolean; tries: number; timer?: any; openedAt?: number; ms?: number }
  >();
  private rooms = new Map<string, { secret: string; key: Uint8Array }>();
  private keys = new Map<string, Uint8Array>();
  private seen = new Map<string, number>();
  private queue: { e: string; until: number }[] = [];
  private stopped = false;
  private sweeper: any;
  onMessage: (m: Envelope) => void = () => {};
  onState: (s: RelayState[]) => void = () => {};
  constructor(sk: Uint8Array, urls: string[]) {
    this.sk = sk;
    this.pk = getPublicKey(sk);
    this.setRelays(urls);
    this.sweeper = setInterval(() => {
      const old = Date.now() - 15 * 60e3;
      for (const [k, t] of this.seen) if (t < old) this.seen.delete(k);
    }, 60e3);
  }
  get online() {
    return [...this.socks.values()].some(s => s.up);
  }
  states(): RelayState[] {
    return [...this.socks].map(([url, s]) => ({ url, up: s.up, ms: s.ms }));
  }
  setRelays(urls: string[]) {
    const want = new Set(urls.filter(u => /^wss?:\/\//.test(u)));
    for (const [u, s] of this.socks)
      if (!want.has(u)) {
        clearTimeout(s.timer);
        this.socks.delete(u);
        s.ws?.close();
      }
    for (const u of want)
      if (!this.socks.has(u)) {
        this.socks.set(u, { up: false, tries: 0 });
        this.connect(u);
      }
    this.onState(this.states());
  }
  private connect(url: string) {
    const s = this.socks.get(url);
    if (!s || this.stopped) return;
    const t0 = Date.now();
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      return;
    }
    s.ws = ws;
    const guard = setTimeout(() => {
      if (ws.readyState !== 1) ws.close();
    }, 9000);
    ws.onopen = () => {
      clearTimeout(guard);
      s.up = true;
      s.ms = Date.now() - t0;
      s.openedAt = Date.now();
      this.subscribe(ws);
      const now = Date.now();
      for (const q of this.queue) if (q.until > now) ws.send(q.e);
      this.onState(this.states());
    };
    ws.onmessage = m => {
      try {
        const j = JSON.parse(String(m.data));
        if (j[0] === 'EVENT') this.receive(j[2]);
      } catch {
        /* relay noise */
      }
    };
    ws.onclose = () => {
      clearTimeout(guard);
      if (this.socks.get(url) !== s || s.ws !== ws) return;
      if (s.openedAt && Date.now() - s.openedAt > 30e3) s.tries = 0;
      s.up = false;
      s.ws = undefined;
      s.timer = setTimeout(() => this.connect(url), Math.min(30e3, 700 * 2 ** s.tries++) * (0.7 + Math.random() * 0.6));
      this.onState(this.states());
    };
    ws.onerror = () => {};
  }
  private subscribe(ws?: WebSocket) {
    const f: any[] = [{ kinds: [KIND], '#p': [this.pk], limit: 0 }];
    if (this.rooms.size) f.push({ kinds: [KIND], '#r': [...this.rooms.keys()], limit: 0 });
    const m = JSON.stringify(['REQ', 'jt', ...f]);
    for (const w of ws ? [ws] : [...this.socks.values()].filter(s => s.up).map(s => s.ws!)) w.send(m);
  }
  private receive(e: Event) {
    if (
      e?.kind !== KIND ||
      (e.pubkey === this.pk && !e.tags.some(t => t[0] === 'p' && t[1] === this.pk)) ||
      this.seen.has(e.id) ||
      Math.abs(Date.now() / 1000 - e.created_at) > 900 ||
      typeof e.content !== 'string' ||
      e.content.length > 90000
    )
      return;
    this.seen.set(e.id, Date.now());
    if (!verifyEvent(e)) return;
    try {
      const r = e.tags.find(t => t[0] === 'r')?.[1];
      if (r) {
        const room = this.rooms.get(r);
        if (room) this.onMessage({ from: e.pubkey, room: room.secret, data: open(room.key, e.content) });
      } else if (e.tags.some(t => t[0] === 'p' && t[1] === this.pk))
        this.onMessage({ from: e.pubkey, data: open(this.key(e.pubkey), e.content) });
    } catch {
      /* not for us, or tampered */
    }
  }
  private key(pk: string) {
    let k = this.keys.get(pk);
    if (!k) this.keys.set(pk, (k = pairKey(this.sk, pk)));
    return k;
  }
  private publish(tags: string[][], content: string, keepMs: number) {
    const e = JSON.stringify([
      'EVENT',
      finalizeEvent({ kind: KIND, created_at: Math.floor(Date.now() / 1000), tags, content }, this.sk),
    ]);
    const now = Date.now();
    this.queue = this.queue.filter(q => q.until > now).slice(-60);
    if (keepMs) this.queue.push({ e, until: now + keepMs });
    for (const s of this.socks.values())
      if (s.up)
        try {
          s.ws!.send(e);
        } catch {
          /* closing */
        }
  }
  /** `keepMs`: also deliver through relays that come online within this time. */
  send(to: string, data: unknown, keepMs = 8000) {
    if (!isPk(to)) return;
    try {
      this.publish([['p', to]], seal(this.key(to), data), keepMs);
    } catch {
      // 64 digits that are no key: one such friend must not keep the others from hearing of me
    }
  }
  broadcast(secret: string, data: unknown) {
    const t = tagHash(secret),
      r = this.rooms.get(t);
    if (r) this.publish([['r', t]], seal(r.key, data), 4000);
  }
  /** Several parts of the app may listen to one room (the group page and a call in it); the last one to leave ends it. */
  private uses = new Map<string, number>();
  enter(secret: string) {
    this.uses.set(secret, (this.uses.get(secret) ?? 0) + 1);
    const t = tagHash(secret);
    if (!this.rooms.has(t)) {
      this.rooms.set(t, { secret, key: roomKey(secret) });
      this.subscribe();
    }
  }
  exit(secret: string) {
    const left = (this.uses.get(secret) ?? 1) - 1;
    if (left > 0) return void this.uses.set(secret, left);
    this.uses.delete(secret);
    if (this.rooms.delete(tagHash(secret))) this.subscribe();
  }
  close() {
    this.stopped = true;
    clearInterval(this.sweeper);
    for (const s of this.socks.values()) {
      clearTimeout(s.timer);
      s.ws?.close();
    }
    this.socks.clear();
  }
}
