// Halves of one sentence with a pause between them: does the live chain keep them together, and what does waiting cost where a sentence really ended?
// The sentences are invented, cut the way a real call in Mexican Spanish was cut (research 15): after an article, a preposition or the
// first half of a name. Until 2026-12-19 they were the call's own lines (numbers in research 15 and 18); they were replaced so that nothing
// anybody said is in the repository. The speech is synthetic, in the voice of a FLEURS speaker
// from Latin America, with pauses of a chosen length. Same audio for both rule sets.
//   node --experimental-strip-types test/engine/pauses.ts          V042=1 for the pauses of 0.4.2
// PACE=quick|auto|whole for the preference of 0.4.8 (auto is the rule of 0.4.7).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { LAB, fleurs, load24, makeEngine, med, p95, play, sleep, trim } from './harness.ts';
import { FAST } from '../../src/engine/segmenter.ts';
import type { Piece } from '../../src/shared/types.ts';

if (process.env.V042) Object.assign(FAST, { hangMs: 640, brokenMs: 800, unsure: 0, judgeMs: 420 });
const SPLIT = [
  ['normalmente los sábados', 'juego como hasta las dos'],
  ['pero el que me ayudó con la tarea fue', 'mi primo, el más chico.'],
  ['la aplicación también traduce las voces', 'en tiempo real.'],
  ['mi hermana hace videos y cosas así, pero', 'no tanto de juegos.'],
  ['si quieres jugar ya conoces', 'los días en que estoy libre.'],
  ['lo puedes comprar en la tienda de', 'Steam.'],
  ['oye, compadre, te quería contar', 'que ya terminé el nivel.'],
  ['quiero aprender bien el', 'idioma, pero se me olvida todo.'],
  ['el mes que entra', 'empiezo un curso nuevo.'],
  ['realidad', 'virtual.'],
];
const WHOLE = [
  'Ella está hablando japonés.',
  'Platicamos tranquilos.',
  'Bueno, compa, estuvo padre.',
  'Nada más creo el canal y les paso el enlace.',
  'Okay, está bien largo.',
  'Ojalá que sí le entienda.',
  'Entro y jugamos un ratito.',
  'Bueno, chavos, qué gusto platicar con ustedes.',
  'Ahí nos vemos.',
  'Mira, como que no le entiende y ya.',
];
const GAPS = [0.5, 0.8, 1.1, 1.4];
const D = path.join(LAB, 'realtalk/pauses');
const e = makeEngine('auto', 'pauses') as any;
await e.start();
const PACE = process.env.PACE ?? 'auto';
e.setPace(PACE === 'base' ? 'auto' : PACE);

const clip = async (t: string, i: number, spk: string) => {
  const f = path.join(D, `${i}.wav`);
  if (!fs.existsSync(f)) {
    const { wav16 } = await import('../../src/engine/audio.ts');
    fs.mkdirSync(D, { recursive: true });
    const x = await e.tts.speakAll({ text: t, lang: 'es', spk, seed: 7 + i });
    fs.writeFileSync(f + '.tmp.wav', wav16(x, 24000));
    // a little room noise, as from a real microphone
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', f + '.tmp.wav', '-af', 'volume=0.8', '-ar', '24000', f]);
    fs.unlinkSync(f + '.tmp.wav');
  }
  return load24(f);
};
const ref = fleurs('es').find(x => x.dur > 6)!;
const spk = (await e.tts.extract(load24(ref.file), true)).spk;
const texts = [...SPLIT.flat(), ...WHOLE];
const audio: Float32Array[] = [];
// without the silence the voice model leaves around a sentence: the pause is the one set here
for (const [i, t] of texts.entries()) audio.push(trim(await clip(t, i, spk))); // 50 ms either side
const quiet = (s: number) => {
  const x = new Float32Array(Math.round(s * 24000));
  for (let i = 0; i < x.length; i++) x[i] = (Math.random() - 0.5) * 0.0006;
  return x;
};
const R = 24000;
for (const gap of GAPS) {
  // the stream: every split sentence with `gap` seconds between its halves, every whole one, 2.6 s apart
  const parts: Float32Array[] = [],
    marks: { kind: 'split' | 'whole'; from: number; to: number; gap?: [number, number] }[] = [];
  let at = 0;
  const push = (x: Float32Array) => {
    parts.push(x);
    at += x.length;
  };
  const order = SPLIT.flatMap((_, i) => [['split', i] as const, ['whole', i] as const]);
  push(quiet(1));
  for (const [kind, i] of order) {
    const from = at;
    let g: [number, number] | undefined;
    if (kind === 'split') {
      push(audio[i * 2]);
      g = [at / R, at / R + gap];
      push(quiet(gap));
      push(audio[i * 2 + 1]);
    } else push(audio[SPLIT.length * 2 + i]);
    marks.push({ kind, from: from / R, to: at / R, gap: g });
    push(quiet(2.6));
  }
  const all = new Float32Array(at);
  let o = 0;
  for (const p of parts) {
    all.set(p, o);
    o += p.length;
  }
  const got: (Piece & { wall: number })[] = [];
  const on = (p: Piece) => p.stream === 'p' + gap && got.push({ ...p, wall: performance.now() });
  e.on('piece', on);
  e.openStream('p' + gap, { expressive: false, langs: ['es'] });
  const t = await play(e, 'p' + gap, all, 3);
  await e.flushStream('p' + gap);
  await sleep(1500);
  e.off('piece', on);
  e.closeStream('p' + gap);
  let kept = 0;
  const wait: number[] = [];
  for (const m of marks) {
    const mine = got.filter(p => p.startMs / 1000 < m.to + 0.3 && p.endMs / 1000 > m.from - 0.3 && !p.nonverbal);
    // kept: no piece ends in the pause that was put between the halves (a later cut at a comma of the second half is a sentence of its own)
    if (m.kind === 'split' && !mine.some(p => p.endMs / 1000 > m.gap![0] - 0.35 && p.endMs / 1000 < m.gap![1] + 0.35))
      kept++;
    if (m.kind === 'whole' && mine.length) wait.push(mine.at(-1)!.wall - (t.start + m.to * 1000));
  }
  console.log(
    `${process.env.V042 ? '0.4.2' : PACE.padEnd(5)} pause ${gap.toFixed(1)} s: split sentences kept whole ${kept}/${SPLIT.length} | whole sentences: wait ${Math.round(med(wait))} ms, slowest ${Math.round(p95(wait))} ms (n=${wait.length})`,
  );
  for (const m of marks.filter(m => m.kind === 'split')) {
    const mine = got.filter(p => p.startMs / 1000 < m.to + 0.3 && p.endMs / 1000 > m.from - 0.3);
    if (mine.some(p => p.endMs / 1000 > m.gap![0] - 0.35 && p.endMs / 1000 < m.gap![1] + 0.35))
      console.log('   cut at the pause:', mine.map(p => `“${p.text}”`).join(' + '));
  }
}
await e.stop();
process.exit(0);
