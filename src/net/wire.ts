// Everything from the network is untrusted: strip control and bidirectional characters, clamp numbers, accept only known languages.
import { isLang, type Lang } from '../shared/langs.ts';
import type { Background, Caps, Word } from '../shared/types.ts';
import type { WirePiece } from './interpreter.ts';

export const str = (x: unknown, n: number) =>
  typeof x === 'string' ? x.replace(/[\u0000-\u001f‪-‮⁦-⁩]/g, ' ').slice(0, n) : '';
export const num = (x: unknown, lo: number, hi: number, d: number) =>
  typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d;
/** A country, as ISO 3166 writes it: where somebody's way of speaking comes from. */
export const region = (x: unknown): string | undefined =>
  typeof x === 'string' && /^[A-Z]{2}$/.test(x) ? x : undefined;
export const langs = (x: unknown): Lang[] => (Array.isArray(x) ? [...new Set(x.filter(isLang))] : []);
export const akas = (x: unknown): string[] =>
  Array.isArray(x)
    ? x
        .map(a => str(a, 24).trim())
        .filter(Boolean)
        .slice(0, 5)
    : [];
/** Words somebody often says. Few: 20 find nearly every one of them, 60 begin to cost accuracy and time (docs/research/11-context.md). */
export const OWN_WORDS = 20;
export const ownWords = (x: unknown): string[] =>
  Array.isArray(x) ? [...new Set(x.map(a => str(a, 24).trim()).filter(Boolean))].slice(-OWN_WORDS) : [];
const words = (x: unknown): Word[] =>
  Array.isArray(x)
    ? x
        .slice(0, 80)
        .map((w: any) => ({
          w: str(w?.w, 40).trim(),
          aka: (Array.isArray(w?.aka) ? w.aka : [])
            .map((a: unknown) => str(a, 60).trim())
            .filter(Boolean)
            .slice(0, 5),
        }))
        .filter(w => w.w)
    : [];
export const background = (x: any): Background | undefined =>
  x && typeof x === 'object'
    ? { about: str(x.about, 500), words: words(x.words), at: num(x.at, 0, Date.now() + 6e4, 0) }
    : undefined;
export const caps = (c: any): Caps => ({
  hear: !!c?.hear,
  translate: !!c?.translate,
  speak: !!c?.speak,
  ...(Array.isArray(c?.writes) ? { writes: langs(c.writes) } : {}),
  ...(Array.isArray(c?.says) ? { says: langs(c.says) } : {}),
  power: num(c?.power, 0, 4, 0),
  ...(c?.paid ? { paid: true } : {}),
  ...(c?.localFirst ? { localFirst: true } : {}),
  ...(c?.paid && c?.fallback ? { fallback: true } : {}),
  ...(c?.spread ? { spread: true } : {}),
  ...(c?.busy ? { busy: true } : {}),
  ...(c?.stay ? { stay: true } : {}),
  ...(c?.zone === 'cn' || c?.zone === 'x' ? { zone: c.zone } : {}),
  ...(typeof c?.since === 'number' && Number.isFinite(c.since) ? { since: c.since } : {}),
});
/** A recognised sentence, as `piece` and `heard` carry it. */
export function readPiece(m: any): WirePiece | undefined {
  if (!isLang(m.lang)) return undefined;
  return {
    uid: num(m.u, 0, 1e9, 0),
    seq: num(m.q, 0, 999, 0),
    text: str(m.text, 1200),
    lang: m.lang,
    sec: num(m.sec, 0, 60, 1),
    mood: num(m.mood, 0, 1.5, 0),
    nonverbal: !!m.nv,
    unsure: !!m.un,
    spk: typeof m.spk === 'string' && m.spk.length < 6000 ? m.spk : undefined,
    f0: typeof m.f0 === 'number' && Number.isFinite(m.f0) ? num(m.f0, -24, 40, 0) : undefined,
  };
}
export const writePiece = (p: WirePiece) => ({
  u: p.uid,
  q: p.seq,
  text: p.text,
  lang: p.lang,
  sec: p.sec,
  mood: p.mood,
  un: p.unsure ? 1 : 0,
  nv: p.nonverbal ? 1 : 0,
  ...(p.f0 !== undefined ? { f0: p.f0 } : {}),
});
