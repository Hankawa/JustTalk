// The whole chain on real, unscripted dialogue in real time: how long until the translated voice starts, and is the translation still right?
//   flow.ts [minutes] [streams at once] [game: none|90|0]     OLD=1 uses the fixed pauses of 0.2.1
// "wait" counts from the moment the speaker falls silent. "kept" compares everything the listener got with the translation of the human transcript.
import fs from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import path from 'node:path';
import { game } from '../../bench/load.ts';
import { edit, units } from '../../bench/score.mjs';
import { FAST } from '../../src/engine/segmenter.ts';
import type { Lang } from '../../src/shared/langs.ts';
import { LAB, load24, makeEngine, med, p95, sleep } from './harness.ts';
const MIN = +(process.argv[2] ?? 2),
  PAR = +(process.argv[3] ?? 2),
  LOAD = process.argv[4] ?? 'none';
const grams = (s: string) => {
  const m = new Map<string, number>(),
    t = s.toLowerCase().replace(/[\p{P}\s]+/gu, ' ');
  for (let n = 1; n <= 6; n++)
    for (let i = 0; i + n <= t.length; i++) m.set(t.slice(i, i + n), (m.get(t.slice(i, i + n)) ?? 0) + 1);
  return m;
};
export const chrf = (h: string, r: string) => {
  const a = grams(h),
    b = grams(r);
  let p = 0,
    q = 0;
  for (let n = 1; n <= 6; n++) {
    let m = 0,
      x = 0,
      y = 0;
    for (const [k, v] of a)
      if (k.length === n) {
        x += v;
        m += Math.min(v, b.get(k) ?? 0);
      }
    for (const [k, v] of b) if (k.length === n) y += v;
    p += m / Math.max(1, x) / 6;
    q += m / Math.max(1, y) / 6;
  }
  return (500 * p * q) / Math.max(1e-9, 4 * p + q);
};
// the game runs first, as when somebody opens JustTalk beside it; then Windows decides whose memory has to go
const g = LOAD === 'none' ? undefined : await game(+LOAD, +(process.env.GAME_MS ?? 9));
const e = makeEngine('auto', 'flow') as any;
const OLD = !!process.env.OLD; // everything as in 0.2.1; run with JT_OLDMEM=1 as well
if (process.env.SEG) Object.assign(FAST, JSON.parse(process.env.SEG));
if (OLD) Object.assign(FAST, { speculateMs: 190, quickMs: 420, brokenMs: 640 });
// the pauses of 0.4.2, before halves of sentences were waited for (docs/research/15-real-talk.md)
if (process.env.V042) Object.assign(FAST, { hangMs: 640, brokenMs: 800, unsure: 0, judgeMs: 420 });
await e.start();
if (OLD) {
  e.mt.finished = () => Promise.resolve(undefined);
  e.mt.guess = () => undefined;
  const hear = e.hear;
  e.hear = (x: Float32Array, o: any = {}) => hear(x, { ...o, guess: undefined });
}
const busy: number[] = [],
  smi = spawn('nvidia-smi', ['--query-gpu=utilization.gpu', '--format=csv,noheader,nounits', '-lms', '500']);
smi.stdout.on('data', b => {
  for (const l of String(b).trim().split('\n')) busy.push(+l);
});
const cpu = () =>
  execFileSync('powershell', [
    '-NoProfile',
    '-Command',
    `(Get-Process -Id ${e.status().pids.join(',')} | Measure-Object CPU -Sum).Sum`,
  ])
    .toString()
    .replace(',', '.');
const c0 = +cpu();
const files = ['zh', 'ja']
  .flatMap(l =>
    fs
      .readdirSync(path.join(LAB, 'data/conv/md' + l))
      .filter(f => f.endsWith('.wav'))
      .map(f => [l, path.join(LAB, 'data/conv/md' + l, f)] as [Lang, string]),
  )
  .sort((a, b) => (a[1].slice(-12) < b[1].slice(-12) ? -1 : 1));
const text: number[] = [],
  voice: number[] = [],
  R: any = { zh: { e: 0, n: 0, c: [], p: 0 }, ja: { e: 0, n: 0, c: [], p: 0 } },
  cuts: string[] = [];
let cost = 0;
let run = Promise.resolve(); // one listener, one voice
const one = async (l: Lang, f: string) => {
  const src = load24(f),
    refs = fs
      .readFileSync(f.replace('.wav', '.txt'), 'utf8')
      .replace(/^﻿/, '')
      .split('\n')
      .map(x => x.match(/^\[([\d.]+),([\d.]+)\]\s+(\S+)\s+(\S+)\s*(.*)/))
      .filter(Boolean)
      .map(m => ({ a: +m![1], b: +m![2], s: m![3], t: m![5].trim() }))
      .filter(r => r.s !== '0' && !/\[(?!\+)/.test(r.t) && r.b - r.a > 0.3 && r.b < MIN * 60);
  const x = new Float32Array(MIN * 60 * 24000).map(() => (Math.random() - 0.5) * 0.004);
  for (const r of refs)
    x.set(
      src.subarray(Math.max(0, Math.round((r.a - 0.15) * 24000)), Math.round((r.b + 0.15) * 24000)),
      Math.max(0, Math.round((r.a - 0.15) * 24000)),
    );
  const id = path.basename(f),
    out: any[] = [],
    jobs: Promise<any>[] = [];
  let t0 = 0,
    early = '';
  /** when the sound really stopped; the detector notices later, and that is part of the wait */
  const stopped = (a: number, b: number) => {
    const y = x.subarray(Math.round(a * 24), Math.round(b * 24));
    let top = 0,
      z = y.length;
    for (const v of y) top = Math.max(top, Math.abs(v));
    while (z > 0 && Math.abs(y[z - 1]) < top * 0.04) z--;
    return a + z / 24;
  };
  const on = (p: any) => {
    if (p.stream !== id) return;
    const at = performance.now() - t0,
      quiet = stopped(p.startMs, p.endMs);
    out.push(p);
    const tr = e.translate(p.text, 'en', {}).catch(() => '');
    jobs.push(
      (async () => {
        const q0 = performance.now(),
          tx = await tr,
          ms = performance.now() - q0;
        if (ms > 8) cost = cost ? cost * 0.7 + ms * 0.3 : ms;
        const waited = performance.now() - t0 - quiet;
        if (p.paused) text.push(waited);
        p.out = tx;
        void at;
        run = run.then(async () => {
          let first = 0;
          const q = performance.now();
          if (tx)
            await e
              .speak({ id: 'f' + Math.random(), text: tx, lang: 'en', spk: p.spk, spkSec: 2, mood: 0 }, () => {
                first ||= performance.now();
              })
              .catch(() => {});
          if (first && p.paused) voice.push(waited + (first - q));
        });
        await run;
      })(),
    );
  };
  const tent = (p: any) => {
    if (p.stream === id && p.text !== early) {
      early = p.text;
      void e.translate(p.text, 'en', {}).catch(() => {});
    }
  };
  let ahead = false;
  const part = (p: any) => {
    if (OLD || p.stream !== id || ahead || cost < 120 || p.text.length < 6) return;
    ahead = true;
    void e
      .translate(p.text, 'en', {})
      .catch(() => {})
      .finally(() => (ahead = false));
  };
  e.on('partial', part);
  e.on('piece', on);
  e.on('tentative', tent);
  e.openStream(id, { expressive: true, langs: [l] });
  t0 = performance.now();
  for (let i = 0; i < x.length; i += 480) {
    const w = t0 + i / 24 - performance.now();
    if (w > 1) await sleep(w);
    e.pushAudio(id, x.slice(i, i + 480));
  }
  await e.flushStream(id);
  await sleep(500);
  await Promise.all(jobs);
  e.closeStream(id);
  e.off('piece', on);
  e.off('tentative', tent);
  e.off('partial', part);
  const ref = units(refs.map(r => r.t).join(' '), l),
    hyp = units(out.map(p => p.text).join(' '), l);
  R[l].e += edit(ref, hyp);
  R[l].n += ref.length;
  R[l].p += out.length;
  // the human transcript, joined to sentences of natural length, translated by the same model
  const whole: string[] = [];
  let cur = '';
  for (const r of refs) {
    cur += r.t;
    if (/[。？！?!]$/.test(r.t) || cur.length > 60) {
      whole.push(cur);
      cur = '';
    }
  }
  if (cur) whole.push(cur);
  const good = (await Promise.all(whole.map(w => e.translate(w, 'en', {}).catch(() => '')))).join(' ');
  R[l].c.push(chrf(out.map(p => p.out).join(' '), good));
  for (const p of out)
    if ((await e.mt.constructor.prototype.finished.call(e.mt, p.text).catch(() => 1)) < 0.02) cuts.push(p.text);
};
const q = [...files];
const t = Date.now();
await Promise.all(
  Array.from({ length: PAR }, async () => {
    for (let f; (f = q.shift());) await one(...f);
  }),
);
const s = (v: number[]) => `${med(v).toFixed(0)} / ${p95(v).toFixed(0)} ms`;
console.log(
  `${OLD ? '0.2.1' : 'new  '} ${PAR} at once, game ${LOAD}: wait for text ${s(text)}, for voice ${s(voice)} (n=${voice.length}) | errors zh ${((100 * R.zh.e) / R.zh.n).toFixed(1)}% ja ${((100 * R.ja.e) / R.ja.n).toFixed(1)}% | kept zh ${med(R.zh.c).toFixed(1)} ja ${med(R.ja.c).toFixed(1)} | pieces ${R.zh.p + R.ja.p}, broken off ${cuts.length} | graphics ${(busy.reduce((a, b) => a + b, 0) / busy.length).toFixed(0)}%, processor ${(((+cpu() - c0) / ((Date.now() - t) / 1000)) * 100).toFixed(0)}% of a core | ${g?.stats(0) ?? ''} ${((Date.now() - t) / 1000).toFixed(0)} s`,
);
g?.stop();
smi.kill();
await e.stop();
process.exit(0);
