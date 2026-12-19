import path from 'node:path';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Engine } from '../../src/engine/engine.ts';
import type { Lang } from '../../src/shared/langs.ts';
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const LAB = path.join(ROOT, '.lab');
export const makeEngine = (device: 'auto' | 'cpu' | number = 'auto', name = 'test') => {
  const e = new Engine({
    nativeDir: path.join(ROOT, 'resources/native'),
    modelsDir: process.env.JT_MODELS ?? path.join(LAB, 'appmodels'),
    logDir: path.join(LAB, 'logs-' + name),
    vadModel: path.join(ROOT, 'resources/silero_vad.onnx'),
    device,
  });
  e.on('fault', m => console.log('  [fault]', m));
  return e;
};
export const load24 = (f: string) => {
  const b = execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-ac', '1', '-ar', '24000', '-f', 'f32le', '-'], {
    maxBuffer: 1 << 28,
  });
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
};
const SET: Record<string, string> = {
  zh: 'cmn_hans_cn',
  ja: 'ja_jp',
  ko: 'ko_kr',
  en: 'en_us',
  de: 'de_de',
  fr: 'fr_fr',
  es: 'es_419',
  it: 'it_it',
  pt: 'pt_br',
  ru: 'ru_ru',
  id: 'id_id',
  th: 'th_th',
  vi: 'vi_vn',
  nl: 'nl_nl',
  tr: 'tr_tr',
  hi: 'hi_in',
  ms: 'ms_my',
  ar: 'ar_eg',
  pl: 'pl_pl',
  sv: 'sv_se',
  yue: 'yue_hant_hk',
};
export const fleurs = (l: Lang) =>
  fs
    .readFileSync(path.join(LAB, 'data/fleurs', SET[l] + '.tsv'), 'utf8')
    .trim()
    .split('\n')
    .map(x => {
      const [id, file, raw, , , n, g] = x.split('\t');
      return {
        id: +id,
        file: path.join(LAB, 'data/fleurs', SET[l], 'dev', file),
        here: fs.existsSync(path.join(LAB, 'data/fleurs', SET[l], 'dev', file)),
        raw,
        dur: +n / 16000,
        gender: g?.trim(),
      };
    });
export const trim = (x: Float32Array) => {
  let a = 0,
    b = x.length;
  while (a < b && Math.abs(x[a]) < 0.02) a++;
  while (b > a && Math.abs(x[b - 1]) < 0.02) b--;
  return x.slice(Math.max(0, a - 1200), Math.min(x.length, b + 1200));
};
export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
/** Feeds audio at real-time speed in 20 ms packets, exactly like the microphone path. Returns wall time of the first and last sample. */
export async function play(e: Engine, id: string, x: Float32Array, tailSec = 1.6) {
  const t0 = performance.now();
  const all = new Float32Array(x.length + tailSec * 24000);
  all.set(x);
  for (let i = x.length; i < all.length; i++) all[i] = (Math.random() - 0.5) * 0.0006;
  for (let i = 0; i < all.length; i += 480) {
    const due = t0 + i / 24;
    const w = due - performance.now();
    if (w > 1) await sleep(w);
    e.pushAudio(id, all.slice(i, i + 480));
  }
  return { start: t0, end: t0 + x.length / 24 };
}
export const med = (x: number[]) => [...x].sort((a, b) => a - b)[x.length >> 1] ?? NaN;
export const p95 = (x: number[]) =>
  [...x].sort((a, b) => a - b)[Math.min(x.length - 1, Math.floor(x.length * 0.95))] ?? NaN;
/** Emulates the microphone's automatic gain: some corpus recordings are 30 dB quieter than any real headset. */
export const agc = (x: Float32Array) => {
  let s = 0,
    n = 0;
  for (const v of x)
    if (Math.abs(v) > 0.0015) {
      s += v * v;
      n++;
    }
  const g = Math.min(60, 0.09 / Math.sqrt(s / Math.max(1, n)));
  return x.map(v => Math.max(-0.97, Math.min(0.97, v * g)));
};
