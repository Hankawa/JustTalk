// Group messages without a message server.
//
// Messages go to everybody who is online over the group's encrypted channel. Whoever was away asks when they come back, and any member who was there
// hands over what they missed. Each message is signed by its author, so a member passing on somebody else's words cannot change them.
import { finalizeEvent, isPk, tagHash, verifyEvent } from './crypto.ts';
import { isPicture } from './pictures.ts';
import { fileTag, readFileRef, type FileRef } from './files.ts';
import { checkExtra, signExtra, type Extra } from './acts.ts';

const KIND = 25051;
export const KEEP = 300; // messages remembered per group
const SYNC_MAX = 60;
const SYNC_CHARS = 24_000;
export const MAX_TEXT = 4000;

export interface GroupMsg {
  id: string;
  who: string;
  at: number;
  text: string;
  sig: string;
  /** channel; absent in the group's main conversation, the only one versions before 0.3.0 know */ c?: string;
  /** a picture, by the hash of its bytes (net/pictures.ts); since 0.4.7. Earlier versions cannot check such a message and leave it out */ p?: string;
  /** a file (net/files.ts), part of the signature as its fileTag; since 0.6.1. Earlier versions cannot check such a message and leave it out */ f?: FileRef;
  /** reply, mentions, sticker, voice, poll (net/acts.ts), signed apart as `xs`; since 0.6.5. Earlier versions drop both and show the message */ x?: Extra;
  xs?: string;
  /** translation for me, never sent */ out?: string;
  /** the words it is a translation of, when they were corrected since (local) */ outOf?: string;
  /** the words of a voice message that came without them, as this computer heard them (local) */ heard?: string;
  /** a picture explained (0.6.7, local) */ ex?: Explained;
}
/** What a picture says and shows, in my language, and what its sender may mean here (server/cloud/picture.ts). Kept with the message, here only. */
export interface Explained {
  /** the name it is known by (0.6.11) */ title?: string;
  text: { o: string; t: string }[];
  what: string;
  joke: string;
  origin: string;
  use: string;
  here?: string;
  /** pages the research read (0.6.11) */ sources?: { site: string; url: string }[];
  /** looked for on the web, nothing confirmed (0.6.12) */ unfound?: boolean;
  /** "什么意思？" of a message (0.6.13) */ kind?: 'text';
  /** words, references and puns in a message and what they mean (0.6.13) */ points?: { t: string; n: string }[];
  /** how it may come across (0.6.13) */ tone?: string;
  /** what the translation lost (0.6.13) */ missed?: string;
  /** the visual search could not tell what the picture is (0.6.13) */ unknown?: boolean;
  /** what the picture is could not be looked for: the month's community searches, mine of today, no search, a failure (0.6.13) */
  unavailable?: 'month' | 'person' | 'none' | 'failed';
  /** a private picture: only its words (0.6.13) */ private?: boolean;
  /** private-looking, with signs of a public screenshot (0.6.27) */ maybe?: boolean;
  /** looked for on the web at my request, and no page shows it (0.6.27) */ web?: 'none';
  /** folded away by the reader (local, 0.6.19) */ folded?: boolean;
  /** a picture's background as it needs it, each under its own heading (0.6.18); `what` is then what the picture is */
  notes?: { h: string; t: string }[];
  /** the community's Google Lens searches left this month, when it was asked (0.6.13) */ lens?: {
    left: number;
    of: number;
  };
}
/** What travels: the message without anything local. */
export type WireMsg = Omit<GroupMsg, 'out' | 'outOf' | 'heard' | 'ex'>;
export const wire = ({ id, who, at, text, sig, c, p, f, x, xs }: GroupMsg): WireMsg => ({
  id,
  who,
  at,
  text,
  sig,
  ...(c ? { c } : {}),
  ...(p ? { p } : {}),
  ...(f ? { f } : {}),
  ...(x && xs ? { x, xs } : {}),
});
/** Proves membership in messages that go to one person instead of the whole group. */
export const groupProof = (secret: string) => tagHash('group:' + secret).slice(0, 24);

const body = (secret: string, at: number, text: string, c?: string, p?: string, f?: FileRef) => ({
  kind: KIND,
  created_at: Math.floor(at / 1000),
  tags: [
    ['g', groupProof(secret)],
    ['ms', String(at % 1000)],
    ...(c ? [['c', c]] : []),
    ...(p ? [['p', p]] : []),
    ...(f ? [['f', fileTag(f)]] : []),
  ],
  content: text,
});
export function signMessage(
  secret: string,
  sk: Uint8Array,
  text: string,
  at = Date.now(),
  c?: string,
  p?: string,
  f?: FileRef,
  x?: Extra,
): GroupMsg {
  const e = finalizeEvent(body(secret, at, text.slice(0, MAX_TEXT), c, p, f), sk);
  const xs = x && signExtra(groupProof(secret), sk, e.id, x);
  return {
    id: e.id,
    who: e.pubkey,
    at,
    text: e.content,
    sig: e.sig,
    ...(c ? { c } : {}),
    ...(p ? { p } : {}),
    ...(f ? { f } : {}),
    ...(x && xs ? { x, xs } : {}),
  };
}
/** A message is accepted only if its author really wrote exactly this, for exactly this group. */
export function checkMessage(secret: string, m: any, now = Date.now()): WireMsg | undefined {
  if (
    !m ||
    typeof m !== 'object' ||
    !isPk(m.who) ||
    typeof m.text !== 'string' ||
    m.text.length > MAX_TEXT ||
    (m.p !== undefined && !isPicture(m.p)) ||
    (m.f !== undefined && !readFileRef(m.f)) ||
    !(m.text || m.p || m.f)
  )
    return undefined;
  const f = m.f === undefined ? undefined : readFileRef(m.f);
  if (
    !Number.isInteger(m.at) ||
    m.at < 0 ||
    m.at > now + 120_000 ||
    typeof m.id !== 'string' ||
    typeof m.sig !== 'string' ||
    (m.c !== undefined && !(typeof m.c === 'string' && /^(?:[a-z0-9]{8}|voice)$/.test(m.c)))
  )
    return undefined;
  try {
    if (!verifyEvent({ ...body(secret, m.at, m.text, m.c, m.p, f), id: m.id, pubkey: m.who, sig: m.sig }))
      return undefined;
  } catch {
    return undefined;
  }
  // extras that do not check out are left out, the message stays
  const x = m.x === undefined ? undefined : checkExtra(groupProof(secret), m.who, m.id, m.x, m.xs);
  const { x: _x, xs: _xs, ...rest } = m;
  return wire({ ...rest, ...(f ? { f } : {}), ...(x ? { x, xs: m.xs } : {}) });
}
/** Adds messages in time order; returns the same array when nothing was new. */
export function merge(have: GroupMsg[], more: GroupMsg[]): GroupMsg[] {
  const ids = new Set(have.map(m => m.id));
  const fresh = more.filter(m => !ids.has(m.id) && ids.add(m.id));
  if (!fresh.length) return have;
  const all = [...have, ...fresh].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  return latest(all, () => KEEP);
}
/** The last messages of every channel, so that a lively one does not push out the others. */
function latest(all: GroupMsg[], n: (c: string) => number): GroupMsg[] {
  const count = new Map<string, number>(),
    out: GroupMsg[] = [];
  for (let i = all.length - 1; i >= 0; i--) {
    const c = all[i].c ?? '',
      k = count.get(c) ?? 0;
    if (k >= n(c)) continue;
    count.set(c, k + 1);
    out.push(all[i]);
  }
  return out.length === all.length ? all : out.reverse();
}
/** What two members compare: both sides have to look at the same stretch. */
const window = (have: GroupMsg[]) => latest(have, c => (c ? SYNC_MAX / 2 : SYNC_MAX));
/** What someone who knows `ids` is missing, newest last, within one message's size. `old`: they know no channels. */
export function missing(have: GroupMsg[], ids: unknown, old = false): WireMsg[] {
  const known = new Set(Array.isArray(ids) ? ids.filter(x => typeof x === 'string') : []);
  const out: WireMsg[] = [];
  let size = 0;
  for (const m of [...window(have)].reverse()) {
    if (known.has(m.id.slice(0, 12)) || (old && m.c)) continue;
    size += m.text.length + (m.p ? 300 : 260) + (m.f ? 400 : 0) + (m.x ? 200 + JSON.stringify(m.x).length : 0);
    if (size > SYNC_CHARS) break;
    out.unshift(wire(m));
  }
  return out;
}
/** Short ids of what I have, to send along when asking. */
export const inventory = (have: GroupMsg[]) =>
  window(have)
    .slice(-400)
    .map(m => m.id.slice(0, 12));
