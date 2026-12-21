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
test('pacer: a voice faster than real time plays at once; a slower one gathers enough to play through', async () => {
  const { Pacer } = await import('../../src/shared/playout.ts');
  const p = new Pacer();
  // three clips of 3 s arriving in 0.6 s each
  for (let k = 0; k < 3; k++) {
    p.begin(k * 10000);
    for (let i = 0; i < 10; i++) p.add(7200, k * 10000 + i * 60);
    assert.equal(p.need(), 0);
    p.end();
  }
  // the computer gets busy: 3 s clips now take 4.5 s to arrive
  const q = new Pacer();
  for (let k = 0; k < 3; k++) {
    q.begin(k * 10000);
    for (let i = 0; i < 10; i++) q.add(7200, k * 10000 + i * 450);
    q.end();
  }
  q.begin(40000);
  const n = q.need();
  assert.ok(n > 0.7 && n < 1.3, `about a third of a clip, got ${n}`);
  // the clip's first chunk can be played once that much is there: simulate playing it and check it never runs dry
  let have = 0,
    at = 40000,
    started = -1,
    played = 0;
  const arrive = (t: number) => Math.min(30, Math.floor((t - 40000) / 450) + 1) * 0.3; // seconds of audio arrived by t
  for (; played < 3 - 1e-9; at += 10) {
    have = arrive(at);
    if (started < 0 && have >= n) started = at;
    if (started >= 0) {
      played = (at - started) / 1000;
      assert.ok(
        played <= have + 0.05 || have >= 3,
        `ran dry at ${played.toFixed(2)} s with ${have.toFixed(2)} s there`,
      );
    }
  }
  // and once it is fast again, it plays at once again
  for (let k = 0; k < 4; k++) {
    q.begin(60000 + k * 10000);
    for (let i = 0; i < 10; i++) q.add(7200, 60000 + k * 10000 + i * 60);
    q.end();
  }
  assert.equal(q.need(), 0);
});
