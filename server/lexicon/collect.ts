// Collects public language knowledge for the translators and writes it as small files (src/shared/lexicon.ts), once a day on the server:
//   * titles: games, films, series and anime with their names in our languages, from Wikidata (CC0) and the Steam store (what is played and new)
//   * technology: AI models and chatbots, software, apps, programming languages and the companies behind them, from Wikidata (CC0)
//   * slang: how words are used in a place or online, explained in English, from Wiktionary (CC BY-SA 4.0)
// A source that fails or suddenly gives much less keeps yesterday's file. Nothing about people goes in or out.
//   node lexicon.mjs <dir>
import fs from 'node:fs';
import path from 'node:path';
import type { Lang } from '../../src/shared/langs.ts';
import type { LexiconIndex, Slang, Title } from '../../src/shared/lexicon.ts';
import { section, senses, simplified } from './wikitext.ts';
import { write } from './write.ts';
import { curate } from './curate.ts';

const UA = 'JustChatLexicon/1.0 (https://justchat.party)';
const LANGS: Lang[] = ['zh', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'it', 'pt', 'ru', 'id', 'th', 'vi'];
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const say = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
async function get(
  url: string,
  o: { json?: boolean; tries?: number; headers?: Record<string, string> } = {},
): Promise<any> {
  for (let i = 0; i < (o.tries ?? 3); i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': UA, ...o.headers }, signal: AbortSignal.timeout(90_000) });
      if (r.status === 429 || r.status >= 500) throw new Error(String(r.status));
      if (!r.ok) return undefined;
      return o.json === false ? await r.text() : await r.json();
    } catch (e) {
      say('retry', url.slice(0, 90), (e as Error).message);
      await sleep(5000 * (i + 1));
    }
  }
  return undefined;
}

// ---- titles ------------------------------------------------------------------------------------------------------------------
/** What counts: well known, or recent and known in more than a few languages. */
/** `hot`: from this many languages on, a name people in the topic say all the time; the recogniser is told it (docs/research/20) */
const KINDS: { k: Title['k']; cls: string; min: number; recentMin: number; hot?: number }[] = [
  { k: 'g', cls: 'Q7889', min: 8, recentMin: 3 }, // 8: Dyson Sphere Program has 9 and was missing in a real call
  { k: 'f', cls: 'Q11424', min: 30, recentMin: 8 },
  { k: 't', cls: 'Q5398426', min: 20, recentMin: 6 },
  { k: 'a', cls: 'Q63952888', min: 8, recentMin: 3 },
  // technology, for people who talk about AI and their computers (docs/research/20): names are what goes wrong there, not the words
  { k: 'x', cls: 'Q115305900', min: 3, recentMin: 2, hot: 12 }, // large language model
  { k: 'x', cls: 'Q870780', min: 3, recentMin: 2, hot: 12 }, // chatbot
  { k: 'x', cls: 'Q9143', min: 25, recentMin: 8 }, // programming language
  { k: 'x', cls: 'Q9135', min: 15, recentMin: 6 }, // operating system
  { k: 'x', cls: 'Q6368', min: 10, recentMin: 4 }, // web browser
  { k: 'x', cls: 'Q193564', min: 6, recentMin: 3 }, // game engine
  { k: 'x', cls: 'Q620615', min: 15, recentMin: 6 }, // mobile app
  { k: 'x', cls: 'Q3220391', min: 15, recentMin: 6 }, // social networking service
  { k: 'x', cls: 'Q7397', min: 30, recentMin: 10 }, // software
  { k: 'x', cls: 'Q1058914', min: 20, recentMin: 8 }, // software company
  { k: 'x', cls: 'Q18388277', min: 20, recentMin: 8 }, // technology company
];
async function sparql(q: string): Promise<any[]> {
  const r = await get('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(q), {
    headers: { accept: 'application/sparql-results+json' },
  });
  return r?.results?.bindings ?? [];
}
async function wikidata(): Promise<Map<string, Title>> {
  const out = new Map<string, Title>(),
    since = new Date(Date.now() - 3 * 365 * 864e5).toISOString().slice(0, 10);
  for (const c of KINDS) {
    const rows = [
      ...(await sparql(
        `SELECT ?x ?sl (MIN(YEAR(?d)) AS ?y) WHERE { ?x wdt:P31 wd:${c.cls}; wikibase:sitelinks ?sl. FILTER(?sl >= ${c.min}) OPTIONAL { ?x wdt:P577 ?d } } GROUP BY ?x ?sl`,
      )),
      ...(await sparql(
        `SELECT ?x ?sl (MIN(YEAR(?d)) AS ?y) WHERE { ?x wdt:P31 wd:${c.cls}; wdt:P577 ?d; wikibase:sitelinks ?sl. FILTER(?d >= "${since}"^^xsd:dateTime && ?sl >= ${c.recentMin}) } GROUP BY ?x ?sl`,
      )),
    ];
    say('wikidata', c.k, rows.length);
    for (const r of rows) {
      const id = r.x.value.split('/').pop(),
        sl = +r.sl.value;
      if (c.hot && sl >= c.hot && out.has(id)) out.get(id)!.hot = 1;
      if (out.has(id)) continue;
      out.set(id, {
        n: {},
        k: c.k,
        p: Math.min(100, Math.round(Math.log2(1 + sl) * 12)),
        ...(r.y ? { y: +r.y.value } : {}),
        ...(c.hot && sl >= c.hot ? { hot: 1 as const } : {}),
      });
    }
    await sleep(3000);
  }
  // names, fifty at a time
  const ids = [...out.keys()],
    codes = [
      'en',
      'mul',
      'zh-cn', // the mainland's name where it differs (流放之路, not 流亡黯道), then any in simplified characters
      'zh-hans',
      'zh',
      'zh-hant',
      'zh-tw',
      'ja',
      'ko',
      'es',
      'fr',
      'de',
      'it',
      'pt',
      'pt-br',
      'ru',
      'id',
      'th',
      'vi',
    ];
  for (let i = 0; i < ids.length; i += 50) {
    const r = await get(
      `https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=labels|aliases&languages=${codes.join('|')}&ids=${ids.slice(i, i + 50).join('|')}`,
    );
    for (const [id, e] of Object.entries<any>(r?.entities ?? {})) {
      const t = out.get(id);
      if (!t) continue;
      const add = (l: Lang, raw?: string) => {
        const s = raw?.replace(/^[《「『〈"“]+|[》」』〉"”]+$/gu, '').trim(); // 《守望先锋》 is 守望先锋
        if (!s || s.length > 60) return;
        const v = (t.n[l] ??= []);
        if (!v.includes(s) && v.length < 4) v.push(s);
      };
      for (const c of codes) {
        if (c === 'mul') continue;
        const l = (c.startsWith('zh') ? 'zh' : c.startsWith('pt') ? 'pt' : c) as Lang;
        add(l, e.labels?.[c]?.value);
      }
      // a name the same in every language is kept once, as "mul" (Elden Ring): it is the name wherever Latin letters are written
      const mul = e.labels?.mul?.value;
      if (mul) for (const l of ['en', 'es', 'fr', 'de', 'it', 'pt', 'id', 'vi'] as Lang[]) if (!t.n[l]) add(l, mul);
      for (const c of codes) {
        const l = (c.startsWith('zh') ? 'zh' : c.startsWith('pt') ? 'pt' : c) as Lang;
        for (const a of (e.aliases?.[c] ?? []).slice(0, 2)) add(l, a.value);
      }
    }
    if (i % 1000 === 0) say('names', i, '/', ids.length);
    await sleep(400);
  }
  for (const [id, t] of out) if (!t.n.en && Object.keys(t.n).length < 2) out.delete(id);
  return out;
}
/** Steam: what is being played and what is new, with the names shops show in each language. Kept for a year after it was last seen. */
const STEAM: Partial<Record<Lang, string>> = {
  en: 'english',
  zh: 'schinese',
  ja: 'japanese',
  ko: 'koreana',
  ru: 'russian',
  th: 'thai',
  es: 'spanish',
  fr: 'french',
  de: 'german',
};
async function steam(dir: string): Promise<Title[]> {
  const f = path.join(dir, 'steam-state.json'),
    st: Record<string, { seen: number; got: number; n: Partial<Record<Lang, string>>; rank: number }> = fs.existsSync(f)
      ? JSON.parse(fs.readFileSync(f, 'utf8'))
      : {},
    now = Date.now(),
    ranks = new Map<number, number>();
  const top = await get('https://api.steampowered.com/ISteamChartsService/GetMostPlayedGames/v1/');
  for (const r of top?.response?.ranks ?? []) ranks.set(r.appid, r.rank);
  const feat = await get('https://store.steampowered.com/api/featuredcategories?cc=us&l=english');
  for (const cat of ['top_sellers', 'new_releases', 'coming_soon', 'specials'])
    for (const it of feat?.[cat]?.items ?? []) if (!ranks.has(it.id)) ranks.set(it.id, 150);
  for (const [id, rank] of ranks) {
    const s = (st[id] ??= { seen: now, got: 0, n: {}, rank });
    s.seen = now;
    s.rank = rank;
  }
  // names of what is new to us or was looked up long ago; a few hundred requests a day at most
  const due = Object.entries(st)
    .filter(([, s]) => now - s.got > 30 * 864e5)
    .sort((a, b) => a[1].rank - b[1].rank)
    .slice(0, 60);
  let refused = 0;
  for (const [id, s] of due) {
    if (refused >= 2) break; // the shop asks us to slow down: the rest tomorrow
    let ok = true;
    for (const [l, code] of Object.entries(STEAM) as [Lang, string][]) {
      const r = await get(`https://store.steampowered.com/api/appdetails?appids=${id}&l=${code}&filters=basic`);
      await sleep(1600);
      const d = r?.[id]?.data;
      if (!r) {
        ok = false;
        refused++;
        break;
      }
      refused = 0;
      if (!d || d.type !== 'game') break;
      const name = String(d.name ?? '')
        .replace(/[™®©]/g, '')
        .trim();
      if (name && (l === 'en' || name !== s.n.en)) s.n[l] = name;
    }
    if (ok) s.got = now;
  }
  for (const [id, s] of Object.entries(st)) if (now - s.seen > 365 * 864e5) delete st[id];
  fs.writeFileSync(f, JSON.stringify(st));
  say('steam', Object.keys(st).length, 'games,', due.length, 'looked up');
  return Object.values(st)
    .filter(s => s.n.en)
    .map(s => ({
      n: Object.fromEntries(Object.entries(s.n).map(([l, v]) => [l, [v!]])) as Title['n'],
      k: 'g' as const,
      p: Math.max(40, 100 - Math.round(s.rank / 2)),
    }));
}
/** Is this name also an everyday word? Then only a mention where people describe their place makes it a title. */
function everyday(t: Title): boolean {
  const en = t.n.en?.[0] ?? '',
    zh = t.n.zh?.[0] ?? '',
    ja = t.n.ja?.[0] ?? '';
  const latin = /^[A-Za-z]+$/.test(en) && !/[A-Z].*[A-Z]/.test(en.slice(1)) && en.length < 9;
  // two characters are often an everyday word (英雄, 控制), unless the title is well known (原神)
  const short = (s: string) => !!s && [...s].length <= 2 && t.p < 60;
  return latin || short(zh) || short(ja);
}
async function titles(dir: string): Promise<{ games: Title[]; screen: Title[]; tech: Title[] }> {
  const wd = await wikidata(),
    st = await steam(dir);
  const all = [...wd.values()];
  // a Steam game Wikidata knows under its English name gets the shop's names too
  const byEn = new Map(all.filter(t => t.k === 'g' && t.n.en).map(t => [t.n.en![0].toLowerCase(), t]));
  for (const s of st) {
    const t = byEn.get(s.n.en![0].toLowerCase());
    if (t) {
      t.p = Math.max(t.p, s.p);
      for (const [l, v] of Object.entries(s.n) as [Lang, string[]][])
        if (!t.n[l]?.includes(v[0])) t.n[l] = [v[0], ...(t.n[l] ?? [])].slice(0, 4);
    } else all.push(s);
  }
  for (const t of all) if (everyday(t)) t.amb = 1;
  const sort = (x: Title[]) => x.sort((a, b) => b.p - a.p);
  return {
    games: sort(all.filter(t => t.k === 'g')),
    screen: sort(all.filter(t => t.k === 'f' || t.k === 't' || t.k === 'a')),
    tech: sort(all.filter(t => t.k === 'x')),
  };
}

// ---- slang ---------------------------------------------------------------------------------------------------------------------
/** Wiktionary categories: a place and the labels that mark its senses, or a language online. */
const SLANG: { id: string; cat: string; lang: Lang; language: string; region?: string; mark: RegExp }[] = [
  { id: 'slang-es-MX', cat: 'Mexican Spanish', lang: 'es', language: 'Spanish', region: 'MX', mark: /mexic/i },
  {
    id: 'slang-es-AR',
    cat: 'Rioplatense Spanish',
    lang: 'es',
    language: 'Spanish',
    region: 'AR',
    mark: /argentin|rioplat|uruguay/i,
  },
  { id: 'slang-es-CO', cat: 'Colombian Spanish', lang: 'es', language: 'Spanish', region: 'CO', mark: /colombia/i },
  { id: 'slang-es-CL', cat: 'Chilean Spanish', lang: 'es', language: 'Spanish', region: 'CL', mark: /chile/i },
  {
    id: 'slang-es-ES',
    cat: 'Peninsular Spanish',
    lang: 'es',
    language: 'Spanish',
    region: 'ES',
    mark: /spain|peninsular/i,
  },
  { id: 'slang-es', cat: 'Spanish slang', lang: 'es', language: 'Spanish', mark: /slang|colloquial|vulgar/i },
  {
    id: 'slang-pt-BR',
    cat: 'Brazilian Portuguese',
    lang: 'pt',
    language: 'Portuguese',
    region: 'BR',
    mark: /slang|colloquial|informal|vulgar/i,
  },
  { id: 'slang-fr-CA', cat: 'Quebec French', lang: 'fr', language: 'French', region: 'CA', mark: /quebec|canad/i },
  { id: 'slang-fr', cat: 'French slang', lang: 'fr', language: 'French', mark: /slang|colloquial|vulgar|verlan/i },
  { id: 'slang-en-AU', cat: 'Australian English', lang: 'en', language: 'English', region: 'AU', mark: /australia/i },
  { id: 'slang-en', cat: 'English internet slang', lang: 'en', language: 'English', mark: /internet|slang|gaming/i },
  {
    id: 'slang-zh',
    cat: 'Chinese internet slang',
    lang: 'zh',
    language: 'Chinese',
    mark: /internet|neologism|slang|ACG|video games/i,
  },
  { id: 'slang-ja', cat: 'Japanese internet slang', lang: 'ja', language: 'Japanese', mark: /internet|slang|net/i },
  { id: 'slang-ko', cat: 'Korean internet slang', lang: 'ko', language: 'Korean', mark: /internet|slang|neologism/i },
  { id: 'slang-de', cat: 'German slang', lang: 'de', language: 'German', mark: /slang|colloquial|vulgar|youth/i },
  { id: 'slang-it', cat: 'Italian slang', lang: 'it', language: 'Italian', mark: /slang|colloquial|vulgar/i },
  {
    id: 'slang-ru',
    cat: 'Russian slang',
    lang: 'ru',
    language: 'Russian',
    mark: /slang|colloquial|vulgar|internet|jargon/i,
  },
];
const WIKT = 'https://en.wiktionary.org/w/api.php?format=json&formatversion=2&action=query';
async function members(cat: string): Promise<string[]> {
  const out: string[] = [];
  let cont = '';
  for (let i = 0; i < 40; i++) {
    const r = await get(
      `${WIKT}&list=categorymembers&cmnamespace=0&cmlimit=500&cmtitle=${encodeURIComponent('Category:' + cat)}${cont}`,
    );
    for (const m of r?.query?.categorymembers ?? []) out.push(m.title);
    if (!r?.continue?.cmcontinue) break;
    cont = '&cmcontinue=' + encodeURIComponent(r.continue.cmcontinue);
    await sleep(500);
  }
  return out;
}
async function slang(c: (typeof SLANG)[number]): Promise<Slang[]> {
  const words = await members(c.cat),
    out: Slang[] = [];
  for (let i = 0; i < words.length; i += 50) {
    const r = await get(
      `${WIKT}&prop=revisions&rvprop=content&rvslots=main&titles=${encodeURIComponent(words.slice(i, i + 50).join('|'))}`,
    );
    for (const p of r?.query?.pages ?? []) {
      const text: string = p.revisions?.[0]?.slots?.main?.content ?? '',
        sec = section(text, c.language);
      const all = senses(sec),
        mine = all.filter(s => s.labels.some(l => c.mark.test(l)));
      if (!mine.length) continue;
      // senses without a mark of place or register: an everyday word ("crudo" is raw before it is hungover). Only phrases that show the
      // slang sense may call it up then (curate.ts writes them); the word alone stays an everyday word.
      const everyday =
        all.some(s => !s.labels.some(l => c.mark.test(l)) && !/archaic|obsolete|rare/i.test(s.labels.join())) ||
        // also a form of an everyday word: "cruda" is hangover in Mexico, and the feminine of "crudo", raw
        /\{\{\s*(?:[\w -]*form of|inflection of|feminine of|plural of|adj form of|verb form of)\s*\|/i.test(sec);
      const g = mine
        .slice(0, 2)
        .map(s => s.gloss)
        .join('; ')
        .slice(0, 160);
      const s = c.lang === 'zh' ? simplified(sec) : undefined;
      out.push({ w: p.title, ...(s && s !== p.title ? { s } : {}), g, ...(everyday ? { amb: 1 as const } : {}) });
    }
    await sleep(700);
  }
  say(c.id, words.length, 'entries,', out.length, 'kept');
  return out;
}

// ---- files ---------------------------------------------------------------------------------------------------------------------
export async function collect(dir: string, only?: string[]) {
  fs.mkdirSync(dir, { recursive: true });
  const fi = path.join(dir, 'index.json'),
    index: LexiconIndex = fs.existsSync(fi) ? JSON.parse(fs.readFileSync(fi, 'utf8')) : { v: 1, made: '', shards: {} },
    made = new Date().toISOString(),
    save = () => {
      index.made = made;
      fs.writeFileSync(fi + '.tmp', JSON.stringify(index));
      fs.renameSync(fi + '.tmp', fi);
    };
  if (!only || only.includes('titles')) {
    const t = await titles(dir);
    const src = 'Wikidata (CC0), Steam store names';
    write(dir, { v: 1, id: 'games', made, source: src, titles: t.games }, t.games.length, index);
    write(dir, { v: 1, id: 'screen', made, source: src, titles: t.screen }, t.screen.length, index);
    write(dir, { v: 1, id: 'tech', made, source: 'Wikidata (CC0)', titles: t.tech }, t.tech.length, index);
    save();
  }
  for (const c of SLANG) {
    if (only && !only.includes('slang') && !only.includes(c.id)) continue;
    const w = await slang(c);
    write(
      dir,
      {
        v: 1,
        id: c.id,
        made,
        source: 'Wiktionary, CC BY-SA 4.0, https://en.wiktionary.org/wiki/Category:' + c.cat.replace(/ /g, '_'),
        lang: c.lang,
        ...(c.region ? { region: c.region } : {}),
        slang: w,
      },
      w.length,
      index,
    );
    save();
  }
  say('done', Object.keys(index.shards).length, 'files');
}
export const LEXICON_LANGS = LANGS;
if (process.argv[1]?.endsWith('lexicon.mjs') || process.argv[1]?.endsWith('collect.ts')) {
  const dir = path.resolve(process.argv[2] ?? 'lexicon'),
    args = process.argv.slice(3),
    mine = ['curate', 'discover', 'explain'],
    sources = args.filter(a => !mine.includes(a));
  // no arguments: everything. `discover` / `explain` / `curate`: only the language model's part
  if (!args.length || sources.length) await collect(dir, sources.length ? sources : undefined);
  if (!args.length || args.some(a => mine.includes(a)))
    await curate(dir, args.includes('discover') || args.includes('explain') ? args : undefined);
}
