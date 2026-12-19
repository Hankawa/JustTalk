// Signing in on another device with one click (0.4.11). The device that has the identity writes an identity card with a password made for this once and
// leaves it, in pieces, in the relays' mailboxes, addressed to a key that is also made for this once. The link carries that key and the password; it
// never reaches a server (after `#` in a web address, after `login/` in an app link). Whoever opens it gets the card and is asked before anything
// changes, exactly as with a card file. The relay sees letters for a key that is used once, never what is in them. The letters expire after
// HANDOFF_MIN minutes. Without relays that keep mail, both devices must be online at the same time.
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { fromB64, toB64 } from './pictures.ts';
import { sha, token, tokenFrom, utf8 } from './crypto.ts';
import { Signal } from './signal.ts';

export const HANDOFF_MIN = 30;
/** raw bytes per letter: sealed twice (each time padded up) and in base 64 it stays well below the mailbox's 64 KB */
export const PIECE = 12_000;
/** about 3 MB: a relay takes 300 letters an hour from one connection; a card with a long chat history goes as a file instead */
export const MAX_PIECES = 250;
export interface Handoff {
  /** the key the letters are for, 64 hex digits */ sk: string;
  /** the card's password */ pw: string;
}
export const newHandoff = (): Handoff => ({ sk: bytesToHex(generateSecretKey()), pw: token(32) });
/** Moving from the browser to the desktop program (0.6.6): a short code, made once, stands for the key and the password. It travels in the name of
 *  the downloaded installer, where the newly installed program finds it (main.ts), or in a `justchat://move/<code>` link. */
export const MOVE_MIN = 180;
export const isMoveCode = (c: unknown): c is string => typeof c === 'string' && /^[a-z2-9]{16}$/.test(c);
export const fromCode = (code: string): Handoff => ({
  sk: bytesToHex(sha(utf8('jt-move-sk:' + code))),
  pw: tokenFrom(sha(utf8('jt-move-pw:' + code)), 32),
});
/** Where the account is moving to: a call to go on with there. */
export interface Go {
  secret: string;
  name: string;
  k: 'friend' | 'group' | 'room';
  /** the friend it is with */ w?: string;
  /** a group's voice channel */ group?: string;
  ch?: string;
}
export function readGo(g: any): Go | undefined {
  if (!g || typeof g !== 'object' || typeof g.secret !== 'string' || g.secret.length > 200) return undefined;
  return {
    secret: g.secret,
    name: String(g.name ?? '').slice(0, 80),
    k: g.k === 'friend' || g.k === 'group' ? g.k : 'room',
    ...(typeof g.w === 'string' && /^[0-9a-f]{64}$/.test(g.w) ? { w: g.w } : {}),
    ...(typeof g.group === 'string' && g.group.length <= 200 ? { group: g.group } : {}),
    ...(typeof g.ch === 'string' && g.ch.length <= 20 ? { ch: g.ch } : {}),
  };
}
export const handoffPk = (h: Handoff) => getPublicKey(hexToBytes(h.sk));
export const webLogin = (h: Handoff, base: string) => `${base}#login/${h.sk}/${h.pw}`;
export const appLogin = (h: Handoff) => `justchat://login/${h.sk}/${h.pw}`;
export function parseLogin(l: string): Handoff | undefined {
  const c = l.trim().match(/(?:^|#|:\/\/)move\/([a-z2-9]{16})\/?$/);
  if (c) return fromCode(c[1]);
  const m = l.trim().match(/(?:^|#|:\/\/)login\/([0-9a-f]{64})\/([a-z2-9]{20,64})\/?$/i);
  return m ? { sk: m[1].toLowerCase(), pw: m[2] } : undefined;
}
export interface Piece {
  t: 'ho';
  i: number;
  n: number;
  d: string;
  /** a call to go on with (0.6.6) */ g?: Go;
}
export function pieces(card: Uint8Array, g?: Go): Piece[] {
  const n = Math.max(1, Math.ceil(card.length / PIECE));
  if (n > MAX_PIECES) throw new Error('too-large');
  return Array.from({ length: n }, (_, i) => ({
    t: 'ho' as const,
    i,
    n,
    d: toB64(card.subarray(i * PIECE, (i + 1) * PIECE)),
    ...(g ? { g } : {}),
  }));
}
/** Collects the pieces of one card from one sender; `done` once all are there. */
export class Pieces {
  private got: (Uint8Array | undefined)[] = [];
  private from?: string;
  go?: Go;
  add(from: string, m: any): Uint8Array | undefined {
    if (m?.t !== 'ho' || typeof m.d !== 'string' || m.d.length > PIECE * 1.4) return;
    const { i, n } = m;
    if (!Number.isInteger(n) || n < 1 || n > MAX_PIECES || !Number.isInteger(i) || i < 0 || i >= n) return;
    // a newer handoff to the same key, or somebody else: start again with theirs
    if (this.from !== from || this.got.length !== n) {
      this.from = from;
      this.got = Array(n).fill(undefined);
    }
    this.go = readGo(m.g) ?? this.go;
    try {
      this.got[i] = fromB64(m.d);
    } catch {
      return;
    }
    if (this.got.some(x => !x)) return;
    const all = new Uint8Array(this.got.reduce((s, x) => s + x!.length, 0));
    let o = 0;
    for (const x of this.got) {
      all.set(x!, o);
      o += x!.length;
    }
    return all;
  }
  get progress() {
    return this.got.length ? this.got.filter(Boolean).length / this.got.length : 0;
  }
}
/** The receiving side: listens as the key in the link until the card is complete or time is up. */
export function receive(
  h: Handoff,
  relays: string[],
  mailboxes: string[],
  o: { done: (card: Uint8Array, go?: Go) => void; fail: () => void; waitMs?: number },
) {
  const s = new Signal(hexToBytes(h.sk), relays, { uncounted: true }),
    p = new Pieces();
  s.setMailboxes(mailboxes);
  let over = false;
  const end = () => {
    over = true;
    clearTimeout(timer);
    s.close();
  };
  const timer = setTimeout(() => {
    if (over) return;
    end();
    o.fail();
  }, o.waitMs ?? 90_000);
  s.onMessage = m => {
    if (over) return;
    const card = p.add(m.from, m.data);
    if (!card) return;
    end();
    o.done(card, p.go);
  };
  return { stop: end, progress: () => p.progress };
}
