// A voice that gets to know its owner while they talk with friends. Every sentence already yields a description of how it sounded (1024 numbers, used to let
// the translation follow the mood); averaging the right ones describes the person better than one recording does. No sound is kept, and nothing here
// leaves the computer: sharing is decided elsewhere. Measurements: docs/research/5-voice.md.
export interface Learned {
  /** sentences that went in */ n: number;
  /** seconds they stand for */ w: number;
  /** weighted sum, base64 of 1024 floats */ sum: string;
  /** began with a recording made on purpose */ rec?: boolean;
  /** before there is any voice: sentences waiting until several clearly belong to one person */ hold?: {
    v: string;
    sec: number;
  }[];
}
export interface Heard {
  spk: string;
  sec: number;
  conf?: number;
  mood?: number;
}
const MIN_SEC = 2;
const MAX_SEC = 8; // one long sentence does not outweigh many
const SAME = 0.75; // 95% of the owner's sentences lie above, 95% of other people's below
const ALIKE = 0.7;
const CROWD = 5;
const HOLD = 24;
const RECORDING = 24; // a recording counts as much as this many seconds of talk
const MEMORY = 1200; // older talk fades, so the voice can follow somebody through the years
/** The voice of everybody: the mean over 89 recordings of other people (FLEURS, CC BY 4.0). What is left without it is what makes a person. */
export const EVERYBODY =
  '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';

export const unpack = (s: string) => {
  const b = atob(s),
    u = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
  return new Float32Array(u.buffer);
};
export const pack = (v: Float32Array) => {
  const u = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  let s = '';
  for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192));
  return btoa(s);
};
const size = (v: Float32Array) => Math.sqrt(v.reduce((a, x) => a + x * x, 0)) || 1;
let common: Float32Array | undefined;
const own = (v: Float32Array) => {
  common ??= unpack(EVERYBODY);
  const k = size(common) / size(v);
  return v.map((x, i) => x * k - common![i]);
};
const cos = (a: Float32Array, b: Float32Array) => {
  let d = 0;
  for (let i = 0; i < a.length; i++) d += a[i] * b[i];
  return d / (size(a) * size(b));
};
/** 1 = the same person for certain, around 0.4 = somebody else. */
export const likeness = (a: string, b: string) => cos(own(unpack(a)), own(unpack(b)));

export const fromRecording = (spk: string): Learned => ({
  n: 0,
  w: RECORDING,
  sum: pack(unpack(spk).map(x => x * RECORDING)),
  rec: true,
});
export const voiceOf = (l: Learned | undefined): string | undefined =>
  l && l.w > 0 ? pack(unpack(l.sum).map(x => x / l.w)) : undefined;
const add = (l: Learned, v: Float32Array, sec: number): Learned => {
  const k = Math.min(MAX_SEC, sec),
    s = l.w > 0 ? unpack(l.sum) : new Float32Array(v.length),
    w = l.w + k,
    f = w > MEMORY ? MEMORY / w : 1;
  for (let i = 0; i < s.length; i++) s[i] = (s[i] + v[i] * k) * f;
  return { ...l, n: l.n + 1, w: w * f, sum: pack(s) };
};
/** Takes in one sentence, or returns the same object when it is not fit: too short, unclear, shouted or whispered, or somebody else talking. */
export function learn(l: Learned | undefined, h: Heard): Learned | undefined {
  if (h.sec < MIN_SEC || (h.conf ?? 1) < 0.75 || (h.mood ?? 0) > 0.7) return l;
  let v: Float32Array;
  try {
    v = unpack(h.spk);
  } catch {
    return l;
  }
  if (v.length !== 1024 || !v.every(Number.isFinite)) return l;
  const now: Learned = l ?? { n: 0, w: 0, sum: '' };
  if (now.w > 0) return cos(own(v), own(unpack(voiceOf(now)!))) >= SAME ? add(now, v, h.sec) : l;
  const hold = [...(now.hold ?? []), { v: h.spk, sec: h.sec }].slice(-HOLD),
    all = hold.map(x => ({ ...x, f: unpack(x.v) })),
    o = all.map(x => own(x.f));
  for (const c of o) {
    const crowd = all.filter((_, i) => cos(o[i], c) >= ALIKE);
    if (crowd.length >= CROWD) return crowd.reduce<Learned>((a, x) => add(a, x.f, x.sec), { n: 0, w: 0, sum: '' });
  }
  return { ...now, hold };
}
/** Worth telling people in the call about: the first voice, and each time it has learned about twice as much. */
export const milestone = (n: number) => [5, 15, 40, 100, 250, 600, 1500].includes(n);
