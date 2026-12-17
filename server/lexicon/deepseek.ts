// The paid language model behind the knowledge collector (curate.ts), with its own purse: every call is priced from the tokens the service reports,
// written to a ledger, and refused before it starts when the day or the month has spent its limit. Only public words and public sources go out;
// nothing anybody said or wrote in JustChat does. The key comes from the environment and is never written anywhere.
import fs from 'node:fs';
import path from 'node:path';

/** USD per 1M tokens at full price, from api-docs.deepseek.com/quick_start/pricing (read 2026-12-18); off-peak hours cost half. */
const PRICE: Record<string, { hit: number; miss: number; out: number }> = {
  'deepseek-flash': { hit: 0.006, miss: 0.3, out: 1.2 },
  'deepseek-v4-pro': { hit: 0.044, miss: 1.32, out: 3.96 },
};
const SEARCH_USD = 0.75 / 1000;
/** Peak: 01:00-04:00 and 06:00-10:00 UTC, Monday to Friday (Chinese holidays are off-peak too; counted as peak to be safe). */
export const peak = (d = new Date()) => {
  const h = d.getUTCHours(),
    wd = d.getUTCDay();
  return wd >= 1 && wd <= 5 && ((h >= 1 && h < 4) || (h >= 6 && h < 10));
};
export interface Limits {
  day: number;
  month: number;
}
interface Ledger {
  days: Record<string, { usd: number; calls: number; searches: number; tokens: number }>;
}
export class DeepSeek {
  private key: string;
  private base: string;
  private file: string;
  private log: string;
  private limitsFile: string;
  private env: Limits;
  constructor(dir: string, e: NodeJS.ProcessEnv = process.env) {
    this.key = e.DEEPSEEK_API_KEY ?? '';
    this.base = (e.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/$/, '');
    this.file = path.join(dir, 'spend.json');
    this.log = path.join(dir, 'spend.log');
    this.limitsFile = path.join(dir, 'budget.json');
    this.env = { day: +(e.LEXICON_USD_DAY ?? 0.5), month: +(e.LEXICON_USD_MONTH ?? 8) };
  }
  get ready() {
    return this.key.length > 10;
  }
  /** what the operator set on /admin, else the environment */
  limits(): Limits {
    try {
      const l = JSON.parse(fs.readFileSync(this.limitsFile, 'utf8'));
      return { day: num(l.day, this.env.day), month: num(l.month, this.env.month) };
    } catch {
      return this.env;
    }
  }
  private ledger(): Ledger {
    try {
      return JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      return { days: {} };
    }
  }
  spent(): { day: number; month: number } {
    const l = this.ledger(),
      d = new Date().toISOString().slice(0, 10);
    return {
      day: l.days[d]?.usd ?? 0,
      month: Object.entries(l.days)
        .filter(([k]) => k.slice(0, 7) === d.slice(0, 7))
        .reduce((a, [, v]) => a + v.usd, 0),
    };
  }
  /** Is there room for about this much more? */
  room(usd = 0.01): boolean {
    const s = this.spent(),
      l = this.limits();
    return s.day + usd <= l.day && s.month + usd <= l.month;
  }
  private book(what: string, usd: number, o: { tokens?: number; searches?: number; call?: boolean }) {
    const l = this.ledger(),
      d = new Date().toISOString().slice(0, 10),
      x = (l.days[d] ??= { usd: 0, calls: 0, searches: 0, tokens: 0 });
    x.usd += usd;
    x.calls += o.call ? 1 : 0;
    x.searches += o.searches ?? 0;
    x.tokens += o.tokens ?? 0;
    for (const k of Object.keys(l.days))
      if (k < new Date(Date.now() - 400 * 864e5).toISOString().slice(0, 10)) delete l.days[k];
    fs.writeFileSync(this.file + '.tmp', JSON.stringify(l));
    fs.renameSync(this.file + '.tmp', this.file);
    fs.appendFileSync(
      this.log,
      `${new Date().toISOString()}\t${what}\t$${usd.toFixed(5)}\t${o.tokens ?? 0} tokens\t${o.searches ?? 0} searches\n`,
    );
  }
  /** One chat completion. `search`: the model may look things up on the web itself. Returns the text, or undefined when refused or failed. */
  async chat(
    what: string,
    messages: { role: 'system' | 'user'; content: string }[],
    o: { search?: boolean; json?: boolean; max?: number; model?: string } = {},
  ): Promise<string | undefined> {
    if (!this.ready || !this.room(o.search ? 0.01 : 0.005)) return undefined;
    const model = o.model ?? 'deepseek-flash';
    for (let i = 0; i < 2; i++) {
      try {
        const r = await fetch(this.base + '/chat/completions', {
          method: 'POST',
          headers: { authorization: 'Bearer ' + this.key, 'content-type': 'application/json' },
          signal: AbortSignal.timeout(180_000),
          body: JSON.stringify({
            model,
            messages,
            thinking: { type: 'disabled' },
            max_tokens: o.max ?? 4000,
            temperature: 0.3,
            // with web search only text is allowed: the JSON is then taken out of the answer (json() below)
            ...(o.json && !o.search ? { response_format: { type: 'json_object' } } : {}),
            ...(o.search ? { tools: [{ type: 'deepseek_web_search' }] } : {}),
          }),
        });
        const j: any = await r.json().catch(() => ({}));
        const u = j.usage ?? {},
          p = PRICE[model] ?? PRICE['deepseek-flash'],
          k = peak() ? 1 : 0.5,
          usd =
            ((u.prompt_cache_hit_tokens ?? 0) * p.hit +
              (u.prompt_cache_miss_tokens ?? u.prompt_tokens ?? 0) * p.miss +
              (u.completion_tokens ?? 0) * p.out) *
            k *
            1e-6;
        this.book(what, usd, {
          tokens: u.total_tokens ?? 0,
          call: true,
          searches: u.server_tool_use?.tool_search ?? 0,
        });
        if (r.status === 429 || r.status >= 500) throw new Error(String(r.status));
        if (!r.ok) return undefined;
        return j.choices?.[0]?.message?.content?.trim() || undefined;
      } catch {
        await new Promise(ok => setTimeout(ok, 20_000));
      }
    }
    return undefined;
  }
  /** The plain search service: what the web has for a phrase. For checking that a word is really in use. */
  async search(
    what: string,
    query: string,
    count = 6,
  ): Promise<{ title: string; summary: string; url: string; site?: string }[]> {
    if (!this.ready || !this.room(SEARCH_USD)) return [];
    try {
      const r = await fetch(this.base + '/v1/tools/search', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + this.key, 'content-type': 'application/json' },
        signal: AbortSignal.timeout(30_000),
        body: JSON.stringify({ query, count }),
      });
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok) return [];
      this.book(what, SEARCH_USD, { searches: 1 });
      return (j.results ?? []).map((x: any) => ({
        title: String(x.title ?? ''),
        summary: String(x.summary ?? '').slice(0, 1500),
        url: String(x.url ?? ''),
        site: x.site_name,
      }));
    } catch {
      return [];
    }
  }
}
/** The JSON object in an answer, also when it came with words or a code fence around it. */
export function json(s: string | undefined): any {
  if (!s) return undefined;
  const a = s.indexOf('{'),
    b = s.lastIndexOf('}');
  try {
    return a >= 0 && b > a ? JSON.parse(s.slice(a, b + 1)) : undefined;
  } catch {
    return undefined;
  }
}
const num = (x: unknown, d: number) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : d);
/** The last thirty days of spending, for /admin. */
export function spending(dir: string) {
  const ds = new DeepSeek(dir);
  let days: Ledger['days'] = {};
  try {
    days = JSON.parse(fs.readFileSync(path.join(dir, 'spend.json'), 'utf8')).days;
  } catch {
    /* nothing spent */
  }
  return { limits: ds.limits(), spent: ds.spent(), days };
}
export function setLimits(dir: string, l: Limits) {
  fs.writeFileSync(
    path.join(dir, 'budget.json'),
    JSON.stringify({ day: Math.max(0, +l.day || 0), month: Math.max(0, +l.month || 0) }),
  );
}
