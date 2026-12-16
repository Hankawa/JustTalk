// Group messages without a message server.
//
// Messages go to everybody who is online over the group's encrypted channel. Whoever was away asks when they come back, and any member who was there
// hands over what they missed. Each message is signed by its author, so a member passing on somebody else's words cannot change them.
import { finalizeEvent, isPk, tagHash, verifyEvent } from './crypto.ts';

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
  /** translation for me, never sent */ out?: string;
}
/** What travels: the message without anything local. */
export type WireMsg = Omit<GroupMsg, 'out'>;
export const wire = ({ id, who, at, text, sig }: GroupMsg): WireMsg => ({ id, who, at, text, sig });
/** Proves membership in messages that go to one person instead of the whole group. */
export const groupProof = (secret: string) => tagHash('group:' + secret).slice(0, 24);

const body = (secret: string, at: number, text: string) => ({
  kind: KIND,
  created_at: Math.floor(at / 1000),
  tags: [
    ['g', groupProof(secret)],
    ['ms', String(at % 1000)],
  ],
  content: text,
});
export function signMessage(secret: string, sk: Uint8Array, text: string, at = Date.now()): GroupMsg {
  const e = finalizeEvent(body(secret, at, text.slice(0, MAX_TEXT)), sk);
  return { id: e.id, who: e.pubkey, at, text: e.content, sig: e.sig };
}
/** A message is accepted only if its author really wrote exactly this, for exactly this group. */
export function checkMessage(secret: string, m: any, now = Date.now()): WireMsg | undefined {
  if (!m || typeof m !== 'object' || !isPk(m.who) || typeof m.text !== 'string' || !m.text || m.text.length > MAX_TEXT)
    return undefined;
  if (
    !Number.isInteger(m.at) ||
    m.at < 0 ||
    m.at > now + 120_000 ||
    typeof m.id !== 'string' ||
    typeof m.sig !== 'string'
  )
    return undefined;
  try {
    if (!verifyEvent({ ...body(secret, m.at, m.text), id: m.id, pubkey: m.who, sig: m.sig })) return undefined;
  } catch {
    return undefined;
  }
  return { id: m.id, who: m.who, at: m.at, text: m.text, sig: m.sig };
}
/** Adds messages in time order; returns the same array when nothing was new. */
export function merge(have: GroupMsg[], more: GroupMsg[]): GroupMsg[] {
  const ids = new Set(have.map(m => m.id));
  const fresh = more.filter(m => !ids.has(m.id) && ids.add(m.id));
  if (!fresh.length) return have;
  const all = [...have, ...fresh].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  return all.slice(-KEEP);
}
/** What someone who knows `ids` is missing, newest last, within one message's size. */
export function missing(have: GroupMsg[], ids: unknown): WireMsg[] {
  const known = new Set(Array.isArray(ids) ? ids.filter(x => typeof x === 'string') : []);
  const out: WireMsg[] = [];
  let size = 0;
  for (const m of have.slice(-SYNC_MAX).reverse()) {
    if (known.has(m.id.slice(0, 12))) continue;
    size += m.text.length + 260;
    if (size > SYNC_CHARS) break;
    out.unshift(wire(m));
  }
  return out;
}
/** Short ids of what I have, to send along when asking. */
export const inventory = (have: GroupMsg[]) => have.slice(-SYNC_MAX).map(m => m.id.slice(0, 12));
