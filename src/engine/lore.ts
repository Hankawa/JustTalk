// What the people in a conversation told the app about themselves: who is here, words they use, and what they talk about.
//  * the recogniser gets names and words as hints          -> 敖丙, not 敖饼
//  * the translator keeps names as names                    -> "Tuanzi was late", not "Dumpling was late"
//  * the voice says a name the way its language allows      -> Haruto, 哈鲁托, 하루토
// Everything here is a hint. What was actually said always wins, and an empty Lore changes nothing.
import { LANG, speechUnits, type Lang } from '../shared/langs.ts';
import { readable, sameSound, scriptOf, soundIn, spoken, voiceIn } from '../shared/names.ts';
import type { LoreInput } from '../shared/types.ts';
import { regionName, speaksThere } from '../shared/regions.ts';
import { advice, Lexicon, type Shard, type Title } from '../shared/lexicon.ts';

interface Name {
  name: string;
  owner: Lang;
  aka: string[];
  /** not in the call: translated, never suggested to the recogniser */ away?: boolean;
  forms: Partial<Record<Lang, string>>;
  voices: Partial<Record<Lang, string>>;
  /** every spelling a recogniser may produce */ heard: Partial<Record<Lang, string[]>>;
}
/** What the recogniser is told (`prompt`), and its parts, to notice when it merely reads them back. */
export interface HearHints {
  prompt: string;
  names: string[];
  about: string;
}
export interface Hints {
  /** exact pairs the translator must follow */ terms: [string, string][];
  /** explanations in prose */ notes: string[];
}
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PARTICLE = '(?:야|아|이|가|은|는|을|를|도|랑|이랑|와|과|의|한테|에게|님|이가|이는|이도|이야|네)?';
/** "Al" is not in "also", and 아저 (a nickname) is not in 아저씨 (a man). Chinese and hiragana have no borders to look for. */
function finder(n: string, flags = 'gu'): RegExp {
  if (/^[\p{Script=Latin}\p{N}'’ ]+$/u.test(n))
    return new RegExp(`(?<![\\p{L}\\p{N}])${esc(n)}(?![\\p{Script=Latin}\\p{N}])`, flags);
  if (/^\p{Script=Cyrillic}+$/u.test(n)) return new RegExp(`(?<!\\p{L})${esc(n)}(?!\\p{Script=Cyrillic})`, flags);
  if (/^[가-힣]+$/.test(n))
    return new RegExp(
      `(?<![가-힣])${esc(n)}(?=${[...n].length > 2 ? PARTICLE.replace('|님', '|님|씨') : PARTICLE}(?:[^가-힣]|$))`,
      flags,
    );
  if (/^[ァ-ヶー]+$/.test(n)) return new RegExp(`(?<![ァ-ヶー])${esc(n)}(?![ァ-ヶー])`, flags);
  return new RegExp(esc(n), flags);
}
const has = (text: string, n: string) => finder(n, 'u').test(text);
/** はると and ハルト are the same name. */
const otherKana = (s: string) =>
  scriptOf(s) !== 'kana'
    ? []
    : [
        s.replace(/[\u3041-\u3096]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60)),
        s.replace(/[\u30a1-\u30f6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60)),
      ];
const langOf = (s: string): Lang | undefined =>
  (
    ({
      han: 'zh',
      kana: 'ja',
      hangul: 'ko',
      latin: 'en',
      cyrillic: 'ru',
      thai: 'th',
      arabic: 'ar',
      devanagari: 'hi',
      other: undefined,
    }) as const
  )[scriptOf(s)];
const clean = (s: string, n: number) =>
  s
    .replace(/<\|?[^>]*\|?>|【|】/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, n);

/** [this is a chat between friends, they may mention *, write nothing when nobody speaks] */
const FRAME: Partial<Record<Lang, [string, string, string]>> = {
  zh: ['这是一段朋友之间的语音聊天。', '里面可能会提到*。', '没有人说话时不输出任何内容。'],
  ja: [
    'これは友だち同士の音声チャットです。',
    '*が話に出るかもしれません。',
    '誰も話していないときは何も出力しません。',
  ],
  ko: [
    '친구들끼리 하는 음성 채팅입니다. ',
    '*이(가) 언급될 수 있습니다. ',
    '아무도 말하지 않으면 아무것도 출력하지 않습니다.',
  ],
  en: ['This is a voice chat between friends. ', 'They may mention *. ', 'When nobody speaks, nothing is written.'],
  de: [
    'Das ist ein Sprachchat unter Freunden. ',
    'Vielleicht werden erwähnt: *. ',
    'Wenn niemand spricht, wird nichts geschrieben.',
  ],
  fr: [
    "C'est une conversation vocale entre amis. ",
    'Ils peuvent mentionner *. ',
    "Quand personne ne parle, rien n'est écrit.",
  ],
  es: ['Es un chat de voz entre amigos. ', 'Pueden mencionar a *. ', 'Cuando nadie habla, no se escribe nada.'],
  it: ['È una chat vocale tra amici. ', 'Possono nominare *. ', 'Quando nessuno parla, non si scrive nulla.'],
  pt: ['É uma conversa de voz entre amigos. ', 'Podem mencionar *. ', 'Quando ninguém fala, nada é escrito.'],
  ru: ['Это голосовой чат друзей. ', 'Могут упоминаться *. ', 'Когда никто не говорит, ничего не пишется.'],
  id: [
    'Ini obrolan suara antar teman. ',
    'Mereka mungkin menyebut *. ',
    'Saat tidak ada yang berbicara, tidak ada yang ditulis.',
  ],
  th: ['นี่คือแชทเสียงระหว่างเพื่อน ', 'อาจมีการพูดถึง * ', 'เมื่อไม่มีใครพูดจะไม่เขียนอะไร'],
  vi: ['Đây là cuộc trò chuyện thoại giữa bạn bè. ', 'Có thể nhắc đến *. ', 'Khi không ai nói thì không ghi gì cả.'],
};
/** The same sentences, to recognise them when the model reads them back. */
export const FRAMES = Object.values(FRAME).flatMap(f => f.flatMap(x => x.split('*')));

export class Lore {
  version = 0;
  private people: Name[] = [];
  private words: { w: string; aka: string[] }[] = [];
  private about = '';
  private langs: Lang[] = [];
  /** public knowledge chosen for this conversation (src/shared/lexicon.ts) */
  private known?: { shards: Shard[]; focus: string[]; lex?: Lexicon; named: Title[] };
  /** titles said lately: the recogniser hears them better from now on */
  private lately = new Map<Title, number>();
  private cache = new Map<string, Promise<string | undefined>>();
  private ask: (name: string, owner: Lang, to: Lang) => Promise<string | undefined>;
  constructor(ask: (name: string, owner: Lang, to: Lang) => Promise<string | undefined>) {
    this.ask = ask;
  }
  /** Returns once the spellings that need the translation model are known; everything else works immediately. */
  async set(x: LoreInput): Promise<void> {
    const v = ++this.version,
      langs = [...new Set([...x.langs, ...x.people.map(p => p.lang)])];
    if (langs.join() !== this.langs.join()) {
      this.langs = langs;
      this.index();
    }
    this.about = clean(x.about, 500);
    this.words = x.words
      .slice(0, 80)
      .map(w => ({
        w: clean(w.w, 40),
        aka: w.aka
          .map(a => clean(a, 60))
          .filter(Boolean)
          .slice(0, 5),
      }))
      .filter(w => w.w);
    const seen = new Set<string>();
    this.people = [];
    for (const p of x.people.slice(0, 60)) {
      const name = spoken(p.name);
      if ([...name].length < 2 && scriptOf(name) !== 'hangul') continue;
      if (seen.has(name)) continue;
      seen.add(name);
      this.people.push({
        name,
        owner: p.lang,
        ...(p.away ? { away: true } : {}),
        aka: p.aka
          .map(a => clean(a, 24))
          .filter(a => a.length > 1)
          .slice(0, 5),
        forms: {},
        voices: {},
        heard: {},
      });
    }
    const jobs: Promise<void>[] = [];
    for (const p of this.people)
      for (const to of langs) {
        const own = p.aka.find(
            a => langOf(a) === to || (LANG[to] && !LANG[to].cjk && to !== 'ko' && langOf(a) === 'en'),
          ),
          byRule = own ?? soundIn(p.name, p.owner, to); // a spelling people gave themselves beats any rule
        const sound = [soundIn(p.name, p.owner, to), voiceIn(p.name, p.owner, to)].filter(
          (f): f is string => !!f && f !== p.name,
        );
        p.heard[to] = sound;
        if (byRule) {
          p.forms[to] = byRule;
          p.voices[to] = own ?? voiceIn(p.name, p.owner, to) ?? byRule;
          continue;
        }
        const k = `${p.name}|${p.owner}|${to}`;
        let r = this.cache.get(k);
        if (!r) {
          r = this.ask(p.name, p.owner, to).catch(() => undefined);
          this.cache.set(k, r);
          r.then(f => {
            if (!f) this.cache.delete(k);
          });
        }
        jobs.push(
          r.then(f => {
            if (f) {
              p.forms[to] = f;
              p.voices[to] = f;
              p.heard[to]!.push(f);
              if (v === this.version) this.version = v + 0.5;
            }
          }),
        );
      }
    await Promise.all(jobs);
  }
  /** Public knowledge for this conversation: titles and slang. `focus`: what the place says about itself; titles named there are always heard. */
  setKnown(shards: Shard[], focus: string[]) {
    this.known = { shards, focus, named: [] };
    this.index();
    this.version++;
  }
  private index() {
    const k = this.known;
    if (!k) return;
    k.lex = k.shards.length && this.langs.length ? new Lexicon(k.shards, this.langs, k.focus) : undefined;
    k.named = k.lex ? k.focus.flatMap(f => k.lex!.find(f, 8)).flatMap(h => (h.title ? [h.title] : [])) : [];
  }
  /** Known titles whose names the recogniser should expect, in the speaker's languages: named where people describe their place, or said lately. */
  private expected(langs: Lang[]): string[] {
    const k = this.known,
      now = Date.now();
    if (!k?.lex) return [];
    for (const [t, at] of this.lately) if (now - at > 15 * 60e3) this.lately.delete(t);
    const out = new Set<string>();
    for (const t of [...k.named, ...[...this.lately.keys()].reverse()])
      for (const l of langs) for (const n of (t.n[l] ?? []).slice(0, 1)) if (out.size < 8) out.add(n);
    // the few names a topic cannot do without, while its file is loaded: "Claude" came out as "Cloud" until it was suggested (docs/research/20)
    const year = new Date().getFullYear(),
      score = (t: Title) => t.p + (t.y && t.y >= year - 3 ? 15 : t.y && t.y < year - 8 ? -30 : 0), // what people use now
      hot = k.shards.flatMap(s => s.titles?.filter(t => t.hot) ?? []).sort((a, b) => score(b) - score(a));
    for (const t of hot.slice(0, 10))
      // brand names are said as they are written in English almost everywhere (ChatGPT, not 聊天生成预训练转换器)
      for (const n of (t.n.en ?? t.n[langs[0]] ?? []).slice(0, 1)) if (out.size < 14 && n.length <= 24) out.add(n);
    return [...out];
  }
  /** Hints for the recogniser: names first (models weigh the beginning most), in the spellings the listeners' own languages would produce. */
  hearing(langs: Lang[]): HearHints {
    /* langs[0]: the language mostly spoken */
    const out = new Set<string>();
    for (const p of this.people) {
      if (p.away) continue;
      out.add(p.name);
      for (const l of langs) for (const f of p.heard[l] ?? []) out.add(f);
      for (const a of p.aka) out.add(a);
    }
    for (const w of this.words) {
      out.add(w.w);
      for (const a of w.aka) if (a.length <= 12) out.add(a);
    }
    for (const n of this.expected(langs)) out.add(n);
    const names: string[] = [];
    let size = 0;
    for (const n of out) if ((size += n.length + 1) < 400) names.push(n);
    const about = this.about.slice(0, 300);
    if (!names.length && !about) return { prompt: '', names, about };
    // A bare list of names gets read aloud when nobody speaks (61 of 111 clips); inside a sentence it hardly ever does (9), and is heeded just as well.
    // It is written in the speaker's own language: Chinese instructions made short Japanese words come out in Chinese (そう -> 是).
    const [a, b, c] = FRAME[langs[0]] ?? FRAME.en!;
    return {
      prompt: `${a}${names.length ? b.replace('*', names.join(langs[0] === 'zh' || langs[0] === 'ja' ? '、' : ', ')) : ''}${c}${about ? ' ' + about : ''}`,
      names,
      about,
    };
  }
  /** However a name was spelt by the recogniser, the text carries the person's own nickname from here on. */
  unify(text: string, lang: Lang): string {
    for (const p of this.people) {
      for (const f of new Set([
        ...(p.heard[lang] ?? []),
        ...Object.values(p.heard).flat(),
        ...p.aka,
        ...otherKana(p.name),
      ]))
        if (f !== p.name && [...f].length > 1) text = text.replace(finder(f), () => p.name);
      if (scriptOf(p.name) === 'latin')
        text = text.replace(/\p{Lu}[\p{L}'’]{2,}/gu, w => (w !== p.name && sameSound(w, p.name) ? p.name : w));
    }
    return text;
  }
  /** A long sentence explains itself; background only distracts from it (docs/research/2-real-talk.md) unless they share a word. */
  private touches(text: string, about: string) {
    const t = text.toLowerCase();
    return (
      (about.toLowerCase().match(/[a-z][a-z0-9.+#-]{2,}|[ァ-ヶー]{3,}/g) ?? []).some(w => t.includes(w)) ||
      this.words.some(w => has(text, w.w))
    );
  }
  /** Japanese would turn 团子 into the word 団子 (a dumpling); in kana it stays a name. */
  private written(p: Name, to: Lang) {
    return (to === 'ja' && scriptOf(p.name) === 'han' && p.owner !== 'ja' ? p.voices.ja : p.forms[to]) ?? p.name;
  }
  /** Only what the sentence touches is mentioned: less to read, less to go wrong. `about`: for a message from another place than the one in front of me. */
  hints(text: string, to: Lang, about?: string, said?: Lang): Hints {
    const terms: [string, string][] = [],
      notes: string[] = [];
    const back = about === undefined ? this.about : clean(about, 500);
    if (back && (speechUnits(text) < 32 || this.touches(text, back))) notes.push(back);
    const from = scriptOf(this.people.reduce((t, p) => t.replaceAll(p.name, ' '), text));
    for (const p of this.people) {
      if (!has(text, p.name)) continue;
      const f = this.written(p, to); // a nickname can also be an everyday word (可乐, 夏天): then the model is told, not ordered
      if (scriptOf(p.name) === from)
        notes.push(
          `聊天里有一位朋友的昵称叫“${p.name}”${f === p.name ? '' : `（${LANG[to].zh}写作 ${f}）`}，提到这位朋友时用这个称呼。`,
        );
      else terms.push([p.name, f]);
    }
    for (const w of this.words) {
      if (!w.aka.length || !has(text, w.w)) continue;
      // "星布谷地 = Starsand Valley": a name given in the listener's own script is how it is called there
      const own = w.aka.find(a => langOf(a) === to && langOf(w.w) !== to);
      if (own) terms.push([w.w, own]);
      else notes.push(`“${w.w}”指${w.aka.join('、')}。`);
    }
    const k = this.knownHints(text, to, said);
    for (const t of k.terms) if (!terms.some(x => x[0] === t[0])) terms.push(t);
    notes.push(...k.notes);
    return { terms, notes };
  }
  /** A name in a translation is shown the way the person writes it, as everywhere else in the app... */
  show(out: string, to: Lang): string {
    for (const p of this.people) {
      for (const f of new Set([this.written(p, to), p.forms[to]]))
        if (f && f !== p.name) out = out.replace(finder(f), () => p.name);
    }
    return out;
  }
  /** ...and said the way the listener's language can say it. */
  say(text: string, to: Lang): string {
    for (const p of this.people) {
      const f = p.voices[to];
      if (f && f !== p.name) text = text.replace(finder(p.name), () => f);
    }
    return text;
  }
  get empty() {
    return !this.people.length && !this.words.length && !this.about && !this.known?.lex?.size;
  }
  /** Public knowledge a sentence touches: names of titles to use, and what a word means where the speaker lives. `from`: the language it was said in. */
  knownHints(text: string, to: Lang, from?: Lang): Hints {
    const lex = this.known?.lex,
      out: Hints = { terms: [], notes: [] };
    if (!lex) return out;
    for (const h of lex.find(text, 4, t => Date.now() - (this.lately.get(t) ?? 0) < 15 * 60e3, from)) {
      if (h.slang && h.slang.lang !== from) continue; // "between" is slang in Chinese chat, not in English
      const a = advice(h, to, r => regionName(r, 'zh-Hans'));
      if (a.term) out.terms.push(a.term);
      if (a.note) out.notes.push(a.note);
      if (h.title) this.lately.set(h.title, Date.now());
    }
    return out;
  }
}
/** Where somebody's way of speaking comes from, for the translator. With it, 5 of 11 Mexican expressions of a real call were right before and 8 after
 *  ("vamos a tomar" is drinking, "ese pedo" is a thing, "con madre" is great); expressions the model never learnt stay wrong (docs/research/15-real-talk.md). */
export function whereFrom(region: string, lang: Lang): string | undefined {
  if (!speaksThere(lang, region)) return undefined;
  const r = regionName(region, 'zh-Hans');
  if (r === region) return undefined;
  return `说话的人来自${r}，说的是${r}${LANG[lang].zh}口语，可能带有当地俚语。`;
}
/** Asks the translator how a name is usually written, inside a sentence where it can only be a name. */
export async function askName(
  translate: (text: string, to: Lang) => Promise<string>,
  name: string,
  owner: Lang,
  to: Lang,
): Promise<string | undefined> {
  const from: Partial<Record<Lang, (n: string) => string>> = {
      zh: n => `大家好，我的名字叫${n}。`,
      ja: n => `こんにちは、私の名前は${n}です。`,
      ko: n => `안녕하세요, 제 이름은 ${n}입니다.`,
      ru: n => `Здравствуйте, меня зовут ${n}.`,
      th: n => `สวัสดี ฉันชื่อ ${n}`,
    },
    out = await translate((from[owner] ?? ((n: string) => `Hello, my name is ${n}.`))(name), to);
  const got =
    (
      {
        zh: /(?:名字叫|名字是|我叫|我是)\s*([^。！，.!,]+)/,
        ja: /名前は\s*(.+?)\s*(?:です|と|だ)/,
        ko: /(?:이름은|저는)\s*(.+?)\s*(?:입니다|이에요|예요|이라고|라고)/,
        ru: /зовут\s+([^.!,]+)/i,
        th: /ชื่อ\s*(?:ว่า|คือ|ของฉันคือ|ของผมคือ)?\s*(.+?)\s*(?:ครับ|ค่ะ|[.!,]|$)/,
        id: /nama\s+(?:saya|aku)(?:\s+adalah)?\s+([^.!,]+)/i,
        vi: /tên(?:\s+của)?\s+(?:tôi|mình|em)(?:\s+là)?\s+([^.!,]+)/i,
      } as Partial<Record<Lang, RegExp>>
    )[to]?.exec(out)?.[1] ?? /(?:name is|I'm|I am)\s+([^.!,]+)/i.exec(out)?.[1];
  const f = got?.trim();
  return f && f.length <= 24 && readable(f, to) ? f : undefined;
}
