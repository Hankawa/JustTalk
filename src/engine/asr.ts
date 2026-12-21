// Speech recognition. One model (Qwen3-ASR) hears everything: live captions, final text, and which language it is. It runs in the same llama.cpp
// runtime as the translator and is asked to CONTINUE the text that is already settled, so every pass hears the whole sentence and nothing is guessed
// from a fragment. docs/research/2-real-talk.md explains why this replaced the two-model design of 0.1.0.
import { request } from './http.ts';
import { wav16 } from './audio.ts';
import { type Lang, speechUnits } from '../shared/langs.ts';
import { alike } from '../shared/names.ts';
import { FRAMES, type HearHints } from './lore.ts';

export * from './speech.ts';
import { looped, strange, Tongues, type Hear, type Heard, type HearOpts } from './speech.ts';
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
  nl: 'Dutch',
  tr: 'Turkish',
  hi: 'Hindi',
  ms: 'Malay',
  ar: 'Arabic',
  pl: 'Polish',
  sv: 'Swedish',
  yue: 'Cantonese',
};
const CODES: Record<string, Lang> = {
  ...Object.fromEntries(Object.entries(NAMES).map(([c, n]) => [n, c as Lang])),
  // Malay and Indonesian are taken for each other about half the time: Tongues.near() settles it by what the person speaks (docs/research/27)
};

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
export function recogniser(base: () => string, token: () => string, words: (o: HearOpts) => string): Hear {
  let marker: Promise<string> | undefined,
    at = '';
  const findMarker = async (b: string, k: string) => {
    const r = await request(b + '/props', { headers: { authorization: 'Bearer ' + k }, timeoutMs: 10000 });
    const t = await r.text();
    if (!r.ok) throw new Error('ear: ' + t.slice(0, 200));
    return JSON.parse(t).media_marker ?? '<__media__>';
  };
  return async (pcm, o = {}) => {
    // one server for the whole request, also when the engine moves recognition to another device meanwhile
    const b = base(),
      k = token();
    if (at !== b) {
      at = b;
      marker = undefined;
    } // a restarted server makes up a new marker
    const m = (marker ??= findMarker(b, k).catch(e => {
      marker = undefined;
      throw e;
    }));
    const sec = pcm.length / 16000,
      prompt_string = hearPrompt(await m, words(o), o);
    const r = await request(b + '/completion', {
      headers: { authorization: 'Bearer ' + k },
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
    return looped(h.text) || strange(h.text, [...(o.lang ? [o.lang] : []), ...(o.langs ?? [])])
      ? { ...h, text: '', conf: 0 }
      : h;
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
  // three names or more rarely come in one breath; a read-back list may carry the model's own additions ("VRChat, virtual reality chat")
  if ((n > 1 && left.length <= t.length * 0.25) || (n > 2 && left.length <= t.length * 0.5)) return 'list';
  if (n === 1 && !left) return 'name';
  const L = /[\u3040-\u9fff\uac00-\ud7a3]/.test(t) ? 9 : 22;
  for (let i = 0; i + L <= t.length; i++) if (about.includes(t.slice(i, i + L))) return 'about';
  return undefined;
}
/** With next to no speech in the sound a model may read its hints aloud. Anything that looks like that is heard again without them. */
export function unprompted(hear: Hear, bare: Hear, hints: (o: HearOpts) => HearHints): Hear {
  return async (pcm, o = {}) => {
    const h = await hear(pcm, o),
      k = recited(h.text, hints(o));
    if (!k) return h;
    const b = await bare(pcm, o);
    return k === 'name' && b.conf >= 0.4 && alike(h.text, b.text) >= 0.5 ? h : b;
  };
}

/** "そう" sounds like "so": on little evidence a model may name the wrong language and then even TRANSLATE what follows into it. So when it names anything
 *  but the language this person has mostly been speaking, the same sound is heard again in that language and the more confident reading wins. */
export function settled(hear: Hear, who: Tongues): Hear {
  const inner = hear;
  hear = (pcm, o = {}) => {
    const main = who.main(),
      langs = [...new Set([...(main ? [main] : []), ...who.list()])];
    return inner(pcm, langs.length ? { ...o, langs } : o);
  };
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
    const first = await hear(pcm, { guess: o.guess, signal: o.signal }),
      h = { ...first, lang: who.near(first.lang) },
      main = who.main();
    if (!main || !h.text.trim() || h.lang === main) return h;
    const own = await hear(pcm, { lang: main }),
      clear = !!h.lang && pcm.length > 16000 * 1.5 && speechUnits(h.text) >= 6,
      edge = !h.lang ? -1 : clear ? (who.has(h.lang) ? 0 : 0.08) : who.has(h.lang) ? 0.15 : 0.4;
    return own.text.trim() && own.conf + edge >= h.conf ? own : h;
  };
}
