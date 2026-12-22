// Who interprets for whom. Every participant evaluates the same rules on the same facts, so nobody needs to coordinate.
import type { Caps, VoiceProfile } from '../shared/types.ts';
import type { Lang } from '../shared/langs.ts';
export type VoiceShare = 'all' | 'self' | 'none';
export interface Member {
  id: string;
  name: string;
  hears: Lang[];
  caps: Caps;
  voiceShare: VoiceShare;
  /** the generic voice they chose (shared/voices.ts), instead of one like their own (0.4.12) */ gv?: string;
  voice?: VoiceProfile | null;
  /** permission to speak in their voice with the paid service */ cloud?: string;
  connected: boolean;
  /** the country their way of speaking comes from (ISO 3166), when they said so */ from?: string;
}
/** What everybody could do before versions declared their languages. */
const FIRST: Lang[] = ['zh', 'en', 'ja', 'ko', 'de', 'fr', 'es', 'it', 'pt'];
const writes = (m: Member, l: Lang | undefined) => m.caps.translate && (!l || (m.caps.writes ?? FIRST).includes(l));
const speaks = (m: Member, l: Lang | undefined) => m.caps.speak && (!l || (m.caps.says ?? FIRST).includes(l));
const full = (m: Member, l: Lang | undefined) => m.caps.hear && writes(m, l) && speaks(m, l);
const texty = (m: Member, l: Lang | undefined) => m.caps.hear && writes(m, l);
/** A paid service belongs to a company. It only ever hears the person who agreed to that, never somebody else in the call. */
const mayHear = (m: Member, s: Member) => m.id === s.id || s.caps.hear || !m.caps.paid;
/** Remove cloud capacity without losing language, version and load information. */
function computers(all: Member[]) {
  return all.map(m =>
    m.caps.paid ? { ...m, caps: { ...m.caps, hear: false, translate: false, speak: false, power: 0 } } : m,
  );
}
/** Browser: never upload a microphone just because a different direction needs translation. */
export function cloudDemand(all: Member[], id: string, captions = false) {
  const free = computers(all.filter(m => m.connected || m.id === id));
  const self = free.find(m => m.id === id);
  if (!self?.hears.length) return { full: false, mic: false };
  let full = false,
    mic = false;
  for (const p of free) {
    if (p === self || !p.hears.length) continue;
    if (needs(self.hears[0], p) && !assign(self, p, free)) mic = true;
    if (needs(p.hears[0], self) && !assign(p, self, free)) full = true;
  }
  // Shared languages still need transcription when no computer can hear anyone.
  if (captions && free.some(p => p !== self && p.hears.length) && !free.some(p => p.caps.hear)) mic = true;
  return { full: full || mic, mic };
}
/** The member who turns `s`'s speech into `l`'s language. Listener first (cost stays with who benefits, text is tiny), then the speaker, then the strongest helper. */
export function assignee(s: Member, l: Member, all: Member[]): { id: string; audio: boolean } | undefined {
  // A cloud-enabled browser can have one uncovered route and several covered
  // ones. All peers must agree on assignment, including during rolling updates.
  if ((s.caps.fallback || l.caps.fallback) && all.every(m => m.caps.localFirst)) {
    const free = computers(all),
      a = free.find(m => m.id === s.id),
      b = free.find(m => m.id === l.id);
    const local = a && b && assign(a, b, free);
    if (local) return local;
  }
  return assign(s, l, all);
}
function assign(s: Member, l: Member, all: Member[]) {
  const to = l.hears[0];
  if (s.voiceShare === 'self' && full(s, to)) return { id: s.id, audio: true }; // "my voice never leaves this computer"
  if ((full(l, to) && mayHear(l, s)) || (writes(l, to) && speaks(l, to) && s.caps.hear))
    return { id: l.id, audio: true };
  // Which helper, when one is needed:
  // * 0.4.8 (`stay`): a helper keeps the work it has. Somebody who asked to hold back comes last; then a helper that keeps the speech
  //   on one side of the border of mainland China (fewest crossings, then the listener's side); then whoever came into the call first,
  //   so that a stronger computer arriving later takes nothing away; then the strongest (docs/research/14-shared-compute.md).
  // * 0.4.0 to 0.4.7 (`spread`): each speaker to one of the strongest, picked by a hash of both names, which moved speakers whenever a
  //   helper came or went. Earlier: always the strongest.
  // While one older version is here everybody follows the oldest rule present, or they would disagree about who works.
  const stay = all.every(m => m.caps.stay),
    spread = all.every(m => m.caps.spread),
    cross = (a: Member, b: Member) => (a.caps.zone && b.caps.zone && a.caps.zone !== b.caps.zone ? 1 : 0),
    rank = (m: Member) =>
      stay
        ? [m.caps.busy ? 1 : 0, cross(s, m) + cross(m, l), cross(m, l), m.caps.since ?? 9e15, -m.caps.power]
        : [spread && m.caps.busy ? 1 : 0, -m.caps.power, spread ? mix(s.id, m.id) : 0],
    best = (can: (m: Member) => boolean) =>
      all
        .filter(m => m.id !== s.id && m.id !== l.id && m.connected && m.caps.power >= 2 && can(m))
        .sort((a, b) => {
          const x = rank(a),
            y = rank(b);
          for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i]! - y[i]!;
          return a.id < b.id ? -1 : 1;
        })[0];
  const help = best(m => full(m, to) && mayHear(m, s));
  // the speaker's own computer comes before helpers, unless it holds back and a helper doesn't
  if (full(s, to) && !(spread && s.caps.busy && help && !help.caps.busy)) return { id: s.id, audio: true };
  if (help) return { id: help.id, audio: true };
  // nobody can give it a voice: captions, again from whoever is closest, and any helper rather than nothing
  if ((texty(l, to) && mayHear(l, s)) || (writes(l, to) && s.caps.hear)) return { id: l.id, audio: false };
  if (texty(s, to)) return { id: s.id, audio: false };
  const write = best(m => texty(m, to) && mayHear(m, s));
  if (write) return { id: write.id, audio: false };
  return undefined;
}
/** FNV-1a of two names: the same number on every computer */
function mix(a: string, b: string) {
  let h = 0x811c9dc5;
  for (const c of a + '|' + b) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193);
  return h >>> 0;
}
export const needs = (lang: Lang, l: Member) => !l.hears.includes(lang);
/** Everything member `me` must produce for speaker `s`: target language -> listeners. */
export function duties(me: string, s: Member, all: Member[]): { lang: Lang; to: string[]; audio: boolean }[] {
  const by = new Map<string, { lang: Lang; to: string[]; audio: boolean }>();
  for (const l of all) {
    if (l.id === s.id || !l.hears.length || (l.id !== me && !l.connected)) continue;
    const a = assignee(s, l, all);
    if (a?.id !== me) continue;
    const k = l.hears[0] + a.audio;
    const d = by.get(k) ?? { lang: l.hears[0], to: [], audio: a.audio };
    d.to.push(l.id);
    by.set(k, d);
  }
  return [...by.values()];
}
/** Can this member give `l` a voice? */
export const canSpeak = (m: Member, l: Lang) => speaks(m, l);
