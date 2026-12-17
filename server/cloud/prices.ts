// List prices in US dollars, seen on 2026-12-17 (docs/research/8-providers.md names the pages). They decide when the limits are reached, so they must be
// checked against a real bill whenever a provider or a price changes. A model that is not listed here is never called.
export interface Price {
  /** per million tokens */ in?: number;
  out?: number;
  /** tokens per second of sound, for an estimate before the provider has said how many there were */ perSec?: number;
}
export const PRICES: Record<string, Price> = {
  // Alibaba Model Studio; ":sg" = Singapore, otherwise Beijing
  'qwen-audio-3.1-asr-flash-streaming': { in: 0.848, out: 0.636, perSec: 12.5 },
  'qwen-audio-3.1-asr-flash-streaming:sg': { in: 0.93, out: 0.7, perSec: 12.5 },
  'qwen3.8-flash': { in: 0.113, out: 0.382 },
  'qwen3.8-flash:sg': { in: 0.15, out: 0.47 },
  'qwen3.7-flash': { in: 0.028, out: 0.11 },
  'qwen3.7-flash:sg': { in: 0.03, out: 0.13 },
  'qwen-audio-3.1-tts-flash': { in: 0.212, out: 1.696, perSec: 12.5 },
  'qwen-audio-3.1-tts-flash:sg': { in: 0.23, out: 1.87, perSec: 12.5 },
  // Soniox
  'stt-rt-v6': { in: 2, out: 4, perSec: 8.34 },
  'tts-rt-v2': { in: 4, out: 21.5, perSec: 8.34 },
  // OpenAI and Anthropic: not offered to people in mainland China, Hong Kong or Russia
  'gpt-6-luna': { in: 0.1, out: 0.5 },
  'claude-haiku-5.5': { in: 0.1, out: 0.5 },
};
export const cost = (model: string, tokensIn: number, tokensOut: number) => {
  const p = PRICES[model];
  if (!p) throw new Error('no price for ' + model);
  return (tokensIn * (p.in ?? 0) + tokensOut * (p.out ?? 0)) / 1e6;
};
/** How many tokens a text is, at most roughly: one per character of Chinese, Japanese, Korean or Thai, one per three letters otherwise. */
export const tokens = (s: string) => {
  const wide = (s.match(/[฀-๿぀-ヿ㐀-鿿가-힯]/g) ?? []).length;
  return wide + Math.ceil((s.length - wide) / 3);
};
