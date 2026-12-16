// Does expression survive with the product's own mood estimate and blending? (RAVDESS actors, English -> Chinese and Japanese)
import fs from 'node:fs';
import path from 'node:path';
import { makeEngine, load24, trim, LAB } from './harness.ts';
import { down24to16, prosody, RATE } from '../../src/engine/audio.ts';
const D = path.join(LAB, 'data/ravdess/wav'),
  all = fs.readdirSync(D).filter(f => f.includes('_speech_'));
const e = makeEngine('auto', 'expr') as any;
await e.start();
const corr = (a: number[], b: number[]) => {
  const m = (v: number[]) => v.reduce((x, y) => x + y, 0) / v.length,
    p = m(a),
    q = m(b);
  let n = 0,
    s = 0,
    t = 0;
  for (let i = 0; i < a.length; i++) {
    n += (a[i] - p) * (b[i] - q);
    s += (a[i] - p) ** 2;
    t += (b[i] - q) ** 2;
  }
  return n / Math.sqrt(s * t);
};
const T: any = { zh: '孩子们正在门口说话呢。', ja: '子供たちがドアのそばで話しているよ。' };
const rows: any[] = [];
for (const a of [...new Set(all.map(f => f.match(/repetition_(\d+)_/)![1]))].slice(0, 8)) {
  const get = (em: string, i: string) => {
    const f = all.find(f => f.includes(`speech_${em}_${i}`) && f.includes(`repetition_${a}_`));
    return (
      f && trim(load24(path.join(D, f)).map(v => Math.max(-0.98, Math.min(0.98, v * 8))))
    ); /* corpus is very quiet; one fixed gain keeps loudness differences */
  };
  const neu = get('neutral', 'normal');
  if (!neu) continue;
  const id = { v: 2, id: 'expr' + a, spk: (await e.tts.extract(neu, true)).spk },
    base = prosody(down24to16(neu));
  const ref: any = {};
  for (const em of ['neutral', 'happy', 'sad', 'angry', 'fearful']) {
    const x = em === 'neutral' ? neu : get(em, 'strong');
    if (!x) continue;
    const p = prosody(down24to16(x)),
      mood = em === 'neutral' ? 0 : Math.min(1.5, Math.abs(p.f0 - base.f0) / 4.5 + Math.max(0, p.db - base.db - 2) / 8),
      spk = (await e.tts.extract(x, true)).spk;
    for (const l of ['zh', 'ja']) {
      const c: Int16Array[] = [];
      await e.speak({ id: 'e', text: T[l], lang: l, voice: id, spk, spkSec: x.length / RATE, mood }, (q: Int16Array) =>
        c.push(q),
      );
      const o = prosody(
        down24to16(
          Float32Array.from(
            c.flatMap(q => [...q]),
            v => v / 32768,
          ),
        ),
      );
      if (em === 'neutral') ref[l] = o;
      rows.push({
        a,
        em,
        l,
        mood: +mood.toFixed(2),
        src: [p.f0 - base.f0, p.db - base.db],
        out: [o.f0 - ref[l].f0, o.db - ref[l].db],
      });
    }
  }
}
console.log(
  'clips',
  rows.length,
  '| pitch follows',
  corr(
    rows.map(r => r.src[0]),
    rows.map(r => r.out[0]),
  ).toFixed(2),
  '| loudness follows',
  corr(
    rows.map(r => r.src[1]),
    rows.map(r => r.out[1]),
  ).toFixed(2),
);
for (const em of ['happy', 'sad', 'angry', 'fearful']) {
  const q = rows.filter(r => r.em === em),
    m = (f: (r: any) => number) => (q.reduce((n, r) => n + f(r), 0) / q.length).toFixed(1);
  console.log(
    em.padEnd(8),
    'mood',
    m(r => r.mood),
    '| pitch',
    m(r => r.src[0]),
    '->',
    m(r => r.out[0]),
    'st | loudness',
    m(r => r.src[1]),
    '->',
    m(r => r.out[1]),
    'dB',
  );
}
await e.stop();
process.exit(0);
