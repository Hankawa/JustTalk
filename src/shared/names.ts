// Nicknames across languages. A name is called by its SOUND: はると is "Haruto" to an English speaker and 하루토 to a Korean one. These rules turn a name
// into what speakers of another language would write for that sound; where rules cannot know (the reading of a Japanese name in kanji, the usual
// characters for a Korean name) the caller asks the translation model, and people can always add their own spellings.
import type { Lang } from './langs.ts';
import { pinyinOf } from './pinyin.ts';

/** The part of a nickname people say out loud: "✨はると✨(afk)" -> "はると", "Neko_77" -> "Neko". */
export function spoken(nick: string): string {
  const s = nick
      .normalize('NFKC')
      .replace(/[(（\[【「<].*?[)）\]】」>]/g, ' ')
      .replace(/[^\p{L}\p{M}\p{N}ー'’・ -]/gu, ' '),
    parts = s
      .split(/[\s_-]+/)
      .map(w => w.replace(/^\p{N}+|\p{N}+$/gu, ''))
      .filter(w => /\p{L}/u.test(w));
  const all = parts.join(' ').trim();
  return (/^[\p{Script=Latin}'’ ]+$/u.test(all) ? all : (parts.sort((a, b) => b.length - a.length)[0] ?? '')).slice(
    0,
    24,
  );
}
export type Script = 'han' | 'kana' | 'hangul' | 'latin' | 'cyrillic' | 'thai' | 'arabic' | 'devanagari' | 'other';
export const scriptOf = (s: string): Script =>
  /[ぁ-ヺ]/.test(s)
    ? 'kana'
    : /[가-힣]/.test(s)
      ? 'hangul'
      : /[㐀-鿿]/.test(s)
        ? 'han'
        : /\p{Script=Cyrillic}/u.test(s)
          ? 'cyrillic'
          : /\p{Script=Thai}/u.test(s)
            ? 'thai'
            : /\p{Script=Arabic}/u.test(s)
              ? 'arabic'
              : /\p{Script=Devanagari}/u.test(s)
                ? 'devanagari'
                : /\p{Script=Latin}/u.test(s)
                  ? 'latin'
                  : 'other';
const READS: Record<Lang, Script[]> = {
  zh: ['han'],
  ja: ['kana', 'han'],
  ko: ['hangul'],
  en: ['latin'],
  de: ['latin'],
  fr: ['latin'],
  es: ['latin'],
  it: ['latin'],
  pt: ['latin'],
  ru: ['cyrillic'],
  id: ['latin'],
  th: ['thai'],
  vi: ['latin'],
  nl: ['latin'],
  tr: ['latin'],
  hi: ['devanagari'],
  ms: ['latin'],
  ar: ['arabic'],
  pl: ['latin'],
  sv: ['latin'],
  yue: ['han'],
};
/** Whether speakers of `l` can read the name as it stands. Chinese speakers use Latin nicknames unchanged. */
export const readable = (name: string, l: Lang) => {
  const s = scriptOf(name);
  return READS[l].includes(s) || (l === 'zh' && s === 'latin');
};

const KANA: Record<string, string> = {};
{
  const rows: [string, string][] = [
    ['', 'あいうえお'],
    ['k', 'かきくけこ'],
    ['s', 'さしすせそ'],
    ['t', 'たちつてと'],
    ['n', 'なにぬねの'],
    ['h', 'はひふへほ'],
    ['m', 'まみむめも'],
    ['r', 'らりるれろ'],
    ['g', 'がぎぐげご'],
    ['z', 'ざじずぜぞ'],
    ['d', 'だぢづでど'],
    ['b', 'ばびぶべぼ'],
    ['p', 'ぱぴぷぺぽ'],
  ];
  for (const [c, r] of rows)
    [...r].forEach((k, i) => {
      KANA[k] = c + 'aiueo'[i];
    });
  Object.assign(KANA, {
    し: 'shi',
    ち: 'chi',
    つ: 'tsu',
    ふ: 'fu',
    じ: 'ji',
    ぢ: 'ji',
    づ: 'zu',
    や: 'ya',
    ゆ: 'yu',
    よ: 'yo',
    わ: 'wa',
    を: 'o',
    ん: 'n',
    ゔ: 'vu',
  });
}
const SMALL: Record<string, string> = { ゃ: 'a', ゅ: 'u', ょ: 'o', ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o' };
const hira = (s: string) => s.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
/** はると -> ['ha','ru','to'] */
export function kanaSyllables(name: string): string[] {
  const out: string[] = [];
  let twice = false;
  for (const c of hira(name)) {
    if (c === 'っ') {
      twice = true;
      continue;
    }
    if (c === 'ー') continue;
    if (SMALL[c] && out.length) {
      const p = out.pop()!,
        stem = p.replace(/[aiueo]$/, '');
      out.push(
        /^(sh|ch|j)$/.test(stem) ? stem + SMALL[c] : 'ゃゅょ'.includes(c) ? stem + 'y' + SMALL[c] : stem + SMALL[c],
      );
      continue;
    }
    const k = KANA[c];
    if (k) {
      out.push(twice ? k[0] + k : k);
      twice = false;
    }
  }
  return out;
}
const cap = (s: string) => s.replace(/(^|\s)(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
const JL = ['', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'],
  JV = [
    'a',
    'ae',
    'ya',
    'yae',
    'eo',
    'e',
    'yeo',
    'ye',
    'o',
    'wa',
    'wae',
    'oe',
    'yo',
    'u',
    'wo',
    'we',
    'wi',
    'yu',
    'eu',
    'ui',
    'i',
  ],
  JT = [
    '',
    'k',
    'k',
    'k',
    'n',
    'n',
    'n',
    't',
    'l',
    'k',
    'm',
    'l',
    'l',
    'l',
    'p',
    'l',
    'm',
    'p',
    'p',
    't',
    't',
    'ng',
    't',
    't',
    'k',
    't',
    'p',
    't',
  ];
JL[0] = 'g';
/** 민준 -> Minjun */
/** Саша -> Sasha */
const CYR: Record<string, string> = Object.fromEntries(
  'аa бb вv гg дd еe ёyo жzh зz иi йy кk лl мm нn оo пp рr сs тt уu фf хkh цts чch шsh щsch ъ ыy ь эe юyu яya'
    .split(' ')
    .map(x => [x[0], x.slice(1)]),
);
export const romanCyrillic = (s: string) => cap([...s.toLowerCase()].map(c => CYR[c] ?? c).join(''));
export const romanHangul = (s: string) =>
  [...s]
    .map(c => {
      const n = c.charCodeAt(0) - 0xac00;
      return n < 0 || n > 11171 ? c : JL[Math.floor(n / 588)] + JV[Math.floor((n % 588) / 28)] + JT[n % 28];
    })
    .join('');

const HANGUL_V: Record<string, number> = Object.fromEntries(
  [
    'a',
    'ae',
    'ya',
    'yae',
    'eo',
    'e',
    'yeo',
    'ye',
    'o',
    'wa',
    'wae',
    'oe',
    'yo',
    'u',
    'wo',
    'we',
    'wi',
    'yu',
    'eu',
    'ui',
    'i',
  ].map((v, i) => [v, i]),
);
const HANGUL_L: Record<string, number> = {
  g: 0,
  kk: 1,
  n: 2,
  d: 3,
  tt: 4,
  r: 5,
  m: 6,
  b: 7,
  pp: 8,
  s: 9,
  ss: 10,
  '': 11,
  j: 12,
  jj: 13,
  ch: 14,
  k: 15,
  t: 16,
  p: 17,
  h: 18,
};
const TAIL: Record<string, number> = { '': 0, n: 4, l: 8, m: 16, ng: 21 };
const block = (l: string, v: string, t = '') =>
  String.fromCharCode(0xac00 + HANGUL_L[l] * 588 + HANGUL_V[v] * 28 + TAIL[t]);
/** One Japanese syllable in hangul, as Korean usage writes it (ta -> 타, tsu -> 츠, n joins the syllable before). */
function kanaToHangul(sy: string[]): string {
  let out = '';
  for (const raw of sy) {
    if (raw === 'n') {
      const p = out.charCodeAt(out.length - 1);
      if (p) {
        out = out.slice(0, -1) + String.fromCharCode(p + 4);
        continue;
      }
    }
    const s = raw.replace(/^([a-z])\1/, '$1'),
      m = s.match(/^(sh|ch|ts|[bcdfghjkmnprstvwyz]?)(y?)([aiueo])$/);
    if (!m) continue;
    const L: Record<string, string> = { sh: 's', ch: 'ch', ts: 'ch', f: 'h', v: 'b', w: '', y: '', z: 'j' },
      yy = m[2] || (m[1] === 'sh' && m[3] !== 'i') || m[1] === 'y' ? 'y' : '',
      w = m[1] === 'w' ? 'w' : '';
    const v =
      s === 'su' || s === 'tsu' || s === 'zu'
        ? 'eu'
        : m[1] === 'ch' || m[1] === 'j'
          ? m[3]
          : yy
            ? 'y' + m[3]
            : w + m[3];
    out += block(L[m[1]] ?? m[1], HANGUL_V[v] === undefined ? m[3] : v);
  }
  return out;
}

const HAN: Record<string, string> = Object.fromEntries(
  'a阿 i伊 u乌 e艾 o欧 ka卡 ki基 ku库 ke凯 ko可 sa萨 shi希 su苏 se塞 so索 ta塔 chi奇 tsu兹 te特 to托 na娜 ni妮 nu努 ne奈 no诺 ha哈 hi希 fu芙 he赫 ho霍 ma玛 mi米 mu姆 me梅 mo莫 ya亚 yu由 yo约 ra拉 ri莉 ru鲁 re蕾 ro罗 wa瓦 n恩 ga加 gi吉 gu古 ge格 go戈 za扎 ji吉 zu兹 ze泽 zo佐 da达 de黛 do多 ba芭 bi比 bu布 be贝 bo波 pa帕 pi皮 pu普 pe佩 po波 sha莎 shu修 sho绍 cha恰 chu丘 cho乔 ja嘉 ju茱 jo乔 kya佳 kyu丘 kyo乔 ryu琉 ryo凉 nya妮娅 myu缪 hyu休 gyo乔'
    .split(' ')
    .map(x => {
      const k = x.match(/^[a-z]+/)![0];
      return [k, x.slice(k.length)];
    }),
);
/** ゆうき -> ゆき: other languages do not write Japanese long vowels. */
const short = (sy: string[]) =>
  sy.filter((s, i) => !(i && ((s === 'u' && /[ou]$/.test(sy[i - 1])) || s === sy[i - 1].slice(-1))));
/** はると -> 哈鲁托; long vowels are dropped, n joins as 恩 only when nothing better exists. */
const kanaToHan = (sy: string[]) => {
  const t = short(sy).map(s => HAN[s] ?? HAN[s.replace(/^([a-z])\1/, '$1')] ?? '');
  return t.length > 1 ? t.join('') : '';
};

const INI = /^(zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw]?)(.*)$/;
const PJ: Record<string, string> = {
  a: 'ア',
  o: 'オ',
  e: 'オ',
  ai: 'アイ',
  ei: 'エイ',
  ao: 'アオ',
  ou: 'オウ',
  an: 'アン',
  en: 'エン',
  ang: 'アン',
  eng: 'アン',
  ong: 'オン',
  er: 'アル',
  i: 'イ',
  ia: 'イア',
  ie: 'イエ',
  iao: 'イアオ',
  iu: 'イウ',
  ian: 'イエン',
  in: 'イン',
  iang: 'イアン',
  ing: 'イン',
  iong: 'イオン',
  u: 'ウ',
  ua: 'ウア',
  uo: 'ウオ',
  uai: 'ウアイ',
  ui: 'ウイ',
  uan: 'ウアン',
  un: 'ウン',
  uang: 'ウアン',
  v: 'ユ',
  ve: 'ユエ',
  van: 'ユエン',
  vn: 'ユン',
};
const KROW: Record<string, string> = {
  b: 'バビブベボ',
  p: 'パピプペポ',
  m: 'マミムメモ',
  f: 'ファフィフフェフォ',
  d: 'ダディドゥデド',
  t: 'タティトゥテト',
  n: 'ナニヌネノ',
  l: 'ラリルレロ',
  g: 'ガギグゲゴ',
  k: 'カキクケコ',
  h: 'ハヒフヘホ',
  j: 'ジャジジュジェジョ',
  q: 'チャチチュチェチョ',
  x: 'シャシシュシェショ',
  zh: 'ジャジジュジェジョ',
  ch: 'チャチチュチェチョ',
  sh: 'シャシシュシェショ',
  r: 'ラリルレロ',
  z: 'ザズィズゼゾ',
  c: 'ツァツィツツェツォ',
  s: 'サスィスセソ',
  '': 'アイウエオ',
};
const row = (s: string) => s.match(/.[ァィゥェォャュョ]?/gu)!;
const table = (t: string) =>
  Object.fromEntries(
    t.split(' ').map(x => {
      const k = x.match(/^[a-z]+/)![0];
      return [k, x.slice(k.length)];
    }),
  ) as Record<string, string>;
const ZERO_JA = table(
  'yaヤー yeイェ yaoヤオ youヨウ yanイェン yinイン yangヤン yingイン yongヨン yiイー yoヨー yuユー yueユエ yuanユエン yunユン waワー woウォー waiワイ weiウェイ wanワン wenウェン wangワン wengウォン wuウー',
);
const ZERO_KO = table(
  'ya야 ye예 yao야오 you유 yan옌 yin인 yang양 ying잉 yong융 yi이 yo요 yu위 yue웨 yuan위안 yun윈 wa와 wo워 wai와이 wei웨이 wan완 wen원 wang왕 weng웡 wu우',
);
/** One Mandarin syllable in katakana: tuan -> トゥアン, yu -> ユー */
function pinyinToKana(p: string): string {
  if (ZERO_JA[p]) return ZERO_JA[p];
  const m = p.match(INI)!,
    ini = m[1];
  let f = m[2];
  if (/^[jqx]$/.test(ini) && f.startsWith('u')) f = 'v' + f.slice(1);
  if (f === 'i' && /^(zh|ch|sh|r)$/.test(ini)) return { zh: 'ジー', ch: 'チー', sh: 'シー', r: 'リー' }[ini as 'zh'];
  if (f === 'i' && /^[zcs]$/.test(ini)) return { z: 'ズー', c: 'ツー', s: 'スー' }[ini as 'z'];
  const k = PJ[f] ?? 'ア',
    r = row(KROW[ini] ?? KROW['']);
  if (f[0] === 'v') return r[/^[jqx]$/.test(ini) ? 2 : 1] + (f === 'v' ? 'ー' : k.slice(1));
  const i = 'アイウエオ'.indexOf(k[0]);
  return (r[i] ?? k[0]) + (k.length === 1 ? 'ー' : k.slice(1));
}
const PK: Record<string, string[]> = {
  a: ['a'],
  o: ['o'],
  e: ['eo'],
  ai: ['a', 'i'],
  ei: ['e', 'i'],
  ao: ['a', 'o'],
  ou: ['eo', 'u'],
  an: ['an'],
  en: ['eon'],
  ang: ['ang'],
  eng: ['eong'],
  ong: ['ung'],
  er: ['eol'],
  i: ['i'],
  ia: ['ya'],
  ie: ['ye'],
  iao: ['ya', 'o'],
  iu: ['yu'],
  ian: ['yen'],
  in: ['in'],
  iang: ['yang'],
  ing: ['ing'],
  iong: ['yung'],
  u: ['u'],
  ua: ['wa'],
  uo: ['wo'],
  uai: ['wa', 'i'],
  ui: ['u', 'i'],
  uan: ['wan'],
  un: ['un'],
  uang: ['wang'],
  v: ['wi'],
  ve: ['we'],
  van: ['wen'],
  vn: ['win'],
};
const KI: Record<string, string> = {
  b: 'b',
  p: 'p',
  m: 'm',
  f: 'p',
  d: 'd',
  t: 't',
  n: 'n',
  l: 'r',
  g: 'g',
  k: 'k',
  h: 'h',
  j: 'j',
  q: 'ch',
  x: 's',
  zh: 'j',
  ch: 'ch',
  sh: 's',
  r: 'r',
  z: 'jj',
  c: 'ch',
  s: 'ss',
  '': '',
};
/** One Mandarin syllable in hangul, after the official transcription: tuan -> 투안, zhe -> 저 */
function pinyinToHangul(p: string): string {
  if (ZERO_KO[p]) return ZERO_KO[p];
  const m = p.match(INI)!,
    ini = m[1];
  let f = m[2];
  if (/^[jqx]$/.test(ini) && f.startsWith('u')) f = 'v' + f.slice(1);
  if (f === 'i' && /^(zh|ch|sh|r|z|c|s)$/.test(ini)) return block(KI[ini], 'eu');
  let sy = PK[f] ?? ['eo'];
  if (ini && /^uan$|^uang$|^ua$/.test(f)) sy = ['u', sy[0].slice(1)];
  return sy
    .map((v, i) => {
      const t = v.match(/(ng|n|l)?$/)![0],
        n = v.slice(0, v.length - t.length);
      return block(i ? '' : KI[ini], /^[jqx]|^zh|^ch/.test(ini) && n[0] === 'y' && i === 0 ? n.slice(1) || n : n, t);
    })
    .join('');
}
const parts = (name: string) => name.match(/[㐀-鿿]|[^㐀-鿿]+/g) ?? [];
const han = (name: string, f: (p: string) => string, sep = '') => {
  const o = parts(name).map(x => {
    const p = pinyinOf(x);
    return p ? f(p) : x.trim();
  });
  return o.every(Boolean) ? o.join(sep) : undefined;
};

/** How speakers of `to` write the sound of `name`. `undefined`: rules cannot know, ask the model (or the person). `owner`: the language the name comes from. */
export function soundIn(name: string, owner: Lang, to: Lang): string | undefined {
  if (readable(name, to)) return name;
  const s = scriptOf(name),
    latin = READS[to][0] === 'latin';
  if (s === 'kana' && !/[㐀-鿿]/.test(name)) {
    const sy = kanaSyllables(name);
    if (!sy.length) return undefined;
    return latin
      ? cap(sy.join('').replace(/ou/g, 'o').replace(/uu/g, 'u'))
      : to === 'ko'
        ? kanaToHangul(short(sy)) || undefined
        : to === 'zh'
          ? kanaToHan(sy) || undefined
          : undefined;
  }
  if (s === 'hangul') return latin ? cap(romanHangul(name)) : undefined;
  if (s === 'cyrillic') return latin ? romanCyrillic(name) : undefined;
  if (s === 'han' && owner !== 'ja')
    return latin
      ? (() => {
          const w = han(name, p => p.replace(/v/g, 'yu'), '\u0001');
          return w && cap(w.replace(/\u0001(?=[A-Z])|(?<=[A-Z])\u0001/g, ' ').replace(/\u0001/g, ''));
        })()
      : to === 'ko'
        ? han(name, pinyinToHangul)
        : to === 'ja'
          ? han(name, pinyinToKana)
          : undefined;
  return undefined;
}
/** Japanese speakers see Chinese characters but cannot say them the Chinese way; the voice needs kana. */
export const voiceIn = (name: string, owner: Lang, to: Lang) =>
  to === 'ja' && scriptOf(name) === 'han' && owner !== 'ja'
    ? (han(name, pinyinToKana) ?? name)
    : soundIn(name, owner, to);

/** Any script in rough Latin letters, for comparing how two words sound. */
const roman = (s: string) =>
  [...s.matchAll(/[\u3041-\u30ff]+|[\uac00-\ud7a3]+|[\u3400-\u9fff]|\p{Script=Cyrillic}+|[\p{Script=Latin}]+/gu)]
    .map(([x]) =>
      scriptOf(x) === 'kana'
        ? kanaSyllables(x).join('')
        : scriptOf(x) === 'hangul'
          ? romanHangul(x)
          : scriptOf(x) === 'han'
            ? (pinyinOf(x) ?? '')
            : scriptOf(x) === 'cyrillic'
              ? romanCyrillic(x)
              : x,
    )
    .join('')
    .toLowerCase();
const fold = (s: string) =>
  roman(s)
    .replace(/l/g, 'r')
    .replace(/sh|zh|ch|ts|[jqxzc]/g, 's')
    .replace(/[bp]/g, 'b')
    .replace(/[dt]/g, 't')
    .replace(/[gk]/g, 'k')
    .replace(/[fh]/g, 'h')
    .replace(/[uo]+/g, 'o')
    .replace(/(.)\1+/g, '$1');
/** 0..1: how much two words sound alike, whatever they are written in. 哈鲁特 ~ はると, but not そう ~ はると. */
export function alike(a: string, b: string): number {
  const x = fold(a),
    y = fold(b);
  if (!x || !y) return 0;
  let p = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i++) {
    const c = [i];
    for (let j = 1; j <= y.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + +(x[i - 1] !== y[j - 1]));
    p = c;
  }
  return 1 - p[y.length] / Math.max(x.length, y.length);
}
const rough = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/ph/g, 'f')
    .replace(/ck|c(?![eiy])|q/g, 'k')
    .replace(/c/g, 's')
    .replace(/z/g, 's')
    .replace(/y|j(?=$)/g, 'i')
    .replace(/w/g, 'v')
    .replace(/(?<=.)h/g, '')
    .replace(/(.)\1+/g, '$1')
    .replace(/(?<=..)e$/, '');
/** Lukas / Lucas, Sara / Sarah: spellings of the same sound. */
export const sameSound = (a: string, b: string) => a.length > 2 && b.length > 2 && rough(a) === rough(b);
