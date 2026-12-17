// Public language knowledge that models cannot have: titles that came out after training, and how people in a place really talk.
// The server collects it (server/lexicon) and hands it out in small files by topic and by place; computers keep only what the conversation in front of
// them needs, and use it only where a sentence touches it (docs/research/16-lexicon.md). Nothing personal is in it or goes to make it.
import type { Lang } from './langs.ts';
import { LANG, LANGS } from './langs.ts';

/** A game, film, series or show, with the names it has in each language. `amb`: a name that is also an everyday word, used only when it was named. */
export interface Title {
  n: Partial<Record<Lang, string[]>>;
  k: 'g' | 'f' | 't' | 'a';
  /** how well known, 0-100 */ p: number;
  y?: number;
  amb?: 1;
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

/** One way of writing a name, as it is looked up. */
const key = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[™®©:：·・\-–—'’!！?？.,，、"“”「」『』()（）\s]+/g, ' ')
    .trim();
const cjk = (s: string) =>
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u.test(s);
export interface Hit {
  said: string;
  title?: Title;
  slang?: Slang & { lang: Lang; region?: string };
}
/** Everything known, indexed for the languages in this conversation. */
export class Lexicon {
  private byKey = new Map<string, { title?: Title; slang?: Hit['slang'] }[]>();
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
            if ((cjk(name) ? [...k].length < 2 : k.length < 3) || (t.amb && !named(name))) continue;
            this.put(k, { title: t });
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
            this.put(k, { slang: { ...w, lang: s.lang, region: s.region } });
            n++;
          }
    }
    this.size = n;
  }
  private put(k: string, v: { title?: Title; slang?: Hit['slang'] }) {
    const l = this.byKey.get(k);
    if (l) {
      if (l.length < 4) l.push(v);
    } else this.byKey.set(k, [v]);
    this.longest = Math.max(this.longest, cjk(k) ? [...k.replace(/ /g, '')].length : k.split(' ').length);
  }
  /** Known names and words in a sentence, longest first, at most `max`, none inside another. */
  find(text: string, max = 4): Hit[] {
    const k = key(text),
      hits: { at: number; len: number; hit: Hit }[] = [];
    const take = (at: number, len: number, said: string, lookup: string) => {
      const v = this.byKey.get(lookup);
      if (!v) return false;
      const best = v.find(x => x.title) ?? v[0];
      hits.push({ at, len, hit: { said, ...best } });
      return true;
    };
    // words: Latin, Cyrillic and the like
    const words = k.split(' ').filter(Boolean);
    for (let i = 0; i < words.length; i++)
      for (let n = Math.min(this.longest, words.length - i); n >= 1; n--) {
        const w = words.slice(i, i + n).join(' ');
        if (cjk(w)) continue;
        if (take(i * 1000, n * 1000, w, w)) break;
      }
    // characters: scripts without spaces
    const chars = [...k.replace(/ /g, '')];
    for (let i = 0; i < chars.length; i++) {
      if (!cjk(chars[i])) continue;
      for (let n = Math.min(this.longest, chars.length - i); n >= 2; n--) {
        const w = chars.slice(i, i + n).join('');
        if (take(1e7 + i, n, w, w)) break;
      }
    }
    hits.sort((a, b) => b.len - a.len);
    const used: [number, number][] = [],
      out: Hit[] = [];
    for (const h of hits) {
      if (used.some(([a, b]) => h.at < b && a < h.at + h.len)) continue;
      used.push([h.at, h.at + h.len]);
      out.push(h.hit);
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
