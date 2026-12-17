import { finalizeEvent, generateSecretKey, getPublicKey, verifyEvent, type Event } from 'nostr-tools/pure';
import * as nip44 from 'nostr-tools/nip44';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, utf8ToBytes, randomBytes } from '@noble/hashes/utils.js';
export { bytesToHex, hexToBytes, generateSecretKey, getPublicKey, verifyEvent, finalizeEvent, type Event };
const A = 'abcdefghjkmnpqrstuvwxyz23456789'; // no look-alikes
export const token = (n: number) => {
  let s = '';
  while (s.length < n) for (const b of randomBytes(n * 2)) if (b < 248 && s.length < n) s += A[b % 31];
  return s;
};
export const sha = (b: Uint8Array) => sha256(b);
export const utf8 = utf8ToBytes;
/** Like `token`, but always the same for the same bytes: at least 20 characters from 32 bytes. */
export function tokenFrom(seed: Uint8Array, n: number): string {
  let s = '';
  for (let b = seed; s.length < n; b = sha256(b)) for (const x of b) if (x < 248 && s.length < n) s += A[x % 31];
  return s;
}
export const tagHash = (s: string) => bytesToHex(sha256(utf8ToBytes('jt-room-tag:' + s))).slice(0, 40);
export const roomKey = (s: string) => sha256(utf8ToBytes('jt-room-key:' + s));
export const seal = (key: Uint8Array, data: unknown) => nip44.encrypt(JSON.stringify(data), key);
export const open = (key: Uint8Array, s: string) => JSON.parse(nip44.decrypt(s, key));
export const pairKey = (sk: Uint8Array, pk: string) => nip44.getConversationKey(sk, pk);
export const isPk = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
// ---- the recovery code: 160 random bits, written as 32 letters and digits in eight groups ----------------------------------------
const R32 = 'abcdefghijklmnopqrstuvwxyz234567';
/** The key behind a recovery code. Its public half is all that friends ever see. */
const recoveryKey = (b: Uint8Array) => sha256(new Uint8Array([...utf8ToBytes('jt-recovery:'), ...b]));
export function newRecovery(): { code: string; pk: string } {
  const b = randomBytes(20);
  let bits = 0,
    v = 0,
    s = '';
  for (const x of b) {
    v = (v << 8) | x;
    bits += 8;
    while (bits >= 5) {
      s += R32[(v >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return { code: 'jtr-' + s.match(/.{4}/g)!.join('-'), pk: getPublicKey(recoveryKey(b)) };
}
/** The secret key of a code as somebody typed it (spaces, dashes and case do not matter), or undefined. */
export function recoverySk(code: string): Uint8Array | undefined {
  const all = code.toLowerCase().replace(/[^a-z0-9]/g, ''),
    s = (all.length === 35 && all.startsWith('jtr') ? all.slice(3) : all).replace(/[^a-z2-7]/g, '');
  if (s.length !== 32) return undefined;
  const out: number[] = [];
  let bits = 0,
    v = 0;
  for (const c of s) {
    v = ((v << 5) | R32.indexOf(c)) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      out.push((v >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return recoveryKey(new Uint8Array(out));
}
// Friend code: the public key in a copy-friendly alphabet plus a checksum, e.g. "jt1-…".
const B32 = 'abcdefghijklmnopqrstuvwxyz234567';
export function friendCode(pk: string): string {
  const b = new Uint8Array([...hexToBytes(pk), ...sha256(hexToBytes(pk)).slice(0, 3)]);
  let o = '',
    v = 0,
    n = 0;
  for (const x of b) {
    v = (v << 8) | x;
    n += 8;
    while (n >= 5) {
      o += B32[(v >> (n - 5)) & 31];
      n -= 5;
      v &= (1 << n) - 1;
    }
  }
  return 'jt1' + o;
}
export function parseFriendCode(s: string): string | undefined {
  const m = s
    .toLowerCase()
    .replace(/[\s-]/g, '')
    .match(/jt1([a-z2-7]{56})/);
  if (!m) return undefined;
  const b: number[] = [];
  let v = 0,
    n = 0;
  for (const c of m[1]) {
    v = (v << 5) | B32.indexOf(c);
    n += 5;
    if (n >= 8) {
      b.push((v >> (n - 8)) & 255);
      n -= 8;
      v &= (1 << n) - 1;
    }
  }
  const k = new Uint8Array(b.slice(0, 32)),
    c = sha256(k);
  return b.length === 35 && c[0] === b[32] && c[1] === b[33] && c[2] === b[34] ? bytesToHex(k) : undefined;
}
// Room invite: "https://justchat.party/#join/<secret>/<name>", which works for everybody, with or without the program. Browsers never send what follows
// the # to the server. "justchat://join/<secret>#<name>" (and justtalk:// from before) opens the program directly. The secret is all it takes.
export const WEB_HOME = 'https://justchat.party/';
// Since 0.4.2 a link may name a channel of the group: "…/<name>/v" its voice room, "/t" its conversation, "/v.ch:abcdefgh" another voice channel.
// The kind travels in the link, because somebody new cannot know it before the group's records reach them.
export type InviteChannel = { kind: 'voice' | 'text'; id: string };
const chPart = (c?: InviteChannel) =>
  !c ? '' : `/${c.kind === 'voice' ? 'v' : 't'}${c.id && c.id !== 'voice' ? '.' + c.id : ''}`;
export const roomInvite = (secret: string, name: string, web = WEB_HOME, ch?: InviteChannel) =>
  `${web}#join/${secret}/${encodeURIComponent(name)}${chPart(ch)}`;
export const appInvite = (secret: string, name: string, ch?: InviteChannel) =>
  `justchat://join/${secret}${chPart(ch)}#${encodeURIComponent(name)}`;
export function parseInvite(s: string): { secret: string; name: string; ch?: InviteChannel } | undefined {
  const t = s.trim(),
    app = t.match(
      /^(?:just(?:talk|chat):\/\/join\/)?([a-hj-km-np-z2-9]{20})(?:\/([vt])(?:\.(ch:[a-hj-km-np-z2-9]{8}))?)?(?:#(.*))?$/i,
    ),
    web = app
      ? undefined
      : t.match(
          /^https?:\/\/[^\s#]+#join\/([a-hj-km-np-z2-9]{20})(?:\/([^\s/]*)(?:\/([vt])(?:\.(ch:[a-hj-km-np-z2-9]{8}))?)?)?$/i,
        );
  const m = app ? [app[1], app[4], app[2], app[3]] : web ? [web[1], web[2], web[3], web[4]] : undefined;
  if (!m) return undefined;
  let name = '';
  try {
    name = decodeURIComponent(m[1] ?? '');
  } catch {
    /* keep empty */
  }
  const k = m[2]?.toLowerCase(),
    ch: InviteChannel | undefined = k
      ? { kind: k === 'v' ? 'voice' : 'text', id: m[3]?.toLowerCase() ?? (k === 'v' ? 'voice' : '') }
      : undefined;
  return { secret: m[0].toLowerCase(), name: name.slice(0, 40), ...(ch ? { ch } : {}) };
}
