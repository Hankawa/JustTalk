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
  voice?: VoiceProfile | null;
  connected: boolean;
}
const full = (m: Member) => m.caps.hear && m.caps.translate && m.caps.speak;
const texty = (m: Member) => m.caps.hear && m.caps.translate;
/** The member who turns `s`'s speech into `l`'s language. Listener first (cost stays with who benefits, text is tiny), then the speaker, then the strongest helper. */
export function assignee(s: Member, l: Member, all: Member[]): { id: string; audio: boolean } | undefined {
  if (s.voiceShare === 'self' && full(s)) return { id: s.id, audio: true }; // "my voice never leaves this computer"
  if (full(l) || (l.caps.translate && l.caps.speak && s.caps.hear)) return { id: l.id, audio: true };
  if (full(s)) return { id: s.id, audio: true };
  const help = all
    .filter(m => m.id !== s.id && m.id !== l.id && m.connected && full(m) && m.caps.power >= 2)
    .sort((a, b) => b.caps.power - a.caps.power || (a.id < b.id ? -1 : 1))[0];
  if (help) return { id: help.id, audio: true };
  if (texty(l) || (l.caps.translate && s.caps.hear)) return { id: l.id, audio: false };
  if (texty(s)) return { id: s.id, audio: false };
  return undefined;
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
