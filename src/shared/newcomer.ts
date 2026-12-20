// Somebody new needs neither to think of a name nor to choose a language before they can talk (docs/research/35-first-join.md).
// The language is the first one this device lists that we know; the name is a friendly animal in that language, the same for an identity every time.
import { isLang, speechUnits, type Lang } from './langs.ts';

/** Language tags as devices give them ("zh-Hans-CN", "pt-BR", "in") to the first language we know; old and regional codes included. */
export function guessLang(tags: readonly string[], fallback: Lang = 'en'): Lang {
  for (const raw of tags) {
    const t = String(raw ?? '')
        .trim()
        .toLowerCase()
        .replace(/_/g, '-'),
      p = t.split('-'),
      // Cantonese written as such; Chinese of any script and region otherwise. "in" is what old Android says for Indonesian.
      c = p[0] === 'zh' && p.includes('yue') ? 'yue' : p[0] === 'in' ? 'id' : p[0];
    if (isLang(c)) return c;
  }
  return fallback;
}

// Animals that are friendly in every language here. Left out on purpose: those that are insults or have bad associations somewhere
// (pig, dog, monkey, donkey, turtle, fox, owl, bear, deer, otter, alpaca, rabbit, zebra, peacock, whale). Native speakers should still look at it.
const ANIMALS: Record<Lang, readonly string[]> = {
  zh: ['熊猫', '考拉', '海豚', '企鹅', '松鼠', '天鹅', '火烈鸟', '长颈鹿'],
  yue: ['熊貓', '樹熊', '海豚', '企鵝', '松鼠', '天鵝', '火烈鳥', '長頸鹿'],
  en: ['Panda', 'Koala', 'Dolphin', 'Penguin', 'Squirrel', 'Swan', 'Flamingo', 'Giraffe'],
  ja: ['パンダ', 'コアラ', 'イルカ', 'ペンギン', 'リス', 'ハクチョウ', 'フラミンゴ', 'キリン'],
  ko: ['판다', '코알라', '돌고래', '펭귄', '다람쥐', '백조', '플라밍고', '기린'],
  de: ['Panda', 'Koala', 'Delfin', 'Pinguin', 'Eichhörnchen', 'Schwan', 'Flamingo', 'Giraffe'],
  fr: ['Panda', 'Koala', 'Dauphin', 'Pingouin', 'Écureuil', 'Cygne', 'Flamant', 'Girafe'],
  es: ['Panda', 'Koala', 'Delfín', 'Pingüino', 'Ardilla', 'Cisne', 'Flamenco', 'Jirafa'],
  it: ['Panda', 'Koala', 'Delfino', 'Pinguino', 'Scoiattolo', 'Cigno', 'Fenicottero', 'Giraffa'],
  pt: ['Panda', 'Coala', 'Golfinho', 'Pinguim', 'Esquilo', 'Cisne', 'Flamingo', 'Girafa'],
  ru: ['Панда', 'Коала', 'Дельфин', 'Пингвин', 'Белка', 'Лебедь', 'Фламинго', 'Жираф'],
  id: ['Panda', 'Koala', 'Lumba-lumba', 'Penguin', 'Tupai', 'Angsa', 'Flamingo', 'Jerapah'],
  ms: ['Panda', 'Koala', 'Lumba-lumba', 'Penguin', 'Tupai', 'Angsa', 'Flamingo', 'Zirafah'],
  th: ['แพนด้า', 'โคอาลา', 'โลมา', 'เพนกวิน', 'กระรอก', 'หงส์', 'ฟลามิงโก', 'ยีราฟ'],
  vi: ['Gấu trúc', 'Gấu túi', 'Cá heo', 'Chim cánh cụt', 'Sóc', 'Thiên nga', 'Hồng hạc', 'Hươu cao cổ'],
  nl: ['Panda', 'Koala', 'Dolfijn', 'Pinguïn', 'Eekhoorn', 'Zwaan', 'Flamingo', 'Giraf'],
  tr: ['Panda', 'Koala', 'Yunus', 'Penguen', 'Sincap', 'Kuğu', 'Flamingo', 'Zürafa'],
  hi: ['पांडा', 'कोआला', 'डॉल्फ़िन', 'पेंगुइन', 'गिलहरी', 'हंस', 'फ्लेमिंगो', 'जिराफ़'],
  ar: ['باندا', 'كوالا', 'دلفين', 'بطريق', 'سنجاب', 'بجعة', 'فلامنغو', 'زرافة'],
  pl: ['Panda', 'Koala', 'Delfin', 'Pingwin', 'Wiewiórka', 'Łabędź', 'Flaming', 'Żyrafa'],
  sv: ['Panda', 'Koala', 'Delfin', 'Pingvin', 'Ekorre', 'Svan', 'Flamingo', 'Giraff'],
};
/** The name somebody has until they choose one: the same for one identity in one language, and different for most people in a call. */
export function defaultName(lang: Lang, pk: string): string {
  const list = ANIMALS[lang] ?? ANIMALS.en,
    n = parseInt(pk.slice(0, 8), 16) || 0;
  return list[n % list.length];
}
/** Whether a name is still one of those given, in any language: then the person has not chosen one yet. */
export const isDefaultName = (name: string) => Object.values(ANIMALS).some(l => l.includes(name.trim()));
/** The language somebody's last sentences were recognised in, when it is not one they hear or learn: the device's languages were a guess. */
export function spokenOther(
  lines: { who: string; live: boolean; lang?: Lang; text: string }[],
  me: { pk: string; hears: Lang[]; learning: Lang[] },
): Lang | undefined {
  const mine = lines.filter(l => l.who === me.pk && !l.live && l.lang && speechUnits(l.text) >= 4).slice(-3);
  if (mine.length < 3) return undefined;
  const l = mine[0].lang!;
  return mine.every(x => x.lang === l) && l !== me.hears[0] && !me.learning.includes(l) ? l : undefined;
}
