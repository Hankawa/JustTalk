// Real time, real dialogue, whole pipeline: how long after somebody stops does the translated voice start, and what is lost when the machine has to keep up?
//   talk.ts [auto|cpu] [minutes] [files]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { LAB, load24, makeEngine, med, p95, sleep } from './harness.ts';
import { units, edit } from '../../bench/score.mjs';
import type { Lang } from '../../src/shared/langs.ts';
const dev = (process.argv[2] ?? 'auto') as any,
  MIN = +(process.argv[3] ?? 3),
  F = (process.argv[4] ?? 'mdzh/A1012_S0004_0_G0020,mdzh/A1091_S0004_0_G0022,mdja/A0022_S0003_0_G0029').split(',');
const mem = () => +execFileSync('nvidia-smi', ['--query-gpu=memory.used', '--format=csv,noheader,nounits']).toString();
const m0 = mem();
const e = makeEngine(dev, 'talk') as any;
const st = await e.start();
console.log(st.device, st.hear, st.translate, st.speak);
if (process.argv.includes('lore'))
  await e.setLore?.({
    people: ['はると', '지우', 'Maya', '团子', '阿哲', '夜雨', '小鱼', '老K'].map((name, i) => ({
      name,
      lang: ['ja', 'ko', 'en'][i] ?? 'zh',
      aka: [],
    })),
    words: [{ w: '开黑', aka: ['一起打游戏'] }],
    about: '我们是一群经常一起打游戏的朋友，平时什么都聊。',
    langs: ['zh', 'ja', 'en'],
  });
const asr: number[] = [],
  text: number[] = [],
  voice: number[] = [],
  seg: number[] = [];
let E = 0,
  N = 0,
  lost = 0;
const refs = (f: string) =>
  fs
    .readFileSync(f, 'utf8')
    .replace(/^\uFEFF/, '')
    .split('\n')
    .map(l => l.match(/^\[([\d.]+),([\d.]+)\]\s+(\S+)\s+(\S+)\s*(.*)/))
    .filter(Boolean)
    .map(m => ({ a: +m![1], b: +m![2], s: m![3], t: m![5].trim() }));
for (const s of F) {
  const l: Lang = s.startsWith('mdja') ? 'ja' : 'zh',
    f = path.join(LAB, 'data/conv', s + '.wav'),
    src = load24(f),
    keep = refs(f.replace('.wav', '.txt')).filter(
      r => r.s !== '0' && !/\[(?!\+)/.test(r.t) && r.b - r.a > 0.3 && r.b < MIN * 60,
    ),
    x = new Float32Array(MIN * 60 * 24000).map(() => (Math.random() - 0.5) * 0.004);
  for (const r of keep)
    x.set(
      src.subarray(Math.max(0, Math.round((r.a - 0.15) * 24000)), Math.round((r.b + 0.15) * 24000)),
      Math.max(0, Math.round((r.a - 0.15) * 24000)),
    );
  const out: any[] = [];
  let chain = Promise.resolve(),
    t0 = 0;
  const on = (p: any) => {
    const at = performance.now() - t0;
    out.push(p);
    asr.push(at - p.endMs);
    seg.push((p.endMs - p.startMs) / 1000);
    const tq = performance.now();
    let tms = 0;
    const tr = e.translate(p.text, 'en', {}).then((x: string) => {
      tms = performance.now() - tq;
      return x;
    });
    chain = chain.then(async () => {
      const tx = await tr.catch(() => '');
      if (!tx) {
        lost++;
        return;
      }
      text.push(performance.now() - t0 - p.endMs);
      let first = 0;
      await e.speak({ id: 't', text: tx, lang: 'en', spk: p.spk, spkSec: 2, mood: 0 }, () => {
        first ||= performance.now() - t0;
      });
      voice.push(first - p.endMs);
      if (process.argv.includes('trace'))
        console.log(
          `   end ${(p.endMs / 1000).toFixed(1)} len ${((p.endMs - p.startMs) / 1000).toFixed(1)} | text +${((at - p.endMs) / 1000).toFixed(2)} (asr ${p.asrMs}) mt ${(tms / 1000).toFixed(2)} voice starts +${((first - p.endMs) / 1000).toFixed(2)} takes ${((performance.now() - t0 - first) / 1000).toFixed(2)} | ${p.text}`,
        );
    });
  };
  e.on('piece', on);
  e.openStream(s, { expressive: true, langs: [l] });
  t0 = performance.now();
  for (let i = 0; i < x.length; i += 480) {
    const w = t0 + i / 24 - performance.now();
    if (w > 1) await sleep(w);
    e.pushAudio(s, x.slice(i, i + 480));
  }
  await e.flushStream(s);
  await sleep(600);
  await chain;
  e.closeStream(s);
  e.off('piece', on);
  const R = units(keep.map(r => r.t).join(' '), l),
    H = units(out.map(p => p.text).join(' '), l);
  const d = edit(R, H);
  E += d;
  N += R.length;
  console.log(path.basename(s), `error ${((100 * d) / R.length).toFixed(1)}%  pieces ${out.length}`);
}
const q = (v: number[]) => `${(med(v) / 1000).toFixed(2)} / ${(p95(v) / 1000).toFixed(2)} s`;
console.log(
  `${dev}: error ${((100 * E) / N).toFixed(1)}%   after the piece ends, median / p95: text ${q(asr)}  translation ${q(text)}  voice ${q(voice)}   piece ${med(seg).toFixed(1)} s  lost ${lost}  gpu memory +${mem() - m0} MB`,
);
await e.stop();
process.exit(0);
