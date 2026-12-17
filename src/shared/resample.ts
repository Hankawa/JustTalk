/** Stateful 24 kHz -> 16 kHz resampler (3:2) with a windowed-sinc low-pass, safe to feed in arbitrary chunk sizes. */
export class Down24to16 {
  private static K = (() => {
    const N = 48,
      fc = 7600 / 48000,
      k = new Float32Array(N * 2 + 1);
    let s = 0;
    for (let i = -N; i <= N; i++) {
      const x = 2 * Math.PI * fc * i,
        w = 0.5 + 0.5 * Math.cos((Math.PI * i) / N);
      k[i + N] = (i ? Math.sin(x) / (Math.PI * i) : 2 * fc) * w;
      s += k[i + N];
    }
    for (let i = 0; i < k.length; i++) k[i] *= 2 / s;
    return k;
  })();
  private hist = new Float32Array(48);
  private pos = 0; // pos: output phase in 48 kHz samples relative to hist start
  push(x: Float32Array): Float32Array {
    const K = Down24to16.K,
      N = 48,
      buf = new Float32Array(this.hist.length + x.length);
    buf.set(this.hist);
    buf.set(x, this.hist.length);
    const out: number[] = [];
    let p = this.pos;
    while ((p + N) >> 1 < buf.length) {
      let s = 0;
      const c = p;
      for (let i = (Math.max(0, c - N) + 1) >> 1; i <= (c + N) >> 1; i++) s += buf[i] * K[i * 2 - c + N];
      out.push(s);
      p += 3;
    }
    const keep = Math.max(0, (p - N) >> 1);
    this.hist = buf.slice(keep);
    this.pos = p - keep * 2;
    return Float32Array.from(out);
  }
}
