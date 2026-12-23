// An identity as a picture. The picture is an ordinary PNG; everything needed to continue on another computer sits in a chunk of its own, encrypted with
// the user's password. Programs that only show pictures ignore it, programs that recompress pictures (most chat apps) remove it.
//
// Two kinds share this format: the identity card (secret, encrypted) and the name card (public, only what friends see anyway).
//
// The desktop program and the browser both run this file, so there is one format and no second implementation that could drift away from it.
import { scryptAsync } from '@noble/hashes/scrypt.js';
import { mergeRecs } from '../net/place.ts';

export const MIN_PASSWORD = 8;
const MAX_FILE = 80e6;
const MAX_DATA = 300e6;
/** Bump only when older versions can no longer read the result. New fields need no new version: unknown ones are ignored. */
const VERSION = 1;
const SIGNATURE = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CHUNK = { identity: 'jtIc', name: 'jtNc' } as const; // ancillary, private, may be copied
const KDF = { n: 1 << 17, r: 8, p: 1 }; // about a third of a second and 128 MB per guess
type Scrypt = (password: string, salt: Uint8Array, o: { n: number; r: number; p: number }) => Promise<Uint8Array>;
let derive: Scrypt = (pw, salt, { n, r, p }) => scryptAsync(pw, salt, { N: n, r, p, dkLen: 32, maxmem: 1 << 30 });
/** The desktop program has a faster one built in. */
export const useScrypt = (f: Scrypt) => {
  derive = f;
};

type Bytes = Uint8Array<ArrayBuffer>;
const utf8 = (s: string): Bytes => new TextEncoder().encode(s),
  text = (b: Uint8Array) => new TextDecoder().decode(b),
  own = (b: Uint8Array): Bytes => new Uint8Array(b), // WebCrypto refuses views into shared memory
  random = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const concat = (l: Uint8Array[]): Bytes => {
  const o = new Uint8Array(l.reduce((n, x) => n + x.length, 0));
  let at = 0;
  for (const x of l) {
    o.set(x, at);
    at += x.length;
  }
  return o;
};
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)),
  unb64 = (s: string): Bytes => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const u32 = (b: Uint8Array, at: number) => new DataView(b.buffer, b.byteOffset).getUint32(at);
const be32 = (n: number) => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n);
  return b;
};
/** Gives up beyond `max`: a small file must not be able to unfold into gigabytes. */
async function through(b: Uint8Array, t: CompressionStream | DecompressionStream, max = Infinity): Promise<Bytes> {
  const out: Uint8Array[] = [],
    r = new Blob([own(b)])
      .stream()
      .pipeThrough(t as unknown as TransformStream<Uint8Array, Uint8Array>)
      .getReader();
  for (let n = 0; ;) {
    const { done, value } = await r.read();
    if (done) return concat(out);
    if ((n += value.length) > max) throw new Error('too large');
    out.push(value);
  }
}

export class CardError extends Error {
  code: 'not-a-card' | 'newer' | 'password' | 'damaged' | 'weak';
  constructor(code: CardError['code']) {
    super('card:' + code);
    this.code = code;
  }
}

// ---- PNG ------------------------------------------------------------------------------------------------------------------
const TABLE = Uint32Array.from({ length: 256 }, (_, i) => {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (b: Uint8Array) => {
  let c = 0xffffffff;
  for (const x of b) c = TABLE[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function* chunks(
  png: Uint8Array,
): Generator<{ type: string; at: number; end: number; data: Uint8Array; ok: () => boolean }> {
  if (png.length < 20 || SIGNATURE.some((x, i) => png[i] !== x)) throw new CardError('not-a-card');
  for (let at = 8; at + 12 <= png.length;) {
    const n = u32(png, at),
      end = at + 12 + n;
    if (end > png.length) return;
    const body = png.subarray(at + 4, at + 8 + n),
      sum = u32(png, at + 8 + n);
    yield {
      type: String.fromCharCode(...body.subarray(0, 4)),
      at,
      end,
      data: body.subarray(4),
      ok: () => crc(body) === sum,
    };
    at = end;
  }
}
export function putChunk(png: Uint8Array, type: string, data: Uint8Array): Bytes {
  const keep: Uint8Array[] = [SIGNATURE];
  let last: Uint8Array | undefined;
  for (const c of chunks(png)) {
    if (c.type === 'IEND') last = png.subarray(c.at, c.end);
    else if (c.type !== type) keep.push(png.subarray(c.at, c.end));
  }
  if (!last) throw new CardError('damaged');
  const body = concat([utf8(type), data]);
  return concat([...keep, be32(data.length), body, be32(crc(body)), last]);
}
export function getChunk(png: Uint8Array, type: string): Uint8Array | undefined {
  for (const c of chunks(png))
    if (c.type === type) {
      if (!c.ok()) throw new CardError('damaged');
      return c.data;
    }
  return undefined;
}

// ---- identity card ----------------------------------------------------------------------------------------------------------
interface Head {
  v: number;
  at: number;
  kdf: { n: number; r: number; p: number; salt: string };
  iv: string;
}
const aes = (key: Uint8Array, use: 'encrypt' | 'decrypt') =>
  crypto.subtle.importKey('raw', own(key), 'AES-GCM', false, [use]);
const gcm = (iv: Bytes, head: Uint8Array) => ({ name: 'AES-GCM', iv, additionalData: own(head), tagLength: 128 });
/** Head as one line of JSON, then the encrypted, compressed data. The head is covered by the authentication as well. */
export async function makeIdentityCard(png: Uint8Array, data: unknown, password: string): Promise<Bytes> {
  if ([...password].length < MIN_PASSWORD) throw new CardError('weak');
  const salt = random(16),
    iv = random(12),
    head = utf8(
      JSON.stringify({
        v: VERSION,
        at: Date.now(),
        kdf: { ...KDF, salt: b64(salt) },
        iv: b64(iv),
      } satisfies Head) + '\n',
    ),
    key = await aes(await derive(password.normalize('NFKC'), salt, KDF), 'encrypt'),
    plain = await through(utf8(JSON.stringify(data)), new CompressionStream('gzip')),
    sealed = new Uint8Array(await crypto.subtle.encrypt(gcm(iv, head), key, plain)),
    at = sealed.length - 16;
  // the file keeps the tag in front of the data
  return putChunk(png, CHUNK.identity, concat([head, sealed.subarray(at), sealed.subarray(0, at)]));
}
function split(raw: Uint8Array): { head: Head; line: Uint8Array; tag: Uint8Array; body: Uint8Array } {
  const i = raw.indexOf(10);
  let head: any;
  try {
    head = JSON.parse(text(raw.subarray(0, i)));
  } catch {
    throw new CardError('damaged');
  }
  if (!(head?.v >= 1)) throw new CardError('damaged');
  if (head.v > VERSION) throw new CardError('newer');
  const k = head.kdf;
  // limits: somebody else's file must not be able to demand gigabytes of memory or hours of work
  if (
    !k ||
    !(k.n >= 1 << 14 && k.n <= 1 << 20) ||
    (k.n & (k.n - 1)) !== 0 ||
    !(k.r >= 1 && k.r <= 16) ||
    !(k.p >= 1 && k.p <= 4)
  )
    throw new CardError('damaged');
  return { head, line: raw.subarray(0, i + 1), tag: raw.subarray(i + 1, i + 17), body: raw.subarray(i + 17) };
}
export type CardKind = { kind: 'identity'; at: number } | { kind: 'name'; code: string; name: string };
/** What kind of card is this? Needs no password. */
export function inspect(file: Uint8Array): CardKind {
  if (file.length > MAX_FILE) throw new CardError('not-a-card');
  const id = getChunk(file, CHUNK.identity);
  if (id) return { kind: 'identity', at: +split(id).head.at || 0 };
  const n = getChunk(file, CHUNK.name);
  if (!n) throw new CardError('not-a-card');
  try {
    const j = JSON.parse(text(n));
    if (typeof j.code === 'string')
      return { kind: 'name', code: j.code.slice(0, 80), name: String(j.name ?? '').slice(0, 40) };
  } catch {
    /* below */
  }
  throw new CardError('damaged');
}
export async function openIdentityCard(file: Uint8Array, password: string): Promise<any> {
  const raw = getChunk(file, CHUNK.identity);
  if (!raw) throw new CardError('not-a-card');
  const { head, line, tag, body } = split(raw),
    { n, r, p, salt } = head.kdf,
    key = await aes(await derive(password.normalize('NFKC'), unb64(salt), { n, r, p }), 'decrypt');
  let plain: Uint8Array;
  try {
    plain = new Uint8Array(await crypto.subtle.decrypt(gcm(unb64(head.iv), line), key, concat([body, tag])));
  } catch {
    throw new CardError('password'); // or altered: the two cannot be told apart, which is the point
  }
  try {
    const j = JSON.parse(text(await through(plain, new DecompressionStream('gzip'), MAX_DATA)));
    if (typeof j?.db?.sk !== 'string' || !/^[0-9a-f]{64}$/.test(j.db.sk)) throw new Error('no identity');
    withoutVoice(j.db); // a card made before 0.7.2 may still hold a voice
    return j;
  } catch {
    throw new CardError('damaged');
  }
}
export const makeNameCard = (png: Uint8Array, code: string, name: string) =>
  putChunk(png, CHUNK.name, utf8(JSON.stringify({ v: 1, code, name })));

// ---- what travels, and how it meets what is already there ---------------------------------------------------------------------
/** Belongs to the person. Everything else (window size, microphone, models folder...) belongs to the computer and stays there. */
const PERSONAL = [
  'sk',
  // when the person last deleted their voice: no voice from before it comes back (0.7.2)
  'voiceGone',
  'name',
  'hue',
  'face',
  'av',
  'bio',
  'learning',
  'hears',
  'aka',
  'words',
  'dnd',
  'profileAt',
  'friends',
  'groups',
  'moved',
  'rk',
  'revoked',
  // a kept account (net/keep.ts, 0.6.23): a device restored from a card goes on writing the same box
  'keep',
] as const;
const TALKS = ['dms', 'gmsgs'] as const;
/** Belongs to the person but never travels in a card or a sign-in link: a voice moves only through voice sync, which has its own consent,
 * and what was learned may hold other people's voices (0.7.2). Before 0.7.2 cards carried both; opening one leaves them out. */
const VOICE = ['voice', 'learned'] as const;
const LOCAL_SETTINGS = ['mic', 'spk', 'device', 'micGain', 'volume'];
type Db = Record<string, any>;
/** Cards, sign-in links and account recovery must never act as another voice sync channel, even when made by an earlier version. */
export function withoutVoice(db: Db) {
  for (const k of VOICE) delete db[k];
  return db;
}
export function pack(db: Db, talks: boolean): Db {
  const o: Db = {};
  for (const k of [...PERSONAL, ...(talks ? TALKS : [])]) if (db[k] !== undefined) o[k] = db[k];
  o.settings = Object.fromEntries(Object.entries(db.settings ?? {}).filter(([k]) => !LOCAL_SETTINGS.includes(k)));
  return o;
}
/** Only the pictures of people and groups that are in the card. */
export function usePictures(db: Db, all: Record<string, string>): Record<string, string> {
  const used = new Set<string>();
  for (const x of [db, ...list(db.friends), ...list(db.groups), ...list(db.groups).flatMap(g => list(g.members))])
    if (x.av) used.add(x.av);
  return Object.fromEntries(Object.entries(all).filter(([h]) => used.has(h)));
}
/** What is shown before somebody decides to use the card. */
export const owner = (j: any, here: Db, pk: string) => ({
  name: String(j.db.name ?? ''),
  pk,
  hue: typeof j.db.hue === 'number' ? j.db.hue : parseInt(pk.slice(0, 6), 16) % 360, // as the app picks it when none was chosen
  face: j.db.face,
  picture: j.db.av ? (j.pictures?.[j.db.av] as string | undefined) : undefined,
  friends: list(j.db.friends).length,
  groups: list(j.db.groups).length,
  talks: !!j.db.dms,
  same: here.sk === j.db.sk,
  replaces: here.onboarded && here.sk !== j.db.sk ? String(here.name ?? '') : undefined,
});
const list = (x: unknown): any[] => (Array.isArray(x) ? x.filter(v => v && typeof v === 'object') : []);
const newer = <T extends { at?: number }>(a?: T, b?: T) => (!a ? b : !b ? a : (b.at ?? 0) > (a.at ?? 0) ? b : a);
const join = (a: unknown, b: unknown) => {
  const m = new Map<string, any>();
  for (const x of [...list(b), ...list(a)]) m.set(String(x.id), { ...m.get(String(x.id)), ...x });
  return [...m.values()].sort((x, y) => x.at - y.at).slice(-300);
};
const joinAll = (a: any, b: any) =>
  Object.fromEntries(
    [...new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])].map(k => [k, join(a?.[k], b?.[k])]),
  );
const rank = { friend: 2, out: 1, in: 0 } as Record<string, number>;
/** The card comes to a computer that already has data. Another identity is replaced; the same one is joined, so that an old card never takes anything away. */
export function merge(here: Db, card: Db, samePerson: boolean): Db {
  if (!samePerson || !here.sk) {
    const keep = Object.fromEntries(
      Object.entries(here).filter(([k]) => ![...PERSONAL, ...TALKS, ...VOICE].includes(k as any)),
    );
    return {
      ...keep,
      ...withoutVoice({ ...card }),
      settings: { ...card.settings, ...pickLocal(here.settings) },
      onboarded: true,
    };
  }
  const o: Db = { ...here },
    later = (card.profileAt ?? 0) > (here.profileAt ?? 0);
  for (const k of ['name', 'hue', 'face', 'av', 'bio', 'learning', 'hears', 'aka', 'words'])
    if (card[k] !== undefined && (later || here[k] === undefined)) o[k] = card[k];
  if (later) o.profileAt = card.profileAt;
  // the voice and what was learned stay as they are here: a card never brings one back
  const gone = Math.max(+here.voiceGone || 0, +card.voiceGone || 0);
  if (gone) o.voiceGone = gone;
  o.keep = here.keep ?? card.keep;
  const F = new Map<string, any>();
  for (const f of list(card.friends)) F.set(f.pk, f);
  for (const f of list(here.friends)) {
    const c = F.get(f.pk);
    F.set(
      f.pk,
      c
        ? {
            ...c,
            ...f,
            note: f.note ?? c.note,
            lore: newer(f.lore, c.lore),
            got: newer(f.got, c.got),
            state: (rank[c.state] ?? 0) > (rank[f.state] ?? 0) ? c.state : f.state,
          }
        : f,
    );
  }
  o.friends = [...F.values()];
  const G = new Map<string, any>();
  for (const g of list(card.groups)) G.set(g.secret, g);
  for (const g of list(here.groups)) {
    const c = G.get(g.secret);
    if (!c) G.set(g.secret, g);
    else {
      const meta = (c.metaAt ?? 0) > (g.metaAt ?? 0) ? c : g,
        who = new Map([...list(c.members), ...list(g.members)].map(m => [m.pk, m]));
      G.set(g.secret, {
        ...c,
        ...g,
        name: meta.name,
        av: meta.av,
        metaAt: meta.metaAt,
        lore: newer(g.lore, c.lore),
        founder: g.founder ?? c.founder,
        ...(g.recs || c.recs ? { recs: mergeRecs(list(g.recs), list(c.recs), g.founder ?? c.founder) } : {}),
        members: [...who.values()],
      });
    }
  }
  o.groups = [...G.values()];
  if (card.dms || here.dms) o.dms = joinAll(here.dms, card.dms);
  if (card.gmsgs || here.gmsgs) o.gmsgs = joinAll(here.gmsgs, card.gmsgs);
  return o;
}
const pickLocal = (s: any) => Object.fromEntries(Object.entries(s ?? {}).filter(([k]) => LOCAL_SETTINGS.includes(k)));
