// The people of the promotional video: three made-up friends with entirely synthetic voices, and what each of them says, in their own voice.
// Nobody real is cloned. はると and 지우 are the characters of demo/ (scripts/make-demo.ts); 小林 is made here the same way: a voice the model
// invents, kept only if it sits in the pitch range of the character in every language, and lines kept only if the recogniser understands them.
//   node --experimental-strip-types promo/cast.ts        -> .lab/promo/cast.json and .lab/promo/<id>-<n>.wav
import fs from 'node:fs';
import path from 'node:path';
import { makeEngine, ROOT } from '../test/engine/harness.ts';
import { down24to16, prosody, wav16 } from '../src/engine/audio.ts';
import { LANG, type Lang } from '../src/shared/langs.ts';
import { edit, units } from '../bench/score.mjs';
import { LINES, PEOPLE } from './script.ts';

const OUT = path.join(ROOT, '.lab', 'promo');
fs.mkdirSync(OUT, { recursive: true });
const e = makeEngine('auto', 'promo') as any;
await e.start();
const hz = (x: Float32Array) => Math.round(100 * 2 ** (prosody(down24to16(x)).f0 / 12));
const within = (h: number, [a, b]: [number, number], slack = 1) => h >= a / slack && h <= b * slack;
const demo = JSON.parse(fs.readFileSync(path.join(ROOT, 'demo', 'friends.json'), 'utf8'));
const out: Record<string, any> = {},
  // a voice once chosen stays: only the lines are made again
  had = fs.existsSync(path.join(OUT, 'cast.json'))
    ? JSON.parse(fs.readFileSync(path.join(OUT, 'cast.json'), 'utf8'))
    : {};
for (const p of PEOPLE) {
  let voice = demo.find((d: any) => d.id === p.from)?.voice ?? had[p.id]?.voice;
  for (let seed = 1; seed <= 150 && !voice; seed++) {
    const x: Float32Array = await e.tts.speakAll({ text: LANG[p.lang].enrol, lang: p.lang, seed });
    if (!within(hz(x), p.pitch)) continue;
    let v;
    try {
      v = (await e.enrol(x, [p.lang])).profile;
    } catch {
      continue;
    }
    const abroad: number[] = [];
    for (const l of ['ja', 'ko', 'en'] as Lang[])
      abroad.push(hz(await e.tts.speakAll({ text: LANG[l].sample, lang: l, spk: v.spk })));
    if (abroad.every(h => within(h, p.pitch, 1.12))) {
      voice = v;
      console.log(p.name, 'seed', seed, hz(x) + ' Hz, abroad', abroad.join('/'));
    }
  }
  if (!voice) throw new Error('no natural voice for ' + p.name);
  out[p.id] = { ...p, voice, clips: [] };
}
for (const [i, l] of LINES.entries()) {
  const p = out[l.who],
    said = l.said ?? l.text;
  let best: { x: Float32Array; err: number } | undefined;
  for (let s = 7; s < 19; s++) {
    const x = await e.tts.speakAll({ text: said, lang: p.lang, spk: p.voice.spk, seed: s }),
      r = units(said, p.lang),
      err =
        edit(r, units((await e.hear(down24to16(x), { lang: p.lang })).text, p.lang)) / r.length +
        (within(hz(x), p.pitch, 1.25) ? 0 : 1);
    if (!best || err < best.err) best = { x, err };
    if (err < 0.02) break;
  }
  const f = `${l.who}-${i + 1}.wav`;
  fs.writeFileSync(path.join(OUT, f), wav16(down24to16(best!.x), 16000));
  p.clips.push({ line: i, file: f, sec: +(best!.x.length / 24000).toFixed(2) });
  console.log(`  ${p.name}: ${l.text}  ${hz(best!.x)} Hz, misread ${(best!.err * 100).toFixed(0)}%`);
}
fs.writeFileSync(path.join(OUT, 'cast.json'), JSON.stringify(out, null, 1));
await e.stop();
process.exit(0);
