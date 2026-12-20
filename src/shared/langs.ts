// Languages JustTalk can hear, translate and speak. Every entry is covered by all three model stages; docs/research/27 says which ones are measured how.
export type Lang =
  | 'zh'
  | 'en'
  | 'ja'
  | 'ko'
  | 'de'
  | 'fr'
  | 'es'
  | 'it'
  | 'pt'
  | 'ru'
  | 'id'
  | 'th'
  | 'vi'
  | 'nl'
  | 'tr'
  | 'hi'
  | 'ms'
  | 'ar'
  | 'pl'
  | 'sv'
  | 'yue';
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
  /** offered to try: recognition and the voice are clearly weaker than in the others (docs/research/27-more-languages.md) */
  beta?: true;
  /** written right to left */
  rtl?: true;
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
  {
    code: 'nl',
    native: 'Nederlands',
    zh: '荷兰语',
    tts: 'Dutch',
    cjk: false,
    verbFinal: false,
    sample: 'Hoi, leuk je te ontmoeten. Laten we vandaag gewoon lekker kletsen. Hoe gaat het de laatste tijd met je?',
    enrol:
      'Hallo allemaal, zo klink ik normaal. Het is mooi weer vandaag en ik heb net een kop koffie gedronken, dus ik ben in een goed humeur. Waar zijn jullie de laatste tijd mee bezig? Als jullie tijd hebben, laten we even praten!',
    world: true,
  },
  {
    code: 'tr',
    native: 'Türkçe',
    zh: '土耳其语',
    tts: 'Turkish',
    cjk: false,
    verbFinal: true,
    sample: 'Merhaba, tanıştığıma memnun oldum. Bugün rahat rahat sohbet edelim. Son zamanlarda nasılsın?',
    enrol:
      'Herkese merhaba, normalde sesim böyle. Bugün hava çok güzel, az önce bir fincan kahve içtim, o yüzden keyfim yerinde. Son zamanlarda neler yapıyorsunuz? Vaktiniz varsa biraz sohbet edelim!',
    world: true,
  },
  {
    code: 'hi',
    native: 'हिन्दी',
    zh: '印地语',
    tts: 'Hindi',
    cjk: false,
    verbFinal: true,
    sample: 'नमस्ते, आपसे मिलकर अच्छा लगा। आज आराम से बातें करते हैं। आजकल आप कैसे हैं?',
    enrol:
      'सबको नमस्ते, मेरी आवाज़ आम तौर पर ऐसी ही होती है। आज मौसम बहुत अच्छा है, मैंने अभी एक कप कॉफ़ी पी है, इसलिए मेरा मूड अच्छा है। आजकल आप सब क्या कर रहे हैं? अगर समय हो तो चलिए बातें करते हैं!',
    world: true,
  },
  {
    code: 'ms',
    native: 'Melayu',
    zh: '马来语',
    tts: 'Malay',
    cjk: false,
    verbFinal: false,
    sample: 'Hai, gembira dapat berkenalan dengan awak. Hari ini kita borak santai saja, ya. Apa khabar awak sekarang?',
    enrol:
      'Hai semua, beginilah suara saya biasanya. Cuaca hari ini cerah, saya baru sahaja minum secawan kopi, jadi saya rasa gembira. Awak semua sibuk buat apa sekarang? Kalau ada masa, jom kita berbual!',
    world: true,
  },
  {
    code: 'ar',
    native: 'العربية',
    zh: '阿拉伯语',
    tts: 'Arabic',
    cjk: false,
    verbFinal: false,
    sample: 'مرحبًا، سعيد بالتعرف عليك. لنتحدث اليوم براحة. كيف حالك هذه الأيام؟',
    enrol:
      'مرحبًا بالجميع، هكذا يبدو صوتي عادةً. الجو جميل اليوم، وقد شربت للتو فنجان قهوة، لذلك مزاجي جيد جدًا. ماذا تفعلون هذه الأيام؟ إذا كان لديكم وقت، فلنتحدث!',
    world: true,
    beta: true,
    rtl: true,
  },
  {
    code: 'pl',
    native: 'Polski',
    zh: '波兰语',
    tts: 'Polish',
    cjk: false,
    verbFinal: false,
    sample: 'Cześć, miło cię poznać. Pogadajmy dziś na luzie. Co u ciebie ostatnio słychać?',
    enrol:
      'Cześć wszystkim, tak zwykle brzmi mój głos. Dziś jest piękna pogoda, a do tego piję pyszną kawę, więc mam świetny humor. Czym się ostatnio zajmujecie? Jeśli macie czas, porozmawiajmy!',
    world: true,
    beta: true,
  },
  {
    code: 'sv',
    native: 'Svenska',
    zh: '瑞典语',
    tts: 'Swedish',
    cjk: false,
    verbFinal: false,
    sample: 'Hej, trevligt att träffas. Vi tar det lugnt och pratar lite i dag. Hur har du haft det på sistone?',
    enrol:
      'Hej allihop, så här låter jag vanligtvis. Det är fint väder i dag och jag har precis druckit en kopp kaffe, så jag är på gott humör. Vad har ni hållit på med på sistone? Om ni har tid kan vi prata en stund!',
    world: true,
    beta: true,
  },
  {
    // what people say, not what FLEURS writes: docs/research/28-voice-drift.md
    code: 'yue',
    native: '粵語',
    zh: '粤语',
    tts: 'Cantonese',
    cjk: true,
    verbFinal: false,
    sample: '你好，好高興識到你。今日我哋隨便傾吓偈啦，最近點呀？',
    enrol:
      '大家好，呢個係我平時講嘢嘅聲。今日天氣唔錯，我啱啱飲咗杯咖啡，心情幾好。你哋最近忙緊啲咩呀？得閒嘅話，一齊傾吓偈啦！',
    world: true,
    beta: true,
  },
];
export const LANG: Record<Lang, LangInfo> = Object.fromEntries(LANGS.map(l => [l.code, l])) as Record<Lang, LangInfo>;
export const isLang = (x: unknown): x is Lang => typeof x === 'string' && x in LANG;
/** Languages so close that the recogniser takes one for the other: somebody who speaks only one of them means that one. */
export const NEAR: Partial<Record<Lang, Lang>> = { ms: 'id', id: 'ms', yue: 'zh', zh: 'yue' };
/** Script-based language guess. Unambiguous for kana, hangul, Thai, Cyrillic, Arabic and Devanagari; Han-only text is reported as Chinese. */
export function scriptLang(text: string): Lang | undefined {
  if (/[぀-ヿ]/.test(text)) return 'ja';
  if (/[가-힯]/.test(text)) return 'ko';
  if (/[㐀-鿿]/.test(text)) return 'zh';
  if (/[\u0e00-\u0e7f]/.test(text)) return 'th';
  if (/[\u0400-\u04ff]/.test(text)) return 'ru';
  if (/[\u0600-\u06ff\u0750-\u077f]/.test(text)) return 'ar';
  if (/[\u0900-\u097f]/.test(text)) return 'hi';
  return undefined;
}
/** Rough length in "spoken units" (characters for CJK, ~words*2.4 otherwise): drives duration limits. */
export function speechUnits(text: string): number {
  const cjk = (text.match(/[぀-ヿ㐀-鿿가-힯]/g) || []).length;
  const rest = text.replace(/[぀-ヿ㐀-鿿가-힯]/g, ' '),
    digits = (rest.match(/\p{N}/gu) || []).length;
  const thai = (rest.match(/[\u0e00-\u0e7f]/g) || []).length; // written without spaces: about three signs per syllable
  let n = cjk + digits * 1.7 + thai * 0.32; // digits are read out one by one
  // vowel signs belong to the word (Devanagari, Arabic)
  for (const w of rest.replace(/[\u0e00-\u0e7f]+/g, ' ').match(/\p{L}[\p{L}\p{M}]*/gu) || [])
    n += Math.max(w.length < 3 ? 1.6 : 2.4, w.length * 0.42);
  return n;
}
/** Whether a piece of speech changes the language shown for its speaker (docs/research/36-shown-language.md). A language they named counts at
 *  once, even while the sentence is still being heard; one they never named needs a clear sentence or a second piece in a row, so that "OK"
 *  or one misheard word does not turn a Chinese speaker Portuguese. `run`: final pieces in a row in that language, this one included. */
export const shows = (
  named: readonly Lang[],
  p: { lang: Lang; text: string; live?: boolean; nonverbal?: boolean },
  run: number,
) => !p.nonverbal && (named.includes(p.lang) || (!p.live && (run >= 2 || speechUnits(p.text) >= 10)));
