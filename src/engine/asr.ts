// Speech recognition. One model (Qwen3-ASR) hears everything: live captions, final text, and which language it is. It runs in the same llama.cpp
// runtime as the translator and is asked to CONTINUE the text that is already settled, so every pass hears the whole sentence and nothing is guessed
// from a fragment. docs/research/2-real-talk.md explains why this replaced the two-model design of 0.1.0.
import { request } from './http.ts';
import { wav16 } from './audio.ts';
import { type Lang, isLang, scriptLang, speechUnits } from '../shared/langs.ts';
import { latinLang } from '../shared/latin.ts';
import { alike } from '../shared/names.ts';
import { FRAMES, type HearHints } from './lore.ts';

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

/** Letters of a script none of our languages use (Arabic, Greek, Hebrew...): the model was guessing at noise. */
export const strange = (t: string) => {
  const all = t.match(/\p{L}/gu)?.length ?? 0,
    ours =
      t.match(
        /[\p{Script=Latin}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Cyrillic}\p{Script=Thai}ー]/gu,
      )?.length ?? 0;
  return all > 0 && ours < all * 0.7;
};

const NAMES: Record<Lang, string> = {
  zh: 'Chinese',
  en: 'English',
  ja: 'Japanese',
  ko: 'Korean',
  de: 'German',
  fr: 'French',
  es: 'Spanish',
  it: 'Italian',
  pt: 'Portuguese',
  ru: 'Russian',
  id: 'Indonesian',
  th: 'Thai',
  vi: 'Vietnamese',
};
const CODES: Record<string, Lang> = {
  ...Object.fromEntries(Object.entries(NAMES).map(([c, n]) => [n, c as Lang])),
  Cantonese: 'zh',
  Malay: 'id', // close enough to be confused, and Indonesian reads it well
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
  /** Writing system -> language; a Han-only word ("日本") from someone who speaks Japanese but not Chinese is Japanese. */
  script(text: string): Lang | undefined {
    const l = scriptLang(text);
    return l === 'zh' && this.has('ja') && !this.has('zh') ? 'ja' : l;
  }
  /** The language of a finished piece: an all-English sentence inside Chinese talk is English, one English word inside it is still Chinese. */
  of(text: string, heard?: Lang): Lang | undefined {
    const s = this.script(text);
    if (s) return heard === 'ja' && s === 'zh' ? 'ja' : s;
    return latinLang(text, heard, this.list()) ?? heard;
  }
}

/** What one recogniser call sees in front of the sound. `words`: names and background, see lore.ts. */
export function hearPrompt(marker: string, words: string, o: HearOpts): string {
  const clean = (s: string) => s.replace(/<\|?[^>]*\|?>/g, ' ');
  return `<|im_start|>system\n${clean(words)}<|im_end|>\n<|im_start|>user\n<|audio_start|>${marker}<|audio_end|><|im_end|>\n<|im_start|>assistant\n${o.lang ? `language ${NAMES[o.lang]}<asr_text>${clean(o.prefix ?? '')}` : ''}`;
}

interface Token {
  token: string;
  logprob: number;
}
/** Splits the model's answer into language, text and how sure it was. */
export function readAnswer(content: string, probs: Token[] | undefined, given?: Lang): Heard {
  const m = content.match(/^\s*language\s+([^<]*)<asr_text>([\s\S]*)$/),
    text = (m ? m[2] : given ? content : content.replace(/^\s*language\s+\w*\s*$/, ''))
      .replace(/<\|[^|]*\|>/g, '')
      .replace(/\s+/g, ' ');
  let after = !m,
    sum = 0,
    n = 0;
  const weak: string[] = [];
  for (const t of probs ?? []) {
    if (!after) {
      if (t.token.includes('asr_text') || t.token.endsWith('>')) after = true;
      continue;
    }
    if (/^\s*[\p{P}\p{S}\s]*$/u.test(t.token) || t.token.startsWith('<|')) continue;
    const p = Math.exp(t.logprob);
    sum += p;
    n++;
    if (p < 0.45) weak.push(t.token.trim());
  }
  return {
    text,
    lang: given ?? (m ? CODES[m[1].trim()] : undefined),
    conf: n ? sum / n : text.trim() ? 0.5 : 0,
    ...(weak.length ? { weak } : {}),
  };
}

/** `words` is read at call time: it changes when people join, rename themselves or edit the room's word list. */
export function recogniser(base: () => string, token: () => string, words: () => string): Hear {
  let marker: Promise<string> | undefined,
    at = '';
  const findMarker = async () => {
    const r = await request(base() + '/props', { headers: { authorization: 'Bearer ' + token() }, timeoutMs: 10000 });
    const t = await r.text();
    if (!r.ok) throw new Error('ear: ' + t.slice(0, 200));
    return JSON.parse(t).media_marker ?? '<__media__>';
  };
  return async (pcm, o = {}) => {
    if (at !== base()) {
      at = base();
      marker = undefined;
    } // a restarted server makes up a new marker
    marker ??= findMarker().catch(e => {
      marker = undefined;
      throw e;
    });
    const sec = pcm.length / 16000,
      prompt_string = hearPrompt(await marker, words(), o);
    const r = await request(base() + '/completion', {
      headers: { authorization: 'Bearer ' + token() },
      signal: o.signal,
      timeoutMs: 30000,
      body: JSON.stringify({
        prompt: { prompt_string, multimodal_data: [wav16(pcm, 16000).toString('base64')] },
        temperature: 0,
        n_predict: Math.ceil(24 + sec * 14),
        n_probs: 1,
        cache_prompt: true,
        special: true,
        ...(o.guess?.text && (o.lang || o.guess.lang)
          ? {
              draft_text: o.lang ? o.guess.text : `language ${NAMES[o.guess.lang!]}<asr_text>${o.guess.text}<|im_end|>`,
            }
          : {}),
      }),
    });
    const t = await r.text();
    if (!r.ok) throw new Error('ear: ' + t.slice(0, 200));
    const j = JSON.parse(t),
      h = readAnswer(String(j.content ?? ''), j.completion_probabilities, o.lang);
    return looped(h.text) || strange(h.text) ? { ...h, text: '', conf: 0 } : h;
  };
}

const plain = (s: string) => s.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
/** Does this text look like the hints read back? 'list': several names and little else. 'name': one name and nothing else. 'about': a stretch of the background. */
export function recited(text: string, hints: HearHints): 'list' | 'name' | 'about' | undefined {
  const t = plain(text);
  if (!t || !hints.prompt) return undefined;
  const about = plain(hints.about);
  let left = t,
    n = 0;
  if (
    FRAMES.some(f => {
      const x = plain(f);
      return x.length > 5 && (t.includes(x) || (t.length > 5 && x.includes(t)));
    })
  )
    return 'about';
  for (const w of hints.names
    .map(plain)
    .filter(w => w.length > 1)
    .sort((a, b) => b.length - a.length)) {
    const p = left.split(w);
    n += p.length - 1;
    left = p.join(' ');
  }
  left = left.replace(/\s/g, '');
  if (n > 1 && left.length <= t.length * 0.25) return 'list';
  if (n === 1 && !left) return 'name';
  const L = /[\u3040-\u9fff\uac00-\ud7a3]/.test(t) ? 9 : 22;
  for (let i = 0; i + L <= t.length; i++) if (about.includes(t.slice(i, i + L))) return 'about';
  return undefined;
}
/** With next to no speech in the sound a model may read its hints aloud. Anything that looks like that is heard again without them. */
export function unprompted(hear: Hear, bare: Hear, hints: () => HearHints): Hear {
  return async (pcm, o = {}) => {
    const h = await hear(pcm, o),
      k = recited(h.text, hints());
    if (!k) return h;
    const b = await bare(pcm, o);
    return k === 'name' && b.conf >= 0.4 && alike(h.text, b.text) >= 0.5 ? h : b;
  };
}

/** "そう" sounds like "so": on little evidence a model may name the wrong language and then even TRANSLATE what follows into it. So when it names anything
 *  but the language this person has mostly been speaking, the same sound is heard again in that language and the more confident reading wins. */
export function settled(hear: Hear, who: Tongues): Hear {
  return async (pcm, o = {}) => {
    if (o.lang) {
      const h = await hear(pcm, o);
      if (!o.prefix || h.conf >= 0.55 || !h.text.trim()) return h;
      const free = await hear(pcm, { signal: o.signal });
      return free.lang &&
        free.lang !== o.lang &&
        who.has(free.lang) &&
        free.conf > h.conf + 0.25 &&
        speechUnits(free.text) >= speechUnits(o.prefix) + 6
        ? { ...h, restart: true }
        : h;
    }
    const h = await hear(pcm, { guess: o.guess, signal: o.signal }),
      main = who.main();
    if (!main || !h.text.trim() || h.lang === main) return h;
    const own = await hear(pcm, { lang: main }),
      clear = !!h.lang && pcm.length > 16000 * 1.5 && speechUnits(h.text) >= 6,
      edge = !h.lang ? -1 : clear ? (who.has(h.lang) ? 0 : 0.08) : who.has(h.lang) ? 0.15 : 0.4;
    return own.text.trim() && own.conf + edge >= h.conf ? own : h;
  };
}
