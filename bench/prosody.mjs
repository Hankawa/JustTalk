// Minimal prosody features (YIN f0, energy, speech duration) — same code is reused by the app's expressive path.
export function f0Track(x, sr = 16000) {
  const W = 640,
    H = 320,
    tmin = Math.floor(sr / 500),
    tmax = Math.floor(sr / 65),
    out = [];
  let peak = 0;
  for (let i = 0; i + W + tmax < x.length; i += H) {
    let e = 0;
    for (let j = 0; j < W; j++) e += x[i + j] ** 2;
    peak = Math.max(peak, e);
    out.push({ i, e, f: 0 });
  }
  for (const r of out) {
    if (r.e < peak * 0.01) continue;
    let run = 0,
      best = 0;
    const d = new Float32Array(tmax + 1);
    for (let t = 1; t <= tmax; t++) {
      let s = 0;
      for (let j = 0; j < W; j += 2) {
        const v = x[r.i + j] - x[r.i + j + t];
        s += v * v;
      }
      run += s;
      d[t] = (s * t) / (run || 1);
    }
    for (let t = tmin; t < tmax; t++)
      if (d[t] < 0.15 && d[t] <= d[t + 1]) {
        best = t;
        break;
      }
    if (best) r.f = sr / best;
  }
  return out;
}
export function prosody(x, sr = 16000) {
  const tr = f0Track(x, sr);
  const st = tr
    .filter(r => r.f)
    .map(r => 12 * Math.log2(r.f / 100))
    .sort((a, b) => a - b);
  const pk = Math.max(...tr.map(r => r.e));
  const act = tr.filter(r => r.e > pk * 0.003);
  const q = p => st[Math.floor(p * (st.length - 1))] ?? 0;
  return {
    f0: q(0.5),
    range: q(0.9) - q(0.1),
    db: 10 * Math.log10(act.reduce((a, r) => a + r.e, 0) / Math.max(1, act.length) / 640 + 1e-12),
    dur: act.length * 0.02,
  };
}
export const corr = (a, b) => {
  const m = x => x.reduce((s, v) => s + v, 0) / x.length,
    ma = m(a),
    mb = m(b);
  let n = 0,
    x = 0,
    y = 0;
  for (let i = 0; i < a.length; i++) {
    n += (a[i] - ma) * (b[i] - mb);
    x += (a[i] - ma) ** 2;
    y += (b[i] - mb) ** 2;
  }
  return n / Math.sqrt(x * y || 1);
};
