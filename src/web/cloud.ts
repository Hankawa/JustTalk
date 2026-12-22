// The connection to the paid service (server/cloud/gateway.ts). Signs in with the identity key, keeps track of what is possible, and turns the microphone
// into sentences: sound is only sent while somebody speaks, because every second costs money.
import { finalizeEvent } from '../net/crypto.ts';
import { FAST, hanging, stableCut } from '../engine/segmenter.ts';
import { isFiller, isLaugh, Tongues } from '../engine/speech.ts';
import type { Lang } from '../shared/langs.ts';
import { Loudness } from '../shared/loudness.ts';
import { Down24to16 } from '../shared/resample.ts';
import type { Piece } from '../shared/types.ts';

export interface CloudState {
  up: boolean;
  hear: boolean;
  translate: boolean;
  speak: boolean;
  /** why nothing is possible, see server/cloud/purse.ts */ no?: string;
  /** share of the budget that is left, 0..1 */ left: number;
  /** share of the community's month that is left for everybody, 0..1; absent without a community pool */ pool?: number;
  /** lets others in a call use my stored voice */ voice?: string;
}
const DOWN: CloudState = { up: false, hear: false, translate: false, speak: false, left: 0 };
interface Call {
  ok(v: any): void;
  no(e: Error): void;
  pcm?(p: Int16Array): void;
}
type Text = { u: number; text: string; final: boolean; lang?: string };

export class Cloud {
  state: CloudState = DOWN;
  onState: (s: CloudState) => void = () => {};
  private url: string;
  private sk: Uint8Array;
  private ws?: WebSocket;
  private n = 0;
  private calls = new Map<number, Call>();
  private ears = new Map<number, (m: Text | undefined) => void>();
  private tries = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private closed = false;
  constructor(url: string, sk: Uint8Array) {
    this.url = url;
    this.sk = sk;
    this.connect();
  }
  private set(s: CloudState) {
    this.state = s;
    this.onState(s);
  }
  private connect() {
    const ws = (this.ws = new WebSocket(this.url));
    ws.binaryType = 'arraybuffer';
    ws.onmessage = e => {
      if (typeof e.data !== 'string') {
        const b = e.data as ArrayBuffer;
        this.calls
          .get(new DataView(b).getUint32(0))
          ?.pcm?.(new Int16Array(b.slice(4, b.byteLength - (b.byteLength % 2))));
        return;
      }
      const m = JSON.parse(e.data);
      if (m.t === 'nonce') {
        const tags = [
          ['relay', new URL(this.url).host],
          ['challenge', String(m.n)],
        ];
        const event = finalizeEvent(
          { kind: 22242, created_at: Math.floor(Date.now() / 1000), tags, content: '' },
          this.sk,
        );
        ws.send(JSON.stringify({ t: 'hi', event }));
      } else if (m.t === 'state') {
        if (!this.state.up && this.warmed) this.send({ t: 'warm' }); // after connecting again
        this.tries = 0;
        this.set({
          up: true,
          hear: !!m.hear,
          translate: !!m.translate,
          speak: !!m.speak,
          no: m.no,
          left: +m.left || 0,
          ...(typeof m.pool === 'number' ? { pool: Math.max(0, Math.min(1, m.pool)) } : {}),
          voice: m.voice,
        });
      } else if (m.t === 'text') this.ears.get(m.u)?.(m);
      else if (m.t === 'deaf') this.ears.get(m.u)?.(undefined);
      else if (m.t === 'bye' && m.why === 'elsewhere') this.close();
      else if (m.i !== undefined) {
        const c = this.calls.get(m.i);
        this.calls.delete(m.i);
        if ('e' in m) c?.no(new Error(m.e));
        else c?.ok(m.r);
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      for (const c of this.calls.values()) c.no(new Error('cloud-lost'));
      this.calls.clear();
      for (const f of [...this.ears.values()]) f(undefined);
      this.set(DOWN);
      if (!this.closed) this.timer = setTimeout(() => this.connect(), Math.min(30e3, 1000 * 2 ** this.tries++));
    };
  }
  private send(m: unknown) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m));
  }
  /** `id`: lets `stop` find the call again */
  ask<T>(m: string, a: unknown, pcm?: (p: Int16Array) => void, begun?: (i: number) => void): Promise<T> {
    return new Promise<T>((ok, no) => {
      if (this.ws?.readyState !== 1) return no(new Error('cloud-lost'));
      const i = ++this.n;
      this.calls.set(i, { ok, no, pcm });
      begun?.(i);
      this.send({ i, m, a });
    });
  }
  stop(i: number) {
    this.send({ t: 'stop', i });
  }
  /** A call that needs the service has begun: a card that sleeps starts now rather than at the first sentence. */
  private warmed = false;
  warm(on: boolean) {
    if (on && !this.warmed) this.send({ t: 'warm' });
    this.warmed = on;
  }
  // ---- one utterance ---------------------------------------------------------------------------------------------------------------
  listen(o: { langs: string[]; words: string[]; before: string }, on: (m: Text | undefined) => void) {
    const u = ++this.n;
    this.ears.set(u, on);
    this.send({ t: 'ear', u, ...o });
    return {
      push: (b: Int16Array) => {
        if (this.ws?.readyState === 1) this.ws.send(b as Int16Array<ArrayBuffer>);
      },
      end: () => this.send({ t: 'end', u }),
      drop: () => {
        this.send({ t: 'drop', u });
        this.ears.delete(u);
      },
      done: () => this.ears.delete(u),
    };
  }
  close() {
    this.closed = true;
    clearTimeout(this.timer);
    this.ws?.close();
    this.set(DOWN);
  }
}

const SENT = /[。！？!?.…]["'”’」』）)]*\s*$/;
const PRE = 20; // frames of 32 ms kept from before the first word
const FINAL_MS = 4500;
/** a recogniser that answers only at the end (our own engine) may first have to wake its graphics card: 11-18 s (docs/research/25) */
const FIRST_MS = 25e3;
export interface EarHandlers {
  speech(uid: number, on: boolean): void;
  partial(d: { uid: number; seq: number; text: string; lang?: Lang }): void;
  tentative(d: { uid: number; seq: number; text: string; lang: Lang }): void;
  piece(p: Omit<Piece, 'stream'>): void;
  dropped(d: { uid: number; seq: number }): void;
}
interface Utterance {
  uid: number;
  from: number;
  line: ReturnType<Cloud['listen']>;
  /** everything understood so far, and how much of it has been passed on */ text: string;
  done: number;
  prev: string;
  lang?: Lang;
  over: boolean;
  hinted: string;
  ended: number;
  guard?: ReturnType<typeof setTimeout>;
}
/** Speech detection and the decision where a sentence ends happen here, with the rules of the desktop program (engine/segmenter.ts). Recognition streams,
 *  so instead of hearing the sentence again and again the text simply grows. */
export class LiveEar {
  private down = new Down24to16();
  private frame = new Float32Array(512);
  private n = 0;
  private t = 0; // ms of sound so far
  private last = 0;
  private exact = false;
  private uid: number;
  private seq = 0;
  private talking = false;
  private pre: Int16Array[] = [];
  private cur?: Utterance;
  private before = '';
  private closed = false;
  private loud = new Loudness();
  private who: Tongues;
  private cloud: () => Cloud | undefined;
  private vad: (f: Float32Array) => boolean;
  private words: () => string[];
  private h: EarHandlers;
  constructor(
    cloud: () => Cloud | undefined,
    vad: (f: Float32Array) => boolean,
    langs: Lang[],
    words: () => string[],
    uid: number,
    h: EarHandlers,
  ) {
    this.cloud = cloud;
    this.vad = vad;
    this.who = new Tongues(langs);
    this.words = words;
    this.uid = uid;
    this.h = h;
  }
  push(x: Float32Array) {
    if (this.closed) return;
    if (!this.cloud()?.state.hear) {
      if (this.talking || this.pre.length || this.n) this.pause();
      this.t += x.length / 24;
      return;
    }
    const y = this.down.push(x);
    for (let i = 0; i < y.length; i++) {
      this.frame[this.n++] = y[i];
      if (this.n < 512) continue;
      this.n = 0;
      this.t += 32;
      const b = Int16Array.from(this.frame, v => Math.max(-1, Math.min(1, v)) * 32767);
      this.step(this.vad(this.frame.map(v => v + (Math.random() - 0.5) * 0.003)), this.loud.of(this.frame), b);
    }
  }
  private step(speech: boolean, loud: boolean, b: Int16Array) {
    const voice = speech && loud;
    this.pre.push(b);
    if (this.pre.length > PRE) this.pre.shift();
    if (voice) {
      this.last = this.t;
      this.exact = false;
      if (!this.talking) {
        this.talking = true;
        this.uid++;
        this.seq = 0;
        this.h.speech(this.uid, true);
      }
      if (!this.cur) this.begin();
      else this.cur.line.push(b);
      return;
    }
    if (!this.talking) return;
    if (speech) this.exact = true;
    const quiet = this.t - this.last + (this.exact ? 0 : 100),
      c = this.cur;
    if (c) {
      c.line.push(b);
      const rest = c.text.slice(c.done).trim();
      if (quiet >= 200 && rest && c.hinted !== rest && !isFiller(rest)) {
        const lang = this.who.of(rest, c.lang);
        c.hinted = rest;
        if (lang) this.h.tentative({ uid: c.uid, seq: this.seq, text: rest, lang });
      }
      const pause =
        !rest || isFiller(rest) || hanging(rest) ? FAST.hangMs : SENT.test(rest) ? FAST.quickMs + 80 : FAST.pauseMs;
      if (quiet >= pause) this.commit();
    }
    if (quiet >= FAST.endMs) {
      this.talking = false;
      this.h.speech(this.uid, false);
    }
  }
  private begin() {
    const cloud = this.cloud();
    if (!cloud?.state.hear) return;
    const u: Utterance = {
      uid: this.uid,
      from: this.t,
      text: '',
      done: 0,
      prev: '',
      over: false,
      hinted: '',
      ended: 0,
      line: cloud.listen({ langs: this.who.list().slice(0, 4), words: this.words(), before: this.before }, m =>
        this.got(u, m),
      ),
    };
    for (const b of this.pre) u.line.push(b);
    this.cur = u;
  }
  private got(u: Utterance, m: Text | undefined) {
    if (this.closed) return;
    if (!m) return this.settle(u); // the service failed: keep what there is
    u.text = m.text;
    if (m.lang) u.lang = m.lang as Lang;
    if (m.final) return this.settle(u);
    const rest = u.text.slice(u.done).trimStart();
    if (!rest) return;
    const lang = this.who.of(rest, u.lang);
    this.h.partial({ uid: u.uid, seq: this.seq, text: rest, lang });
    const cut = u.over ? 0 : stableCut(rest, u.prev, (this.t - u.from) / 1000, lang, FAST);
    u.prev = rest;
    if (!cut) return;
    this.emit(u, rest.slice(0, cut), false);
    u.done = u.text.length - rest.length + cut;
    u.prev = rest.slice(cut).trimStart();
    u.from = this.last;
  }
  private commit() {
    const u = this.cur;
    if (!u) return;
    this.cur = undefined;
    u.over = true;
    u.ended = this.last;
    u.line.end();
    u.guard = setTimeout(() => this.settle(u), u.text ? FINAL_MS : FIRST_MS);
  }
  private settled = new WeakSet<Utterance>();
  private settle(u: Utterance) {
    if (this.settled.has(u)) return;
    this.settled.add(u);
    clearTimeout(u.guard);
    u.line.done();
    if (this.cur === u) this.cur = undefined;
    u.ended ||= this.last;
    this.emit(u, u.text.slice(u.done).trim(), true);
  }
  private emit(u: Utterance, text: string, paused: boolean) {
    const seq = this.seq++,
      lang = this.who.of(text, u.lang);
    if (!text || isFiller(text) || !lang) return this.h.dropped({ uid: u.uid, seq });
    const endMs = paused ? u.ended : this.t;
    this.who.confirm(lang, text.length);
    this.before = text.slice(-200);
    this.h.piece({
      uid: u.uid,
      seq,
      text,
      lang,
      // the service heard PRE frames from before the first word, like the desktop program's 0.6 s; replay finds the piece by its start
      startMs: Math.max(0, Math.min(u.done ? u.from : u.from - PRE * 32, endMs - 300)),
      endMs,
      mood: 0,
      asrMs: 0,
      paused,
      ...(isLaugh(text) ? { nonverbal: true } : {}),
    });
  }
  flush() {
    this.commit();
    if (!this.talking) return;
    this.talking = false;
    this.h.speech(this.uid, false);
  }
  pause() {
    this.cur?.line.drop();
    this.cur = undefined;
    this.pre = [];
    this.n = 0;
    this.before = '';
    this.down = new Down24to16();
    if (this.talking) this.h.speech(this.uid, false);
    this.talking = false;
  }
  close() {
    this.cur?.line.drop();
    this.cur = undefined;
    this.closed = true;
  }
}
