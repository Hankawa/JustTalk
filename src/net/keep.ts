// "Keep my account" (docs/research/35-first-join.md, server/keep.ts). Off unless the person turns it on. The device writes an identity card, without
// chats, sealed with a random password (the data key), and leaves it on our server under a random id; it writes again, at most every few minutes,
// when friends, groups or the profile have changed. The data key never reaches the server: the person holds it in a link in their own mailbox
// (`#keep/<id>/<key>`, after the # so that no server sees it), or in a passkey, whose PRF output seals a copy of it inside the box.
// A new device fetches the box, opens the card and asks before anything changes, exactly as with a card file or a sign-in link.
import { fromB64, toB64 } from './pictures.ts';
import { token, utf8 } from './crypto.ts';

/** what the device remembers (key `keep`; it also travels in identity cards, so that a restored device can go on writing the same box) */
export interface Kept {
  /** the box on the server */ id: string;
  /** the token that may write and delete it */ w: string;
  /** the data key: the card's password */ k: string;
  /** when the last complete copy was written */ at?: number;
  /** the data key sealed by a passkey (base 64): only ciphertext */ p?: string;
  /** the passkey's credential id (base 64), to tell the password manager when the box is gone */ c?: string;
  /** a short digest of what the last copy held: a new copy only when it changed */ d?: string;
}
export const readKept = (x: any): Kept | undefined =>
  x &&
  typeof x === 'object' &&
  /^[0-9A-Za-z_-]{24}$/.test(x.id) &&
  typeof x.w === 'string' &&
  x.w.length <= 64 &&
  isKey(x.k)
    ? {
        id: x.id,
        w: x.w,
        k: x.k,
        ...(Number.isFinite(x.at) ? { at: x.at } : {}),
        ...(typeof x.p === 'string' && x.p.length < 200 ? { p: x.p } : {}),
        ...(typeof x.c === 'string' && x.c.length < 400 ? { c: x.c } : {}),
        ...(typeof x.d === 'string' && x.d.length <= 64 ? { d: x.d } : {}),
      }
    : undefined;
const isKey = (k: unknown): k is string => typeof k === 'string' && /^[a-hj-km-np-z2-9]{32}$/.test(k);
export const newKey = () => token(32);

/** The smallest picture: a card needs one, nobody sees this one. */
export const TINY_PNG = fromB64(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
);

// ---- the box: "JTK1", a line of JSON (the data key sealed by a passkey, if there is one), then the card ------------------------------------
const MAGIC = 'JTK1\n';
export function boxOf(card: Uint8Array, head: { p?: string }): Uint8Array {
  const h = utf8(MAGIC + JSON.stringify(head.p ? { p: head.p } : {}) + '\n'),
    out = new Uint8Array(h.length + card.length);
  out.set(h);
  out.set(card, h.length);
  return out;
}
export function openBox(b: Uint8Array): { card: Uint8Array; p?: string } | undefined {
  if (new TextDecoder().decode(b.subarray(0, MAGIC.length)) !== MAGIC) return undefined;
  const nl = b.indexOf(10, MAGIC.length);
  if (nl < 0 || nl > 4096) return undefined;
  try {
    const h = JSON.parse(new TextDecoder().decode(b.subarray(MAGIC.length, nl)));
    return { card: b.subarray(nl + 1), ...(typeof h?.p === 'string' ? { p: h.p } : {}) };
  } catch {
    return undefined;
  }
}

// ---- the data key sealed by a passkey's PRF output (HKDF-SHA-256, then AES-256-GCM) -------------------------------------------------------
async function wrapping(prf: Uint8Array, use: 'encrypt' | 'decrypt') {
  const base = await crypto.subtle.importKey('raw', prf as Uint8Array<ArrayBuffer>, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: utf8('jt-keep-salt') as Uint8Array<ArrayBuffer>,
      info: utf8('jt-keep-wrap') as Uint8Array<ArrayBuffer>,
    },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    [use],
  );
}
export async function wrapKey(prf: Uint8Array, k: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12)),
    c = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        await wrapping(prf, 'encrypt'),
        utf8(k) as Uint8Array<ArrayBuffer>,
      ),
    ),
    o = new Uint8Array(12 + c.length);
  o.set(iv);
  o.set(c, 12);
  return toB64(o);
}
export async function unwrapKey(prf: Uint8Array, p: string): Promise<string | undefined> {
  try {
    const b = fromB64(p),
      k = new TextDecoder().decode(
        await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: b.subarray(0, 12) },
          await wrapping(prf, 'decrypt'),
          b.subarray(12),
        ),
      );
    return isKey(k) ? k : undefined;
  } catch {
    return undefined;
  }
}

// ---- the link in one's own mailbox --------------------------------------------------------------------------------------------------------
export const keepLink = (base: string, k: Kept) => `${base}#keep/${k.id}/${k.k}`;
export function parseKeep(l: string): { id: string; k: string } | undefined {
  const m = l.trim().match(/#keep\/([0-9A-Za-z_-]{24})\/([a-hj-km-np-z2-9]{32})\/?$/);
  return m ? { id: m[1], k: m[2] } : undefined;
}

// ---- talking to the server ----------------------------------------------------------------------------------------------------------------
const PIECE = 56 * 1024;
/** Writes a new version; makes the box first when there is none yet. `gone`: the box is not there any more (turned off on another device). */
export async function upload(
  base: string,
  k: Pick<Kept, 'id' | 'w'> | undefined,
  b: Uint8Array,
  /** a program under test: the server does not count it */ unc = false,
): Promise<{ id: string; w: string } | 'gone' | 'failed'> {
  const api = base + 'api/keep',
    post = (u: string, w: string, body?: Uint8Array) =>
      fetch(u + (unc ? (u.includes('?') ? '&' : '?') + 'uncounted' : ''), {
        method: 'POST',
        headers: { 'x-keep': w },
        ...(body ? { body: body as Uint8Array<ArrayBuffer> } : {}),
        signal: AbortSignal.timeout(20000),
      });
  try {
    if (!k) {
      const r = await post(api, '');
      if (!r.ok) return 'failed';
      k = await r.json();
      if (!b.length) return k!;
    }
    const { id, w } = k!;
    const begun = await post(`${api}/${id}?s=${b.length}&clean=1`, w);
    if (begun.status === 404) return 'gone';
    if (!begun.ok) return 'failed';
    const n = Math.ceil(b.length / PIECE);
    for (let i = 0; i < n; i++) {
      const r = await post(`${api}/${id}/${i}?clean=1`, w, b.subarray(i * PIECE, (i + 1) * PIECE));
      if (!r.ok) return 'failed';
    }
    return { id, w };
  } catch {
    return 'failed';
  }
}
export async function download(base: string, id: string, unc = false): Promise<Uint8Array | 'gone' | 'failed'> {
  try {
    const r = await fetch(`${base}api/keep/${id}${unc ? '?uncounted' : ''}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(20000),
    });
    if (r.status === 404) return 'gone';
    return r.ok ? new Uint8Array(await r.arrayBuffer()) : 'failed';
  } catch {
    return 'failed';
  }
}
export async function remove(base: string, k: Pick<Kept, 'id' | 'w'>, unc = false): Promise<boolean> {
  try {
    const r = await fetch(`${base}api/keep/${k.id}/del${unc ? '?uncounted' : ''}`, {
      method: 'POST',
      headers: { 'x-keep': k.w },
      signal: AbortSignal.timeout(15000),
    });
    return r.ok || r.status === 404;
  } catch {
    return false;
  }
}
