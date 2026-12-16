// Greetings are said in every call and small models trip over them ("こんばんは" -> "晚安"). Exact matches use these instead; everything else goes to the model.
import type { Lang } from './langs.ts';
const ROWS: Partial<Record<Lang, string[]>>[] = [
  // first entry of each list is the translation, the rest are only recognised
  {
    zh: ['晚上好'],
    ja: ['こんばんは', '今晩は'],
    en: ['Good evening'],
    ko: ['좋은 저녁이에요'],
    de: ['Guten Abend'],
    fr: ['Bonsoir'],
    es: ['Buenas noches'],
    it: ['Buonasera'],
    pt: ['Boa noite'],
    ru: ['Добрый вечер'],
    id: ['Selamat malam'],
    th: ['สวัสดีตอนเย็น'],
    vi: ['Chào buổi tối'],
  },
  {
    zh: ['早上好', '早安'],
    ja: ['おはよう', 'おはようございます'],
    en: ['Good morning'],
    ko: ['좋은 아침이에요', '좋은 아침'],
    de: ['Guten Morgen'],
    fr: ['Bonjour'],
    es: ['Buenos días'],
    it: ['Buongiorno'],
    pt: ['Bom dia'],
    ru: ['Доброе утро'],
    id: ['Selamat pagi'],
    th: ['อรุณสวัสดิ์'],
    vi: ['Chào buổi sáng'],
  },
  {
    zh: ['晚安'],
    ja: ['おやすみ', 'おやすみなさい'],
    en: ['Good night'],
    ko: ['잘 자요', '안녕히 주무세요', '잘 자'],
    de: ['Gute Nacht'],
    fr: ['Bonne nuit'],
    es: ['Que descanses'],
    it: ['Buonanotte'],
    pt: ['Durma bem'],
    ru: ['Спокойной ночи'],
    id: ['Selamat tidur'],
    th: ['ราตรีสวัสดิ์', 'ฝันดี'],
    vi: ['Chúc ngủ ngon'],
  },
  {
    zh: ['你好', '您好', '大家好'],
    ja: ['こんにちは'],
    en: ['Hello', 'Hi', 'Hey', 'Hi there', 'Hello there'],
    ko: ['안녕하세요', '안녕'],
    de: ['Hallo'],
    fr: ['Salut'],
    es: ['Hola'],
    it: ['Ciao'],
    pt: ['Olá', 'Oi'],
    ru: ['Привет', 'Здравствуйте', 'Всем привет'],
    id: ['Halo', 'Hai'],
    th: ['สวัสดี', 'สวัสดีครับ', 'สวัสดีค่ะ', 'หวัดดี'],
    vi: ['Xin chào', 'Chào bạn', 'Chào mọi người'],
  },
  {
    zh: ['谢谢', '谢谢你', '谢谢大家', '多谢'],
    ja: ['ありがとう', 'ありがとうございます'],
    en: ['Thank you', 'Thanks', 'Thanks a lot'],
    ko: ['고마워요', '감사합니다', '고마워'],
    de: ['Danke', 'Vielen Dank'],
    fr: ['Merci', 'Merci beaucoup'],
    es: ['Gracias', 'Muchas gracias'],
    it: ['Grazie', 'Grazie mille'],
    pt: ['Obrigado', 'Obrigada'],
    ru: ['Спасибо', 'Большое спасибо'],
    id: ['Terima kasih', 'Makasih'],
    th: ['ขอบคุณ', 'ขอบคุณครับ', 'ขอบคุณค่ะ', 'ขอบคุณมาก'],
    vi: ['Cảm ơn', 'Cảm ơn bạn', 'Cảm ơn nhiều'],
  },
  {
    zh: ['再见', '拜拜'],
    ja: ['またね', 'じゃあね', 'バイバイ', 'さようなら'],
    en: ['Bye', 'Bye bye', 'Goodbye', 'See you'],
    ko: ['잘 가요', '안녕히 가세요', '잘 가'],
    de: ['Tschüss'],
    fr: ['Au revoir'],
    es: ['Adiós'],
    it: ['Arrivederci'],
    pt: ['Tchau'],
    ru: ['Пока', 'До свидания'],
    id: ['Dadah', 'Sampai jumpa'],
    th: ['บ๊ายบาย', 'ลาก่อน'],
    vi: ['Tạm biệt', 'Bye nhé'],
  },
  {
    zh: ['辛苦了'],
    ja: ['お疲れ様', 'お疲れ様です', 'お疲れさま', 'お疲れさまです', 'お疲れ様でした'],
    en: ['Good work today'],
    ko: ['수고하셨어요', '수고하셨습니다', '수고했어'],
  },
];
const norm = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]/gu, '');
const IDX = new Map<string, Partial<Record<Lang, string[]>>>();
for (const r of ROWS) for (const l of Object.values(r)) for (const p of l) if (!IDX.has(norm(p))) IDX.set(norm(p), r);
export function phrase(text: string, to: Lang): string | undefined {
  if (text.length > 24) return undefined;
  const p = IDX.get(norm(text))?.[to]?.[0];
  return p && p + (to === 'zh' || to === 'ja' ? '。' : to === 'th' ? '' : '.');
}
