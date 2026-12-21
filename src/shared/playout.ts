// Keeps translated speech from piling up: trims synthetic silence, then speeds speech up slightly (pitch preserved) only while there is a backlog.
export class SilenceGate {
  private started = false;
  private held: Float32Array[] = [];
  private heldN = 0;
  private pre = new Float32Array(0);
  private sr: number;
  private maxPause: number;
  private th = 0.006;
  constructor(sr = 24000, maxPauseSec = 0.28) {
    this.sr = sr;
    this.maxPause = maxPauseSec;
  }
  push(x: Float32Array): Float32Array {
    const out: Float32Array[] = [],
      B = Math.round(this.sr * 0.01);
    let n = 0;
    const put = (c: Float32Array) => {
      if (c.length) {
        out.push(c);
        n += c.length;
      }
    };
    for (let i = 0; i < x.length; i += B) {
      const b = x.subarray(i, Math.min(x.length, i + B));
      let pk = 0;
      for (const v of b) pk = Math.max(pk, Math.abs(v));
      const loud = pk > this.th;
      if (!this.started) {
        if (!loud) {
          const j = new Float32Array(Math.min(this.pre.length + b.length, B * 5));
          const all = new Float32Array(this.pre.length + b.length);
          all.set(this.pre);
          all.set(b, this.pre.length);
          j.set(all.subarray(all.length - j.length));
          this.pre = j;
          continue;
        }
        this.started = true;
        put(this.pre);
      }
      if (loud) {
        const max = Math.round(this.maxPause * this.sr);
        if (this.heldN <= max) for (const h of this.held) put(h);
        else {
          const all = new Float32Array(this.heldN);
          let o = 0;
          for (const h of this.held) {
            all.set(h, o);
            o += h.length;
          }
          const half = max >> 1;
          const j = new Float32Array(max);
          j.set(all.subarray(0, half));
          j.set(all.subarray(all.length - (max - half)), half);
          put(j);
        }
        this.held = [];
        this.heldN = 0;
        put(b.slice());
      } else {
        this.held.push(b.slice());
        this.heldN += b.length;
      }
    }
    const r = new Float32Array(n);
    let o = 0;
    for (const c of out) {
      r.set(c, o);
      o += c.length;
    }
    return r;
  }
  /** Natural release: keep at most 90 ms of the trailing silence. */
  end(): Float32Array {
    const max = Math.round(this.sr * 0.09);
    const r = new Float32Array(Math.min(max, this.heldN));
    let o = 0;
    for (const h of this.held) {
      if (o >= r.length) break;
      r.set(h.subarray(0, r.length - o), o);
      o += h.length;
    }
    this.held = [];
    this.heldN = 0;
    this.started = false;
    this.pre = new Float32Array(0);
    return r;
  }
}
/** Streaming WSOLA time-stretch. speed > 1 shortens. */
export class Stretcher {
  private buf = new Float32Array(0);
  private pos = 0;
  private tail: Float32Array | null = null;
  private W: number;
  private H: number;
  private S: number;
  private win: Float32Array;
  constructor(sr = 24000) {
    this.H = Math.round(sr * 0.012);
    this.W = this.H * 2;
    this.S = Math.round(sr * 0.007);
    this.win = Float32Array.from({ length: this.H }, (_, i) => 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / this.H));
  }
  push(x: Float32Array, speed: number): Float32Array {
    const b = new Float32Array(this.buf.length + x.length);
    b.set(this.buf);
    b.set(x, this.buf.length);
    const out: number[] = [];
    const { W, H, S } = this;
    let p = this.pos;
    while (Math.ceil(p) + S + W + 1 < b.length) {
      let at = Math.round(p);
      if (this.tail && Math.abs(speed - 1) > 0.005) {
        let best = -Infinity;
        for (let d = -Math.min(S, at); d <= S; d += 2) {
          let c = 0,
            e = 1e-6;
          for (let i = 0; i < H; i += 3) {
            const v = b[at + d + i];
            c += v * this.tail[i];
            e += v * v;
          }
          c /= Math.sqrt(e);
          if (c > best) {
            best = c;
            var off = d;
          }
        }
        at += off!;
      }
      for (let i = 0; i < H; i++)
        out.push(this.tail ? this.tail[i] * (1 - this.win[i]) + b[at + i] * this.win[i] : b[at + i]);
      this.tail = b.slice(at + H, at + W);
      p = Math.abs(speed - 1) <= 0.005 ? at + H : p + H * speed;
    }
    const keep = Math.max(0, Math.floor(p) - S - 1);
    this.buf = b.slice(keep);
    this.pos = p - keep;
    return Float32Array.from(out);
  }
  end(): Float32Array {
    const from = Math.min(this.buf.length, Math.round(this.pos));
    const rest = this.buf.slice(from);
    if (this.tail)
      for (let i = 0; i < Math.min(this.H, rest.length); i++)
        rest[i] = this.tail[i] * (1 - this.win[i]) + rest[i] * this.win[i];
    const r = rest.length ? rest : (this.tail ?? rest);
    this.buf = new Float32Array(0);
    this.pos = 0;
    this.tail = null;
    return r;
  }
}
export const MAX_SPEED = 1.35;
/** Speed for a given backlog (seconds of translated speech waiting). Up to ~0.8 s is normal conversational buffering. */
export const speedFor = (backlogSec: number) =>
  backlogSec <= 0.8 ? 1.04 : Math.min(MAX_SPEED, 1.04 + (backlogSec - 0.8) * 0.11);
/** Beyond this the listener is better served by captions and jumping to the present. */
export const DROP_BACKLOG_SEC = 14;
/** How much of a translated clip to gather before it starts, or before it goes on after running dry. A voice that arrives faster than it plays
 *  starts at once, as always. One that arrives slower (a computer busy with a game, a voice on the processor) would come out in short bits with
 *  gaps between them; then the clip waits until what is there lasts to its expected end, so it plays in one piece, a little later. Captions are
 *  on the screen meanwhile. docs/research/37-games.md */
export class Pacer {
  /** wall seconds per second of audio, of the last clips */
  private slow = 1;
  private lens: number[] = [];
  private t0 = 0;
  private t1 = 0;
  private first = 0;
  private got = 0;
  /** samples of this clip given to the speakers so far */
  played = 0;
  private rate: number;
  constructor(rate = 24000) {
    this.rate = rate;
  }
  begin(now: number) {
    this.t0 = this.t1 = now;
    this.first = this.got = this.played = 0;
  }
  add(samples: number, now: number) {
    if (!this.got) {
      this.first = samples;
      this.t0 = now;
    }
    this.got += samples;
    this.t1 = now;
  }
  /** how slowly this clip has been arriving, once there is enough of it to tell */
  private live() {
    const sec = (this.got - this.first) / this.rate;
    return sec >= 0.6 ? (this.t1 - this.t0) / 1000 / sec : 0;
  }
  end() {
    const r = this.live(),
      sec = this.got / this.rate;
    if (r && sec >= 1) this.slow = this.slow * 0.5 + r * 0.5;
    if (sec >= 0.5) {
      this.lens.push(sec);
      if (this.lens.length > 8) this.lens.shift();
    }
    this.got = 0;
  }
  /** seconds to have gathered before playing on */
  need(): number {
    const r = Math.max(this.slow, this.live());
    if (r <= 1.05) return 0;
    const l = [...this.lens].sort((a, b) => a - b)[this.lens.length >> 1] ?? 3,
      left = Math.max(0.6, l - this.played / this.rate);
    return Math.min(3, left * (1 - 1 / r));
  }
}
