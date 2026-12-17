import { Down24to16 } from '../shared/resample.ts';
export { Down24to16 };
export const RATE = 24000; // everything upstream of ASR runs at 24 kHz: the voice encoder needs the top octave
export function wav16(f32: Float32Array, rate: number): Buffer {
  const b = Buffer.alloc(44 + f32.length * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + f32.length * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(f32.length * 2, 40);
  for (let i = 0; i < f32.length; i++)
    b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(f32[i] * 32767))), 44 + i * 2);
  return b;
}
export function readWav(b: Buffer): { f32: Float32Array; rate: number } {
  if (b.toString('latin1', 0, 4) !== 'RIFF') throw new Error('not a wav file');
  let o = 12,
    rate = 0,
    ch = 1,
    bits = 16;
  while (o + 8 <= b.length) {
    const id = b.toString('latin1', o, o + 4),
      n = b.readUInt32LE(o + 4);
    if (id === 'fmt ') {
      ch = b.readUInt16LE(o + 10);
      rate = b.readUInt32LE(o + 12);
      bits = b.readUInt16LE(o + 22);
    }
    if (id === 'data') {
      if (bits !== 16) throw new Error('only 16-bit wav');
      const m = Math.min(n, b.length - o - 8),
        f = new Float32Array(Math.floor(m / 2 / ch));
      for (let i = 0; i < f.length; i++) f[i] = b.readInt16LE(o + 8 + i * 2 * ch) / 32768;
      return { f32: f, rate };
    }
    o += 8 + n + (n & 1);
  }
  throw new Error('wav without data');
}
export const i16ToF32 = (x: Int16Array) => {
  const f = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) f[i] = x[i] / 32768;
  return f;
};
export const down24to16 = (x: Float32Array) => {
  const r = new Down24to16();
  const a = r.push(x),
    b = r.push(new Float32Array(64));
  const o = new Float32Array(a.length + b.length);
  o.set(a);
  o.set(b, a.length);
  return o;
};
export const rmsDb = (x: Float32Array) => {
  let s = 0;
  for (let i = 0; i < x.length; i++) s += x[i] * x[i];
  return 10 * Math.log10(s / Math.max(1, x.length) + 1e-12);
};
/** Pitch (semitones re 100 Hz) and loudness of one utterance; used to judge how far it departs from the speaker's normal voice. */
export function prosody(x: Float32Array, sr = 16000): { f0: number; db: number; voiced: number } {
  const W = 512,
    H = Math.max(400, Math.floor(x.length / 120)),
    tmin = Math.floor(sr / 450),
    tmax = Math.floor(sr / 70),
    fr: { i: number; e: number }[] = [];
  let pk = 0;
  for (let i = 0; i + W + tmax < x.length; i += H) {
    let e = 0;
    for (let j = 0; j < W; j++) e += x[i + j] ** 2;
    pk = Math.max(pk, e);
    fr.push({ i, e });
  }
  const st: number[] = [];
  let en = 0,
    n = 0;
  const d = new Float32Array(tmax + 1);
  for (const r of fr) {
    if (r.e < pk * 0.01) continue;
    en += r.e;
    n++;
    let run = 0;
    for (let t = 1; t <= tmax; t++) {
      let s = 0;
      for (let j = 0; j < W; j += 2) {
        const v = x[r.i + j] - x[r.i + j + t];
        s += v * v;
      }
      run += s;
      d[t] = run ? (s * t) / run : 1;
    }
    for (let t = tmin; t < tmax; t++)
      if (d[t] < 0.15 && d[t] <= d[t + 1]) {
        st.push(12 * Math.log2(sr / t / 100));
        break;
      }
  }
  st.sort((a, b) => a - b);
  return {
    f0: st.length ? st[st.length >> 1] : NaN,
    db: 10 * Math.log10(en / Math.max(1, n) / W + 1e-12),
    voiced: st.length / Math.max(1, n),
  };
}
