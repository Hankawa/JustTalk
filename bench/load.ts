// What each stage costs while a game uses the graphics card, and what that does to the game.
//   node --experimental-strip-types bench/load.ts [none,90,0] [label]      90 = game capped at 90 frames per second, 0 = game without a limit
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { agc, fleurs, LAB, load24, makeEngine, med, p95, ROOT, sleep, trim } from '../test/engine/harness.ts';
import { hearPrompt } from '../src/engine/asr.ts';
import { buildPrompt } from '../src/engine/mt.ts';
import { request } from '../src/engine/http.ts';
import { down24to16, wav16 } from '../src/engine/audio.ts';
export interface Game {
  fps: number;
  med: number;
  p99: number;
}
export async function game(fps: number, work = 9) {
  const log: Game[] = [],
    p = spawn(
      path.join(ROOT, 'node_modules/electron/dist/electron.exe'),
      ['bench/game.cjs', String(work), String(fps)],
      { cwd: ROOT },
    );
  let cal = false;
  p.stdout.on('data', b => {
    for (const l of String(b).split('\n'))
      if (l.startsWith('{')) {
        const j = JSON.parse(l);
        if (j.calibrated) cal = true;
        else if (j.fps) log.push(j);
        else console.log(l);
      }
  });
  for (let i = 0; i < 100 && !cal; i++) await sleep(200);
  await sleep(1500);
  return {
    log,
    stats: (from: number) => {
      const l = log.slice(from);
      return l.length
        ? `game ${med(l.map(x => x.fps)).toFixed(0)} fps, median ${med(l.map(x => x.med)).toFixed(1)} ms, p99 ${med(l.map(x => x.p99)).toFixed(1)} (worst second ${Math.max(...l.map(x => x.p99)).toFixed(1)}) ms`
        : '';
    },
    stop: () => p.kill(),
  };
}
const conv = () => {
  // real dialogue, hand-cut sentences of 1.5 to 6 s
  const f = path.join(LAB, 'data/conv/mdzh/A1012_S0004_0_G0020'),
    x = load24(f + '.wav');
  return fs
    .readFileSync(f + '.txt', 'utf8')
    .replace(/^﻿/, '')
    .split('\n')
    .map(l => l.match(/^\[([\d.]+),([\d.]+)\]\s+(\S+)\s+(\S+)\s*(.*)/))
    .filter(Boolean)
    .map(m => ({ a: +m![1], b: +m![2], s: m![3], t: m![5].trim() }))
    .filter(r => r.s !== '0' && !/\[/.test(r.t) && r.b - r.a > 1.5 && r.b - r.a < 6)
    .slice(0, 14)
    .map(r => ({
      text: r.t,
      pcm: down24to16(x.slice(Math.round((r.a - 0.1) * 24000), Math.round((r.b + 0.1) * 24000))),
    }));
};
if (process.argv[1].replaceAll('\\', '/').endsWith('bench/load.ts')) {
  const loads = (process.argv[2] ?? 'none,90,0').split(','),
    label = process.argv[3] ?? 'now';
  const e = makeEngine((process.env.DEV ?? 'auto') as any, 'load') as any;
  await e.start();
  if (process.env.PRIO)
    console.log(
      execFileSync('powershell', [
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        '.lab/prio.ps1',
        '-ids',
        e.status().pids.join(','),
        '-class',
        process.env.PRIO,
      ])
        .toString()
        .trim(),
    );
  const C = conv(),
    x = trim(agc(load24(fleurs('zh').filter((u: any) => u.dur > 8 && u.dur < 14)[2].file))),
    { spk } = await e.tts.extract(x, true),
    voice = { v: 2, id: 'test-voice', spk };
  const key = (s: any) => ({ authorization: 'Bearer ' + s.token });
  const marker = (await (await request(e.ear.base + '/props', { headers: key(e.ear) })).json()).media_marker;
  for (const l of loads) {
    const g = l === 'none' ? undefined : await game(+l),
      from = g?.log.length ?? 0;
    const A: any[] = [],
      M: any[] = [],
      F: number[] = [],
      R: number[] = [];
    if (l !== 'none' && process.env.ALONE) {
      await sleep(5000);
      console.log('   alone:', g!.stats(from));
    }
    const from2 = g?.log.length ?? 0;
    for (const [i, c] of C.entries()) {
      let t = performance.now();
      const a = await (
        await request(e.ear.base + '/completion', {
          headers: key(e.ear),
          body: JSON.stringify({
            prompt: {
              prompt_string: hearPrompt(marker, '', {}),
              multimodal_data: [wav16(c.pcm, 16000).toString('base64')],
            },
            temperature: 0,
            n_predict: 120,
            cache_prompt: true,
            special: true,
          }),
        })
      ).json();
      A.push({ ms: performance.now() - t, ...a.timings });
      t = performance.now();
      const m = await (
        await request(e.mind.base + '/v1/chat/completions', {
          headers: key(e.mind),
          body: JSON.stringify({
            messages: [{ role: 'user', content: buildPrompt(c.text + ' '.repeat(loads.indexOf(l)), 'en') }],
            temperature: 0,
            top_k: 1,
            repeat_penalty: 1.05,
            max_tokens: 100,
            cache_prompt: true,
          }),
        })
      ).json();
      M.push({ ms: performance.now() - t, ...m.timings });
      const s = await e.speak({ id: 'probe', text: m.choices[0].message.content, lang: 'en', voice }, () => {});
      F.push(s.firstMs);
      R.push(s.totalMs / 1000 / s.seconds);
      void i;
    }
    const f = (v: any[], k: string) => med(v.map(x => x[k]));
    console.log(
      `${label} | load ${l.padEnd(4)} | hear ${med(A.map(x => x.ms)).toFixed(0)} / p95 ${p95(A.map(x => x.ms)).toFixed(0)} ms (read ${f(A, 'prompt_ms').toFixed(0)}, ${f(A, 'predicted_n')} tokens x ${f(A, 'predicted_per_token_ms').toFixed(1)}) | translate ${med(M.map(x => x.ms)).toFixed(0)} / ${p95(M.map(x => x.ms)).toFixed(0)} ms (read ${f(M, 'prompt_n')} tokens ${f(M, 'prompt_ms').toFixed(0)}, ${f(M, 'predicted_n')} x ${f(M, 'predicted_per_token_ms').toFixed(1)}) | voice first ${med(F).toFixed(0)} / ${p95(F).toFixed(0)} ms, speed ${med(R).toFixed(2)} / ${p95(R).toFixed(2)} | ${g?.stats(from2) ?? ''}`,
    );
    g?.stop();
    await sleep(800);
  }
  await e.stop();
  process.exit(0);
}
