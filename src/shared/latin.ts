// Tells eight Latin-script languages apart from a few transcribed words. `prior` (what this person spoke last) settles close calls.
import type { Lang } from './langs.ts';
const W: Partial<Record<Lang, string>> = {
  en: "the and you that is it of to in what i we are was for this have with not be my your he she they do don't it's i'm can just so but know like yeah yes no okay hi hey hello thanks thank really good time how when where why going want think get all there here about at on if would could did does been has had will out up now well right sorry please let's that's you're what's",
  de: 'der die das und ist nicht ich du wir ihr sie es ein eine einen zu den dem mit auf für von im am auch aber wie was wer wo wann ja nein doch noch nur so schon mal hallo danke bitte gut sehr mir mich dich dir uns habe hast hat haben bin bist sind war wird kann kannst will möchte heute morgen gestern genau vielleicht denn dann weil wenn dass oder kein keine über nach aus bei tschüss okay alles',
  fr: "le la les un une des est et je tu il elle nous vous ils que qui ne pas de du au aux en dans pour sur avec ce cette ça c'est j'ai j'étais oui non bonjour salut merci bien très mais ou où quand comment pourquoi quoi mon ma mes ton ta suis es sont était fait faire on plus tout aussi alors donc parce peut veux vais va d'accord moi toi lui d'un d'une l'on qu'il n'est aujourd'hui demain hier s'il pense crois alors temps vraiment",
  es: 'el la los las un una y es en que de no se lo por con para su al del pero más como qué quién cuándo dónde cómo sí hola gracias bien muy yo tú él ella nosotros ustedes está están estoy soy eres son era tengo tienes tiene hay este esta esto eso mi tu te me le nos hoy mañana ayer bueno claro vale también porque cuando si ya aquí allí puedo puedes quiero hacer todo nada algo creo entonces eres vamos tiempo verdad',
  it: "il lo la i gli le un uno una e è di che non si per con del della dei nel nella al alla ma più come cosa chi quando dove perché sì no ciao grazie bene molto io tu lui lei noi voi loro sono sei siamo ho hai ha abbiamo mi ti ci vi questo questa quello oggi domani ieri anche se già qui può puoi posso voglio fare tutto niente c'è dell' l'ho allora va bello sono stato così",
  pt: 'o a os as um uma e é de que não se do da dos das em no na nos nas por com para ao à mas mais como quê quem quando onde sim olá oi obrigado obrigada bem muito eu tu você ele ela nós vocês eles está estão estou sou são era tenho tem há este esta isto isso meu minha hoje amanhã ontem também porque já aqui ali posso pode quero fazer tudo nada tá né gente foi ser acho então vamos tempo verdade',
  id: 'yang dan di itu ini tidak aku kamu saya nggak gak enggak ada sudah udah belum bisa mau apa siapa kapan kenapa gimana bagaimana banget juga sama dengan untuk dari ke kita kami mereka dia kalian kalau kalo tapi lagi hari besok kemarin makan baik terima kasih iya ya oke halo selamat pagi malam siang pergi jadi karena buat orang nih sih dong kok deh lah saja aja akan atau seperti sangat lebih sekarang nanti bukan berapa dimana mana main teman',
  vi: 'và là của có không được một người cho với này đó mình tôi bạn anh chị em nó chúng ta gì thế nào sao đâu ai khi nhưng nếu thì mà cũng đã đang sẽ rồi chưa đi ăn nói biết muốn làm rất quá lắm vui chào cảm ơn vâng dạ ừ hôm nay mai qua nhé nha vậy thôi như các những ở ra vào lên xuống',
};
const SETS = Object.entries(W).map(([l, w]) => [l as Lang, new Set(w!.split(' '))] as const);
const CH: [RegExp, Lang, number][] = [
  [/ß|\b(?:sch|ich)|(?:ung|cht|ein|lich)\b/g, 'de', 1],
  [/ä|ü/g, 'de', 1.2],
  [/ö/g, 'de', 1.2],
  [/ñ|¿|¡/g, 'es', 3],
  [/ción\b|\bel\b|[íó]a?mos\b|ió\b/g, 'es', 1.2],
  [/ã|õ|lh|nh/g, 'pt', 1.8],
  [/ção|ções/g, 'pt', 2.5],
  [/ê|ô/g, 'pt', 0.5],
  [/œ|ê|î|û|ë|eau|aux\b|oi[rst]?\b/g, 'fr', 0.9],
  [/\b(?:qu|j|d|l|n|s|c|m|t)['’]/g, 'fr', 0.9],
  [/\b(?:dell|all|nell|un|quell|c)['’]/g, 'it', 1.1],
  [/zione\b|gli|cch|[aeio]tt[aeio]\b|ò|ì/g, 'it', 1.3],
  [/\b(?:th|wh)|ing\b|['’](?:s|t|re|ll|ve|m)\b|\bw/g, 'en', 1],
  [/ç/g, 'fr', 0.8],
  [/ç/g, 'pt', 1],
  [/[ơưăđạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/g, 'vi', 3],
  [/\b(?:meng|mem|ber|ter|pe[nm])[a-z]{3,}|(?:nya|kan|lah)\b|ng\b/g, 'id', 0.9],
];
export function latinLang(text: string, prior?: Lang, declared: Lang[] = []): Lang | undefined {
  const t = text.normalize('NFC').toLowerCase(),
    words = t.match(/[\p{L}'’]+/gu)?.map(w => w.replace(/’/g, "'")) ?? [];
  if (!words.length) return undefined;
  const s: Partial<Record<Lang, number>> = {};
  for (const [l, set] of SETS) {
    let n = 0;
    for (const w of words) if (set.has(w)) n += w.length > 2 ? 1.3 : 0.8;
    s[l] = n;
  }
  for (const [re, l, w] of CH) s[l] = s[l]! + w * Math.min(3, (t.match(re) ?? []).length);
  if (prior && prior in s) s[prior] = s[prior]! + 0.9;
  for (const l of declared) if (l in s) s[l] = s[l]! + 0.8;
  const r = (Object.entries(s) as [Lang, number][]).sort((a, b) => b[1] - a[1]);
  return r[0][1] > 0 ? r[0][0] : undefined;
}
