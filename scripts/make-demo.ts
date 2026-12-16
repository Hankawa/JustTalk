// Builds demo/: three simulated friends with entirely synthetic voices (no real person is cloned) and a short scripted chat in which they call each other by name.
//   node --experimental-strip-types scripts/make-demo.ts
// Voices made up by a speech model can be odd (0.1.0 shipped a man's name with a 340 Hz voice). Every voice must therefore sit in the pitch range of its
// character, stay there when it speaks another language, and every clip must be understood word for word by the recogniser.
import fs from 'node:fs';
import path from 'node:path';
import { makeEngine, ROOT } from '../test/engine/harness.ts';
import { down24to16, prosody, wav16 } from '../src/engine/audio.ts';
import { LANG, type Lang } from '../src/shared/langs.ts';
import { edit, units } from '../bench/score.mjs';
const OUT = path.join(ROOT, 'demo');
fs.mkdirSync(OUT, { recursive: true });
const e = makeEngine('auto', 'demo') as any;
await e.start();
const hz = (x: Float32Array) => Math.round(100 * 2 ** (prosody(down24to16(x)).f0 / 12));
// [what is written, what is said]: names are said the way the speaker's language says them
interface Cast {
  id: string;
  name: string;
  lang: Lang;
  hue: number;
  pitch: [number, number];
  lines: [string, string?][];
}
const cast: Cast[] = [
  {
    id: 'haruto',
    name: 'はると',
    lang: 'ja',
    hue: 84,
    pitch: [95, 170],
    lines: [
      ['あ、聞こえる？こんばんは、はるとです。'],
      ['今日は仕事が早く終わったから、ラーメン食べてきたんだ。'],
      [
        'えっ、지우、それめっちゃ面白そう！今度みんなでやろうよ。',
        'えっ、ジウ、それめっちゃ面白そう！今度みんなでやろうよ。',
      ],
      ['そろそろ寝ないと。Maya、また話そうね！', 'そろそろ寝ないと。マヤ、また話そうね！'],
    ],
  },
  {
    id: 'jiwoo',
    name: '지우',
    lang: 'ko',
    hue: 228,
    pitch: [95, 180],
    lines: [
      ['안녕하세요! 저는 지우예요, 만나서 반가워요.'],
      [
        'はると, 라면 진짜 부럽다. 저는 아직 저녁도 못 먹었어요.',
        '하루토, 라면 진짜 부럽다. 저는 아직 저녁도 못 먹었어요.',
      ],
      ['이번 주말에 같이 게임할 사람 있어요?'],
      ['네, 오늘 너무 재밌었어요. 다음에 또 봐요!'],
    ],
  },
  {
    id: 'maya',
    name: 'Maya',
    lang: 'en',
    hue: 300,
    pitch: [165, 260],
    lines: [
      ["Hey everyone! It's still morning over here, so excuse my sleepy voice."],
      ['Wait, hold on, can you all actually understand me? This is so cool!'],
      [
        "I'm in for the weekend. はると, what time works for you?",
        "I'm in for the weekend. Haruto, what time works for you?",
      ],
      ['Alright, good night you two, and good morning to me.'],
    ],
  },
];
const within = (h: number, [a, b]: [number, number], slack = 1) => h >= a / slack && h <= b * slack;
const out = [];
for (const c of cast) {
  let voice: any;
  for (let seed = 1; seed <= 120 && !voice; seed++) {
    const x: Float32Array = await e.tts.speakAll({ text: LANG[c.lang].enrol, lang: c.lang, seed });
    if (!within(hz(x), c.pitch)) continue;
    let p;
    try {
      p = (await e.enrol(x, [c.lang])).profile;
    } catch {
      continue;
    }
    const abroad = [];
    for (const l of ['zh', 'en', 'ja'] as Lang[])
      abroad.push(hz(await e.tts.speakAll({ text: LANG[l].sample, lang: l, spk: p.spk })));
    if (abroad.every(h => within(h, c.pitch, 1.12))) {
      voice = p;
      console.log(c.name, 'seed', seed, hz(x) + ' Hz, abroad', abroad.join('/'));
    }
  }
  if (!voice) throw new Error('no natural voice for ' + c.name);
  const clips = [];
  for (const [i, [text, said]] of c.lines.entries()) {
    let best: { x: Float32Array; err: number } | undefined;
    for (let s = 7; s < 17; s++) {
      const x = await e.tts.speakAll({ text: said ?? text, lang: c.lang, spk: voice.spk, seed: s }),
        r = units(said ?? text, c.lang),
        err =
          edit(r, units((await e.hear(down24to16(x), { lang: c.lang })).text, c.lang)) / r.length +
          (within(hz(x), c.pitch, 1.25) ? 0 : 1);
      if (!best || err < best.err) best = { x, err };
      if (err < 0.02) break;
    }
    console.log(`  ${text}  ${hz(best!.x)} Hz, misread ${(best!.err * 100).toFixed(0)}%`);
    const f = `${c.id}-${i + 1}.wav`;
    fs.writeFileSync(path.join(OUT, f), wav16(best!.x, 24000));
    clips.push({ file: f, text });
  }
  out.push({ id: c.id, name: c.name, lang: c.lang, hue: c.hue, voice, clips });
}
fs.writeFileSync(path.join(OUT, 'friends.json'), JSON.stringify(out, null, 1));
await e.stop();
process.exit(0);
