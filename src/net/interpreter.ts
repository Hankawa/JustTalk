// The heart of a room: turns recognised pieces into what each listener hears and reads. Pure logic; audio, network and AI are injected.
import { assignee, canSpeak, duties, needs, type Member } from './plan.ts';
import { LANG, speechUnits, type Lang } from '../shared/langs.ts';
import { DROP_BACKLOG_SEC } from '../shared/playout.ts';
import type { SpeakRequest, VoiceProfile } from '../shared/types.ts';
export interface WirePiece {
  uid: number;
  seq: number;
  text: string;
  lang: Lang;
  sec: number;
  mood: number;
  nonverbal?: boolean;
  spk?: string;
  /** the recogniser was unsure */ unsure?: boolean;
}
export interface Line {
  key: string;
  who: string;
  uid: number;
  seq: number;
  at: number;
  text: string;
  lang?: Lang;
  live: boolean;
  out?: string;
  outLang?: Lang;
  state?: 'translating' | 'speaking' | 'done' | 'skipped' | 'failed';
  nonverbal?: boolean;
  sec: number;
  gone?: boolean;
  unsure?: boolean;
  /** corrected by the speaker, how often */ fixed?: number;
  spk?: string;
  mood?: number;
}
export interface Ai {
  translate(text: string, to: Lang, o: { context?: { who: string; text: string }[]; tone?: any }): Promise<string>;
  speak(r: SpeakRequest, onAudio: (pcm: Int16Array) => void): Promise<{ seconds: number }>;
  cancelSpeak(id: string): void;
}
export interface Io {
  lines(l: Line): void;
  /** local playback; `done` closes the clip */ play(who: string, clip: string, pcm: Int16Array | null): void;
  backlog(who: string): number;
  original(who: string, sec: number): void;
  send(to: string, m: any): void;
  sendAudio(to: string, head: { s: string; u: number; q: number }, pcm: Int16Array | null): void;
  metric?(m: { who: string; firstAudioMs: number; translateMs: number }): void;
}
interface Job {
  who: Member;
  p: WirePiece;
  lang: Lang;
  to: string[];
  audio: boolean;
  text: Promise<string>;
  at: number;
  est: number;
  n: number;
}
const SLOW_MS = 120;
export class Interpreter {
  me: string;
  members = new Map<string, Member>();
  tone: 'auto' | 'casual' | 'polite' = 'auto';
  speakAloud = true;
  /** people I listen to in the original: captions only */ readonly plain = new Set<string>();
  private ai: Ai;
  private io: Io;
  private lines = new Map<string, Line>();
  private history: { who: string; text: string; uid: number; at: number }[] = [];
  private queues = new Map<string, { jobs: Job[]; busy: boolean; current?: string }>();
  private n = 0;
  /** sentences somebody else translates for me, until they arrive */
  private owed = new Map<string, { by: string; p: WirePiece; at: number; tries: number; timer: any }>();
  private done = new Map<string, number>();
  callVoices = new Map<string, VoiceProfile>();
  constructor(me: string, ai: Ai, io: Io) {
    this.me = me;
    this.ai = ai;
    this.io = io;
  }
  private all() {
    return [...this.members.values()];
  }
  private get self() {
    return this.members.get(this.me)!;
  }
  private line(who: string, uid: number, seq: number): Line {
    const key = `${who}:${uid}:${seq}`;
    let l = this.lines.get(key);
    if (!l) {
      l = { key, who, uid, seq, at: Date.now(), text: '', live: true, sec: 0 };
      this.lines.set(key, l);
      if (this.lines.size > 400) this.lines.delete(this.lines.keys().next().value!);
    }
    return l;
  }
  private show(l: Line) {
    this.io.lines({ ...l });
  }
  partial(who: string, p: { uid: number; seq: number; text: string; lang?: Lang }) {
    const l = this.line(who, p.uid, p.seq);
    if (!l.live) return;
    l.text = p.text;
    l.lang = p.lang ?? l.lang;
    this.show(l);
    this.ahead(who, p.uid, p.text, l.lang);
  }
  /** milliseconds a translation takes at the moment */
  private cost = 0;
  private early = false;
  /** Beside a game every word of a translation waits for a frame. Then it pays to translate what has been said so far: the whole sentence is later checked
   *  against it in a few steps instead of being written from the beginning. With a free graphics card this would only cost, so it is not done. */
  private ahead(who: string, uid: number, text: string, lang?: Lang) {
    const s = this.members.get(who);
    if (this.self?.caps.paid) return; // a service starts from the beginning every time, so this would only cost
    if (!s || !lang || this.cost < SLOW_MS || this.early || speechUnits(text) < 5) return;
    const d = duties(this.me, s, this.all()).find(d => needsAny(lang, d.to, this.members));
    if (!d) return;
    this.early = true;
    void this.ai
      .translate(text, d.lang, this.opts(who, uid, text))
      .catch(() => {})
      .finally(() => (this.early = false));
  }
  /** Captions appeared but the piece turned out to be nothing (a cough, "um"). */
  drop(who: string, uid: number, seq: number) {
    const k = `${who}:${uid}:${seq}`,
      l = this.lines.get(k);
    if (l?.live) {
      this.lines.delete(k);
      this.io.lines({ ...l, gone: true });
    }
  }
  private dropLive(who: string) {
    for (const l of [...this.lines.values()]) if (l.who === who && l.live) this.drop(who, l.uid, l.seq);
  }
  /** Work done during the speaker's pause; the translator memoises it, so a confirmed identical sentence is free. */
  tentative(who: string, p: { text: string; lang: Lang; uid?: number }) {
    const s = this.members.get(who);
    if (!s) return;
    for (const d of duties(this.me, s, this.all()))
      if (needsAny(p.lang, d.to, this.members))
        void this.ai.translate(p.text, d.lang, this.opts(who, p.uid ?? -1, p.text)).catch(() => {});
  }
  /** Context rescues short, ambiguous lines but costs accuracy on self-contained ones (docs/research/1-models.md), so it is rationed: earlier parts of the same utterance always, other people's turns only for short lines. */
  private opts(who: string, uid: number, text: string) {
    const short = speechUnits(text) < 13,
      now = Date.now();
    const h = this.history
      .filter(t => (t.who === who && t.uid === uid) || (short && now - t.at < 90e3))
      .slice(short ? -4 : -1);
    const ids = [...new Set(h.map(t => t.who))];
    return {
      context: h.map(t => ({ who: String.fromCharCode(65 + ids.indexOf(t.who)), text: t.text })),
      tone: this.tone,
    };
  }
  piece(who: string, p: WirePiece) {
    const s = this.members.get(who);
    if (!s) return;
    const order = p.uid * 1000 + p.seq;
    if ((this.done.get(who) ?? -1) >= order) return;
    this.done.set(who, order); // relays and reconnects may repeat a piece
    const l = this.line(who, p.uid, p.seq);
    Object.assign(l, {
      text: p.text,
      lang: p.lang,
      live: false,
      nonverbal: p.nonverbal,
      sec: p.sec,
      unsure: p.unsure,
      spk: p.spk,
      mood: p.mood,
    });
    const mine = this.expects(who, p.lang);
    if (p.nonverbal) {
      if (mine) this.io.original(who, p.sec);
      this.show(l);
      return;
    }
    if (mine) {
      l.state = 'translating';
      l.outLang = this.self.hears[0];
    }
    this.show(l);
    if (mine) this.expect(l, s, p, new Set(), 0);
    this.work(s, p, 0);
    this.history.push({ who, text: p.text, uid: p.uid, at: Date.now() });
    if (this.history.length > 12) this.history.shift();
  }
  /** Somebody else does it for me: remember whom I am waiting for, and turn to the next one if nothing comes. */
  private expect(l: Line, s: Member, p: WirePiece, without: Set<string>, tries: number) {
    const all = this.all().map(m =>
        without.has(m.id) && m.id !== this.me
          ? { ...m, caps: { hear: m.caps.hear, translate: false, speak: false, power: 0, spread: m.caps.spread } }
          : m,
      ),
      a = assignee(
        all.find(m => m.id === s.id)!,
        this.self,
        all,
      );
    clearTimeout(this.owed.get(l.key)?.timer);
    this.owed.delete(l.key);
    if (!a || tries > 2) {
      l.state = 'failed';
      return this.show(l);
    }
    if (a.id === this.me) {
      if (tries) this.work(s, p, l.fixed ?? 0, this.me);
      return;
    }
    if (tries)
      this.io.send(a.id, {
        t: 'redo',
        s: s.id,
        u: p.uid,
        q: p.seq,
        text: p.text,
        lang: p.lang,
        sec: p.sec,
        mood: p.mood,
      });
    const timer = setTimeout(() => this.expect(l, s, p, new Set([...without, a.id]), tries + 1), 9000);
    (timer as any).unref?.();
    this.owed.set(l.key, { by: a.id, p, at: Date.now(), tries, timer });
  }
  /** Whoever was translating for me left or can no longer do it. */
  private reassign(by: string) {
    for (const [k, o] of this.owed)
      if (o.by === by) {
        const l = this.lines.get(k),
          s = l && this.members.get(l.who);
        if (l && s) this.expect(l, s, o.p, new Set([by]), o.tries + 1);
        else {
          clearTimeout(o.timer);
          this.owed.delete(k);
        }
      }
  }
  /** A listener asks me to take over a sentence somebody else did not finish. */
  redo(from: string, p: WirePiece & { who: string }) {
    const s = this.members.get(p.who);
    if (s && this.members.get(from)?.hears.length) this.work(s, p, 0, from);
  }
  /** Capabilities changed in the middle of a call. */
  update(m: Member) {
    const old = this.members.get(m.id);
    this.members.set(m.id, m);
    if (old?.caps.translate && !m.caps.translate) this.reassign(m.id);
  }
  private work(s: Member, p: WirePiece, n: number, only?: string) {
    const who = s.id,
      one = only ? this.members.get(only) : undefined,
      todo = one
        ? [{ lang: one.hears[0], to: [one.id], audio: canSpeak(this.self, one.hears[0]) }]
        : duties(this.me, s, this.all());
    for (const d of todo) {
      const to = d.to.filter(id => needs(p.lang, this.members.get(id)!));
      if (!to.length) continue;
      const t0 = performance.now(),
        text = this.ai.translate(p.text, d.lang, this.opts(who, p.uid, p.text));
      text.then(
        () => {
          const ms = performance.now() - t0;
          if (ms > 8) this.cost = this.cost ? this.cost * 0.7 + ms * 0.3 : ms; // shorter means it was ready already
        },
        () => {},
      );
      const j: Job = {
        who: s,
        p,
        lang: d.lang,
        to,
        audio: d.audio,
        text,
        at: performance.now(),
        est: speechUnits(p.text) / 4.5,
        n,
      };
      const k = `${who}>${d.lang}`;
      const q = this.queues.get(k) ?? { jobs: [], busy: false };
      this.queues.set(k, q);
      q.jobs.push(j);
      void this.pump(k, q);
    }
  }
  /** The speaker corrected what the recogniser had made of their words: everybody's caption and voice follow. */
  amend(who: string, f: { uid: number; seq: number; text: string; lang: Lang }) {
    const s = this.members.get(who),
      l = this.lines.get(`${who}:${f.uid}:${f.seq}`);
    if (!s || !l || l.live || !f.text) return;
    const old = l.text,
      mine = this.expects(who, f.lang);
    Object.assign(l, {
      text: f.text,
      lang: f.lang,
      out: undefined,
      unsure: false,
      fixed: (l.fixed ?? 0) + 1,
      state: mine ? 'translating' : undefined,
      outLang: mine ? this.self.hears[0] : undefined,
    });
    this.show(l);
    const h = this.history.find(t => t.who === who && t.uid === f.uid && t.text === old);
    if (h) h.text = f.text;
    this.work(
      s,
      { uid: f.uid, seq: f.seq, text: f.text, lang: f.lang, sec: l.sec, mood: l.mood ?? 0, spk: l.spk },
      l.fixed!,
    );
  }
  private voiceFor(s: Member): VoiceProfile | undefined {
    return s.voiceShare === 'none' ? undefined : (s.voice ?? this.callVoices.get(s.id));
  }
  private async pump(k: string, q: { jobs: Job[]; busy: boolean; current?: string }) {
    if (q.busy) return;
    q.busy = true;
    try {
      for (let j; (j = q.jobs.shift());) await this.run(j, q);
    } finally {
      q.busy = false;
    }
  }
  private async run(j: Job, q: { jobs: Job[]; current?: string }) {
    const { p, who: s } = j,
      me = j.to.includes(this.me),
      others = j.to.filter(t => t !== this.me),
      l = this.line(s.id, p.uid, p.seq),
      loud = this.speakAloud && !this.plain.has(s.id),
      q2 = Math.min(999, p.seq + j.n * 100),
      stale = () => (l.fixed ?? 0) !== j.n;
    let text: string;
    if (stale()) return;
    try {
      text = await j.text;
    } catch {
      if (stale()) return;
      if (me) {
        l.state = 'failed';
        this.show(l);
      }
      for (const o of others)
        this.io.send(o, { t: 'tr', s: s.id, u: p.uid, q: p.seq, lang: j.lang, fail: 1, src: p.text, sl: p.lang });
      return;
    }
    if (stale()) return;
    const tMs = performance.now() - j.at;
    for (const o of others)
      this.io.send(o, {
        t: 'tr',
        s: s.id,
        u: p.uid,
        q: p.seq,
        lang: j.lang,
        text,
        src: p.text,
        sl: p.lang,
        audio: j.audio ? 1 : 0,
      });
    if (me) {
      l.out = text;
      l.state = j.audio && loud ? 'speaking' : 'done';
      this.show(l);
    }
    const aloud = j.audio && (others.length > 0 || (me && loud));
    if (!aloud) return;
    const waiting = this.io.backlog(s.id) + q.jobs.reduce((n, x) => n + x.est, 0);
    if (me && waiting > DROP_BACKLOG_SEC && q.jobs.length) {
      l.state = 'skipped';
      this.show(l);
      if (!others.length) return;
    } // far behind: captions carry it, voice rejoins the present
    const id = `${this.me.slice(0, 6)}-${++this.n}`,
      clip = `${s.id}:${p.uid}:${q2}`;
    q.current = id;
    let first = 0;
    const playMe = me && loud && l.state !== 'skipped';
    const voice = this.voiceFor(s),
      spk = s.voiceShare === 'none' ? undefined : p.spk; // without consent neither the profile nor the live embedding is used
    try {
      const cloud = s.voiceShare === 'none' ? undefined : s.cloud,
        seed = parseInt(s.id.slice(0, 6), 16) || 0;
      await this.ai.speak({ id, text, lang: j.lang, voice, spk, spkSec: p.sec, mood: p.mood, cloud, seed }, pcm => {
        if (!first) {
          first = performance.now() - j.at;
          this.io.metric?.({ who: s.id, firstAudioMs: first, translateMs: tMs });
        }
        if (playMe) this.io.play(s.id, clip, pcm);
        for (const o of others) this.io.sendAudio(o, { s: s.id, u: p.uid, q: q2 }, pcm);
      });
    } catch {
      // the caption is there; only its voice is missing
    }
    if (playMe) this.io.play(s.id, clip, null);
    for (const o of others) this.io.sendAudio(o, { s: s.id, u: p.uid, q: q2 }, null);
    if (me && l.state === 'speaking') {
      l.state = 'done';
      this.show(l);
    }
  }
  /** Result computed for us by the speaker or a helper. */
  remote(m: {
    s: string;
    u: number;
    q: number;
    lang: Lang;
    text?: string;
    fail?: number;
    src: string;
    sl: Lang;
    audio?: number;
  }) {
    const l = this.line(m.s, m.u, m.q);
    clearTimeout(this.owed.get(l.key)?.timer);
    this.owed.delete(l.key);
    l.live = false;
    l.text ||= m.src;
    l.lang ??= m.sl;
    l.outLang = m.lang;
    if (m.fail) l.state = 'failed';
    else {
      l.out = m.text;
      l.state = 'done';
    }
    this.show(l);
  }
  expects(who: string, lang: Lang | undefined) {
    // whoever only helps hears nothing and needs nothing
    return !!lang && !!this.self?.hears.length && who !== this.me && needs(lang, this.self);
  }
  leave(who: string) {
    this.dropLive(who);
    const gone = this.members.get(who);
    this.members.delete(who);
    if (gone && who !== this.me) this.reassign(who);
    for (const [k, q] of this.queues)
      if (k.startsWith(who + '>')) {
        q.jobs.length = 0;
        if (q.current) this.ai.cancelSpeak(q.current);
        this.queues.delete(k);
      }
    this.members.delete(who);
    this.plain.delete(who);
    this.callVoices.delete(who);
    this.done.delete(who);
  }
  /** A participant rejoined with a fresh session: their counters restart. */
  reset(who: string) {
    this.done.delete(who);
  }
  stop() {
    for (const o of this.owed.values()) clearTimeout(o.timer);
    this.owed.clear();
    for (const id of [...this.members.keys()]) this.leave(id);
  }
}
const needsAny = (lang: Lang, ids: string[], m: Map<string, Member>) => ids.some(i => needs(lang, m.get(i)!));
export { LANG };
