// What can be said about recognised speech without a model: fillers, laughter, and which language somebody is speaking. Shared with the browser version.
import { type Lang, isLang, NEAR, scriptLang } from '../shared/langs.ts';
import { latinLang } from '../shared/latin.ts';

/** `conf`: mean probability the model gave its own words, 0..1. `weak`: words it was unsure about. */
export interface Heard {
  text: string;
  lang?: Lang;
  conf: number;
  weak?: string[];
  /** the settled text was in another language than what follows: hear this piece again from its own beginning */ restart?: boolean;
}
export interface HearOpts {
  /** text already settled for the start of this audio; only what follows is returned */ prefix?: string;
  /** language already settled */ lang?: Lang;
  /** what an earlier pass heard here: the model checks it in one step instead of writing it again. Never changes the answer. */
  guess?: { text: string; lang?: Lang };
  /** the speaker's languages, the one mostly spoken first: hints are written in it (docs/research/20-three-in-a-channel.md) */ langs?: Lang[];
  signal?: AbortSignal;
}
export type Hear = (pcm16k: Float32Array, o?: HearOpts) => Promise<Heard>;

const FILLER =
  /^(?:[\s.,。，、!?！？…~～-]|uh+|um+|hmm+|mm+|ah+|eh+|嗯+|呃+|啊+|唔+|哼+|(?:ふ+ん+)+|흥+|えー?と?|あのー?|うーん|んー?|э+м*|м+|อืม+|เอ่อ+|อ่า+|ờ+m*|ừ+m*|ehm+|음+|어+|아+)*$/i;
export const isFiller = (t: string) => FILLER.test(t);
const LAUGH =
  /^(?:[\s.,。，、!?！？…~～]|ha|he|哈|呵|嘿|嘻|は|ハ|ふ|へ|ㅋ|ㅎ|하|헤|히|х[аие]|wk|ฮ่า|ฮา|5(?=5)|(?<=5)5|lol)+$/i;
export const isLaugh = (t: string) =>
  t.trim() !== '' && LAUGH.test(t) && /(?:ha|he|哈|呵|嘿|嘻|は|ハ|ふ|へ|ㅋ|ㅎ|하|헤|히|х[аие]|wk|ฮ่า|ฮา|5){2}/i.test(t);
/** Recognisers get stuck on noise and repeat one token; that must never reach the translator. */
export function looped(t: string): boolean {
  const s = t.replace(/\s+/g, ' ').trim();
  return s.length >= 24 && /(.{1,12}?)\1{7,}/.test(s);
}

/** Letters of a script nobody here speaks (Greek, Hebrew; Arabic and Devanagari unless the speaker uses them): the model was guessing at noise.
 *  `langs`: what the speaker speaks, as far as it is known. */
export const strange = (t: string, langs: Lang[] = []) => {
  const all = t.match(/\p{L}/gu)?.length ?? 0,
    ours =
      (t.match(
        /[\p{Script=Latin}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Cyrillic}\p{Script=Thai}ー]/gu,
      )?.length ?? 0) +
      (langs.includes('ar') ? (t.match(/\p{Script=Arabic}/gu)?.length ?? 0) : 0) +
      (langs.includes('hi') ? (t.match(/\p{Script=Devanagari}/gu)?.length ?? 0) : 0);
  return all > 0 && ours < all * 0.7;
};

/** What we know about the languages one person uses: declared in their profile, plus anything confirmed while they talk. */
export class Tongues {
  private known: Set<Lang>;
  constructor(declared: Lang[]) {
    this.known = new Set(declared.filter(isLang));
  }
  has(l: Lang) {
    return this.known.has(l);
  }
  /** Malay heard from somebody who speaks Indonesian (and not Malay) is Indonesian, and the other way round. */
  near(l: Lang | undefined): Lang | undefined {
    const n = l && NEAR[l];
    return n && !this.known.has(l!) && this.known.has(n) ? n : l;
  }
  list() {
    return [...this.known];
  }
  private spoken = new Map<Lang, number>();
  /** Called with everything this person said clearly: `units` of speech in language `l`. Recent talk counts more. */
  confirm(l: Lang, units = 10) {
    if (units >= 10) this.known.add(l);
    for (const [k, v] of this.spoken) this.spoken.set(k, v * 0.96);
    this.spoken.set(l, (this.spoken.get(l) ?? 0) + units);
  }
  /** The language they have mostly been speaking, else the first one they declared. */
  main(): Lang | undefined {
    let best = this.list()[0],
      n = best ? (this.spoken.get(best) ?? 0) + 15 : 0;
    for (const [l, v] of this.spoken)
      if (v > n) {
        best = l;
        n = v;
      }
    return best;
  }
  /** Writing system -> language; a Han-only word ("日本") from someone who speaks Japanese but not Chinese is Japanese, and Cantonese for
   *  somebody who speaks Cantonese and not Mandarin. */
  script(text: string): Lang | undefined {
    const l = scriptLang(text);
    return l === 'zh' && this.has('ja') && !this.has('zh') ? 'ja' : l === 'zh' ? this.near(l) : l;
  }
  /** The language of a finished piece: an all-English sentence inside Chinese talk is English, one English word inside it is still Chinese. */
  of(text: string, heard?: Lang): Lang | undefined {
    const s = this.script(text);
    if (s) return heard === 'ja' && s === 'zh' ? 'ja' : s;
    const l = this.near(latinLang(text, heard, this.list()) ?? heard);
    // A letter or two words are no evidence of a language this person never named or spoke: "O K" is not Portuguese because "o" is a
    // Portuguese word, nor "yes" from a Chinese speaker a switch to English (docs/research/36-shown-language.md).
    return l && !this.has(l) && (text.match(/\p{L}{2,}/gu)?.length ?? 0) < 3 ? (this.main() ?? l) : l;
  }
}
