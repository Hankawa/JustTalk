// Public language knowledge that models cannot have: titles that came out after training, and how people in a place really talk.
// The server collects it (server/lexicon) and hands it out in small files by topic and by place; computers keep only what the conversation in front of
// them needs, and use it only where a sentence touches it (docs/research/16-lexicon.md). Nothing personal is in it or goes to make it.
import type { Lang } from './langs.ts';
import { LANG, LANGS } from './langs.ts';

/** A game, film, series or show, with the names it has in each language. `amb`: a name that is also an everyday word, used only where the place
 *  names it, in a sentence about games or films, or when it was used lately. */
export interface Title {
  n: Partial<Record<Lang, string[]>>;
  /** game, film, series, anime, technology (0.4.10) */ k: 'g' | 'f' | 't' | 'a' | 'x';
  /** how well known, 0-100 */ p: number;
  y?: number;
  amb?: 1;
  /** said all the time where its topic is talked about (ChatGPT, Claude): the recogniser expects it whenever its file is loaded (0.4.10) */ hot?: 1;
}
/** A word as people somewhere use it, explained in English. */
export interface Slang {
  w: string;
  /** another spelling (simplified Chinese) */ s?: string;
  /** English explanation */ g: string;
  /** short Chinese explanation, which the translator reads best (server/lexicon/curate.ts) */ z?: string;
  /** how other languages say it naturally */ e?: Partial<Record<Lang, string>>;
  /** also an everyday word (crudo, padre, mute, 砂糖): it counts only in the phrases of `c`, or where the place names it */ amb?: 1;
  /** phrases that show the slang sense of an everyday word: "estoy crudo", "bien padre" */ c?: string[];
}
export interface Shard {
  v: 1;
  id: string;
  made: string;
  source: string;
  lang?: Lang;
  region?: string;
  titles?: Title[];
  slang?: Slang[];
}
export interface ShardInfo {
  hash: string;
  size: number;
  n: number;
  made: string;
}
export interface LexiconIndex {
  v: 1;
  made: string;
  shards: Record<string, ShardInfo>;
}

/** Words that say what a conversation is about. Enough to guess, cheap to be wrong: an unneeded file only costs its download. */
const TOPICS: Record<string, RegExp> = {
  games:
    /游戏|遊戲|开黑|開黑|手游|网游|电竞|主机|steam|vrchat|game|gaming|gamer|xbox|playstation|ps5|switch|nintendo|discord|ゲーム|ゲーマー|게임|겜|juego|jugar|jeu|jouer|spiel|zocken|gioco|jogo|игр|เกม|trò chơi|game/i,
  tech: /\bAI\b|人工智能|大模型|模型|编程|程序|代码|开发|软件|显卡|GPU|ChatGPT|GPT|Claude|Gemini|DeepSeek|Copilot|Codex|LLM|chatbot|coding|programming|developer|software|computer|code|プログラ|ソフト|生成AI|コード|인공지능|코딩|프로그래밍|개발|programación|código|programmation|logiciel|programmier|программ|нейросет|ИИ|โปรแกรม|lập trình|pemrograman/i,
  screen:
    /电影|電影|电视剧|電視劇|追剧|追劇|番剧|動畫|动画|动漫|anime|manga|movie|film|series|netflix|cinema|映画|アニメ|ドラマ|영화|드라마|애니|película|serie|ciné|série|kino|фильм|сериал|аниме|หนัง|ซีรีส์|phim/i,
};
/** Which files a conversation needs: topics from what the place is about and what was said, the slang of each language spoken, and of the
 *  places people said they come from. */
export function wanted(o: { texts: string[]; speakers: { lang: Lang; from?: string }[] }): string[] {
  const all = o.texts.join('\n'),
    out = new Set<string>();
  for (const [k, re] of Object.entries(TOPICS)) if (re.test(all)) out.add(k);
  for (const s of o.speakers) {
    out.add(`slang-${s.lang}`);
    out.add(`fresh-${s.lang}`);
    if (s.from) {
      out.add(`slang-${s.lang}-${s.from}`);
      out.add(`fresh-${s.lang}-${s.from}`);
    }
  }
  return [...out].sort();
}

const HAN_NUM = '一二三四五六七八九十',
  WORD_NUM: Record<string, string> = {
    one: '1',
    two: '2',
    three: '3',
    four: '4',
    five: '5',
    six: '6',
    seven: '7',
    eight: '8',
    nine: '9',
    ten: '10',
    ii: '2',
    iii: '3',
    iv: '4',
    vi: '6',
    vii: '7',
    viii: '8',
    ix: '9',
  };
/** One way of writing a name, as it is looked up. Numbers are written as the recogniser often has them: 命运二 and Destiny Two are 命运2 and
 *  Destiny 2, GTA VI is GTA 6. Text and names go through the same steps, so a word that only looks like a number finds nothing it should not. */
const key = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[™®©:：·・\-–—'’!！?？.,，、"“”「」『』()（）\s]+/g, ' ')
    .replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|ii|iii|iv|vi|vii|viii|ix)\b/g, w => WORD_NUM[w])
    .replace(/(\p{Script=Han})([一二三四五六七八九十])(?![一二三四五六七八九十])/gu, (m, a: string, b: string) =>
      HAN_NUM.includes(a) ? m : a + (HAN_NUM.indexOf(b) + 1),
    )
    .trim();
/** Words that show a sentence is about games: a title that is also an everyday word (Destiny, Diablo, 铁拳) counts
 *  in such a sentence, or when it was used lately. Without it "Have you played Diablo?" gave no name, and a name given for Dark Souls alone made
 *  the translator spell Diablo out (迪亚波罗) in the next sentence. "Beside another title" was tried and dropped: plain words are titles too. */
const CUE = {
  g: /游戏|遊戲|玩(?!笑)|开黑|ゲーム|プレイ|遊ん|遊ぶ|게임|플레이|\b(?:games?|gaming|gamers?|play(?:s|ed|ing)?|steam|xbox|playstation|ps5|nintendo|switch)\b|jueg|jug[aóu]|jeu|jou[eé]|spiel|gioc|jog[aoue]|игр|เกม|เล่น|chơi|bermain/iu,
  /** films, series and anime: their names are plain words and phrases far more often than games' (Ring, House, Kingdom, 世界大战, Die Nacht) */
  f: /电影|電影|影片|片子|剧|劇|动画|動畫|动漫|番|看过|看了|導演|导演|映画|アニメ|ドラマ|観た|見た|영화|드라마|애니|\b(?:movies?|films?|series|shows?|episodes?|seasons?|anime|netflix|cinema|watch(?:es|ed|ing)?|seen|saw|director)\b|pel[ií]cula|peli|serie|cin[eé]|filme?|kino|staffel|фильм|сериал|аниме|кино|หนัง|ซีรีส์|phim|nonton|tonton/iu,
};
const cjk = (s: string) =>
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u.test(s);
export interface Hit {
  said: string;
  title?: Title;
  slang?: Slang & { lang: Lang; region?: string };
}
/** `name`: as the knowledge writes it, which the translator is shown instead of what the lookup made of it (Destiny 2, not destiny 2).
 *  `langs`: the languages that call it so; `sure`: the place names it. */
type Entry = { title?: Title; slang?: Hit['slang']; name: string; langs: Lang[]; sure?: boolean };
const LATIN_LANGS = new Set<Lang>(['en', 'es', 'fr', 'de', 'it', 'pt', 'id', 'vi']);
/** A short name: one Latin word under 9 letters, a few short words (Hang On, The Call, La isla), two characters. Aliases like these (And, Give,
 *  VOY, No-No, 如果…) are everyday words more often than titles, and the server's everyday test only sees a title's main name. */
const short = (k: string) =>
  cjk(k)
    ? [...k.replace(/ /g, '')].length <= 2
    : !/\d/.test(k) && k.replace(/ /g, '').length < (k.includes(' ') ? 10 : 9);
/** Everything known, indexed for the languages in this conversation. */
export class Lexicon {
  private byKey = new Map<string, Entry[]>();
  private longest = 1;
  readonly size: number;
  /** `focus`: what the place says about itself; a name that is also an everyday word counts only when it is named there. */
  constructor(shards: Shard[], langs: Lang[], focus: string[] = []) {
    const want = new Set(langs),
      seen = key(focus.join(' ')),
      named = (n: string) => ` ${seen} `.includes(` ${key(n)} `) || (cjk(n) && seen.includes(key(n)));
    let n = 0;
    for (const s of shards) {
      for (const t of s.titles ?? [])
        for (const [l, names] of Object.entries(t.n) as [Lang, string[]][]) {
          if (!want.has(l)) continue;
          for (const name of names) {
            const k = key(name);
            if (cjk(name) ? [...k].length < 2 : k.length < 3) continue;
            this.put(k, { title: t, name, langs: [l], ...(named(name) ? { sure: true } : {}) });
            n++;
          }
        }
      if (s.lang && want.has(s.lang))
        for (const w of s.slang ?? [])
          // an everyday word is told about only in the phrases that show its slang sense ("ando crudo", not "la carne está cruda")
          for (const form of w.amb ? [...(w.c ?? []), ...[w.w, w.s].filter(f => f && named(f))] : [w.w, w.s]) {
            if (!form) continue;
            const k = key(form);
            if (k.length < 2) continue;
            this.put(k, { slang: { ...w, lang: s.lang, region: s.region }, name: form, langs: [s.lang] });
            n++;
          }
    }
    this.size = n;
  }
  private put(k: string, v: Entry) {
    const l = this.byKey.get(k),
      same = v.title && l?.find(x => x.title === v.title);
    if (same) {
      same.langs.push(...v.langs.filter(x => !same.langs.includes(x)));
      same.sure ||= v.sure;
    } else if (l) {
      if (l.length < 4) l.push(v);
    } else this.byKey.set(k, [v]);
    this.longest = Math.max(this.longest, cjk(k) ? [...k.replace(/ /g, '')].length : k.split(' ').length);
  }
  /** Known names and words in a sentence, longest first, at most `max`, none inside another. `lately`: titles used a moment ago, which count
   *  even when they are also everyday words. `from`: the language it was said in; a name from another language written the same way (ESO in
   *  "y eso", VOY in "voy a comer") counts only as an everyday word would. */
  find(text: string, max = 4, lately?: (t: Title) => boolean, from?: Lang): Hit[] {
    const k = key(text),
      hits: { at: number; len: number; e: Entry; k: string }[] = [];
    const take = (at: number, len: number, lookup: string) => {
      const v = this.byKey.get(lookup);
      if (!v) return false;
      const own = (x: Entry) => !from || x.langs.includes(from),
        e =
          v.find(x => x.title && x.sure) ??
          v.find(x => x.title && !x.title.amb && own(x)) ??
          v.find(x => x.title && own(x)) ??
          v.find(x => x.title) ??
          v[0];
      hits.push({ at, len, e, k: lookup });
      return true;
    };
    // words: Latin, Cyrillic and the like
    const words = k.split(' ').filter(Boolean);
    for (let i = 0; i < words.length; i++)
      for (let n = Math.min(this.longest, words.length - i); n >= 1; n--) {
        const w = words.slice(i, i + n).join(' ');
        if (cjk(w)) continue;
        if (take(i * 1000, n * 1000, w)) break;
      }
    // characters: scripts without spaces
    const chars = [...k.replace(/ /g, '')];
    for (let i = 0; i < chars.length; i++) {
      if (!cjk(chars[i])) continue;
      for (let n = Math.min(this.longest, chars.length - i); n >= 2; n--) {
        const w = chars.slice(i, i + n).join('');
        // a whole word: アメリ is no film inside アメリカ, nor 대부 inside 대부분
        if (
          /^[\p{Script=Katakana}ー]+$/u.test(w) &&
          /[\p{Script=Katakana}ー]/u.test((chars[i - 1] ?? '') + (chars[i + n] ?? ''))
        )
          continue;
        if (
          /\p{Script=Hangul}/u.test(w) &&
          !new RegExp(`(?<!\\p{Script=Hangul})${w}(?!\\p{Script=Hangul})`, 'u').test(k)
        )
          continue;
        if (take(1e7 + i, n, w)) break;
      }
    }
    // Where it was said, the name must look like one. Latin: capitalised ("artificial" is no film); a short name by a capital that is not only the
    // start of a sentence (Diablo in "played Diablo", not "un diablo", "Hang on." or "the voice"), or capitals inside a word (VRChat, ESO).
    // Two characters: in 《》 (命运 alone is fate), or a game in a sentence about games (玩原神).
    const pattern = (said: string) =>
        new RegExp(
          said
            .split(' ')
            .map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
            .join('[\\s\\p{P}]+'),
          'giu',
        ),
      // the sentence with numbers as the lookup has them (Destiny Two is Destiny 2), and its own capitals and punctuation
      spelt = text.replace(
        /\b(one|two|three|four|five|six|seven|eight|nine|ten|ii|iii|iv|vi|vii|viii|ix)\b/gi,
        w => WORD_NUM[w.toLowerCase()],
      ),
      start = (i: number) =>
        /^[\s"“'‘(（«¿¡]*$/u.test(spelt.slice(0, i)) || /[.!?。！？…][\s"”'’)）»]*$/u.test(spelt.slice(0, i)),
      capital = (said: string, initial = false) => {
        const re = pattern(said);
        for (let m; (m = re.exec(spelt));) {
          const ws = [...m[0].matchAll(/[\p{L}\p{N}]+/gu)];
          if (
            ws.some(
              w =>
                /\p{Lu}/u.test(w[0].slice(1)) ||
                (/^\p{Lu}/u.test(w[0]) && (initial || w.index! > 0 || !start(m!.index))),
            )
          )
            return true;
        }
        return false;
      },
      quoted = (said: string) =>
        new RegExp(`[《「『“"]${said.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'iu').test(text),
      looksNamed = (said: string) => (cjk(said) ? [...said].length > 2 || quoted(said) : capital(said)),
      game = (t: Title) => t.k === 'g' && CUE.g.test(text);
    // An everyday word, or a name from another language: only in a sentence about games, or when it was used lately. Films and series named
    // after plain words (Air, War, Nope as Không) stay quiet without the place naming them; so do Thai and very short names. Measured on 4,638 read
    // sentences in 13 languages and three real calls: docs/research/16-lexicon.md §10–11.
    const cue = (t: Title, said: string) =>
      game(t) && [...said].length >= (cjk(said) ? 2 : 4) && !/\p{Script=Thai}/u.test(said) && looksNamed(said);
    const counts = ({ e, k: said }: (typeof hits)[number]) => {
      const t = e.title;
      if (!t || e.sure) return true;
      const recent = !!lately?.(t),
        foreign = !!from && !e.langs.includes(from) && cjk(said) !== LATIN_LANGS.has(from);
      if (cjk(said) ? short(said) && !(quoted(said) || game(t) || recent) : !capital(said, !short(said) || recent))
        return false;
      if ((t.amb || foreign) && !(cue(t, said) || recent)) return false;
      if (t.k !== 'g' && !(recent || quoted(said) || CUE.f.test(text))) return false;
      return true;
    };
    hits.sort((a, b) => b.len - a.len);
    const used: [number, number][] = [],
      out: Hit[] = [];
    for (const h of hits) {
      if (!counts(h)) continue;
      if (used.some(([a, b]) => h.at < b && a < h.at + h.len)) continue;
      used.push([h.at, h.at + h.len]);
      const { e } = h;
      out.push({ said: e.name, ...(e.title ? { title: e.title } : {}), ...(e.slang ? { slang: e.slang } : {}) });
      if (out.length >= max) break;
    }
    return out;
  }
}
/** Marks an explanation that came from the public knowledge, in English. */
export const GLOSS = '英文意思是：';
/** How the translator is told about a hit: a name to use, or what a word means there. */
export function advice(
  h: Hit,
  to: Lang,
  regionName?: (r: string) => string,
): { term?: [string, string]; note?: string } {
  if (h.title) {
    const target = h.title.n[to]?.[0];
    return target && key(target) !== key(h.said) ? { term: [h.said, target] } : {};
  }
  if (h.slang && h.slang.lang !== to) {
    const where = h.slang.region && regionName ? regionName(h.slang.region) : '',
      l = LANG[h.slang.lang].zh;
    const e = h.slang.e?.[to];
    return {
      note: h.slang.z
        ? `“${h.said}”是${where}${l}口语，意思是${h.slang.z.replace(/[。.]$/, '')}${e ? `，${LANG[to].zh}里可以说“${e}”` : ''}。`
        : `“${h.said}”是${where}${l}口语，${GLOSS}${h.slang.g}。`,
    };
  }
  return {};
}
export const LEXICON_LANGS = LANGS.map(l => l.code);

/** The ways people explain a word to friends in a chat. Strict on purpose: a sentence that only looks like one would teach nonsense. */
const EXPLAIN: RegExp[] = [
  /^["“「『]?([^=＝\n"“”「」]{1,30}?)["”」』]?\s*[=＝]\s*(.{1,60})$/u,
  /^["“「『]?(\S{1,24}(?: \S{1,24}){0,2}?)["”」』]?\s+(?:means|significa|quiere decir|veut dire|bedeutet|vuol dire|quer dizer|означает|berarti|nghĩa là|แปลว่า)\s*:?\s+(.{1,60})$/iu,
  /^["“「『]?(\S{1,12}?)["”」』]?\s*(?:的意思是|意思是|是指|指的是)\s*[:：]?\s*(.{1,60})$/u,
  /^["“「『]?(\S{1,12}?)["”」』]?\s*是\s*(.{1,40})的意思[。.!！]?$/u,
  /^["“「『]?(\S{1,16}?)["”」』]?\s*(?:は|って)\s*(.{1,40})(?:という意味|って意味)(?:です|だよ|だ)?[。.!！]?$/u,
  /^["“「『]?(\S{1,16}?)["”」』]?\s*(?:은|는)\s*(.{1,40})(?:이라는|라는)\s*뜻(?:이에요|이야|입니다)?[.!]?$/u,
];
export function explained(text: string): { w: string; aka: string[] } | undefined {
  const t = text.trim();
  if (t.length > 100 || t.includes('\n') || /^https?:/i.test(t)) return undefined;
  for (const re of EXPLAIN) {
    const m = re.exec(t);
    if (!m) continue;
    const w = m[1].trim(),
      aka = m[2].trim().replace(/[。.!！]+$/u, '');
    if (!w || !aka || w === aka || /\d\s*$/.test(w) || /[?？]/.test(t)) return undefined; // "1 + 1 = 2", questions
    return { w, aka: [aka] };
  }
  return undefined;
}
