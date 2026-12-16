// The whole live path (voice detection, cutting, recognition) on continuous, unscripted dialogue, against recognising each hand-cut sentence. Audio is fed faster than real time but every recogniser call is awaited, so results do not depend on load.
//   node --experimental-strip-types test/engine/stream.ts [old|new] [minutes per speaker]
import fs from 'node:fs';
import path from 'node:path';
import { LAB, load24, makeEngine } from './harness.ts';
import { down24to16 } from '../../src/engine/audio.ts';
import type { Lang } from '../../src/shared/langs.ts';
import { units, edit } from '../../bench/score.mjs';
const MIN = +(process.argv[2] ?? 3),
  only = process.argv[3];
const D = path.join(LAB, 'data/conv');
const files = [
  ...fs
    .readdirSync(D + '/mdzh')
    .filter(f => /^A.*wav$/.test(f))
    .map(f => ({ f: `${D}/mdzh/${f}`, l: 'zh' as Lang })),
  ...fs
    .readdirSync(D + '/mdja')
    .filter(f => /^A.*wav$/.test(f))
    .map(f => ({ f: `${D}/mdja/${f}`, l: 'ja' as Lang })),
].filter(x => !only || x.l === only);
export function refs(f: string) {
  return fs
    .readFileSync(f.replace(/wav$/, 'txt'), 'utf8')
    .replace(/^﻿/, '')
    .split('\n')
    .map(l => l.match(/^\[([\d.]+),([\d.]+)\]\s+(\S+)\s+(\S+)\s*(.*)/))
    .filter(Boolean)
    .map(m => ({ a: +m![1], b: +m![2], s: m![3], t: m![5].trim() }));
}
const e = makeEngine('auto', 'stream') as any;
await e.start(['hear']);
let busy = 0;
const calls: number[] = [];
const wrap =
  (f: any) =>
  async (...a: any[]) => {
    busy++;
    const t = performance.now();
    try {
      return await f(...a);
    } finally {
      busy--;
      calls.push(performance.now() - t);
    }
  };
for (const k of ['hear', 'fast', 'accurate']) if (e[k] && typeof e[k] === 'function') e[k] = wrap(e[k].bind(e));
const tick = () => new Promise(r => setImmediate(r));
if (process.env.LORE)
  await e.setLore({
    people: [
      ['小林', 'zh'],
      ['はると', 'ja'],
      ['지우', 'ko'],
      ['Maya', 'en'],
      ['团子', 'zh'],
      ['阿哲', 'zh'],
      ['小鱼', 'zh'],
      ['老K', 'zh'],
    ].map(([name, lang]) => ({ name, lang, aka: [] })),
    words: [
      { w: '开黑', aka: ['一起打游戏'] },
      { w: '穿模', aka: [] },
    ],
    about: '我们是认识很久的朋友，常一起玩 VRChat，也有人用 Unity 做游戏，平时说话很随意。',
    langs: ['zh', 'ja', 'ko', 'en'],
  });
const sum: Record<string, { e: number; n: number; oe: number; pieces: number; sec: number; lens: number[] }> = {};
const dump: any[] = [];
for (const { f, l } of files) {
  const all = load24(f).slice(0, 24000 * 60 * MIN),
    rs = refs(f).filter(r => r.b < MIN * 60),
    keep = rs.filter(r => r.s !== '0' && !/\[(?!\+)/.test(r.t) && r.b - r.a > 0.3);
  const x = new Float32Array(all.length);
  for (let i = 0; i < x.length; i++) x[i] = (Math.random() - 0.5) * 0.0004;
  for (const r of keep) {
    const a = Math.round((r.a - 0.15) * 24000),
      b = Math.round((r.b + 0.15) * 24000);
    x.set(all.subarray(Math.max(0, a), b), Math.max(0, a));
  }
  const ps: any[] = [],
    on = (p: any) => ps.push(p);
  e.on('piece', on);
  e.openStream(f, { expressive: false, langs: [l] });
  const n0 = calls.length;
  for (let i = 0; i < x.length; i += 480) {
    e.pushAudio(f, x.slice(i, i + 480));
    do await tick();
    while (busy);
  }
  await e.flushStream(f);
  for (let i = 0; i < 20; i++) await tick();
  e.closeStream(f);
  e.off('piece', on);
  let oe = 0,
    on_ = 0;
  for (const r of keep) {
    const h = await (e.hear ?? e.accurate)(
      down24to16(all.slice(Math.max(0, Math.round((r.a - 0.1) * 24000)), Math.round((r.b + 0.1) * 24000))),
      e.hear ? {} : { lang: l },
    );
    const q = units(r.t, l);
    oe += edit(q, units(h.text, l));
    on_ += q.length;
  }
  const R = units(keep.map(r => r.t).join(' '), l),
    H = units(ps.map(p => p.text).join(' '), l),
    d = edit(R, H);
  const s = (sum[l] ??= { e: 0, n: 0, oe: 0, pieces: 0, sec: 0, lens: [] });
  s.e += d;
  s.n += R.length;
  s.oe += oe;
  s.pieces += ps.length;
  s.sec += keep.reduce((n, r) => n + r.b - r.a, 0);
  s.lens.push(...ps.map(p => (p.endMs - p.startMs) / 1000));
  console.log(
    path.basename(f),
    l,
    `live ${((100 * d) / R.length).toFixed(1)}%  hand-cut ${((100 * oe) / on_).toFixed(1)}%  pieces ${ps.length} refs ${keep.length} calls ${calls.length - n0}`,
  );
  dump.push({
    f,
    ref: keep,
    hyp: ps.map(p => ({ a: p.startMs / 1000, b: p.endMs / 1000, u: p.uid, q: p.seq, t: p.text, l: p.lang })),
  });
}
for (const [l, s] of Object.entries(sum)) {
  const q = s.lens.sort((a, b) => a - b);
  console.log(
    `== ${l}: live ${((100 * s.e) / s.n).toFixed(1)}%  hand-cut ${((100 * s.oe) / s.n).toFixed(1)}%  piece length p10/p50/p90 ${[0.1, 0.5, 0.9].map(k => q[Math.floor(k * q.length)]?.toFixed(1)).join('/')} s  speech ${s.sec.toFixed(0)} s`,
  );
}
fs.writeFileSync(path.join(LAB, `conv/out/stream${process.env.TAG ?? ''}.json`), JSON.stringify(dump, null, 1));
await e.stop();
process.exit(0);
