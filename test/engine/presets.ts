// Generic voices for people without a voice profile (docs/research/21-default-voice.md). A voice the model makes up from a seed changes from sentence to
// sentence; its speaker description, taken once from what it said, does not. This makes such descriptions from many seeds and measures how high each
// voice is and how steady it stays over three languages, so that a few can be chosen that cover low to high. They belong to nobody.
//   node test/engine/presets.ts [seeds=60]      writes .lab/presets.json
//   node test/engine/presets.ts --make         the chosen ones: src/shared/voices.ts and a short sample of each in every language of the interface
import fs from 'node:fs';
import path from 'node:path';
import { LAB, makeEngine } from './harness.ts';
import { prosody, down24to16 } from '../../src/engine/audio.ts';
import type { Lang } from '../../src/shared/langs.ts';

const N = +(process.argv[2] ?? 60),
  MAKE = process.argv.includes('--make');
const e = makeEngine('auto', 'presets');
const st = await e.start(['speak']);
if (st.speak !== 'ready') throw new Error(JSON.stringify(st.errors));
const tts = (e as any).tts;
const f0 = (x: Float32Array) => prosody(down24to16(x)).f0;
const SAY: [Lang, string][] = [
  ['en', 'Hello, can you hear me? I think the translation is working well today.'],
  ['zh', '你好，听得到吗？我觉得今天翻译效果挺不错的。'],
  ['ja', 'もしもし、聞こえますか？今日は翻訳の調子がいいみたいです。'],
];
/** chosen from a run of 60 (research 21): low to high, each steady within about 2 semitones over three languages */
const CHOSEN = [142542, 197975, 245489, 118785, 300922, 253408];
if (MAKE) {
  const { execFileSync } = await import('node:child_process');
  const { LANG } = await import('../../src/shared/langs.ts');
  const { wav16 } = await import('../../src/engine/audio.ts');
  const found = JSON.parse(fs.readFileSync(path.join(LAB, 'presets.json'), 'utf8')) as any[],
    dir = path.resolve('resources/voices');
  fs.mkdirSync(dir, { recursive: true });
  const list = CHOSEN.map((seed, i) => {
    const p = found.find(x => x.seed === seed);
    if (!p) throw new Error('not measured: ' + seed);
    return { id: 'g' + (i + 1), f0: p.mean, spk: p.spk as string };
  });
  for (const v of list)
    for (const l of ['zh', 'en', 'ja', 'ko', 'ru', 'th', 'vi', 'id'] as Lang[]) {
      // the first voice model does not speak Thai, Vietnamese or Indonesian; a sample is about how the voice sounds, so those get the English one
      const say = (LANG[l].world ? 'en' : l) as Lang,
        text = LANG[say].sample;
      const pcm = await tts.speakAll({ text, lang: say, spk: v.spk }),
        wav = path.join(LAB, 'tmp-voice.wav');
      fs.writeFileSync(wav, wav16(pcm, 24000));
      execFileSync('ffmpeg', [
        '-v',
        'error',
        '-y',
        '-i',
        wav,
        '-ac',
        '1',
        '-c:a',
        'aac',
        '-b:a',
        '32k',
        path.join(dir, `${v.id}-${l}.m4a`),
      ]);
      console.log(v.id, l, (pcm.length / 24000).toFixed(1), 's', f0(pcm).toFixed(1));
    }
  fs.writeFileSync(
    'src/shared/voices.ts',
    `// Generic voices for people without a voice profile: speaker descriptions of voices the voice model made up itself (test/engine/presets.ts,
// docs/research/21-default-voice.md). They belong to nobody. \`f0\`: how high each one sounds, in semitones as audio.ts measures it.
export interface GenericVoice {
  id: string;
  f0: number;
  spk: string;
}
export const GENERIC: GenericVoice[] = ${JSON.stringify(list, null, 1)};
`,
  );
  await (e as any).stop?.();
  process.exit(0);
}
const out: any[] = [];
for (let seed = 1; seed <= N; seed++) {
  const made = await tts.speakAll({
    text: 'This is how I sound when I talk with my friends.',
    lang: 'en',
    seed: seed * 7919,
  });
  if (made.length < 24000) continue;
  const { spk } = await tts.extract(made, true);
  const p: number[] = [],
    secs: number[] = [];
  for (const [lang, text] of SAY) {
    const x = await tts.speakAll({ text, lang, spk });
    p.push(f0(x));
    secs.push(x.length / 24000);
  }
  const mean = p.reduce((a, b) => a + b, 0) / p.length,
    spread = Math.max(...p) - Math.min(...p);
  out.push({
    seed: seed * 7919,
    made: +f0(made).toFixed(1),
    mean: +mean.toFixed(1),
    spread: +spread.toFixed(1),
    secs,
    spk,
  });
  console.log(
    String(seed * 7919).padEnd(7),
    'made',
    f0(made).toFixed(1),
    '| with its description',
    p.map(x => x.toFixed(1)).join(' '),
    '| spread',
    spread.toFixed(1),
    '| s',
    secs.map(s => s.toFixed(1)).join(' '),
  );
}
fs.writeFileSync(path.join(LAB, 'presets.json'), JSON.stringify(out));
await (e as any).stop?.();
process.exit(0);
