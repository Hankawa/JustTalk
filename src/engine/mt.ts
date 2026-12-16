import { request } from './http.ts';
import { LANG, speechUnits, type Lang } from '../shared/langs.ts';
import { phrase } from '../shared/phrases.ts';
import type { Hints } from './lore.ts';
export interface Turn {
  who: string;
  text: string;
}
export type Tone = 'auto' | 'casual' | 'polite';
export interface MtOpts {
  context?: Turn[];
  tone?: Tone;
  hints?: Hints;
  /** changes whenever names or background change, so remembered answers are not reused */ rev?: number;
}
export function buildPrompt(text: string, to: Lang, o: MtOpts = {}): string {
  const zh = LANG[to].zh,
    tone =
      o.tone === 'casual'
        ? '请使用朋友之间随意、口语化的语气。'
        : o.tone === 'polite'
          ? '请使用礼貌、尊敬的语气。'
          : '';
  const terms = o.hints?.terms.length
      ? `参考下面的翻译：\n${o.hints.terms.map(([a, b]) => `${a} 翻译成 ${b}`).join('\n')}\n\n`
      : '',
    back = [
      ...(o.hints?.notes ?? []),
      ...(o.context?.length
        ? [`这是朋友之间的语音聊天：\n${o.context.map(t => `${t.who}：${t.text}`).join('\n')}`]
        : []),
    ];
  if (!back.length)
    return `${terms}将以下文本翻译为${zh}，${tone}注意只需要输出翻译后的结果，不要额外解释：\n\n${text}`;
  return `${terms}【背景信息】\n${back.join('\n')}\n\n请结合背景信息将以下文本翻译为${zh}，${tone}保持口语化和说话人的语气，注意只需要输出翻译后的结果，不要额外解释。\n\n【待翻译文本】\n${text}`;
}
/** Small models occasionally echo the prompt, explain themselves or wrap the answer; keep only a plausible translation. */
export function cleanOutput(out: string, src: string): string {
  let s = out
    .replace(/\uFFFD/g, '')
    .trim()
    .replace(/^(?:【[^】]*】|译文[:：]|翻译[:：]|Translation:)\s*/i, '')
    .split(/\n{2,}|\n(?=【)/)[0]
    .replace(/\s*\n\s*/g, ' ')
    .trim();
  if (!/[：:]/.test(src)) s = s.replace(/^[^\s：:。，,.!?！？]{1,12}[：:]\s*(?=\S)/, ''); // a speaker label leaked from the context
  const q = s.match(/^["“「『](.*)["”」』]$/s);
  if (q && !/^["“「『]/.test(src.trim())) s = q[1];
  return s;
}
export const plausible = (out: string, src: string) => {
  const a = speechUnits(src),
    b = speechUnits(out);
  return out.length > 0 && b <= 12 + a * 3.2 && !/(.{2,14}?)\1{5,}/.test(out);
};
export class Translator {
  private base: () => string;
  private token: () => string;
  private cache = new Map<string, Promise<string>>();
  constructor(base: () => string, token: () => string) {
    this.base = base;
    this.token = token;
  }
  private key(text: string, to: Lang, o: MtOpts) {
    return `${to}|${o.tone ?? ''}|${o.rev ?? 0}|${text}`;
  }
  /** Memoised, so speculative work done during a pause is reused when the sentence is confirmed. */
  translate(text: string, to: Lang, o: MtOpts = {}): Promise<string> {
    const fixed = o.tone === 'casual' ? undefined : phrase(text, to);
    if (fixed) return Promise.resolve(fixed);
    const k = this.key(text, to, o),
      hit = this.cache.get(k);
    if (hit) return hit;
    const p = this.run(text, to, o);
    this.cache.set(k, p);
    p.catch(() => this.cache.delete(k));
    if (this.cache.size > 300) this.cache.delete(this.cache.keys().next().value!);
    return p;
  }
  private async once(prompt: string, max: number): Promise<string> {
    const r = await request(this.base() + '/v1/chat/completions', {
      headers: { authorization: 'Bearer ' + this.token() },
      timeoutMs: 45000,
      body: JSON.stringify({
        messages: [{ role: 'user', content: prompt }],
        temperature: 0,
        top_k: 1,
        repeat_penalty: 1.05,
        max_tokens: max,
        cache_prompt: true,
      }),
    });
    const t = await r.text();
    if (!r.ok) throw new Error('translate: ' + t.slice(0, 200));
    return JSON.parse(t).choices?.[0]?.message?.content ?? '';
  }
  private async run(text: string, to: Lang, o: MtOpts) {
    const max = Math.ceil(40 + speechUnits(text) * 4);
    let out = cleanOutput(await this.once(buildPrompt(text, to, o), max), text);
    if (!plausible(out, text) && (o.context?.length || o.hints?.notes.length))
      out = cleanOutput(await this.once(buildPrompt(text, to, { tone: o.tone }), max), text); // context sometimes leaks into the answer
    if (!plausible(out, text)) throw new Error('translate: implausible output');
    return out;
  }
}
