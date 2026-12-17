import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SilenceGate, Stretcher, speedFor, MAX_SPEED } from '../../src/shared/playout.ts';
import { Ring, speechTail } from '../../src/renderer/audio.ts';
const sine = (n: number, f = 200, sr = 24000) =>
  Float32Array.from({ length: n }, (_, i) => 0.4 * Math.sin((2 * Math.PI * f * i) / sr));
const cat = (...x: Float32Array[]) => {
  const o = new Float32Array(x.reduce((a, b) => a + b.length, 0));
  let i = 0;
  for (const c of x) {
    o.set(c, i);
    i += c.length;
  }
  return o;
};
const chunks = (x: Float32Array, n: number, f: (c: Float32Array) => Float32Array) => {
  const r: Float32Array[] = [];
  for (let i = 0; i < x.length; i += n) r.push(f(x.slice(i, i + n)));
  return cat(...r);
};
const freq = (x: Float32Array, sr = 24000) => {
  let z = 0;
  for (let i = 1; i < x.length; i++) if (x[i - 1] < 0 && x[i] >= 0) z++;
  return z / (x.length / sr);
};
test('gate trims leading and trailing silence and shortens long pauses', () => {
  const g = new SilenceGate();
  const x = cat(new Float32Array(12000), sine(24000), new Float32Array(24000), sine(24000), new Float32Array(24000));
  const y = cat(
    chunks(x, 1920, c => g.push(c)),
    g.end(),
  );
  const sec = y.length / 24000;
  assert.ok(sec > 2.2 && sec < 2.5, `got ${sec}`);
});
test('gate keeps short natural pauses untouched', () => {
  const g = new SilenceGate();
  const x = cat(sine(12000), new Float32Array(4800), sine(12000));
  const y = cat(
    chunks(x, 777, c => g.push(c)),
    g.end(),
  );
  assert.ok(Math.abs(y.length - x.length) < 600, `${y.length} vs ${x.length}`);
});
for (const s of [1, 1.15, 1.35])
  test(`stretch ${s}x changes duration but not pitch`, () => {
    const st = new Stretcher();
    const x = sine(72000);
    const y = cat(
      chunks(x, 1920, c => st.push(c, s)),
      st.end(),
    );
    assert.ok(Math.abs(y.length / x.length - 1 / s) < 0.03, `ratio ${y.length / x.length}`);
    assert.ok(Math.abs(freq(y) - 200) < 5, `freq ${freq(y)}`);
    for (let i = 1; i < y.length; i++) assert.ok(Math.abs(y[i] - y[i - 1]) < 0.09, 'click at ' + i);
  });
test('speed rises with backlog and is bounded', () => {
  assert.ok(speedFor(0) < 1.05);
  assert.ok(speedFor(2) > speedFor(1));
  assert.equal(speedFor(60), MAX_SPEED);
});
test('a new listener hears the sentence still being said, from its start, and nothing that is over', () => {
  const r = new Ring(),
    hush = (s: number) => new Float32Array(24000 * s);
  r.push(sine(48000));
  r.push(hush(2));
  assert.equal(speechTail(r), undefined);
  r.push(sine(36000));
  r.push(hush(0.3));
  r.push(sine(24000));
  assert.ok(Math.abs(speechTail(r)!.length / 24000 - 3.0) < 0.05); // 1.5 + 0.3 + 1 s, and 0.2 s before
  const long = new Ring();
  long.push(sine(24000 * 15));
  assert.equal(speechTail(long)!.length, 24000 * 10);
});
