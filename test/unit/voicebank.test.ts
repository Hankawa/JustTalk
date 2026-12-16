import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EVERYBODY,
  fromRecording,
  learn,
  likeness,
  pack,
  unpack,
  voiceOf,
  type Learned,
} from '../../src/shared/voicebank.ts';
// people = the common voice + something of their own + a different mood in every sentence
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647,
  gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd()),
  base = unpack(EVERYBODY),
  unit = Math.sqrt(base.reduce((a, x) => a + x * x, 0) / base.length) * 0.2,
  person = () => Float32Array.from(base, () => gauss() * unit),
  says = (p: Float32Array, loose = 0.45) => pack(Float32Array.from(base, (b, i) => b + p[i] + gauss() * unit * loose));
const A = person(),
  B = person(),
  truth = pack(base.map((b, i) => b + A[i]));
const feed = (l: Learned | undefined, who: Float32Array, n: number, o = {}) => {
  for (let i = 0; i < n; i++) l = learn(l, { spk: says(who), sec: 4, conf: 0.95, ...o });
  return l;
};
test('a voice grows out of talking, and gets closer with time', () => {
  const few = feed(undefined, A, 4);
  assert.equal(voiceOf(few), undefined); // not enough to be sure
  const some = feed(few, A, 4),
    many = feed(some, A, 60);
  assert.ok(likeness(voiceOf(some)!, truth) > 0.9);
  assert.ok(likeness(voiceOf(many)!, truth) > likeness(says(A), truth));
  assert.ok(likeness(voiceOf(many)!, truth) > likeness(voiceOf(some)!, truth));
});
test('other people at the microphone change nothing', () => {
  const l = feed(fromRecording(says(A)), A, 10);
  assert.equal(feed(l, B, 30), l);
});
test('without a recording, one voice among several is needed before anything is believed', () => {
  let l: Learned | undefined;
  for (let i = 0; i < 4; i++) l = feed(feed(l, A, 1), person(), 1);
  assert.equal(voiceOf(l), undefined);
  l = feed(l, A, 3);
  assert.ok(likeness(voiceOf(l)!, truth) > 0.85);
});
test('short, unclear and shouted sentences are left out, and so is nonsense', () => {
  const l = fromRecording(says(A));
  assert.equal(feed(l, A, 3, { sec: 1.2 }), l);
  assert.equal(feed(l, A, 3, { conf: 0.5 }), l);
  assert.equal(feed(l, A, 3, { mood: 1.1 }), l);
  assert.equal(learn(l, { spk: 'AAAA', sec: 5 }), l);
  assert.equal(learn(l, { spk: '%%%', sec: 5 }), l);
});
test('an old voice can follow a person who changes', () => {
  const later = A.map((x, i) => x * 0.85 + B[i] * 0.35) as Float32Array,
    l = feed(feed(fromRecording(says(A)), A, 200), later, 500);
  assert.ok(likeness(voiceOf(l)!, pack(base.map((b, i) => b + later[i]))) > 0.97);
});
