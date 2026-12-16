// With the product's real settings: can you tell who is speaking, and is one person consistent across languages? Judged by an unrelated speaker model.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { makeEngine, fleurs, load24, agc, trim, LAB, ROOT } from './harness.ts';
import { down24to16, RATE } from '../../src/engine/audio.ts';
import type { Lang } from '../../src/shared/langs.ts';
const sherpa = createRequire(path.join(ROOT, 'package.json'))('sherpa-onnx-node');
const x = new sherpa.SpeakerEmbeddingExtractor({
  model: path.join(LAB, 'models/spk/spk.onnx'),
  numThreads: 4,
  provider: 'cpu',
});
const emb = (f: Float32Array): Float32Array => {
  const s = x.createStream();
  s.acceptWaveform({ samples: down24to16(f), sampleRate: 16000 });
  s.inputFinished();
  return x.compute(s, false);
};
const cos = (a: Float32Array, b: Float32Array) => {
  let d = 0,
    p = 0,
    q = 0;
  for (let i = 0; i < a.length; i++) {
    d += a[i] * b[i];
    p += a[i] ** 2;
    q += b[i] ** 2;
  }
  return d / Math.sqrt(p * q);
};
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const e = makeEngine('auto', 'id') as any;
await e.start();
const L: Lang[] = ['zh', 'ja', 'ko', 'en'];
const T: Record<string, string[]> = {
  zh: ['昨天我去看了那个电影，真的很好看，下次我们一起去吧。', '我最近在学做菜，昨天第一次做了红烧肉。'],
  ja: [
    '昨日その映画を見に行ったけど、本当に面白かったよ。今度一緒に行こう。',
    '最近料理を習っていて、昨日初めてカレーを作ったんだ。',
  ],
  ko: [
    '어제 그 영화 보러 갔는데 정말 재미있었어. 다음에 같이 가자.',
    '요즘 요리를 배우고 있는데 어제 처음으로 카레를 만들었어.',
  ],
  en: [
    'I went to see that movie yesterday and it was really good, let us go together next time.',
    'I have been learning to cook lately, and yesterday I made curry for the first time.',
  ],
};
const who: any[] = [];
for (const l of L)
  for (const g of ['FEMALE', 'MALE']) {
    const us = fleurs(l).filter(u => u.gender === g && u.dur > 8 && u.dur < 18);
    if (!us[1]) continue;
    const real = trim(agc(load24(us[1].file)));
    who.push({ n: l + g[0], l, real: emb(real), pcm: real, p: (await e.enrol(real, L)).profile, out: {} });
  }
for (const w of who)
  for (const t of L)
    if (t !== w.l) {
      const spk = (await e.tts.extract(w.pcm, true)).spk;
      w.out[t] = [];
      for (const s of T[t]) {
        const p: Int16Array[] = [];
        await e.speak(
          { id: 'i', text: s, lang: t, voice: w.p, spk, spkSec: w.pcm.length / RATE, mood: 0.2 },
          (c: Int16Array) => p.push(c),
        );
        w.out[t].push(
          emb(
            Float32Array.from(
              p.flatMap(c => [...c]),
              v => v / 32768,
            ),
          ),
        );
      }
    }
const toReal: number[] = [],
  right: number[] = [],
  across: number[] = [],
  others: number[] = [],
  rightOut: number[] = [];
for (const w of who) {
  const langs = Object.keys(w.out);
  for (const t of langs)
    for (const v of w.out[t]) {
      toReal.push(cos(v, w.real));
      right.push(+who.every(o => o === w || cos(v, o.real) < cos(v, w.real)));
      for (const t2 of langs) if (t2 > t) for (const v2 of w.out[t2]) across.push(cos(v, v2));
      const same = mean(langs.filter(q => q !== t).flatMap(q => w.out[q].map((z: Float32Array) => cos(v, z))));
      let best = true;
      for (const o of who)
        if (o !== w) {
          const ks = Object.values(o.out).flat() as Float32Array[];
          const m = mean(ks.map(z => cos(v, z)));
          others.push(m);
          if (m > same) best = false;
        }
      rightOut.push(+best);
    }
}
const r = {
  speakers: who.length,
  clips: toReal.length,
  toOwnRealVoice: +mean(toReal).toFixed(3),
  identifiedAgainstRealVoices: +mean(right).toFixed(2),
  samePersonAcrossLanguages: +mean(across).toFixed(3),
  differentPeople: +mean(others).toFixed(3),
  identifiedAmongTranslatedVoices: +mean(rightOut).toFixed(2),
};
console.log(JSON.stringify(r, null, 1));
fs.writeFileSync(path.join(LAB, 'out/identity.json'), JSON.stringify(r));
await e.stop();
process.exit(0);
