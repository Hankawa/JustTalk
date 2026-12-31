import { request } from './http.ts';
import { LANG, speechUnits, type Lang } from '../shared/langs.ts';
import { phrase } from '../shared/phrases.ts';
import type { Hints } from './lore.ts';
export interface Turn {
  who: string;
  text: string;
}
const END = /^\s*(?:[。．.！!？?]|<\|im_end\|>|<\|endoftext\|>|<｜[^>]*(?:end|eos|place)[^>]*>|\n)/i;
export type Tone = 'auto' | 'casual' | 'polite';
export interface MtOpts {
  context?: Turn[];
  tone?: Tone;
  hints?: Hints;
  /** changes whenever names or background change, so remembered answers are not reused */ rev?: number | string;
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
/** The answer translates the conversation around the sentence instead of the sentence: a speaker label the source does not have, or a stretch of an earlier line. */
export const leaked = (out: string, src: string, context: Turn[] = []) =>
  (/(?:^|[\s。．.！!？?…])[A-Z][：:]/.test(out) && !/[：:]/.test(src)) ||
  context.some(c => {
    const t = c.text.replace(/\s+/g, '');
    if (src.replace(/\s+/g, '').includes(t)) return false;
    const o = out.replace(/\s+/g, ''),
      n = /[\u3040-\u9fff\uac00-\ud7a3]/.test(t) ? 8 : 18; // "I don't know" is in many lines; eight Chinese characters are not
    for (let i = 0; i + n <= t.length; i++) if (o.includes(t.slice(i, i + n))) return true;
    return false;
  });
/** Two texts that are versions of one sentence: one grew out of the other, or was corrected. */
const related = (a: string, b: string) => {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return a.includes(b) || b.includes(a) || (n >= 3 && n >= Math.min(a.length, b.length) * 0.4);
};
export class Translator {
  private base: () => string;
  private token: () => string;
  private cache = new Map<string, Promise<string>>();
  /** the latest answers: a sentence that has only grown a little is checked against its earlier translation instead of being written again */
  private recent: { text: string; to: Lang; raw: string }[] = [];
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
  /** Can the sentence end here? Any recogniser puts a full stop wherever the sound stops, even behind "because". A language model knows better, and one
   *  is already loaded: how much does it expect an end after these words? One step, nothing is generated. 0..1 */
  async finished(text: string): Promise<number> {
    const s = text
      .split(/(?<=[。？！?!])/)
      .filter(x => x.trim())
      .slice(-2)
      .join('')
      .replace(/[。．.…]+\s*$/, '')
      .slice(-60);
    const r = await request(this.base() + '/completion', {
      headers: { authorization: 'Bearer ' + this.token() },
      timeoutMs: 1500,
      body: JSON.stringify({
        prompt: `朋友之间的语音聊天记录：\nA：好啊。\nB：${s}`,
        n_predict: 1,
        temperature: 0,
        n_probs: 40,
        special: true,
        cache_prompt: true,
      }),
    });
    if (!r.ok) throw new Error('translate: ' + r.status);
    const top: { token: string; logprob: number }[] =
      (await r.json()).completion_probabilities?.[0]?.top_logprobs ?? [];
    return top.filter(t => END.test(t.token)).reduce((n, t) => n + Math.exp(t.logprob), 0);
  }
  private templates = new Map<string, string>();
  /** Simultaneous interpretation (experimental, 0.7.8): a translation of what has been said so far, continuing `forced` (what was already spoken
   *  in the other language). `lora` is the weight of the prefix adapter of the internal research, loaded with the model only while the option
   *  is on (0 = the plain model). The prompt is the plain one the adapter was trained with. */
  async prefix(text: string, to: Lang, forced: string, lora: number): Promise<string> {
    const k = text + '\u0000' + to;
    let head = this.templates.get(k);
    if (head === undefined) {
      const r = await request(this.base() + '/apply-template', {
        headers: { authorization: 'Bearer ' + this.token() },
        timeoutMs: 10000,
        body: JSON.stringify({ messages: [{ role: 'user', content: buildPrompt(text, to) }] }),
      });
      if (!r.ok) throw new Error('translate: ' + r.status);
      head = String((await r.json()).prompt ?? '');
      if (this.templates.size > 300) this.templates.clear();
      this.templates.set(k, head);
    }
    const r = await request(this.base() + '/completion', {
      headers: { authorization: 'Bearer ' + this.token() },
      timeoutMs: 20000,
      body: JSON.stringify({
        prompt: head + forced,
        n_predict: Math.ceil(40 + speechUnits(text) * 4),
        temperature: 0,
        top_k: 1,
        repeat_penalty: 1.05,
        cache_prompt: true,
        lora: [{ id: 0, scale: lora }],
      }),
    });
    const t = await r.text();
    if (!r.ok) throw new Error('translate: ' + t.slice(0, 200));
    return cleanOutput(forced + String(JSON.parse(t).content ?? ''), text);
  }
  private guess(text: string, to: Lang): string | undefined {
    let best = 0,
      out: string | undefined;
    for (const r of this.recent) {
      if (r.to !== to) continue;
      let n = 0;
      while (n < text.length && n < r.text.length && text[n] === r.text[n]) n++;
      if (n >= 3 && n > text.length * 0.4 && n >= best) {
        best = n;
        out = r.raw;
      }
    }
    return out;
  }
  private async once(prompt: string, max: number, guess?: string): Promise<string> {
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
        ...(guess ? { draft_text: guess } : {}),
      }),
    });
    const t = await r.text();
    if (!r.ok) throw new Error('translate: ' + t.slice(0, 200));
    return JSON.parse(t).choices?.[0]?.message?.content ?? '';
  }
  private async run(text: string, to: Lang, o: MtOpts) {
    const max = Math.ceil(40 + speechUnits(text) * 4);
    const raw = await this.once(buildPrompt(text, to, o), max, this.guess(text, to));
    this.recent = [...this.recent.slice(-7), { text, to, raw }];
    let out = cleanOutput(raw, text);
    // the answer may also carry on with the previous answer: a stretch of what was just said in the other language (docs/research/20)
    const before = this.recent
      .slice(0, -1)
      .filter(r => r.to === to && !related(r.text, text))
      .slice(-3)
      .map(r => ({ who: '', text: cleanOutput(r.raw, r.text) }));
    if (
      (!plausible(out, text) || leaked(out, text, o.context) || (!!o.context?.length && leaked(out, text, before))) &&
      (o.context?.length || o.hints?.notes.length)
    )
      out = cleanOutput(await this.once(buildPrompt(text, to, { tone: o.tone }), max), text); // context sometimes leaks into the answer
    if (!plausible(out, text)) throw new Error('translate: implausible output');
    return out;
  }
}
