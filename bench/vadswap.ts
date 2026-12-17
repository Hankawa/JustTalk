// Before sherpa-onnx goes: does our own detector decide exactly as it did, frame by frame, on real conversations? And how fast is each?
//   node --experimental-strip-types bench/vadswap.ts   (needs `npm i --no-save sherpa-onnx-node@2.0.4`; it is no longer a dependency)
// 2026-12-17: 8 recordings, 255,675 windows (136 min): 0 decisions differ, 2,229 starts of speech each; 0.120 ms (sherpa) vs 0.436 ms (own) per window.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { detector, SileroNet } from '../src/shared/vad.ts';
const require = createRequire(import.meta.url),
  ROOT = path.resolve(import.meta.dirname, '..'),
  LAB = path.join(ROOT, '.lab'),
  model = path.join(ROOT, 'resources/silero_vad.onnx'),
  sherpa = require('sherpa-onnx-node');
const load16 = (f: string) => {
  const b = execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'], {
    maxBuffer: 1 << 30,
  });
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
};
const files = ['mdzh', 'mdja']
  .flatMap(d =>
    fs
      .readdirSync(path.join(LAB, 'data/conv', d))
      .filter(f => f.endsWith('.wav'))
      .map(f => path.join(LAB, 'data/conv', d, f)),
  )
  .slice(0, 8);
let frames = 0,
  differ = 0,
  turns = [0, 0],
  tA = 0,
  tB = 0;
for (const f of files) {
  const x = load16(f),
    v = new sherpa.Vad(
      {
        sileroVad: {
          model,
          threshold: 0.5,
          minSpeechDuration: 0.12,
          minSilenceDuration: 0.1,
          windowSize: 512,
          maxSpeechDuration: 60,
        },
        sampleRate: 16000,
        numThreads: 1,
        provider: 'cpu',
        debug: false,
      },
      30,
    ),
    own = detector(new SileroNet(fs.readFileSync(model)));
  let wasA = false,
    wasB = false;
  for (let i = 0; i + 512 <= x.length; i += 512) {
    const w = x.slice(i, i + 512);
    let t = performance.now();
    v.acceptWaveform(w);
    const a: boolean = v.isDetected();
    while (!v.isEmpty()) v.pop();
    tA += performance.now() - t;
    t = performance.now();
    const b = own(w);
    tB += performance.now() - t;
    frames++;
    if (a !== b) differ++;
    if (a && !wasA) turns[0]++;
    if (b && !wasB) turns[1]++;
    wasA = a;
    wasB = b;
  }
}
console.log(
  `${files.length} recordings, ${frames} windows of 32 ms (${((frames * 0.032) / 60).toFixed(0)} min): decisions that differ ${differ}; speech starts sherpa ${turns[0]}, own ${turns[1]}; per window sherpa ${(tA / frames).toFixed(3)} ms, own ${(tB / frames).toFixed(3)} ms`,
);
