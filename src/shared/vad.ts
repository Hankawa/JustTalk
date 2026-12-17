// Silero's speech detector (MIT) without any library: a small network, so that a browser can run the very same model file as the desktop program.
// One window is 512 samples at 16 kHz (32 ms) and takes well under a millisecond.

type Weights = Map<string, Float32Array>;
/** Reads the tensors of an ONNX file. Nothing else in it is needed, the structure of the network is written down below. */
export function tensors(b: Uint8Array): Weights {
  const out: Weights = new Map(),
    text = new TextDecoder();
  let p = 0;
  const vint = () => {
    let r = 0,
      s = 1;
    for (;;) {
      const x = b[p++];
      r += (x & 127) * s;
      if (x < 128) return r;
      s *= 128;
    }
  };
  const walk = (end: number, f: (field: number, a: number, z: number) => void) => {
    while (p < end) {
      const t = vint(),
        w = t & 7;
      if (w === 0) vint();
      else if (w === 1) p += 8;
      else if (w === 5) p += 4;
      else if (w === 2) {
        const n = vint(),
          a = p;
        f(t >> 3, a, a + n);
        p = a + n;
      } else throw new Error('vad: not a model file');
    }
  };
  walk(b.length, (f, a, z) => {
    if (f !== 7) return; // the graph
    p = a;
    walk(z, (g, c, d) => {
      if (g !== 5) return; // an initializer
      let name = '',
        raw: Float32Array | undefined;
      p = c;
      walk(d, (h, e, i) => {
        if (h === 8) name = text.decode(b.subarray(e, i));
        else if (h === 9) raw = new Float32Array(new Uint8Array(b.subarray(e, i)).buffer);
      });
      if (raw) out.set(name, raw);
    });
  });
  return out;
}

const WIN = 512,
  FRAMES = 8,
  relu = (x: Float32Array) => {
    for (let i = 0; i < x.length; i++) if (x[i] < 0) x[i] = 0;
    return x;
  };
/** 1x1 convolution, rows are channels */
function point(x: Float32Array, t: number, w: Float32Array, bias: Float32Array, step = 1) {
  const n = bias.length,
    m = w.length / n,
    T = Math.ceil(t / step),
    o = new Float32Array(n * T);
  for (let i = 0; i < n; i++)
    for (let k = 0; k < T; k++) {
      let s = bias[i];
      for (let j = 0; j < m; j++) s += w[i * m + j] * x[j * t + k * step];
      o[i * T + k] = s;
    }
  return o;
}
/** every channel on its own, five steps wide */
function depth(x: Float32Array, t: number, w: Float32Array, bias: Float32Array) {
  const n = bias.length,
    o = new Float32Array(n * t);
  for (let i = 0; i < n; i++)
    for (let k = 0; k < t; k++) {
      let s = bias[i];
      for (let q = Math.max(0, 2 - k); q < 5 && k + q - 2 < t; q++) s += w[i * 5 + q] * x[i * t + k + q - 2];
      o[i * t + k] = s;
    }
  return o;
}
function lstm(
  x: Float32Array,
  W: Float32Array,
  R: Float32Array,
  B: Float32Array,
  h: Float32Array,
  c: Float32Array,
): Float32Array {
  const g = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    let s = B[i] + B[256 + i];
    for (let j = 0; j < 64; j++) s += W[i * 64 + j] * x[j] + R[i * 64 + j] * h[j];
    g[i] = s;
  }
  const sig = (v: number) => 1 / (1 + Math.exp(-v)),
    o = new Float32Array(64);
  for (let i = 0; i < 64; i++) {
    c[i] = sig(g[128 + i]) * c[i] + sig(g[i]) * Math.tanh(g[192 + i]);
    o[i] = sig(g[64 + i]) * Math.tanh(c[i]);
  }
  h.set(o);
  return o;
}
export class SileroNet {
  private w: Weights;
  private h = [new Float32Array(64), new Float32Array(64)];
  private c = [new Float32Array(64), new Float32Array(64)];
  constructor(file: Uint8Array) {
    this.w = tensors(file);
    if (!this.w.has('feature_extractor.forward_basis_buffer')) throw new Error('vad: not the expected model');
  }
  private block(x: Float32Array, t: number, k: string) {
    const g = (n: string) => this.w.get(`${k}.0.${n}`)!,
      y = point(
        relu(depth(x, t, g('dw_conv.0.weight'), g('dw_conv.0.bias'))),
        t,
        g('pw_conv.0.weight'),
        g('pw_conv.0.bias'),
      ),
      r = this.w.has(`${k}.0.proj.weight`) ? point(x, t, g('proj.weight'), g('proj.bias')) : x;
    for (let i = 0; i < y.length; i++) y[i] += r[i];
    return relu(y);
  }
  /** How likely these 512 samples contain speech, 0..1 */
  run(x: Float32Array): number {
    const w = this.w,
      basis = w.get('feature_extractor.forward_basis_buffer')!,
      pad = new Float32Array(WIN + 192),
      f = new Float32Array(258 * FRAMES);
    pad.set(x, 96);
    for (let i = 0; i < 96; i++) {
      pad[95 - i] = x[i + 1];
      pad[96 + WIN + i] = x[WIN - 2 - i];
    }
    const mean = new Float32Array(FRAMES);
    for (let t = 0; t < FRAMES; t++)
      for (let i = 0; i < 129; i++) {
        let a = 0,
          b = 0;
        for (let j = 0, at = t * 64, u = i * 256, v = (i + 129) * 256; j < 256; j++) {
          a += pad[at + j] * basis[u + j];
          b += pad[at + j] * basis[v + j];
        }
        const m = Math.sqrt(a * a + b * b),
          l = Math.log(1 + m * 1048576);
        f[i * FRAMES + t] = m;
        f[(i + 129) * FRAMES + t] = l;
        mean[t] += l / 129;
      }
    // how loud it is around this moment, taken off
    const s = [mean[3], mean[2], mean[1], ...mean, mean[6], mean[5], mean[4]],
      k = w.get('adaptive_normalization.filter_')!;
    let level = 0;
    for (let t = 0; t < FRAMES; t++) for (let q = 0; q < 7; q++) level += (s[t + q] * k[q]) / FRAMES;
    for (let i = 129 * FRAMES; i < f.length; i++) f[i] -= level;
    const step = (v: Float32Array, t: number, n: number, by: number) =>
      relu(point(v, t, w.get('onnx::Conv_' + n)!, w.get('onnx::Conv_' + (n + 1))!, by));
    let y = step(this.block(f, 8, 'first_layer'), 8, 349, 2);
    y = step(this.block(y, 4, 'encoder.3'), 4, 352, 2);
    y = step(this.block(y, 2, 'encoder.7'), 2, 355, 2);
    y = step(this.block(y, 1, 'encoder.11'), 1, 358, 1);
    for (const [i, n] of [
      [0, 398],
      [1, 418],
    ])
      y = lstm(
        y,
        w.get('onnx::LSTM_' + n)!,
        w.get('onnx::LSTM_' + (n + 1))!,
        w.get('onnx::LSTM_' + (n + 2))!,
        this.h[i],
        this.c[i],
      );
    const z = point(relu(y), 1, w.get('decoder.decoder.1.weight')!, w.get('decoder.decoder.1.bias')!)[0];
    return 1 / (1 + Math.exp(-z));
  }
}
/** Turns probabilities into "somebody is speaking", with the same patience as the desktop program. */
export function detector(net: { run(x: Float32Array): number }, on = 0.5, minSpeech = 0.12, minQuiet = 0.1) {
  let at = 0,
    start = 0,
    end = 0,
    active = false;
  return (x: Float32Array): boolean => {
    const p = net.run(x);
    at += WIN;
    if (p > on) end = 0;
    if (!active) {
      if (p <= on) start = 0;
      else if (!start) start = at;
      else if (at - start >= minSpeech * 16000) active = true;
      return active;
    }
    if (p > on - 0.15) return true;
    if (!end) end = at;
    if (at - end < minQuiet * 16000) return true;
    start = end = 0;
    return (active = false);
  };
}
