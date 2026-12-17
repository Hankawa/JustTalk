// Which providers are used is decided by the environment. Without keys there is no paid service, and without a data folder there is no purse and so no
// service either.
import fs from 'node:fs';
import path from 'node:path';
import { AlibabaEar, AlibabaMouth, type AlibabaOpts } from './alibaba.ts';
import { Chat } from './chat.ts';
import { Gateway, type Providers } from './gateway.ts';
import { Purse } from './purse.ts';
import { SonioxEar, SonioxMouth, type SonioxOpts } from './soniox.ts';

const list = (s?: string) => (s ?? '').split(/[\s,]+/).filter(Boolean);
export function providers(e: NodeJS.ProcessEnv): Providers | undefined {
  const ali: AlibabaOpts | undefined =
      e.ALIBABA_KEY && e.ALIBABA_BASE
        ? {
            key: e.ALIBABA_KEY,
            base: e.ALIBABA_BASE.replace(/\/+$/, ''),
            region: /cn-beijing/.test(e.ALIBABA_BASE) ? '' : ':sg',
            voices: list(e.ALIBABA_VOICES),
          }
        : undefined,
    son: SonioxOpts | undefined = e.SONIOX_KEY
      ? { key: e.SONIOX_KEY, region: e.SONIOX_REGION ? e.SONIOX_REGION + '.' : '', voices: list(e.SONIOX_VOICES) }
      : undefined,
    use = (stage: string) => (e['CLOUD_' + stage] ?? (son && !ali ? 'soniox' : 'alibaba')).toLowerCase();
  const minds: Providers['minds'] = [];
  if (ali)
    minds.push(
      new Chat({
        url: ali.base + '/compatible-mode/v1/chat/completions',
        key: ali.key,
        model: e.ALIBABA_MODEL ?? 'qwen3.8-flash',
        region: ali.region,
        extra: { enable_thinking: false },
      }),
    );
  if (e.OPENAI_KEY)
    minds.push(
      new Chat({
        url: 'https://api.openai.com/v1/chat/completions',
        key: e.OPENAI_KEY,
        model: e.OPENAI_MODEL ?? 'gpt-6-luna',
        extra: { reasoning_effort: 'none' },
      }),
    );
  if (!minds.length) return undefined;
  const ear = use('EAR') === 'soniox' ? son && (() => new SonioxEar(son)) : ali && (() => new AlibabaEar(ali)),
    mouth = use('MOUTH') === 'soniox' ? son && new SonioxMouth(son) : ali && new AlibabaMouth(ali),
    region = ali?.region ? 'Singapore' : 'Beijing';
  return {
    ear,
    minds,
    mouth,
    names: [
      ...new Set([
        ali && `Alibaba Cloud (${region})`,
        son && `Soniox (${new SonioxMouth(son).place})`,
        e.OPENAI_KEY && 'OpenAI',
      ]),
    ]
      .filter(Boolean)
      .join(', '),
  };
}
export function cloud(e: NodeJS.ProcessEnv, p = providers(e)): Gateway | undefined {
  if (!p || !e.DATA_DIR) return undefined;
  fs.mkdirSync(e.DATA_DIR, { recursive: true });
  const usd = (k: string, d: number) => {
    const v = Number(e[k] ?? d);
    return Number.isFinite(v) && v >= 0 ? v : 0;
  };
  return new Gateway(
    new Purse(path.join(e.DATA_DIR, 'purse.db'), {
      day: usd('CLOUD_DAY_USD', 1),
      month: usd('CLOUD_MONTH_USD', 10),
      personDay: usd('CLOUD_PERSON_DAY_USD', 0.2),
    }),
    p,
  );
}
