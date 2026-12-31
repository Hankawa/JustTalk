// Turns a live microphone stream into translatable pieces WHILE the person is still talking.
//  * every few hundred ms the recogniser hears everything since the sentence began and continues the text already settled -> live captions
//  * a clause is settled once two passes agree on it and the person has clearly moved on; it needs no second recognition
//  * at a pause the recogniser starts early so its latency hides inside the pause
// The sound is never cut where the text is cut: later words are always heard together with the ones before them.
import { Down24to16, RATE } from './audio.ts';
import { isFiller, isLaugh, type Hear, type Heard, type Tongues } from './speech.ts';
import { LANG, speechUnits, type Lang } from '../shared/langs.ts';
import { Loudness } from '../shared/loudness.ts';

export interface SegPiece {
  uid: number;
  seq: number;
  text: string;
  lang: Lang;
  startMs: number;
  endMs: number;
  audio: Float32Array;
  nonverbal?: boolean;
  conf: number;
  weak?: string[];
  asrMs: number;
  /** how much sound had come in after the piece's end when it was ready: waiting for the end, then recognising */ lagMs?: number;
  /** followed by silence, not sent ahead while the person was still talking */ paused?: boolean;
}
export interface SegHandlers {
  speech?(uid: number, active: boolean): void;
  partial?(uid: number, seq: number, text: string, lang?: Lang): void;
  /** probably all of it: whatever can be done in advance should start now */
  tentative?(uid: number, seq: number, text: string, lang: Lang, audio: Float32Array): void;
  /** how likely a sentence can end here, 0..1; undefined when nobody can tell */
  finished?(text: string): Promise<number | undefined>;
  piece(p: SegPiece): void;
  /** nothing worth saying was found in a piece that already showed captions */ dropped?(
    uid: number,
    seq: number,
  ): void;
  end?(uid: number): void;
  error?(e: Error): void;
}
export interface SegConfig {
  /** shortest time between caption passes */ partialMs: number;
  /** silence that ends a piece when the sentence sounds finished / unfinished */ pauseMs: number;
  hangMs: number;
  /** the same for a sentence that is clearly finished / clearly broken off, when that is known */ quickMs: number;
  brokenMs: number;
  /** below this chance of ending, a pause is waited out like one after "because" (0: off) */ unsure: number;
  /** silence that ends a piece while that chance is still being worked out */ judgeMs: number;
  /** silence that ends the utterance */ endMs: number;
  /** notice silence by loudness as well */ byEar: boolean;
  speculateMs: number;
  /** a clause / sentence must hold this much speech before it is sent ahead */ clauseSec: number;
  sentenceSec: number;
  /** speech without any punctuation is sent ahead after this long */ maxSec: number;
  /** how much sound a pass hears at most */ windowSec: number;
}
export const FAST: SegConfig = {
  partialMs: 450,
  pauseMs: 420,
  hangMs: 900,
  quickMs: 240,
  brokenMs: 1500,
  // a chance below 0.1 held 9 of 14 real mid-sentence pauses, and 11 of 81 real ends (Mexican Spanish, docs/research/15-real-talk.md)
  unsure: 0.1,
  judgeMs: 660,
  endMs: 1000,
  byEar: true,
  speculateMs: 130,
  clauseSec: 2.4,
  sentenceSec: 1.6,
  maxSec: 9,
  windowSec: 18,
};
/** What the person at this computer prefers: translations sooner, or whole sentences. `auto`: as before 0.4.8. */
export type Pace = 'quick' | 'auto' | 'whole';
export const SLOW: SegConfig = {
  partialMs: 1100,
  pauseMs: 520,
  hangMs: 1000,
  quickMs: 400,
  brokenMs: 1500,
  unsure: 0.1,
  judgeMs: 760,
  endMs: 1200,
  byEar: true,
  speculateMs: 220,
  clauseSec: 3,
  sentenceSec: 2,
  maxSec: 9,
  windowSec: 14,
};

const SENT = /[。！？!?…؟।]["'”’」』）)]*$|[^\d.]\.["'”’)]*$/,
  CLAUSE = /[，、；：,;:،؛]["'”’」』）)]*$/;
const bare = (s: string) => s.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
/** A sentence does not end on these; a pause after them is thinking, not finishing. */
const HANGING =
  /(?:然后|但是|可是|不过|而且|因为|所以|如果|就是|就是说|比如|比如说|还有|或者|那个|这个|的话|什么的|我觉得|我感觉|跟|和|把|被|对|在|给|让)[，,、…\s]*$|(?:\b(?:and|but|so|because|if|or|the|a|an|to|of|with|for|like|that|my|your|is|are|was|i|i'm|we|you)|\b(?:und|aber|weil|dass|der|die|das|et|mais|parce que|que|le|la|les|y|pero|porque|e|ma|perché|o|mas))[,…\s]*$|(?:から|けど|けれど|ので|のに|って|とか|たら|で|が|は|を|に|と|も|の|그리고|그런데|근데|그래서|는데|니까|면|고)[、,…\s]*$|(?:^|[\s,…])(?:и|а|но|что|потому что|если|или|в|на|с|к|у|я|мы|ты|он|она|это|как|dan|tapi|karena|kalau|yang|di|ke|dari|untuk|aku|saya|kita|và|nhưng|vì|nếu|thì|là|mà|của|với|cho|để|tôi|mình)[,…\s]*$|(?:^|[\s,…¿¡])(?:el|los|las|un|una|unos|unas|de|del|al|en|con|por|para|sin|sobre|entre|hasta|desde|su|sus|muy|cuando|donde|ni|como|des|une|au|aux|avec|pour|sans|sur|dans|ce|cette|mon|ma|sa|ses|quand|à|ein|eine|einen|einem|von|zum|zur|für|im|den|dem|wenn|il|lo|gli|della|dello|delle|per|che|quando|os|um|uma|em)[,…\s]*$|(?:และ|แต่|เพราะ|ถ้า|ที่|ว่า|ก็|กับ|ของ|คือ)\s*$/iu;
/** The recogniser writes a full stop wherever the sound stops, also after "en el": that says nothing. */
export const hanging = (t: string) => HANGING.test(t.trim().replace(/[。．.…]+$/u, ''));

/** Measured on 320 pauses of real dialogue: docs/research/4-latency.md */
const FINISHED = 0.2,
  BROKEN = 0.02;
/** This many syllables later, one pass is enough: what came before no longer changes. Matters on slow processors, where a second pass takes seconds. */
const LONG_PAST = 10;
/** Where the new text can be cut: the number of characters that two passes agree on and that the speaker has clearly left behind, or 0. Exported for tests. */
export function stableCut(cur: string, prev: string, sec: number, lang: Lang | undefined, c: SegConfig): number {
  const b = bare(prev),
    total = speechUnits(cur);
  if (total < 4) return 0;
  const verbFinal = lang ? LANG[lang].verbFinal : false;
  let best = 0,
    soft = 0,
    same = '';
  for (let i = 1; i < cur.length; i++) {
    same += bare(cur[i - 1]);
    const head = cur.slice(0, i),
      rest = speechUnits(cur.slice(i));
    if (rest < 3 || (rest < LONG_PAST && !(b && b.startsWith(same)))) break;
    const at = sec * (1 - rest / total),
      next = cur[i];
    if (/["'”’」』）)]/.test(next)) continue;
    const s = SENT.test(head) && !/\p{N}/u.test(next),
      k = (CLAUSE.test(head) || (lang === 'th' && next === ' ')) && !/\p{N}/u.test(next);
    if ((s && at >= c.sentenceSec) || (k && !hanging(head) && at >= (verbFinal ? c.clauseSec * 2.2 : c.clauseSec)))
      best = i;
    if (
      at > c.maxSec * 0.45 &&
      (k || s || /\s/.test(next) || (LANG[lang ?? 'zh'].cjk && rest > total * 0.2 && rest < total * 0.35))
    )
      soft = i;
  }
  return best || (sec >= c.maxSec ? soft : 0);
}

const CARRY = 0;
interface Mark {
  at: number;
  len: number;
  quiet: boolean;
}
type Timed = Heard & { ms: number };
export class Segmenter {
  private buf = new Float32Array(RATE * 45);
  private bufStart = 0;
  private total = 0; // absolute 24 kHz sample positions
  private down = new Down24to16();
  private frame = new Float32Array(512);
  private frameN = 0;
  private vadT = 0; // seconds processed by the voice detector
  private inUtt = false;
  private open = false;
  private uid: number;
  private seq = 0;
  private lastVoice = 0;
  private voiceFrom = 0;
  private win = 0;
  private done = '';
  private marks: Mark[] = []; // what a pass hears from, and the text already settled for it
  private from = 0;
  private turn = 0;
  private prev = '';
  private cur = '';
  private raw = ''; // the latest pass, exactly as the model wrote it behind `done`
  private lang?: Lang; // the open piece
  private busy = false;
  private settling = 0;
  private lastPartial = 0;
  private cost = 0;
  private caption?: AbortController;
  private sure?: { turn: number; p: number };
  /** the turn whose end is still being judged */ private judging = -1;
  private spec?: { turn: number; upTo: number; res: Promise<Timed> };
  private chain: Promise<void> = Promise.resolve();
  private closed = false;
  private lifetime = new AbortController();
  private vad: (f: Float32Array) => boolean;
  private hear: Hear;
  private h: SegHandlers;
  private who?: Tongues;
  cfg: SegConfig;
  constructor(
    vad: (frame16k: Float32Array) => boolean,
    hear: Hear,
    h: SegHandlers,
    cfg: SegConfig = FAST,
    firstUid = 0,
    who?: Tongues,
  ) {
    this.vad = vad;
    this.hear = hear;
    this.h = h;
    this.cfg = cfg;
    this.uid = firstUid;
    this.who = who;
  }
  get language() {
    return this.lang;
  }

  push(x: Float32Array) {
    if (this.closed) return;
    const need = this.total - this.bufStart + x.length;
    if (need > this.buf.length) {
      const keep = Math.min(this.open ? this.from : this.total, this.win, this.total - RATE),
        from = Math.max(this.bufStart, keep, this.total + x.length - this.buf.length + RATE);
      this.buf.copyWithin(0, from - this.bufStart, this.total - this.bufStart);
      this.bufStart = from;
      if (this.win < from) {
        this.win = from;
        this.done = '';
        this.marks = [];
      }
      if (this.from < from) this.from = from;
    }
    this.buf.set(x, this.total - this.bufStart);
    this.total += x.length;
    const y = this.down.push(x);
    for (let i = 0; i < y.length; i++) {
      // Noise suppressors leave dead silence between words, and after dead silence the detector needs seconds to notice a soft voice. A trace of noise (-61 dB, for the detector only) prevents that.
      this.frame[this.frameN++] = y[i] + (Math.random() - 0.5) * 0.003;
      if (this.frameN === 512) {
        this.frameN = 0;
        this.vadT += 0.032;
        this.step(this.vad(this.frame.slice()), this.loudness.of(this.frame));
      }
    }
  }
  private slice(a: number, b: number) {
    return this.buf.slice(Math.max(0, Math.round(a) - this.bufStart), Math.max(0, Math.round(b) - this.bufStart));
  }
  private to16(x: Float32Array) {
    const d = new Down24to16(),
      a = d.push(x),
      b = d.push(new Float32Array(60)),
      o = new Float32Array(a.length + b.length);
    o.set(a);
    o.set(b, a.length);
    return o;
  }

  private loudness = new Loudness();
  /** the silence was noticed by loudness, so it is not reported late */ private exact = false;
  pace: Pace = 'auto';
  /** somebody listens with simultaneous interpretation (0.7.8): captions every 0.3 s, the rhythm its translator was tested with (lab.py) */
  quickParts = false;
  /** How much longer than the configured time a pause that may not be an end is waited out. Learning this per speaker during a call was tried
   *  and dropped: waits that change mid-call turned a speaker's switch into another language into an English translation (research 18 §4). */
  private stretch() {
    return this.pace === 'quick' ? 0.8 : this.pace === 'whole' ? 1.6 : 1;
  }

  private step(speech: boolean, loud = true) {
    const voice = speech && (loud || !this.cfg.byEar),
      now = Math.min(this.total, Math.round(this.vadT * RATE)),
      ms = (n: number) => (n / RATE) * 1000,
      c = this.cfg;
    if (voice) {
      if (this.spec && this.spec.upTo < now) {
        this.spec = undefined; // they went on: the next pause is judged anew
        this.sure = undefined;
      }
      if (!this.inUtt) {
        this.inUtt = true;
        this.uid++;
        this.seq = 0;
        this.h.speech?.(this.uid, true);
        if (ms(now - this.lastVoice) > CARRY) this.forget(now);
      }
      if (!this.open) {
        this.open = true;
        this.from = Math.max(this.bufStart, now - Math.round(RATE * 0.6), this.from);
        this.voiceFrom = now;
        if (!this.settling && !this.done) this.win = this.from;
        this.turn++;
        this.prev = this.cur = '';
        this.lastPartial = now;
      }
      this.lastVoice = now;
      this.exact = false;
      if (
        !this.busy &&
        !this.settling &&
        ms(now - this.lastPartial) >=
          // only on a graphics card: a computer recognising on its processor keeps its own rhythm, whoever listens
          (this.quickParts && c.partialMs <= 450
            ? Math.max(300, this.cost * 2)
            : Math.max(c.partialMs, this.cost * 3)) &&
        ms(now - this.from) >= 900
      )
        void this.partial(now);
      return;
    }
    if (!this.inUtt) return;
    if (speech) this.exact = true;
    const quiet = ms(now - this.lastVoice) + (this.exact ? 0 : 100); // the detector itself reports silence at least 100 ms late
    if (this.open) {
      if (quiet >= c.speculateMs && !this.settling && this.spec?.turn !== this.turn)
        this.speculate(this.lastVoice + RATE * 0.12);
      const t = this.cur,
        p = this.sure?.turn === this.turn ? this.sure.p : undefined,
        // Half a sentence translated alone loses its meaning ("inteligencia" / "artificial", docs/research/15-real-talk.md), so a pause that sounds
        // unfinished is waited out longer. While the judgement is still on its way (a busy computer), a pause is not taken for an end straight away.
        pause =
          p === undefined
            ? isFiller(t) || hanging(t)
              ? c.hangMs
              : this.judging === this.turn
                ? c.judgeMs
                : c.pauseMs
            : p < BROKEN
              ? c.brokenMs
              : c.unsure && (p < c.unsure || isFiller(t) || hanging(t))
                ? c.hangMs
                : p >= FINISHED
                  ? c.quickMs
                  : c.pauseMs,
        // a sentence that clearly ended goes at once whatever the preference; one that may go on waits as the person at this computer prefers
        wait =
          pause === c.quickMs
            ? pause + (this.pace === 'whole' ? 150 : 0)
            : pause === c.brokenMs
              ? pause * Math.max(1, this.stretch())
              : pause * this.stretch();
      if (quiet >= wait) this.commit(Math.min(now, this.lastVoice + Math.round(RATE * 0.15)));
    }
    if (quiet >= c.endMs * (this.pace === 'whole' ? 1.3 : 1) && !this.open) {
      this.inUtt = false;
      const u = this.uid;
      this.h.speech?.(u, false);
      this.chain = this.chain.then(() => {
        if (!this.closed) this.h.end?.(u);
      });
    }
  }
  /** After a real break the next sentence starts fresh: old sound would only cost time. */
  private forget(now: number) {
    const at = Math.max(this.bufStart, now - Math.round(RATE * 0.6));
    this.chain = this.chain.then(() => {
      if (this.win < at) {
        this.win = at;
        this.done = '';
        this.marks = [];
      }
    });
    if (!this.settling) {
      this.win = at;
      this.done = '';
      this.marks = [];
    }
  }
  private async timed(to: number, from = this.from, signal?: AbortSignal): Promise<Timed> {
    const t = performance.now();
    let r = await this.hear(this.to16(this.slice(this.win, to)), {
      prefix: this.done,
      lang: this.done ? this.lang : undefined,
      guess: this.raw ? { text: this.raw, lang: this.lang } : undefined,
      signal,
    });
    if (r.restart && this.done) {
      this.win = from;
      this.done = '';
      this.marks = [];
      r = await this.hear(this.to16(this.slice(from, to)));
    }
    this.raw = r.text;
    const ms = performance.now() - t;
    this.cost = this.cost ? this.cost * 0.7 + ms * 0.3 : ms;
    return { ...r, ms };
  }

  private async partial(now: number) {
    this.busy = true;
    this.lastPartial = now;
    const turn = this.turn,
      uid = this.uid,
      ac = (this.caption = new AbortController());
    try {
      const r = await this.timed(now, this.from, ac.signal);
      if (turn !== this.turn || this.closed || this.settling) return;
      const text = r.text.replace(/^\s+/, '');
      if (r.lang) this.lang = r.lang;
      if (!text) return;
      this.cur = text;
      this.h.partial?.(uid, this.seq, text, this.who?.of(text, this.lang) ?? this.lang);
      // whole sentences: a clause is sent ahead while the person still talks only when it is twice as long
      const c =
          this.pace === 'whole'
            ? { ...this.cfg, clauseSec: this.cfg.clauseSec * 2, sentenceSec: this.cfg.sentenceSec * 1.5 }
            : this.cfg,
        cut = this.open ? stableCut(text, this.prev, (now - this.voiceFrom) / RATE, this.lang, c) : 0;
      this.prev = text;
      if (cut) {
        const head = text.slice(0, cut),
          end = this.guessEnd(head, text, now),
          lead = r.text.length - text.length,
          uttSeq = this.seq++;
        this.settle(r.text.slice(0, lead + cut), end, false);
        this.emit(uid, uttSeq, { ...r, text: head }, this.from, end);
        this.from = this.voiceFrom = end;
        this.prev = this.cur = text.slice(cut).trimStart();
        this.spec = undefined;
        this.turn++;
      }
    } catch (e) {
      if (!ac.signal.aborted) this.h.error?.(e as Error);
    } finally {
      this.busy = false;
    }
  }
  /** Text carries no timestamps: estimate by its share of the speech so far, then move to the quietest moment nearby. Only the voice sample and replay depend on this. */
  private guessEnd(head: string, all: string, now: number) {
    const a = this.voiceFrom,
      est = a + ((now - a) * speechUnits(head)) / Math.max(1, speechUnits(all)),
      W = Math.round(RATE * 0.06),
      lo = Math.max(a + RATE * 0.4, est - RATE * 0.45),
      hi = Math.min(now - RATE * 0.2, est + RATE * 0.45);
    let best = est,
      low = Infinity;
    for (let p = lo; p < hi; p += W / 2) {
      let s = 0;
      const x = this.slice(p, p + W);
      for (let i = 0; i < x.length; i += 3) s += x[i] * x[i];
      s *= 1 + Math.abs(p - est) / RATE;
      if (s < low) {
        low = s;
        best = p + W / 2;
      }
    }
    return Math.round(best);
  }
  /** Adds settled text and, when a pass would hear too much, lets go of the oldest sound together with exactly the text that belongs to it. */
  private settle(text: string, at: number, quiet: boolean) {
    // The recogniser continues in the language in its prompt, even when the text classifier
    // rejected that language (e.g. a short borrowed word). Never force that guess on the
    // next piece. At a pause let an undeclared switch prove itself anew on fresh audio.
    if (
      this.who &&
      this.lang &&
      (this.who.of(text.trim(), this.lang) !== this.lang ||
        (quiet && this.lang !== this.who.main() && !this.who.has(this.lang)))
    ) {
      // Only the guess goes; the words stay. 0.6.39 dropped the settled text here as well, and with it whole stretches of what people
      // said (long Japanese with many kanji, borrowed English words) that were never translated or spoken.
      this.lang = undefined;
    }
    this.done += text;
    this.raw = this.raw.startsWith(text) ? this.raw.slice(text.length) : '';
    this.marks.push({ at, len: this.done.length, quiet });
    const keep = this.cfg.windowSec * RATE;
    if (this.total - this.win <= keep * 0.7) return;
    const ok = this.marks.filter(m => this.total - m.at <= keep * 0.5),
      m = ok.find(x => x.quiet) ?? (this.total - this.win > keep ? (ok[0] ?? this.marks.at(-1)!) : undefined);
    if (!m) return;
    this.win = Math.max(this.bufStart, m.at);
    this.done = this.done.slice(m.len);
    this.marks = this.marks.filter(x => x.len > m.len).map(x => ({ ...x, len: x.len - m.len }));
  }
  private speculate(upTo: number) {
    this.caption?.abort(); // the final text matters now; a caption pass would only compete with it
    const uid = this.uid,
      seq = this.seq,
      turn = this.turn,
      res = this.timed(Math.min(this.total, Math.round(upTo)), this.from, this.lifetime.signal);
    const mine = (this.spec = { turn, upTo, res }),
      over = () => {
        if (this.judging === turn) this.judging = -1;
      };
    this.judging = turn;
    res.then(r => {
      const t = r.text.trim();
      if (turn !== this.turn || this.closed || !t) return over();
      this.cur = t;
      if (r.lang) this.lang = r.lang;
      if (isFiller(t) || !this.lang) return over();
      this.h.tentative?.(uid, seq, t, this.who?.of(t, this.lang) ?? this.lang, this.slice(this.from, upTo));
      const f = this.h.finished?.(t);
      if (!f) return over();
      f.then(
        p => {
          if (p !== undefined && this.spec === mine) this.sure = { turn, p };
        },
        () => {},
      ).finally(over);
    }, over);
  }
  private commit(end: number) {
    const from = this.from,
      uid = this.uid,
      seq = this.seq++,
      ready = this.spec?.turn === this.turn && this.spec.upTo >= this.lastVoice ? this.spec.res : undefined;
    this.spec = undefined;
    this.open = false;
    this.turn++;
    this.from = end;
    this.settling++;
    const audio = this.slice(from, end),
      run = async () => {
        try {
          if (this.closed) return;
          const r = await (ready ?? this.timed(end, from, this.lifetime.signal));
          if (this.closed) return;
          if (r.lang) this.lang = r.lang;
          this.settle(r.text, end, true);
          this.emit(uid, seq, r, from, end, audio, true);
        } catch (e) {
          if (this.closed) return;
          this.h.dropped?.(uid, seq);
          this.h.error?.(e as Error);
        } finally {
          this.settling--;
        }
      };
    this.chain = this.chain.then(run);
    ready?.catch(() => {});
  }
  private emit(uid: number, seq: number, r: Timed, a: number, b: number, audio = this.slice(a, b), paused = false) {
    const text = r.text.trim(),
      sec = (b - a) / RATE,
      lang = this.who?.of(text, r.lang ?? this.lang) ?? r.lang ?? this.lang,
      base = {
        uid,
        seq,
        startMs: (a / RATE) * 1000,
        endMs: (b / RATE) * 1000,
        audio,
        conf: +r.conf.toFixed(2),
        asrMs: r.ms,
        lagMs: Math.round(((this.total - b) / RATE) * 1000),
        paused,
      };
    if (isLaugh(text)) this.h.piece({ ...base, text, lang: lang ?? 'en', nonverbal: true });
    else if (!text || isFiller(text) || !lang || r.conf < (sec < 1.6 ? 0.6 : 0.35))
      this.h.dropped?.(uid, seq); // breaths, clicks and half syllables make a model invent words, but not confidently
    else {
      if (this.who && r.conf > 0.75) this.who.confirm(lang, speechUnits(text));
      this.h.piece({ ...base, text, lang, ...(r.weak ? { weak: r.weak } : {}) });
    }
  }
  /** Commits whatever is open (mute, push-to-talk release, hang-up). */
  flush() {
    if (this.open) this.commit(this.total);
    if (this.inUtt) {
      this.inUtt = false;
      const u = this.uid;
      this.h.speech?.(u, false);
      this.chain = this.chain.then(() => {
        if (!this.closed) this.h.end?.(u);
      });
    }
    return this.chain;
  }
  close() {
    this.closed = true;
    this.lifetime.abort();
    this.caption?.abort();
  }
}
