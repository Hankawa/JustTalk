// Languages JustTalk can hear, translate and speak. Every entry is covered by all three model stages.
export type Lang = 'zh' | 'en' | 'ja' | 'ko' | 'de' | 'fr' | 'es' | 'it' | 'pt' | 'ru' | 'id' | 'th' | 'vi';
export interface LangInfo {
  code: Lang;
  native: string;
  zh: string;
  tts: string;
  cjk: boolean;
  /** verb-final: translate whole sentences rather than clauses */ verbFinal: boolean;
  sample: string;
  enrol: string;
  /** spoken by the second voice model; the first one does not know this language */
  world?: true;
}
export const LANGS: LangInfo[] = [
  {
    code: 'zh',
    native: '中文',
    zh: '中文',
    tts: 'Chinese',
    cjk: true,
    verbFinal: false,
    sample: '你好，很高兴认识你。今天我们随便聊聊吧，最近过得怎么样？',
    enrol:
      '大家好，这是我平时说话的声音。今天天气不错，我刚喝完一杯咖啡，心情挺好的。你们最近都在忙些什么呢？有空的话，我们一起聊聊天吧！',
  },
  {
    code: 'en',
    native: 'English',
    zh: '英语',
    tts: 'English',
    cjk: false,
    verbFinal: false,
    sample: "Hi, it's nice to meet you. Let's just have a relaxed chat today. How have you been lately?",
    enrol:
      "Hi everyone, this is what I normally sound like. It's a lovely day, and I've just finished a cup of coffee, so I'm in a pretty good mood. What have you all been up to lately? If you have some time, let's talk!",
  },
  {
    code: 'ja',
    native: '日本語',
    zh: '日语',
    tts: 'Japanese',
    cjk: true,
    verbFinal: true,
    sample: 'こんにちは、はじめまして。今日は気軽にお話ししましょう。最近はどうですか？',
    enrol:
      'みなさん、こんにちは。これが私の普段の声です。今日はいい天気で、さっきコーヒーを飲んだので、とても気分がいいです。最近はどんなことをしていますか？時間があったら、一緒に話しましょう！',
  },
  {
    code: 'ko',
    native: '한국어',
    zh: '韩语',
    tts: 'Korean',
    cjk: false,
    verbFinal: true,
    sample: '안녕하세요, 만나서 반가워요. 오늘은 편하게 이야기해요. 요즘 어떻게 지내세요?',
    enrol:
      '여러분 안녕하세요, 이게 제 평소 목소리예요. 오늘 날씨도 좋고 방금 커피도 마셔서 기분이 참 좋네요. 다들 요즘 어떻게 지내세요? 시간 되면 같이 이야기해요!',
  },
  {
    code: 'de',
    native: 'Deutsch',
    zh: '德语',
    tts: 'German',
    cjk: false,
    verbFinal: false,
    sample: 'Hallo, schön dich kennenzulernen. Lass uns heute einfach entspannt plaudern. Wie geht es dir so?',
    enrol:
      'Hallo zusammen, so klinge ich normalerweise. Heute ist schönes Wetter, ich habe gerade einen Kaffee getrunken und bin richtig gut gelaunt. Was macht ihr denn so in letzter Zeit? Wenn ihr Zeit habt, lasst uns reden!',
  },
  {
    code: 'fr',
    native: 'Français',
    zh: '法语',
    tts: 'French',
    cjk: false,
    verbFinal: false,
    sample:
      'Bonjour, ravi de te rencontrer. On va juste discuter tranquillement aujourd’hui. Comment vas-tu ces derniers temps ?',
    enrol:
      'Bonjour à tous, voici ma voix de tous les jours. Il fait beau aujourd’hui, je viens de boire un café et je suis de très bonne humeur. Qu’est-ce que vous faites en ce moment ? Si vous avez le temps, parlons un peu !',
  },
  {
    code: 'es',
    native: 'Español',
    zh: '西班牙语',
    tts: 'Spanish',
    cjk: false,
    verbFinal: false,
    sample: 'Hola, encantado de conocerte. Hoy vamos a charlar tranquilamente. ¿Cómo te ha ido últimamente?',
    enrol:
      'Hola a todos, esta es mi voz de siempre. Hoy hace buen tiempo, acabo de tomarme un café y estoy de muy buen humor. ¿Qué habéis hecho últimamente? Si tenéis un rato, ¡vamos a charlar!',
  },
  {
    code: 'it',
    native: 'Italiano',
    zh: '意大利语',
    tts: 'Italian',
    cjk: false,
    verbFinal: false,
    sample: 'Ciao, piacere di conoscerti. Oggi facciamo due chiacchiere in tranquillità. Come stai ultimamente?',
    enrol:
      'Ciao a tutti, questa è la mia voce di sempre. Oggi è una bella giornata, ho appena bevuto un caffè e sono di ottimo umore. Che cosa state facendo in questo periodo? Se avete tempo, parliamo un po’!',
  },
  {
    code: 'pt',
    native: 'Português',
    zh: '葡萄牙语',
    tts: 'Portuguese',
    cjk: false,
    verbFinal: false,
    sample: 'Olá, prazer em conhecer você. Hoje vamos só conversar com calma. Como você tem passado?',
    enrol:
      'Olá a todos, esta é a minha voz de sempre. Hoje o dia está bonito, acabei de tomar um café e estou de muito bom humor. O que vocês têm feito ultimamente? Se tiverem tempo, vamos conversar!',
  },
  {
    code: 'ru',
    native: 'Русский',
    zh: '俄语',
    tts: 'Russian',
    cjk: false,
    verbFinal: false,
    sample:
      'Привет, приятно познакомиться. Давай сегодня просто спокойно поболтаем. Как у тебя дела в последнее время?',
    enrol:
      'Всем привет, вот так я обычно говорю. Сегодня хорошая погода, утро началось с чашки кофе, и настроение отличное. Чем вы занимаетесь в последнее время? Если есть время, давайте поговорим!',
  },
  {
    code: 'id',
    native: 'Indonesia',
    zh: '印尼语',
    tts: 'Indonesian',
    cjk: false,
    verbFinal: false,
    sample:
      'Hai, senang berkenalan denganmu. Hari ini kita ngobrol santai saja, ya. Bagaimana kabarmu akhir-akhir ini?',
    enrol:
      'Halo semuanya, beginilah suara saya sehari-hari. Hari ini cuacanya cerah, saya baru saja minum secangkir kopi, jadi suasana hati saya sedang bagus. Kalian sedang sibuk apa akhir-akhir ini? Kalau ada waktu, ayo kita ngobrol!',
    world: true,
  },
  {
    code: 'th',
    native: 'ไทย',
    zh: '泰语',
    tts: 'Thai',
    cjk: false,
    verbFinal: false,
    sample: 'สวัสดี ยินดีที่ได้รู้จักนะ วันนี้มาคุยกันสบาย ๆ ดีกว่า ช่วงนี้เป็นยังไงบ้าง',
    enrol:
      'สวัสดีทุกคน นี่คือเสียงพูดปกติของฉัน วันนี้อากาศดี เพิ่งดื่มกาแฟไปหนึ่งแก้ว เลยอารมณ์ดีเป็นพิเศษ ช่วงนี้ทุกคนทำอะไรกันอยู่บ้าง ถ้ามีเวลาว่าง เรามาคุยกันเถอะ',
    world: true,
  },
  {
    code: 'vi',
    native: 'Tiếng Việt',
    zh: '越南语',
    tts: 'Vietnamese',
    cjk: false,
    verbFinal: false,
    sample: 'Chào bạn, rất vui được làm quen. Hôm nay mình cứ nói chuyện thoải mái nhé. Dạo này bạn thế nào?',
    enrol:
      'Chào mọi người, đây là giọng nói hằng ngày của mình. Hôm nay trời đẹp, mình vừa uống xong một ly cà phê nên tâm trạng rất tốt. Dạo này mọi người đang bận gì thế? Nếu có thời gian thì cùng trò chuyện nhé!',
    world: true,
  },
];
export const LANG: Record<Lang, LangInfo> = Object.fromEntries(LANGS.map(l => [l.code, l])) as Record<Lang, LangInfo>;
export const isLang = (x: unknown): x is Lang => typeof x === 'string' && x in LANG;
/** Script-based language guess. Unambiguous for kana, hangul, Thai and Cyrillic; Han-only text is reported as Chinese. */
export function scriptLang(text: string): Lang | undefined {
  if (/[぀-ヿ]/.test(text)) return 'ja';
  if (/[가-힯]/.test(text)) return 'ko';
  if (/[㐀-鿿]/.test(text)) return 'zh';
  if (/[\u0e00-\u0e7f]/.test(text)) return 'th';
  if (/[\u0400-\u04ff]/.test(text)) return 'ru';
  return undefined;
}
/** Rough length in "spoken units" (characters for CJK, ~words*2.4 otherwise): drives duration limits. */
export function speechUnits(text: string): number {
  const cjk = (text.match(/[぀-ヿ㐀-鿿가-힯]/g) || []).length;
  const rest = text.replace(/[぀-ヿ㐀-鿿가-힯]/g, ' '),
    digits = (rest.match(/\p{N}/gu) || []).length;
  const thai = (rest.match(/[\u0e00-\u0e7f]/g) || []).length; // written without spaces: about three signs per syllable
  let n = cjk + digits * 1.7 + thai * 0.32; // digits are read out one by one
  for (const w of rest.replace(/[\u0e00-\u0e7f]+/g, ' ').match(/\p{L}+/gu) || [])
    n += Math.max(w.length < 3 ? 1.6 : 2.4, w.length * 0.42);
  return n;
}
