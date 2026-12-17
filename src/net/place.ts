// A group as a place that stays: channels, what they are for, and who may change them. There is no server that could decide, so everything is a signed
// record. Everybody keeps all records, hands them on, and works out the same result.
//
// Who founded a group can be proved: its secret is made from the founder's key and a number, and nobody can find another founder for the same secret.
// Groups from before 0.3.0 have no founder; there everybody may change everything, as it always was.
import { bytesToHex, finalizeEvent, isPk, sha, tokenFrom, token, utf8, verifyEvent } from './crypto.ts';
import { groupProof } from './groupchat.ts';
import { str } from './wire.ts';

const KIND = 25053;
export const MAX_CHANNELS = 30;
export type ChannelKind = 'text' | 'voice';
export interface Channel {
  /** '' is the conversation and the voice room every group has; they cannot be deleted */ id: string;
  kind: ChannelKind;
  name: string;
  about: string;
  pos: number;
}
export interface Founder {
  pk: string;
  n: string;
}
/** `ch:<id>`: a channel, or null when it was deleted. `meta`: name, picture and introduction of the group. `crew`: who may change these. */
export interface Rec {
  k: string;
  v: any;
  at: number;
  by: string;
  id: string;
  sig: string;
}
export interface Place {
  name?: string;
  av?: string;
  about: string;
  metaAt: number;
  channels: Channel[];
  admins: string[];
  /** every member may change channels and the introduction */ open: boolean;
  founder?: string;
}

// ---- founding ---------------------------------------------------------------------------------------------------------------------
const secretOf = (f: Founder) => tokenFrom(sha(utf8(`jt-group:${f.pk}:${f.n}`)), 20);
export function found(pk: string): { secret: string; founder: Founder } {
  const founder = { pk, n: token(16) };
  return { secret: secretOf(founder), founder };
}
export const provenFounder = (secret: string, f: any): Founder | undefined =>
  f && isPk(f.pk) && typeof f.n === 'string' && /^[a-z0-9]{16}$/.test(f.n) && secretOf(f) === secret
    ? { pk: f.pk, n: f.n }
    : undefined;

/** The room of a voice channel. Whoever knows the group knows all its rooms. */
export const voiceRoom = (secret: string, channel: string) =>
  channel ? tokenFrom(sha(utf8(`jt-voice:${secret}:${channel}`)), 20) : secret;

// ---- records ----------------------------------------------------------------------------------------------------------------------
const CHANNEL = /^ch:[a-z0-9]{8}$/;
const channelValue = (v: any) =>
  v === null
    ? null
    : v && typeof v === 'object' && (v.kind === 'text' || v.kind === 'voice') && str(v.name, 32).trim()
      ? {
          kind: v.kind as ChannelKind,
          name: str(v.name, 32).trim(),
          about: text(v.about),
          pos: Number.isFinite(v.pos) ? +v.pos : 0,
        }
      : undefined;
/** Keeps line breaks, which `str` does not. */
const text = (x: unknown) =>
  typeof x === 'string'
    ? x
        .split('\n')
        .map(l => str(l, 500))
        .join('\n')
        .slice(0, 500)
    : '';
/** The value as everybody has to understand it, or undefined when it makes no sense. */
function value(k: string, v: any): any {
  if (CHANNEL.test(k)) return channelValue(v);
  if (!v || typeof v !== 'object') return undefined;
  if (k === 'meta')
    return {
      name: str(v.name, 40).trim(),
      av: typeof v.av === 'string' && /^[0-9a-f]{32}$/.test(v.av) ? v.av : '',
      about: text(v.about),
    };
  if (k === 'crew')
    return { admins: Array.isArray(v.admins) ? v.admins.filter(isPk).slice(0, 30) : [], open: v.open === true };
  return undefined;
}
const body = (secret: string, r: Pick<Rec, 'k' | 'v' | 'at'>) => ({
  kind: KIND,
  created_at: Math.floor(r.at / 1000),
  tags: [
    ['g', groupProof(secret)],
    ['k', r.k],
    ['ms', String(r.at % 1000)],
  ],
  content: JSON.stringify(r.v),
});
export function writeRec(secret: string, sk: Uint8Array, k: string, v: unknown, at = Date.now()): Rec {
  const clean = value(k, v);
  if (clean === undefined) throw new Error('place: bad value for ' + k);
  const e = finalizeEvent(body(secret, { k, v: clean, at }), sk);
  return { k, v: clean, at, by: e.pubkey, id: e.id, sig: e.sig };
}
export function checkRec(secret: string, r: any, now = Date.now()): Rec | undefined {
  if (!r || typeof r !== 'object' || typeof r.k !== 'string' || !isPk(r.by) || !Number.isInteger(r.at))
    return undefined;
  if (r.at < 0 || r.at > now + 120_000 || typeof r.id !== 'string' || typeof r.sig !== 'string') return undefined;
  const v = value(r.k, r.v);
  if (v === undefined) return undefined;
  try {
    if (!verifyEvent({ ...body(secret, { k: r.k, v: r.v, at: r.at }), id: r.id, pubkey: r.by, sig: r.sig }))
      return undefined;
  } catch {
    return undefined;
  }
  return { k: r.k, v: r.v, at: r.at, by: r.by, id: r.id, sig: r.sig };
}
const later = (a: Rec, b: Rec | undefined) => !b || a.at > b.at || (a.at === b.at && a.id > b.id);

/** Who counts, worked out from the records alone. */
function crewOf(recs: Rec[], f: Founder | undefined) {
  if (!f) return { admins: [] as string[], open: true };
  let c: Rec | undefined;
  for (const r of recs) if (r.k === 'crew' && r.by === f.pk && later(r, c)) c = r;
  return c ? (value('crew', c.v) as { admins: string[]; open: boolean }) : { admins: [], open: false };
}
const may = (pk: string, crew: { admins: string[]; open: boolean }, f: Founder | undefined) =>
  !f || crew.open || pk === f.pk || crew.admins.includes(pk);
export const manages = (pk: string, recs: Rec[], f: Founder | undefined) => may(pk, crewOf(recs, f), f);

/** Adds records that are newer and whose author may write them; returns the same array when nothing changed. `recs` holds one record per subject. */
export function mergeRecs(have: Rec[], more: Rec[], f: Founder | undefined): Rec[] {
  const all = [...have, ...more],
    crew = crewOf(all, f),
    best = new Map<string, Rec>();
  for (const r of all) {
    if (r.k === 'crew' ? !f || r.by !== f.pk : !may(r.by, crew, f)) continue;
    if (later(r, best.get(r.k))) best.set(r.k, r);
  }
  // deleted channels are remembered, so that nobody who was away brings them back; but not for ever
  const gone = [...best.values()].filter(r => r.v === null).sort((a, b) => b.at - a.at);
  for (const r of gone.slice(100)) best.delete(r.k);
  const out = [...best.values()].sort((a, b) => (a.k < b.k ? -1 : 1));
  return out.length === have.length && out.every(r => have.some(h => h.id === r.id)) ? have : out;
}
export function readPlace(recs: Rec[], f?: Founder): Place {
  const crew = crewOf(recs, f),
    meta = recs.find(r => r.k === 'meta'),
    m = meta && value('meta', meta.v),
    channels = recs
      .filter(r => CHANNEL.test(r.k) && r.v)
      .map(r => ({ id: r.k.slice(3), ...channelValue(r.v)! }))
      .sort((a, b) => a.pos - b.pos || (a.id < b.id ? -1 : 1))
      .slice(0, MAX_CHANNELS);
  return {
    ...(m ? { name: m.name || undefined, av: m.av || undefined } : {}),
    about: m?.about ?? '',
    metaAt: meta?.at ?? 0,
    channels,
    admins: crew.admins,
    open: crew.open,
    founder: f?.pk,
  };
}
/** Short sign of "I know exactly these records". */
export const digest = (recs: Rec[]) =>
  recs.length
    ? bytesToHex(
        sha(
          utf8(
            recs
              .map(r => r.id)
              .sort()
              .join(),
          ),
        ),
      ).slice(0, 16)
    : '';
export const newChannel = () => 'ch:' + token(8);
