// Short reactions in a conversation between two people, judged by what they do there rather than by how long they are.
//
// A listener's "mm", "yeah", 네 or うん while the other talks, and an "oh" or "wow" at what was said, work through their timing
// and their sound: the original carries that at once, and a translated voice a second later repeats what was already understood
// and lands on the next sentence. Their caption still says what they meant. But the same words can carry information the other
// person needs: a "yes" that answers their question, or a "really?" that asks. Those are still spoken. So are negations and
// anything with content ("wait a moment"), which are not in these lists. Research notes 2026-12-20 (backlog §6): in a
// Chinese–Korean call 13 of 160 pieces were such reactions; the owner kept them in the original after listening.

/** listening and agreeing: "I hear you", "right" (language-specific words are fine, the caption says what they mean) */
const ACK = [
  'mm+',
  'm+-?h?m+',
  'uh-?huh',
  'yeah',
  'yep',
  'yes',
  'ok',
  'okay',
  'right',
  'sure',
  'true',
  'exactly',
  'i see',
  '嗯+',
  '对+',
  '是+',
  '是的',
  '好+',
  '好的',
  '行',
  '没错',
  '对的',
  '确实',
  'うん+',
  'はい',
  'ええ',
  'そう',
  'そうそう',
  'そうだね',
  'そうですね',
  'なるほど',
  'たしかに',
  '確かに',
  '네+',
  '넵',
  '응+',
  '예',
  '맞아요?',
  '그쵸',
  '그렇죠',
  '그래요?',
  '그니까요?',
  '좋아요?',
  '그럼요?',
  'sí',
  'si',
  'vale',
  'claro',
  'ajá',
  'aja',
  'ya',
  'exacto',
  'órale',
  'orale',
  'bueno',
  'да',
  'ага',
  'угу',
  'ну да',
  'понятно',
  'ясно',
  'точно',
  'ок',
  'ค่ะ',
  'คะ',
  'ครับ',
  'อือ',
  'อืม',
  'ใช่',
  'โอเค',
  'ừ+',
  'vâng',
  'dạ',
  'ờ',
  'đúng',
  'iya',
  'ya',
  'oke',
  'sip',
  'betul',
  'oui',
  'ouais',
  "d'accord",
  'ja',
  'genau',
  'stimmt',
  'sim',
  'é',
  'tá',
  'certo',
];
/** a reaction to what was said: surprise, delight, sympathy */
const WOW = [
  'oh+',
  'ah+',
  'wow+',
  'whoa',
  'ooh+',
  'aw+',
  '哇+',
  '哦+',
  '啊+',
  '噢+',
  '哎呀',
  '天哪',
  '真的',
  'へえ+',
  'へー',
  'おお+',
  'わあ+',
  'すごい',
  'まじ',
  'マジ',
  'ほんと',
  '本当',
  '와+',
  '오+',
  '우와',
  '헐',
  '대박',
  '진짜',
  '정말',
  '아+',
  'guau',
  'órale',
  'ándale',
  'no manches',
  'qué padre',
  'ay',
  'ого',
  'вау',
  'ух ты',
  'ой',
  'ว้าว',
  'โห',
  'จริง',
  'ôi',
  'trời',
  'wow',
  'wah',
  'waduh',
  'astaga',
];
const word = (w: string) => `(?:${w})`;
const RUN = (l: string[]) =>
  new RegExp(`^(?:[\\s.,!~～…、。，！ー-]*(?:${l.map(word).join('|')}))+[\\s.,!~～…、。，！ー-]*$`, 'iu');
const ACK_RE = RUN(ACK),
  WOW_RE = RUN(WOW);

/** Does it ask something? Punctuation first; recognisers write it. A few particles for when they do not. */
export function asks(text: string): boolean {
  const t = text.trim();
  return (
    /[?？]\s*$/.test(t) ||
    /(?:吗|呢|吧|么)[。.!！]?$/.test(t) ||
    /(?:か|の)[。.]?$/.test(t) ||
    /(?:까|니|냐|나요|래요?)[.。]?$/.test(t) ||
    /(?:ไหม|มั้ย|เหรอ|หรอ)$/.test(t) ||
    /\b(?:không|chưa|hả)$/i.test(t)
  );
}

export interface Before {
  who: string;
  text: string;
  at: number;
}
/**
 * Whether a piece is a reaction whose original was enough: only captioned, never spoken again. `history` is what was said
 * before it in the call, oldest first; `listener` is the other person.
 */
export function reaction(
  text: string,
  sec: number,
  speaker: string,
  listener: string,
  history: Before[],
  now = Date.now(),
): 'ack' | 'wow' | undefined {
  const t = text.trim();
  if (!t || t.length > 40 || sec > 2.5 || asks(t)) return undefined; // "really?" asks
  const kind = ACK_RE.test(t) ? 'ack' : WOW_RE.test(t) ? 'wow' : undefined;
  if (!kind) return undefined;
  // a "yes" right after the other person's question answers it: they need that, in a voice
  if (kind === 'ack')
    for (let i = history.length - 1; i >= 0; i--) {
      const h = history[i];
      if (h.who === speaker) break; // they already answered, or talked on
      if (h.who === listener) {
        if (asks(h.text) && now - h.at < 10e3) return undefined;
        break;
      }
    }
  return kind;
}
