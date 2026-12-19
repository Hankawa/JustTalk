// What a message says beyond its words, and what people do with a message after it was written (0.6.5).
//
// Extras (`x`): the message it answers, who is mentioned, that it is a sticker or a voice message, a poll. In a group they are signed apart from the
// message itself, so that versions before 0.6.5, which check a message against exactly the fields they know, still accept and show its words.
//
// Acts: a reaction, a correction, withdrawing a message, pinning it, a vote. In a group each one is signed by whoever did it, with a kind of event that
// earlier versions do not accept and leave out; between two friends they travel like a message. Only the newest act of each person counts, so acts can
// arrive in any order, twice, or from whoever kept them.
import { getEventHash } from 'nostr-tools/pure';
import { finalizeEvent, isPk, tagHash, verifyEvent } from './crypto.ts';

/** kinds of signed events no other part uses (signal 25050, group messages 25051, moves 25052, group records 25053, recovery 25054...) */
const EXTRA = 25061;
const ACT = 25062;
/** acts kept per conversation: the newest */
export const KEEP_ACTS = 1500;

export interface Poll {
  /** question */ t: string;
  /** options */ o: string[];
  /** more than one answer */ m?: 1;
}
export interface Extra {
  /** answers this message */ r?: string;
  /** answers something said in a call, which is no message: who said it, and the words as the writer saw them */ qt?: {
    w: string;
    t: string;
  };
  /** mentions these people; 'all' for everybody */ at?: string[];
  /** a sticker */ s?: 1;
  /** a voice message of this many seconds; its words, if any, are the message's text */ v?: number;
  /** a poll; its text says the same for versions that do not know polls */ q?: Poll;
  /** passed on from another conversation */ fw?: 1;
}
export type ActKind = 'r' | 'e' | 'd' | 'p' | 'v';
export interface Act {
  id: string;
  who: string;
  at: number;
  /** the message */ to: string;
  k: ActKind;
  /** r: an emoji or '' to take it back; e: the new words; d: ''; p: '1' or ''; v: chosen options, '0,2' */ v: string;
  /** a group's channel */ c?: string;
  sig?: string;
}

const short = (x: unknown, n: number) => (typeof x === 'string' ? x.slice(0, n) : '');
const isId = (x: unknown): x is string => typeof x === 'string' && /^[0-9A-Za-z_-]{6,64}$/.test(x);
/** What arrives is checked and put in one order of fields, the order in which it is signed. */
export function readExtra(x: any): Extra | undefined {
  if (!x || typeof x !== 'object') return undefined;
  const e: Extra = {};
  if (isId(x.r)) e.r = x.r;
  if (x.qt && typeof x.qt === 'object' && isPk(x.qt.w) && typeof x.qt.t === 'string' && x.qt.t.trim())
    e.qt = { w: x.qt.w, t: x.qt.t.slice(0, 300) };
  if (Array.isArray(x.at)) {
    const at = x.at.filter((p: unknown) => isPk(p) || p === 'all').slice(0, 50);
    if (at.length) e.at = at;
  }
  if (x.s === 1) e.s = 1;
  if (typeof x.v === 'number' && x.v > 0 && x.v <= 3600) e.v = Math.round(x.v);
  if (x.q && typeof x.q === 'object' && typeof x.q.t === 'string' && Array.isArray(x.q.o)) {
    const o = x.q.o
      .map((s: unknown) => short(s, 100).trim())
      .filter(Boolean)
      .slice(0, 10);
    if (o.length >= 2) e.q = { t: short(x.q.t, 300), o, ...(x.q.m === 1 ? { m: 1 as const } : {}) };
  }
  if (x.fw === 1) e.fw = 1;
  return Object.keys(e).length ? e : undefined;
}
const extraEvent = (proof: string, id: string, x: Extra) => ({
  kind: EXTRA,
  created_at: 0,
  tags: [
    ['g', proof],
    ['e', id],
  ],
  content: JSON.stringify(x),
});
/** The signature over a group message's extras. */
export function signExtra(proof: string, sk: Uint8Array, id: string, x: Extra): string {
  return finalizeEvent(extraEvent(proof, id, x), sk).sig;
}
/** The extras of a group message, if its author signed exactly these. */
export function checkExtra(proof: string, who: string, id: string, x: unknown, sig: unknown): Extra | undefined {
  const e = readExtra(x);
  if (!e || typeof sig !== 'string') return undefined;
  try {
    const ev = { ...extraEvent(proof, id, e), pubkey: who };
    return verifyEvent({ ...ev, id: getEventHash(ev), sig }) ? e : undefined;
  } catch {
    return undefined;
  }
}

const KINDS = new Set(['r', 'e', 'd', 'p', 'v']);
const actEvent = (proof: string, a: Omit<Act, 'id' | 'who' | 'sig'>) => ({
  kind: ACT,
  created_at: Math.floor(a.at / 1000),
  tags: [['g', proof], ['ms', String(a.at % 1000)], ['e', a.to], ['k', a.k], ...(a.c ? [['c', a.c]] : [])],
  content: a.v,
});
/** An act in a group, signed by whoever does it. */
export function signAct(proof: string, sk: Uint8Array, a: Omit<Act, 'id' | 'who' | 'sig'>): Act {
  const e = finalizeEvent(actEvent(proof, a), sk);
  return { ...a, id: e.id, who: e.pubkey, sig: e.sig };
}
/** Fields every act must have; `signed`: also the signature of a group act. */
export function readAct(a: any, proof?: string, now = Date.now()): Act | undefined {
  if (
    !a ||
    typeof a !== 'object' ||
    !isId(a.id) ||
    !isPk(a.who) ||
    !Number.isInteger(a.at) ||
    a.at < 0 ||
    a.at > now + 120_000 ||
    !isId(a.to) ||
    !KINDS.has(a.k) ||
    typeof a.v !== 'string' ||
    a.v.length > 4000 ||
    (a.c !== undefined && !(typeof a.c === 'string' && /^(?:[a-z0-9]{8}|voice)$/.test(a.c)))
  )
    return undefined;
  const act: Act = { id: a.id, who: a.who, at: a.at, to: a.to, k: a.k, v: a.v, ...(a.c ? { c: a.c } : {}) };
  if (proof === undefined) return act;
  if (typeof a.sig !== 'string') return undefined;
  try {
    return verifyEvent({ ...actEvent(proof, act), id: a.id, pubkey: a.who, sig: a.sig })
      ? { ...act, sig: a.sig }
      : undefined;
  } catch {
    return undefined;
  }
}
/** Adds acts, oldest first; the same array when nothing was new. */
export function mergeActs(have: Act[], more: Act[]): Act[] {
  const ids = new Set(have.map(a => a.id)),
    fresh = more.filter(a => !ids.has(a.id) && ids.add(a.id));
  if (!fresh.length) return have;
  return [...have, ...fresh].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1)).slice(-KEEP_ACTS);
}
/** Two members compare this to know whether one of them misses acts. */
export const actsDigest = (l: Act[]) => (l.length ? tagHash(l.map(a => a.id.slice(0, 12)).join()).slice(0, 12) : '');

/** A message as the acts left it. */
export interface Outcome {
  /** emoji -> who, in the order they reacted */ reacts?: Record<string, string[]>;
  /** corrected words, and when */ edit?: { text: string; at: number };
  /** withdrawn, and by whom */ gone?: string;
  /** pinned at */ pin?: number;
  /** person -> chosen options */ votes?: Record<string, number[]>;
}
export interface Rules {
  /** who wrote the message */ author(id: string): string | undefined;
  /** may take away messages of others, and pin */ moderates(pk: string): boolean;
}
/** What all acts together say about each message. */
export function fold(acts: Act[], rules: Rules): Map<string, Outcome> {
  const out = new Map<string, Outcome>(),
    react = new Map<string, Act>(),
    vote = new Map<string, Act>(),
    of = (id: string) => {
      let o = out.get(id);
      if (!o) out.set(id, (o = {}));
      return o;
    };
  for (const a of acts) {
    const author = rules.author(a.to);
    if (!author) continue;
    if (a.k === 'r') react.set(a.who + a.to, a);
    else if (a.k === 'v') vote.set(a.who + a.to, a);
    else if (a.k === 'e' && a.who === author) of(a.to).edit = { text: a.v, at: a.at };
    else if (a.k === 'd' && (a.who === author || rules.moderates(a.who))) of(a.to).gone = a.who;
    else if (a.k === 'p' && (a.who === author || rules.moderates(a.who))) {
      const o = of(a.to);
      if (a.v) o.pin = a.at;
      else delete o.pin;
    }
  }
  for (const a of react.values()) {
    if (!a.v) continue;
    const o = of(a.to);
    ((o.reacts ??= {})[a.v] ??= []).push(a.who);
  }
  for (const a of vote.values()) {
    const n = a.v
      .split(',')
      .map(Number)
      .filter(i => Number.isInteger(i) && i >= 0 && i < 10);
    if (n.length) (of(a.to).votes ??= {})[a.who] = n;
  }
  return out;
}
/** A reaction is one picture of feeling, not words. */
export const isReaction = (s: string) =>
  s.length <= 16 && /^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|[‍️⃣#*0-9])+$/u.test(s);
