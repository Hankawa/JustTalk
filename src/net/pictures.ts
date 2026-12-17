// Profile and group pictures without a picture server.
//
// A picture is named by the hash of its bytes. The short hash travels with every profile card; whoever does not have that picture yet asks the person
// it belongs to, once, over the encrypted channel that already exists between the two. What arrives is checked against the hash and kept on disk, so it
// stays visible while the owner is offline and a changed picture is simply a new hash.
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

/** 256 x 256 WebP. Small enough to pass any relay in a few messages. */
export const PICTURE_SIZE = 256;
export const MAX_BYTES = 18 * 1024;
/** A picture sent in a chat: up to 1600 pixels on its longer side, WebP. 200 KB stays well under what a data channel carries without stalling. */
export const CHAT_SIDE = 1600;
export const CHAT_BYTES = 200 * 1024;
const CHUNK = 6 * 1024;
const ASK_AGAIN_MS = 45_000;
const SERVE_AGAIN_MS = 8_000;

export const isPicture = (h: unknown): h is string => typeof h === 'string' && /^[0-9a-f]{32}$/.test(h);
export const pictureHash = (b: Uint8Array) => bytesToHex(sha256(b)).slice(0, 32);
/** A still WebP within the size limit; anything else is refused before it reaches a decoder. */
export function acceptable(b: Uint8Array, max = MAX_BYTES): boolean {
  const tag = (o: number) => String.fromCharCode(...b.subarray(o, o + 4));
  if (b.length < 30 || b.length > max || tag(0) !== 'RIFF' || tag(8) !== 'WEBP') return false;
  const animated = tag(12) === 'VP8X' && (b[20] & 2) !== 0;
  return /^VP8[ LX]$/.test(tag(12)) && !animated;
}
export const toB64 = (b: Uint8Array) => {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); // a whole chat picture overflows the stack
  return btoa(s);
};
export const fromB64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

export interface PictureIo {
  /** Direct link when there is one, otherwise the encrypted relay path. */
  send(to: string, m: unknown): void;
  has(hash: string): boolean;
  load(hash: string): Promise<Uint8Array | undefined>;
  save(hash: string, bytes: Uint8Array): void;
  /** Who may have my pictures: friends and people in a group or call with me. */
  trusted(id: string): boolean;
  /** Is this the proof of a group I am in? Its members may ask before I have met them. */
  member(proof: unknown): boolean;
  /** Pictures this person may ask for: mine and those of groups we share. */
  offers(id: string, hash: string): boolean;
}
export class Pictures {
  private asked = new Map<string, number>();
  /** pictures asked for as chat pictures, which may be larger */
  private big = new Set<string>();
  private served = new Map<string, number>();
  private parts = new Map<string, { from: string; got: (Uint8Array | undefined)[] }>();
  private io: PictureIo;
  private now: () => number;
  constructor(io: PictureIo, now: () => number = Date.now) {
    this.io = io;
    this.now = now;
  }
  /** Call whenever a card mentions a picture; does nothing if it is here or already on its way. `chat`: a picture in a message, up to CHAT_BYTES. */
  want(from: string, hash: unknown, proof?: string, chat = false) {
    if (!isPicture(hash) || this.io.has(hash)) return;
    const t = this.now();
    if (t - (this.asked.get(hash) ?? -Infinity) < ASK_AGAIN_MS) return;
    this.asked.set(hash, t);
    if (chat) this.big.add(hash);
    this.io.send(from, { t: 'pic?', h: hash, ...(proof ? { g: proof } : {}) });
  }
  /** Returns true when the message belonged to this exchange. */
  handle(from: string, m: any): boolean {
    if (m?.t === 'pic?') {
      if (isPicture(m.h) && (this.io.trusted(from) || this.io.member(m.g)) && this.io.offers(from, m.h))
        void this.serve(from, m.h);
      return true;
    }
    if (m?.t !== 'pic') return false;
    const { h, i, n, d } = m;
    // only pictures we asked for, so nobody can fill the disk
    if (!isPicture(h) || !this.asked.has(h) || this.io.has(h) || typeof d !== 'string' || d.length > CHUNK * 1.5)
      return true;
    const max = this.big.has(h) ? CHAT_BYTES : MAX_BYTES;
    if (!Number.isInteger(n) || n < 1 || n > Math.ceil(max / CHUNK) || !Number.isInteger(i) || i < 0 || i >= n)
      return true;
    let p = this.parts.get(h);
    if (!p || p.from !== from || p.got.length !== n) this.parts.set(h, (p = { from, got: Array(n).fill(undefined) }));
    try {
      p.got[i] = fromB64(d);
    } catch {
      return true;
    }
    if (p.got.some(x => !x)) return true;
    this.parts.delete(h);
    const all = new Uint8Array(p.got.reduce((s, x) => s + x!.length, 0));
    let o = 0;
    for (const x of p.got) {
      all.set(x!, o);
      o += x!.length;
    }
    if (acceptable(all, max) && pictureHash(all) === h) {
      this.asked.delete(h);
      this.big.delete(h);
      this.io.save(h, all);
    }
    return true;
  }
  private async serve(to: string, h: string) {
    const k = to + h;
    const t = this.now();
    if (t - (this.served.get(k) ?? -Infinity) < SERVE_AGAIN_MS) return;
    this.served.set(k, t);
    if (this.served.size > 500) this.served.delete(this.served.keys().next().value!);
    const b = await this.io.load(h);
    if (!b) return;
    const n = Math.ceil(b.length / CHUNK);
    for (let i = 0; i < n; i++)
      this.io.send(to, { t: 'pic', h, i, n, d: toB64(b.subarray(i * CHUNK, (i + 1) * CHUNK)) });
  }
}
