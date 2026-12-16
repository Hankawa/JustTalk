// Switching languages mid-conversation, half-foreign sentences, and sounds that are not speech, through the live path.
import fs from 'node:fs';
import { makeEngine, load24, fleurs, trim, agc, LAB } from './harness.ts';
import { units, edit } from '../../bench/score.mjs';
import type { Lang } from '../../src/shared/langs.ts';
const e = makeEngine('auto', 'switch') as any;
await e.start(['hear']);
let busy = 0;
const f0 = e.hear.bind(e);
e.hear = async (...a: any[]) => {
  busy++;
  try {
    return await f0(...a);
  } finally {
    busy--;
  }
};
const tick = () => new Promise(r => setImmediate(r));
const live = async (x: Float32Array, langs: Lang[]) => {
  const o: any[] = [],
    on = (p: any) => o.push(p);
  e.on('piece', on);
  e.openStream('s', { expressive: false, langs });
  for (let i = 0; i < x.length; i += 480) {
    e.pushAudio('s', x.slice(i, i + 480));
    do await tick();
    while (busy);
  }
  await e.flushStream('s');
  for (let i = 0; i < 10; i++) await tick();
  e.closeStream('s');
  e.off('piece', on);
  return o;
};
const gap = (s: number) => new Float32Array(24000 * s).map(() => (Math.random() - 0.5) * 0.003),
  join = (p: Float32Array[]) => {
    const o = new Float32Array(p.reduce((n, x) => n + x.length, 0));
    let k = 0;
    for (const x of p) {
      o.set(x, k);
      k += x.length;
    }
    return o;
  };
// one person (declares their first language only) alternates with other languages, with a normal 1.2 s or a hasty 0.5 s pause
for (const pause of [1.2, 0.5])
  for (const seq of [
    ['zh', 'en', 'zh', 'ja'],
    ['ja', 'en', 'ja', 'ko'],
    ['en', 'de', 'en', 'fr'],
    ['ko', 'en', 'zh', 'ko'],
    ['de', 'en', 'de', 'it'],
    ['es', 'en', 'pt', 'es'],
  ] as Lang[][]) {
    const us = seq.map((l, i) => fleurs(l).filter(u => u.dur > 4 && u.dur < 9)[4 + i]),
      x = join(us.flatMap(u => [gap(pause), trim(agc(load24(u.file)))]).concat(gap(1.5)));
    const o = await live(x, [seq[0]]);
    const right = seq.filter((l, i) => {
      const r = units(us[i].raw, l),
        h = units(
          o
            .filter(p => p.lang === l)
            .map(p => p.text)
            .join(' '),
          l,
        );
      let best = edit(r, h) - Math.max(0, h.length - r.length);
      return best / r.length < 0.35;
    }).length;
    console.log(
      `pause ${pause}s ${seq.join('>')}: ${right}/4 understood in the right language | ${o.map(p => p.lang + ':' + p.text.slice(0, 16)).join(' | ')}`,
    );
  }
// coughs, laughter, breaths and room sounds that annotators marked in the dialogues
let n = 0,
  fake = 0;
const ex: string[] = [];
for (const d of ['mdzh', 'mdja'])
  for (const f of fs.readdirSync(`${LAB}/data/conv/${d}`).filter(f => /^A.*txt$/.test(f))) {
    const wav = load24(`${LAB}/data/conv/${d}/${f.replace('txt', 'wav')}`);
    for (const l of fs.readFileSync(`${LAB}/data/conv/${d}/${f}`, 'utf8').split('\n')) {
      const m = l.match(/^﻿?\[([\d.]+),([\d.]+)\]\s+\S+\s+\S+\s+\[(SONANT|ENS|SYSTEM|LAUGHTER|MUSIC)\]\s*$/);
      if (!m || +m[2] - +m[1] > 6) continue;
      const o = await live(
        join([gap(0.8), wav.slice(Math.round(+m[1] * 24000), Math.round(+m[2] * 24000)), gap(1.5)]),
        [d === 'mdzh' ? 'zh' : 'ja'],
      );
      n++;
      const t = o.filter(p => !p.nonverbal);
      if (t.length) {
        fake++;
        ex.push(`${m[3]}: ${t.map(p => p.text + ' ' + p.conf).join('|')}`);
      }
    }
  }
console.log(`non-speech sounds turned into words: ${fake}/${n}  ${ex.slice(0, 12).join(' ; ')}`);
await e.stop();
process.exit(0);
