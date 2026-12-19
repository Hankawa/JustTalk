// End-to-end encrypted signalling over several untrusted relays at once. A message needs only one relay in common to arrive.
import {
  finalizeEvent,
  generateSecretKey,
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
/** Stored: a sealed copy of an envelope for somebody who may be offline. Only mailboxes (our own relays) keep it, for MAIL_DAYS. The outside is signed
 *  with a key used once, so the relay sees who it is for but not who wrote it; inside is the envelope exactly as it would have been sent live. */
export const MAIL = 1059;
export const MAIL_DAYS = 21;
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
  /** came out of a mailbox: written at this time (seconds), maybe long ago */ late?: number;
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
  /** relays that keep mail, and mail not yet confirmed by one of them */
  private boxes = new Set<string>();
  private outbox = new Map<string, { e: string; until: number; stored?: () => void }>();
  /** the newest mail taken out so far (seconds); the app keeps it, so that a restart asks only for what is newer */
  mailSince = 0;
  onMailSince: (t: number) => void = () => {};
  private stopped = false;
  private sweeper: any;
  onMessage: (m: Envelope) => void = () => {};
  onState: (s: RelayState[]) => void = () => {};
  /** not a person to count on our relays (server/usage.ts): a program under test, or a key that lives for a moment */
  private uncounted: boolean;
  /** what this program says about itself to relays of ours when it connects: its version, a new identity that came by a link */
  private about: string;
  /** facts for relays of ours that were not connected when they happened */
  private facts: unknown[] = [];
  constructor(sk: Uint8Array, urls: string[], o: { uncounted?: boolean; about?: string } = {}) {
    this.sk = sk;
    this.uncounted = !!o.uncounted;
    this.about = o.about ?? '';
    this.pk = getPublicKey(sk);
    this.setRelays(urls);
    this.sweeper = setInterval(() => {
      const old = Date.now() - 15 * 60e3;
      for (const [k, t] of this.seen) if (t < old) this.seen.delete(k);
    }, 60e3);
  }
  /** our own relays: they keep mail for people who are offline */
  setMailboxes(urls: string[]) {
    this.boxes = new Set(urls);
    for (const [u, s] of this.socks) if (s.up && this.boxes.has(u)) this.subscribe(s.ws);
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
      ws = new WebSocket(
        this.ours(url) ? url + '?' + [this.about, this.uncounted ? 'uncounted' : ''].filter(Boolean).join('&') : url,
      );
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
      if (this.ours(url) && this.facts.length) for (const f of this.facts.splice(0)) ws.send(JSON.stringify(['JT', f]));
      const now = Date.now();
      for (const q of this.queue) if (q.until > now) ws.send(q.e);
      if (this.boxes.has(url)) for (const q of this.outbox.values()) if (q.until > now) ws.send(q.e);
      this.onState(this.states());
    };
    ws.onmessage = m => {
      try {
        const j = JSON.parse(String(m.data));
        if (j[0] === 'EVENT') this.receive(j[2]);
        else if (j[0] === 'OK' && j[2] === true) {
          const q = this.outbox.get(j[1]);
          if (q) {
            this.outbox.delete(j[1]);
            q.stored?.();
          }
        }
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
  /** a relay of a JustChat server (relay/server.mjs), not a public Nostr relay */
  private ours(url: string) {
    return /\/relay$/.test(url);
  }
  /** Tells relays of ours a fact about this program, for the operator's counts: never what, where or with whom (server/usage.ts fact). */
  tell(f: Record<string, unknown>) {
    let sent = false;
    for (const [u, s] of this.socks)
      if (this.ours(u) && s.up && s.ws?.readyState === 1) {
        s.ws.send(JSON.stringify(['JT', f]));
        sent = true;
      }
    if (!sent && this.facts.length < 20) this.facts.push(f);
  }
  private subscribe(ws?: WebSocket) {
    const f: any[] = [{ kinds: [KIND], '#p': [this.pk], limit: 0 }];
    if (this.rooms.size) f.push({ kinds: [KIND], '#r': [...this.rooms.keys()], limit: 0 });
    // a little overlap: mail written just before the last one taken may have arrived after it
    const mail = { kinds: [MAIL], '#p': [this.pk], since: Math.max(0, this.mailSince - 600), limit: 500 };
    for (const [u, s] of this.socks)
      if (s.up && (!ws || s.ws === ws))
        s.ws!.send(JSON.stringify(['REQ', 'jt', ...f, ...(this.boxes.has(u) ? [mail] : [])]));
  }
  private receive(e: Event) {
    if (e?.kind === MAIL) return this.unwrap(e);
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
    this.deliver(e);
  }
  /** Mail: the envelope inside counts as if it had just arrived, whenever it was written. */
  private unwrap(w: Event) {
    if (
      this.seen.has(w.id) ||
      !w.tags.some(t => t[0] === 'p' && t[1] === this.pk) ||
      typeof w.content !== 'string' ||
      w.content.length > 90000
    )
      return;
    this.seen.set(w.id, Date.now());
    if (!verifyEvent(w)) return;
    let e: Event;
    try {
      e = open(pairKey(this.sk, w.pubkey), w.content);
    } catch {
      return;
    }
    if (w.created_at > this.mailSince) {
      this.mailSince = w.created_at;
      this.onMailSince(w.created_at);
    }
    if (
      e?.kind !== KIND ||
      this.seen.has(e.id) ||
      !Array.isArray(e.tags) ||
      !e.tags.some(t => t[0] === 'p' && t[1] === this.pk) ||
      e.created_at > Date.now() / 1000 + 900 ||
      !verifyEvent(e)
    )
      return;
    this.seen.set(e.id, Date.now());
    this.deliver(e, e.created_at);
  }
  private deliver(e: Event, late?: number) {
    try {
      const r = e.tags.find(t => t[0] === 'r')?.[1];
      if (r) {
        const room = this.rooms.get(r);
        if (room && !late) this.onMessage({ from: e.pubkey, room: room.secret, data: open(room.key, e.content) });
      } else if (e.tags.some(t => t[0] === 'p' && t[1] === this.pk))
        this.onMessage({ from: e.pubkey, data: open(this.key(e.pubkey), e.content), ...(late ? { late } : {}) });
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
    const ev = finalizeEvent({ kind: KIND, created_at: Math.floor(Date.now() / 1000), tags, content }, this.sk),
      e = JSON.stringify(['EVENT', ev]);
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
    return ev;
  }
  /** `keepMs`: also deliver through relays that come online within this time. */
  send(to: string, data: unknown, keepMs = 8000) {
    if (!isPk(to)) return;
    try {
      return this.publish([['p', to]], seal(this.key(to), data), keepMs);
    } catch {
      // 64 digits that are no key: one such friend must not keep the others from hearing of me
    }
  }
  /** Live, and also left in the mailboxes for when `to` comes back. `stored`: a mailbox has it. `push`: their closed browsers hear of it
   *  (a message, or a call that is worth it only for `days` of a minute). */
  mail(to: string, data: unknown, stored?: () => void, o: { push?: 'msg' | 'call'; days?: number } = {}) {
    const ev = this.send(to, data, 20e3);
    if (!ev || !this.boxes.size) return;
    const once = generateSecretKey(),
      now = Math.floor(Date.now() / 1000),
      w = finalizeEvent(
        {
          kind: MAIL,
          created_at: now,
          tags: [
            ['p', to],
            ['expiration', String(now + Math.round((o.days ?? MAIL_DAYS) * 86400))],
            ...(o.push ? [['push', o.push]] : []),
          ],
          content: seal(pairKey(once, to), ev),
        },
        once,
      ),
      e = JSON.stringify(['EVENT', w]);
    // until a mailbox confirms it, it is offered to every mailbox that comes online in the next ten minutes
    for (const [id, q] of this.outbox) if (q.until < Date.now()) this.outbox.delete(id);
    this.outbox.set(w.id, { e, until: Date.now() + 600e3, stored });
    for (const [u, s] of this.socks)
      if (s.up && this.boxes.has(u))
        try {
          s.ws!.send(e);
        } catch {
          /* closing */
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
