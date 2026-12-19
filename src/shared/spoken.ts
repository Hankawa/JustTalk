// Numbers as people say them, written so that a translator reads them as meant. Only what goes to the translator is rewritten;
// captions keep what was said.
// A version spoken in Chinese ("零点五点一", "二点三点零") reached the translator as characters and came out as a time of day
// ("0 o'clock 5 minutes 1") in 9 of 10 invented lines and in a real call. Three parts joined by 点 are never a time.
// Two parts are a decimal ("七点五" 7.5) unless a time follows: 分, 刻, 钟, 半 or a second digit ("七点半", "两点五十", "三点一刻").

const DIGIT: Record<string, number> = {
  零: 0,
  〇: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};
const N = '[零〇一二两三四五六七八九十0-9]{1,3}';
const PART = new RegExp(`^${N}$`);

/** "十二" 12, "二十" 20, "三十五" 35, "七" 7, "12" 12; undefined when it is not a plain number up to 99 */
function value(s: string): number | undefined {
  if (/^[0-9]+$/.test(s)) return +s;
  if (!PART.test(s) || /[0-9]/.test(s)) return undefined;
  if (!s.includes('十')) return s.length === 1 ? DIGIT[s] : undefined;
  const [a, b] = s.split('十');
  if (s.split('十').length > 2) return undefined;
  const tens = a ? DIGIT[a] : 1,
    ones = b ? DIGIT[b] : 0;
  if (tens === undefined || ones === undefined || (a && a.length > 1) || (b && b.length > 1)) return undefined;
  return tens * 10 + ones;
}

const VERSION = new RegExp(`(${N})点(${N})((?:点${N})+)`, 'g');
const DECIMAL = new RegExp(
  `(?<![第0-9零〇一二两三四五六七八九十])(${N})点([零〇一二三四五六七八九0-9])(?![零〇一二两三四五六七八九十0-9分刻钟半多])`,
  'g',
);

/** Chinese and Japanese text for the translator, with spoken versions and decimals as digits. */
export function forTranslation(text: string): string {
  if (!text.includes('点')) return text;
  return text
    .replace(VERSION, (m, a: string, b: string, rest: string) => {
      const parts = [a, b, ...rest.split('点').filter(Boolean)].map(value);
      return parts.every(p => p !== undefined) ? parts.join('.') : m;
    })
    .replace(DECIMAL, (m, a: string, b: string) => {
      const x = value(a),
        y = value(b);
      return x !== undefined && y !== undefined ? `${x}.${y}` : m;
    });
}
