// The second layer of the knowledge collector: a language model with web search (deepseek.ts) does what a program cannot.
//   * discover: expressions that are new or in fashion now, per language, place and topic, with what they mean and how other languages say it.
//     Each one must be found in use on at least two sites by the plain search service before it is kept.
//   * explain: Wiktionary's slang, explained in short Chinese (the translator reads Chinese; English explanations leaked into answers and named
//     the wrong sense, docs/research/16-lexicon.md). Each word is paid for once and remembered.
// Only public words and public pages go out. Runs after collect.ts, within the budget of deepseek.ts.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type { Lang } from '../../src/shared/langs.ts';
import type { LexiconIndex, Shard, Slang } from '../../src/shared/lexicon.ts';
import { DeepSeek, json } from './deepseek.ts';
import { write } from './write.ts';

const say = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
interface Target {
  id: string;
  lang: Lang;
  region?: string;
  ask: string;
  /** words that show the search which language it is */ hint: string;
}
/** What to look for. The question is asked in the language of the words, as their own speakers would search. */
const TARGETS: Target[] = [
  {
    id: 'fresh-zh',
    lang: 'zh',
    hint: '网络用语 意思',
    ask: '中文互联网（微博、B站、小红书、抖音、贴吧）最近一两个月新出现或正在流行的网络用语、梗和新词',
  },
  {
    id: 'fresh-zh',
    lang: 'zh',
    hint: '梗 意思',
    ask: '中文玩家社区（VRChat、Steam 游戏、手游、二次元、直播）最近流行的黑话、梗和新词',
  },
  {
    id: 'fresh-en',
    lang: 'en',
    hint: 'slang meaning',
    ask: 'new English internet slang and memes popular in the last two months (TikTok, Reddit, X, Twitch)',
  },
  {
    id: 'fresh-en',
    lang: 'en',
    hint: 'gaming slang meaning',
    ask: 'current gamer, streamer and VRChat community slang in English',
  },
  {
    id: 'fresh-ja',
    lang: 'ja',
    hint: '意味 スラング',
    ask: '最近1〜2か月に流行している日本のネットスラング・若者言葉・新語（ゲームやVRChatを含む）',
  },
  {
    id: 'fresh-ko',
    lang: 'ko',
    hint: '뜻 신조어',
    ask: '최근 1~2개월 사이 유행하는 한국 인터넷 신조어, 줄임말, 게임 은어',
  },
  {
    id: 'fresh-es-MX',
    lang: 'es',
    region: 'MX',
    hint: 'significado jerga México',
    ask: 'jerga mexicana y modismos de internet que se usan mucho ahora (redes sociales, gamers, jóvenes)',
  },
  {
    id: 'fresh-es',
    lang: 'es',
    hint: 'significado jerga',
    ask: 'jerga de internet y de gamers en español de moda en los últimos meses (España y Latinoamérica)',
  },
  {
    id: 'fresh-pt-BR',
    lang: 'pt',
    region: 'BR',
    hint: 'significado gíria',
    ask: 'gírias brasileiras da internet e de gamers em alta nos últimos meses',
  },
  {
    id: 'fresh-fr',
    lang: 'fr',
    hint: 'signification argot',
    ask: 'argot internet et expressions de jeunes à la mode en France ces derniers mois',
  },
  {
    id: 'fresh-it',
    lang: 'it',
    hint: 'significato slang',
    ask: 'slang giovanile e di internet in italiano più usato negli ultimi mesi, anche tra i gamer',
  },
  {
    id: 'fresh-de',
    lang: 'de',
    hint: 'Bedeutung Jugendwort',
    ask: 'aktuelle deutsche Jugendsprache, Internet-Slang und Gamer-Begriffe der letzten Monate',
  },
  {
    id: 'fresh-ru',
    lang: 'ru',
    hint: 'значение сленг',
    ask: 'новый русский интернет-сленг и мемы последних месяцев, включая геймерский',
  },
  { id: 'fresh-th', lang: 'th', hint: 'แปลว่า ศัพท์วัยรุ่น', ask: 'ศัพท์วัยรุ่นและคำแสลงในอินเทอร์เน็ตไทยที่กำลังฮิตช่วงนี้' },
  {
    id: 'fresh-vi',
    lang: 'vi',
    hint: 'nghĩa là gì',
    ask: 'từ lóng mạng và ngôn ngữ giới trẻ Việt Nam đang thịnh hành gần đây',
  },
  {
    id: 'fresh-id',
    lang: 'id',
    hint: 'artinya bahasa gaul',
    ask: 'bahasa gaul dan slang internet Indonesia yang sedang viral beberapa bulan terakhir',
  },
];
const PER_TARGET = 12;
const PER_SHARD = 400;
const KEEP_DAYS = 400;
interface Fresh extends Slang {
  first: string;
  last: string;
}
const SYSTEM = `你在为一个实时语音翻译应用整理语言知识。翻译模型较小，不认识新词、地方说法和圈内黑话。
只收录你通过搜索确认、现在确实有人在用的说法；不确定的不要写。不要收录人名、品牌、新闻事件本身。
只输出 JSON：{"items":[{"term":"原文写法","variants":["其他写法"],"meaning_zh":"简短中文解释，30字以内","meaning_en":"short English meaning","equivalents":{"zh":"中文里对应的自然说法","en":"…","ja":"…","ko":"…","es":"…","fr":"…","de":"…","it":"…","pt":"…","ru":"…","id":"…","th":"…","vi":"…"},"example":"一个原文例句","everyday":true 或 false（这个写法本身也是常用普通词时为 true，例如 mute、drama、砂糖）,"cues":["everyday 为 true 时，列出 2-5 个只在这个特殊意思下才会出现的短语，例如 crudo 的 \"estoy crudo\"、\"ando crudo\""]}]}`;

async function discover(ds: DeepSeek, dir: string, made: string, index: LexiconIndex) {
  const f = path.join(dir, 'fresh-state.json'),
    st: Record<string, Record<string, Fresh>> = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {},
    today = made.slice(0, 10);
  for (const t of TARGETS) {
    if (!ds.room(0.03)) {
      say('budget reached, discovery stops');
      break;
    }
    const known = (st[t.id] ??= {}),
      skip = Object.values(known)
        .sort((a, b) => (a.last < b.last ? 1 : -1))
        .slice(0, 120)
        .map(x => x.w);
    const out = await ds.chat(
      'discover ' + t.id,
      [
        { role: 'system', content: SYSTEM },
        {
          role: 'user',
          content: `搜索并整理：${t.ask}。最多 ${PER_TARGET} 个。${skip.length ? `这些已经收录，不要重复：${skip.join('、')}。` : ''}只输出 JSON。`,
        },
      ],
      { search: true, json: true, max: 5000 },
    );
    const items: any[] = Array.isArray(json(out)?.items) ? json(out).items : [];
    if (!items.length) say(t.id, 'no items in the answer');
    let kept = 0;
    for (const x of items.slice(0, PER_TARGET)) {
      const w = String(x?.term ?? '').trim();
      if (!w || w.length > 40 || known[w.toLowerCase()]) continue;
      // in use, on more than one site
      const r = await ds.search('check ' + t.id, `"${w}" ${t.hint}`, 6),
        lw = w.toLowerCase(),
        sites = new Set(
          r.filter(y => (y.title + ' ' + y.summary).toLowerCase().includes(lw)).map(y => y.site || new URL(y.url).host),
        );
      if (sites.size < 2) {
        say(t.id, 'not confirmed:', w);
        continue;
      }
      const eq = Object.fromEntries(
        Object.entries(x.equivalents ?? {})
          .filter(([l, v]) => typeof v === 'string' && v.trim() && v.length < 60 && l !== t.lang)
          .map(([l, v]) => [l, String(v).trim()]),
      );
      known[lw] = {
        w,
        ...(Array.isArray(x.variants) && x.variants[0] ? { s: String(x.variants[0]).slice(0, 40) } : {}),
        g: String(x.meaning_en ?? '').slice(0, 120),
        z: String(x.meaning_zh ?? '').slice(0, 60),
        ...(Object.keys(eq).length ? { e: eq } : {}),
        ...(x.everyday === true ? { amb: 1 as const, c: cues(x.cues) } : {}),
        first: today,
        last: today,
      };
      kept++;
    }
    say(t.id, items.length, 'proposed,', kept, 'kept');
  }
  // forget what nobody has confirmed for a long time; write one file per language and place
  const cut = new Date(Date.now() - KEEP_DAYS * 864e5).toISOString().slice(0, 10);
  for (const [id, m] of Object.entries(st)) {
    for (const [k, v] of Object.entries(m)) if (v.last < cut) delete m[k];
    const t = TARGETS.find(x => x.id === id)!;
    const slang = Object.values(m)
      .sort((a, b) => (a.first < b.first ? 1 : -1))
      .slice(0, PER_SHARD)
      .map(({ first: _f, last: _l, ...s }) => s);
    write(
      dir,
      {
        v: 1,
        id,
        made,
        source: 'Found with DeepSeek web search and checked on two or more sites; explanations by DeepSeek',
        lang: t.lang,
        ...(t.region ? { region: t.region } : {}),
        slang,
      },
      slang.length,
      index,
    );
  }
  fs.writeFileSync(f, JSON.stringify(st));
}

/** Phrases that show a slang sense: a few, short, real text. */
function cues(x: unknown): string[] {
  return Array.isArray(x)
    ? x
        .filter((c): c is string => typeof c === 'string')
        .map(c => c.trim())
        .filter(c => c.length >= 3 && c.length <= 40)
        .slice(0, 5)
    : [];
}
/** Chinese explanations for the slang files, fifty words a call, each word once. A word that is also an everyday word ("crudo": raw, and hungover)
 *  gets the phrases that show its slang sense: only those call up the explanation (docs/research/16-lexicon.md, "肉还宿醉着呢"). */
async function explain(ds: DeepSeek, dir: string, index: LexiconIndex) {
  const f = path.join(dir, 'explain-cache.json'),
    cache: Record<string, { z: string; amb?: 1; c?: string[] }> = fs.existsSync(f)
      ? JSON.parse(fs.readFileSync(f, 'utf8'))
      : {},
    key = (s: Shard, w: Slang) => `v3|${s.lang}|${s.region ?? ''}|${w.w}|${w.g}|${w.amb ?? 0}`;
  for (const id of Object.keys(index.shards).filter(k => k.startsWith('slang-'))) {
    const file = path.join(dir, id + '.json.gz'),
      s: Shard = JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString()),
      todo = (s.slang ?? []).filter(w => typeof cache[key(s, w)] !== 'object');
    for (let i = 0; i < todo.length && ds.room(0.01); i += 40) {
      const batch = todo.slice(i, i + 40);
      const out = await ds.chat(
        'explain ' + id,
        [
          {
            role: 'system',
            content:
              '你在为一个小型翻译模型写俚语说明。对每个词：z 给出它在这个地方口语里最常用的意思，简短自然的中文（20 字以内），不要列举无关义项；' +
              'everyday：这个写法在标准语言里也是常用普通词时为 true（如 crudo=生的、padre=父亲、fresa=草莓）；' +
              'cues：everyday 为 true 时，给 2-5 个只在俚语意思下才会出现的原文短语（如 crudo 的 "estoy crudo"、"ando bien crudo"），否则为空。' +
              '只输出 JSON：{"词":{"z":"…","everyday":false,"cues":[]}}。',
          },
          {
            role: 'user',
            content: `语言：${s.lang}${s.region ? '，地区：' + s.region : ''}。词和英文词典释义（标“普通词”的在标准语言里另有常用意思，一定要给 cues）：\n${batch.map(w => `${w.w}\t${w.g}${w.amb ? '\t普通词' : ''}`).join('\n')}`,
          },
        ],
        { json: true, max: 6000 },
      );
      const got: Record<string, any> = json(out) ?? {}; // nothing: the next run tries again
      for (const w of batch) {
        const g = got[w.w],
          z = typeof g === 'string' ? g : g?.z;
        if (typeof z !== 'string' || !z.trim()) continue;
        cache[key(s, w)] = {
          z: z.trim().slice(0, 60),
          // the dictionary's own senses decide whether it is an everyday word; the model may add some
          ...(w.amb || g?.everyday === true ? { amb: 1 as const, c: cues(g?.cues) } : {}),
        };
      }
      fs.writeFileSync(f, JSON.stringify(cache));
    }
    const slang = (s.slang ?? []).map(w => {
      const c = cache[key(s, w)];
      return c && typeof c === 'object' ? { ...w, ...c } : w;
    });
    write(dir, { ...s, slang }, slang.length, index);
    say(
      id,
      'explained',
      slang.filter(w => w.z).length,
      'of',
      slang.length,
      '; everyday words',
      slang.filter(w => w.amb).length,
    );
  }
}

export async function curate(dir: string, parts = ['discover', 'explain']) {
  const ds = new DeepSeek(dir);
  if (!ds.ready) return say('no DEEPSEEK_API_KEY: only the programmatic sources');
  const fi = path.join(dir, 'index.json'),
    index: LexiconIndex = JSON.parse(fs.readFileSync(fi, 'utf8')),
    made = new Date().toISOString(),
    save = () => {
      fs.writeFileSync(fi + '.tmp', JSON.stringify(index));
      fs.renameSync(fi + '.tmp', fi);
    };
  const before = ds.spent();
  if (parts.includes('discover')) await discover(ds, dir, made, index);
  save();
  if (parts.includes('explain')) await explain(ds, dir, index);
  save();
  const after = ds.spent();
  say(
    `spent $${(after.day - before.day).toFixed(4)} now; today $${after.day.toFixed(4)}, this month $${after.month.toFixed(4)}`,
  );
}
