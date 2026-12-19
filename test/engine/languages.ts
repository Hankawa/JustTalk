// Every language offered in the interface, through every stage, with real human recordings as input.
//   node --experimental-strip-types test/engine/languages.ts [n=12] [langs=all]
import { makeEngine, fleurs, load24, agc, trim, med } from './harness.ts';
import { down24to16 } from '../../src/engine/audio.ts';
import { frameCap } from '../../src/engine/tts.ts';
import { LANGS, type Lang } from '../../src/shared/langs.ts';
import fs from 'node:fs';
const N = +(process.argv[2] ?? 12);
const e = makeEngine('auto', 'langs') as any;
await e.start();
await e.setWorld(true); // the second voice model, for the languages the first one does not speak
for (let i = 0; i < 120 && e.extra?.state !== 'ready'; i++) await new Promise(r => setTimeout(r, 1000));
const only = process.argv[3]?.split(',');
const units = (s: string, l: Lang) => {
  s = s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{S}]/gu, /zh|ja|ko/.test(l) ? '' : ' ');
  return /zh|ja|ko/.test(l) ? [...s.replace(/\s+/g, '')] : s.split(/\s+/).filter(Boolean);
};
const ed = (a: string[], b: string[]) => {
  let p = b.map((_, i) => i + 1);
  p.unshift(0);
  for (let i = 1; i <= a.length; i++) {
    const c = [i];
    for (let j = 1; j <= b.length; j++)
      c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    p = c;
  }
  return p[b.length];
};
const voiceU = fleurs('zh').filter(u => u.gender === 'FEMALE' && u.dur > 8 && u.dur < 18)[1];
const { profile } = await e.enrol(
  trim(agc(load24(voiceU.file))),
  LANGS.map(l => l.code),
);
const rows: any[] = [];
const { settled, Tongues } = await import('../../src/engine/asr.ts');
let sn = 0,
  sok = 0;
for (const { code: l } of LANGS.filter(x => !only || only.includes(x.code))) {
  const us = fleurs(l)
    .filter(u => u.here && u.dur > 3 && u.dur < 14)
    .slice(0, N);
  const quick = settled(e.hear, new Tongues([l])),
    final = e.hear;
  let ef = 0,
    ea = 0,
    n = 0,
    lid = 0,
    et = 0,
    nt = 0,
    cap = 0;
  const first: number[] = [],
    ratio: number[] = [];
  for (const u of us) {
    const x = down24to16(trim(agc(load24(u.file))));
    const f = await quick(x),
      a = await final(x);
    if (f.lang === l && a.lang === l) lid++;
    {
      const s = x.slice(0, (16000 * 2.2) | 0);
      const h = await quick(s);
      sn++;
      if (h.lang === l) sok++;
      else if (h.text) console.log('     2 s clip', l, '->', h.lang, h.text.slice(0, 60));
    }
    const r = units(u.raw, l);
    ef += ed(r, units(f.text, l));
    ea += ed(r, units(a.text, l));
    n += r.length;
  }
  for (const u of us.slice(0, 8)) {
    const p: Int16Array[] = [];
    const t = u.raw;
    const m = await e.speak({ id: 'l', text: t, lang: l, voice: profile }, (c: Int16Array) => p.push(c));
    first.push(m.firstMs);
    ratio.push((m.seconds * 12.5) / frameCap(t, l));
    if (m.seconds * 12.5 >= frameCap(t, l) - 1) cap++;
    const y = Float32Array.from(
      p.flatMap(c => [...c]),
      v => v / 32768,
    );
    const h = await e.hear(down24to16(y), { lang: l });
    const r = units(t, l);
    et += ed(r, units(h.text, l));
    nt += r.length;
  }
  const sample = await e.translate('哈哈，你这人真逗，周末一起出来玩吧。', l === 'zh' ? 'en' : l);
  const row = {
    lang: l,
    languageRight: `${lid}/${us.length}`,
    fastErr: +((100 * ef) / n).toFixed(1),
    mainErr: +((100 * ea) / n).toFixed(1),
    voiceErr: +((100 * et) / nt).toFixed(1),
    firstMs: med(first),
    truncated: cap,
    longest: +Math.max(...ratio).toFixed(2),
    sample,
  };
  rows.push(row);
  console.log(JSON.stringify(row));
}
fs.writeFileSync('.lab/out/languages.json', JSON.stringify(rows, null, 1));
console.log('language right from the first 2.2 s, no history:', sok + '/' + sn);
await e.stop();
process.exit(0);
