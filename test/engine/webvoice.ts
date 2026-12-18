// Which voice does somebody get whose computer has no voice profile (a browser)? Real female and male speakers (RAVDESS), their voice described
// the way a call learns it (the speaker embedding of what they said, no reference recording), and the model's own voice for a few seeds as used
// when nobody may use their voice. Measured by pitch of what comes out. docs/research/21-default-voice.md (voice) and §2 (updates)
//   node test/engine/webvoice.ts
import fs from 'node:fs';
import path from 'node:path';
import { LAB, fleurs, load24, makeEngine } from './harness.ts';
import { prosody } from '../../src/engine/audio.ts';
import { down24to16 } from '../../src/engine/audio.ts';

const e = makeEngine('auto', 'webvoice');
const st = await e.start(['speak']);
if (st.speak !== 'ready') throw new Error(JSON.stringify(st.errors));
const tts = (e as any).tts;
const dir = path.join(LAB, 'data/ravdess/wav');
const pick = (g: string) =>
  fs
    .readdirSync(dir)
    .filter(f => f.includes(`_${g}__`) && f.includes('neutral'))
    .filter((f, i, a) => a.findIndex(x => x.split('_').at(-4) === f.split('_').at(-4)) === i)
    .slice(0, 4);
const f0 = (x: Float32Array) => Math.round(prosody(down24to16(x)).f0);
const text = 'Hello, can you hear me? I think the translation is working well today.';
for (const g of ['female', 'male']) {
  for (const f of pick(g)) {
    const src = load24(path.join(dir, f)),
      { spk } = await tts.extract(src, true),
      out = await tts.speakAll({ text, lang: 'en', spk });
    console.log(g.padEnd(6), 'speaker', f0(src), 'semitones → learned voice', f0(out));
  }
}
// more speakers: FLEURS, English and Chinese, one clip each, by gender; how far the learned voice lands from the speaker
const far: number[] = [];
for (const l of ['en', 'zh'] as const)
  for (const g of ['FEMALE', 'MALE']) {
    const clips = fleurs(l)
      .filter(c => c.gender === g && c.dur > 6 && fs.existsSync(c.file))
      .filter((c, i, a) => a.findIndex(x => x.id === c.id) === i)
      .slice(0, 12);
    for (const c of clips) {
      const src = load24(c.file),
        { spk } = await tts.extract(src, true),
        out = await tts.speakAll({ text, lang: 'en', spk }),
        d = f0(out) - f0(src);
      far.push(d);
      console.log(l, g.padEnd(6), 'speaker', f0(src), '→ learned', f0(out), 'difference', d);
    }
  }
console.log(
  'learned voice more than 6 semitones from the speaker:',
  far.filter(d => Math.abs(d) > 6).length,
  'of',
  far.length,
);
for (const seed of [7, 1234, 99991, 4242, 777777, 31337, 5, 600000, 123456, 8888])
  console.log('no voice, seed', String(seed).padEnd(6), f0(await tts.speakAll({ text, lang: 'en', seed })));
await (e as any).stop?.();
process.exit(0);
