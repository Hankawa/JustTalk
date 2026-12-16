// An identity as a picture. The picture is an ordinary PNG; everything needed to continue on another computer sits in a chunk of its own, encrypted with
// the user's password. Programs that only show pictures ignore it, programs that recompress pictures (most chat apps) remove it.
//
// Two kinds share this format: the identity card (secret, encrypted) and the name card (public, only what friends see anyway).
import { createCipheriv, createDecipheriv, randomBytes, scrypt } from 'node:crypto';
import { promisify } from 'node:util';
import { gunzipSync, gzipSync } from 'node:zlib';

export const MIN_PASSWORD = 8;
const MAX_FILE = 80e6;
const MAX_DATA = 300e6;
/** Bump only when older versions can no longer read the result. New fields need no new version: unknown ones are ignored. */
const VERSION = 1;
const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CHUNK = { identity: 'jtIc', name: 'jtNc' } as const; // ancillary, private, may be copied
const KDF = { n: 1 << 17, r: 8, p: 1 }; // about a third of a second and 128 MB per guess
const derive = promisify(scrypt) as (pw: string, salt: Buffer, len: number, o: object) => Promise<Buffer>;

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
function* chunks(png: Buffer): Generator<{ type: string; at: number; end: number; data: Buffer; ok: () => boolean }> {
  if (png.length < 20 || !png.subarray(0, 8).equals(SIGNATURE)) throw new CardError('not-a-card');
  for (let at = 8; at + 12 <= png.length;) {
    const n = png.readUInt32BE(at),
      end = at + 12 + n;
    if (end > png.length) return;
    const body = png.subarray(at + 4, at + 8 + n),
      sum = png.readUInt32BE(at + 8 + n);
    yield { type: body.toString('latin1', 0, 4), at, end, data: body.subarray(4), ok: () => crc(body) === sum };
    at = end;
  }
}
export function putChunk(png: Buffer, type: string, data: Buffer): Buffer {
  const keep: Buffer[] = [SIGNATURE];
  let last: Buffer | undefined;
  for (const c of chunks(png)) {
    if (c.type === 'IEND') last = png.subarray(c.at, c.end);
    else if (c.type !== type) keep.push(png.subarray(c.at, c.end));
  }
  if (!last) throw new CardError('damaged');
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]),
    head = Buffer.alloc(4),
    tail = Buffer.alloc(4);
  head.writeUInt32BE(data.length);
  tail.writeUInt32BE(crc(body));
  return Buffer.concat([...keep, head, body, tail, last]);
}
export function getChunk(png: Buffer, type: string): Buffer | undefined {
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
/** Head as one line of JSON, then the encrypted, compressed data. The head is covered by the authentication as well. */
export async function makeIdentityCard(png: Buffer, data: unknown, password: string): Promise<Buffer> {
  if ([...password].length < MIN_PASSWORD) throw new CardError('weak');
  const salt = randomBytes(16),
    iv = randomBytes(12),
    head = Buffer.from(
      JSON.stringify({
        v: VERSION,
        at: Date.now(),
        kdf: { ...KDF, salt: salt.toString('base64') },
        iv: iv.toString('base64'),
      } satisfies Head) + '\n',
    ),
    key = await derive(password.normalize('NFKC'), salt, 32, { N: KDF.n, r: KDF.r, p: KDF.p, maxmem: 1 << 28 }),
    c = createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(head);
  const body = Buffer.concat([c.update(gzipSync(Buffer.from(JSON.stringify(data)))), c.final()]);
  return putChunk(png, CHUNK.identity, Buffer.concat([head, c.getAuthTag(), body]));
}
function split(raw: Buffer): { head: Head; line: Buffer; tag: Buffer; body: Buffer } {
  const i = raw.indexOf(10);
  let head: any;
  try {
    head = JSON.parse(raw.toString('utf8', 0, i));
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
export function inspect(file: Buffer): CardKind {
  if (file.length > MAX_FILE) throw new CardError('not-a-card');
  const id = getChunk(file, CHUNK.identity);
  if (id) return { kind: 'identity', at: +split(id).head.at || 0 };
  const n = getChunk(file, CHUNK.name);
  if (!n) throw new CardError('not-a-card');
  try {
    const j = JSON.parse(n.toString('utf8'));
    if (typeof j.code === 'string')
      return { kind: 'name', code: j.code.slice(0, 80), name: String(j.name ?? '').slice(0, 40) };
  } catch {
    /* below */
  }
  throw new CardError('damaged');
}
export async function openIdentityCard(file: Buffer, password: string): Promise<any> {
  const raw = getChunk(file, CHUNK.identity);
  if (!raw) throw new CardError('not-a-card');
  const { head, line, tag, body } = split(raw),
    key = await derive(password.normalize('NFKC'), Buffer.from(head.kdf.salt, 'base64'), 32, {
      N: head.kdf.n,
      r: head.kdf.r,
      p: head.kdf.p,
      maxmem: 1 << 30,
    });
  let plain: Buffer;
  try {
    const d = createDecipheriv('aes-256-gcm', key, Buffer.from(head.iv, 'base64'));
    d.setAAD(line);
    d.setAuthTag(tag);
    plain = Buffer.concat([d.update(body), d.final()]);
  } catch {
    throw new CardError('password'); // or altered: the two cannot be told apart, which is the point
  }
  try {
    const j = JSON.parse(gunzipSync(plain, { maxOutputLength: MAX_DATA }).toString('utf8'));
    if (typeof j?.db?.sk !== 'string' || !/^[0-9a-f]{64}$/.test(j.db.sk)) throw new Error('no identity');
    return j;
  } catch {
    throw new CardError('damaged');
  }
}
export const makeNameCard = (png: Buffer, code: string, name: string) =>
  putChunk(png, CHUNK.name, Buffer.from(JSON.stringify({ v: 1, code, name })));

// ---- what travels, and how it meets what is already there ---------------------------------------------------------------------
/** Belongs to the person. Everything else (window size, microphone, models folder...) belongs to the computer and stays there. */
const PERSONAL = [
  'sk',
  'voice',
  'learned',
  'name',
  'hue',
  'face',
  'av',
  'bio',
  'learning',
  'hears',
  'aka',
  'dnd',
  'profileAt',
  'friends',
  'groups',
] as const;
const TALKS = ['dms', 'gmsgs'] as const;
const LOCAL_SETTINGS = ['mic', 'spk', 'device', 'micGain', 'volume'];
type Db = Record<string, any>;
export function pack(db: Db, talks: boolean): Db {
  const o: Db = {};
  for (const k of [...PERSONAL, ...(talks ? TALKS : [])]) if (db[k] !== undefined) o[k] = db[k];
  o.settings = Object.fromEntries(Object.entries(db.settings ?? {}).filter(([k]) => !LOCAL_SETTINGS.includes(k)));
  return o;
}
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
    const keep = Object.fromEntries(Object.entries(here).filter(([k]) => ![...PERSONAL, ...TALKS].includes(k as any)));
    return { ...keep, ...card, settings: { ...card.settings, ...pickLocal(here.settings) }, onboarded: true };
  }
  const o: Db = { ...here },
    later = (card.profileAt ?? 0) > (here.profileAt ?? 0);
  for (const k of ['name', 'hue', 'face', 'av', 'bio', 'learning', 'hears', 'aka'])
    if (card[k] !== undefined && (later || here[k] === undefined)) o[k] = card[k];
  if (later) o.profileAt = card.profileAt;
  o.voice = here.voice ?? card.voice;
  if ((card.learned?.n ?? 0) > (here.learned?.n ?? 0)) {
    o.learned = card.learned;
    o.voice = card.voice ?? o.voice;
  }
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
