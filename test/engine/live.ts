// End-to-end latency of the real pipeline at real-time speed: microphone audio in -> first translated audio out.
import { agc, makeEngine, fleurs, load24, trim, play, med, p95, LAB, sleep } from './harness.ts';
import type { Piece, VoiceProfile } from '../../src/shared/types.ts';
import type { Lang } from '../../src/shared/langs.ts';
import { SilenceGate, Stretcher, speedFor } from '../../src/shared/playout.ts';
import fs from 'node:fs';
import path from 'node:path';
const device = (process.argv[2] ?? 'auto') as any,
  N = +(process.argv[3] ?? 3);
const e = makeEngine(device === 'cpu' ? 'cpu' : device === 'auto' ? 'auto' : +device, 'live-' + device);
const t0 = performance.now();
const st = await e.start();
console.log(
  'engine up in',
  ((performance.now() - t0) / 1000).toFixed(1),
  's |',
  st.device,
  '|',
  st.hear,
  st.translate,
  st.speak,
);
if (st.speak !== 'ready') {
  console.log(st.errors);
  process.exit(1);
}
console.log('probe', JSON.stringify(await e.probe()));
const rows: any[] = [];
const pairs: [Lang, Lang][] = [
  ['zh', 'en'],
  ['ja', 'zh'],
  ['ko', 'zh'],
  ['en', 'zh'],
  ['zh', 'ja'],
  ['en', 'ko'],
];
const agcLoad = (f: string) => agc(load24(f));
let sink: ((p: Piece) => void) | undefined;
e.on('piece', p => sink?.(p));
for (const [from, to] of pairs) {
  const us = fleurs(from)
    .filter(u => u.gender === 'FEMALE' && u.dur > 6 && u.dur < 16)
    .slice(2, 3 + N);
  const en = trim(agcLoad(fleurs(from).filter(u => u.gender === 'FEMALE' && u.dur > 8 && u.dur < 18)[1].file));
  let v: VoiceProfile;
  {
    const t = performance.now();
    v = (await e.enrol(en, [from, to])).profile;
    console.log(
      `\n${from}->${to} voice enrolled in ${((performance.now() - t) / 1000).toFixed(1)}s size ${(JSON.stringify(v).length / 1024).toFixed(1)}KB`,
    );
  }
  const id = from + to;
  e.openStream(id, { expressive: true });
  for (const u of us.slice(1)) {
    const x = trim(agcLoad(u.file));
    const got: { p: Piece; at: number; txt?: string; first?: number; done?: number; sec?: number }[] = [];
    let chain = Promise.resolve();
    let playHead = 0;
    const pcm: Int16Array[] = [];
    sink = p => {
      if (p.stream !== id) return;
      const g: any = { p, at: performance.now() };
      got.push(g);
      const tr = e.translate(p.text, to, { context: got.slice(0, -1).map(o => ({ who: 'A', text: o.p.text })) });
      chain = chain.then(async () => {
        try {
          g.txt = await tr;
          const gate = new SilenceGate(),
            st = new Stretcher();
          const out = (x: Float32Array) => {
            if (!x.length) return;
            const now = performance.now();
            playHead = Math.max(playHead, now + 60);
            pcm.push(Int16Array.from(x, v => v * 32767));
            playHead += x.length / 24;
          };
          const feed = (x: Float32Array) => out(st.push(x, speedFor((playHead - performance.now()) / 1000)));
          const m = await e.speak(
            {
              id: 'x' + got.length,
              text: g.txt,
              lang: to,
              voice: v,
              spk: p.spk,
              spkSec: (p.endMs - p.startMs) / 1000,
              mood: p.mood,
            },
            c => {
              const y = gate.push(Float32Array.from(c, v => v / 32768));
              if (y.length && !g.first) {
                g.first = performance.now();
                g.heard = Math.max(playHead, g.first + 60);
              }
              feed(y);
            },
          );
          feed(gate.end());
          out(st.end());
          g.sec = m.seconds;
          g.done = performance.now();
        } catch (er) {
          console.log('  ERR', (er as Error).message);
        }
      });
    };
    const t = await play(e, id, x, 2);
    await sleep(400);
    await chain;
    const ok = got.filter(g => g.first);
    if (!ok.length) {
      console.log('  nothing recognised:', u.raw.slice(0, 50));
      continue;
    }
    const r = {
      from,
      to,
      dur: +(x.length / 24000).toFixed(1),
      pieces: got.length,
      firstFromStart: Math.round(ok[0].first! - t.start),
      firstFromEnd: Math.round(ok[0].first! - t.end),
      lastFromEnd: Math.round(ok.at(-1)!.first! - t.end),
      heardFromStart: Math.round((ok[0] as any).heard - t.start),
      tail: Math.round(playHead - t.end),
    };
    rows.push(r);
    console.log('  ', JSON.stringify(r));
    for (const g of got)
      console.log(
        `     [${(g.p.startMs / 1000).toFixed(1)}-${(g.p.endMs / 1000).toFixed(1)} ${g.p.lang} mood ${g.p.mood} asr ${g.p.asrMs}] ${g.p.text}\n        -> ${g.txt} (${g.sec?.toFixed(1)}s)`,
      );
    const n = pcm.reduce((a, c) => a + c.length, 0),
      all = new Int16Array(n);
    let o = 0;
    for (const c of pcm) {
      all.set(c, o);
      o += c.length;
    }
    const { wav16 } = await import('../../src/engine/audio.ts');
    fs.mkdirSync(path.join(LAB, 'out/live'), { recursive: true });
    fs.writeFileSync(
      path.join(LAB, `out/live/${id}-${u.id}.wav`),
      wav16(
        Float32Array.from(all, v => v / 32768),
        24000,
      ),
    );
  }
  e.closeStream(id);
}
const f = (k: string) => rows.map(r => r[k]);
console.log(
  '\nSUMMARY',
  e.status().device,
  'n',
  rows.length,
  '| first audio after speech START p50',
  med(f('firstFromStart')),
  'p95',
  p95(f('firstFromStart')),
  '| last piece first audio after speech END p50',
  med(f('lastFromEnd')),
  'p95',
  p95(f('lastFromEnd')),
  '| playback tail after END p50',
  med(f('tail')),
  'p95',
  p95(f('tail')),
);
fs.writeFileSync(
  path.join(LAB, `out/live-${device}.json`),
  JSON.stringify({ device: e.status().device, probe: e.status().probe, rows }, null, 1),
);
await e.stop();
process.exit(0);
