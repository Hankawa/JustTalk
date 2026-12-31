// The heart of a room: turns recognised pieces into what each listener hears and reads. Pure logic; audio, network and AI are injected.
import { ClauseHistory, nextSpan, spokenOffset, type Revision } from './continuation.ts';
import { assignee, canSpeak, duties, needs, type Member } from './plan.ts';
import { LANG, speechUnits, type Lang } from '../shared/langs.ts';
import { DROP_BACKLOG_SEC } from '../shared/playout.ts';
import { reaction } from '../shared/reactions.ts';
import type { SpeakRequest, VoiceProfile } from '../shared/types.ts';
import { learn, likeness, milestone, unpack, voiceOf, type Learned } from '../shared/voicebank.ts';
import { GENERIC, generic, nearestGeneric, NEUTRAL } from '../shared/voices.ts';
import { Simul, simulPair, type SimulStart } from '../core/simul.ts';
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
  /** how high the speaker usually speaks, semitones; only where their voice may be used (research 21) */ f0?: number;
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
  /** A disposable subtitle, never a result for history, speech, replies or receipts. */
  preview?: { text: string; lang: Lang };
  outLang?: Lang;
  state?: 'translating' | 'speaking' | 'done' | 'skipped' | 'failed';
  nonverbal?: boolean;
  /** a short reaction between two people ("mm", "oh"): its original was enough, it is only captioned (shared/reactions.ts) */
  quiet?: 'ack' | 'wow';
  sec: number;
  gone?: boolean;
  unsure?: boolean;
  /** corrected by the speaker, how often */ fixed?: number;
  spk?: string;
  mood?: number;
  /** the pieces it was joined from, in order: their sound is its sound */ parts?: { uid: number; seq: number }[];
  /** my own line: how the others read it, per language, while I asked to see that (`mtr`, PROTOCOL.md) */
  mirror?: Partial<Record<Lang, string>>;
}
export interface Ai {
  /** Must not follow a switch to a paid service. */
  preview?: Ai['translate'];
  speakLocal?: Ai['speak'];
  /** simultaneous interpretation (0.7.8), with this computer's own models only */
  prefix?(text: string, to: Lang, forced: string, lora: number): Promise<string>;
  pacedSpeak?(r: { id: string; text: string; spk?: string }, f: (p: Int16Array) => void): Promise<unknown>;
  pacedFeed?(
    id: string,
    f: { text?: string; final?: boolean; allow?: number; stop?: boolean },
  ): Promise<{ step: number; nxt: number; eos: number } | undefined>;
  translate(
    text: string,
    to: Lang,
    o: { context?: { who: string; text: string }[]; tone?: any; from?: { region: string; lang: Lang }; src?: Lang },
  ): Promise<string>;
  /** `f0`: how high what came out sounds (semitones), `mute`: nothing voiced came out; both only where this computer made it */
  speak(r: SpeakRequest, onAudio: (pcm: Int16Array) => void): Promise<{ seconds: number; f0?: number; mute?: boolean }>;
  cancelSpeak(id: string): void;
}
export interface Io {
  lines(l: Line): void;
  /** local playback; `done` closes the clip; `rate`: one fixed speed for the clip (simultaneous interpretation) */ play(
    who: string,
    clip: string,
    pcm: Int16Array | null,
    line?: string,
    rate?: number,
  ): void;
  backlog(who: string): number;
  original(who: string, sec: number): void;
  send(to: string, m: any): unknown;
  /** Only accepted translations, never a prediction from the capability table. */
  delivered?(peer: string, direction: 'in' | 'out'): void;
  sendAudio(to: string, head: { s: string; u: number; q: number }, pcm: Int16Array | null): void;
  metric?(m: { who: string; firstAudioMs: number; translateMs: number }): void;
  /** for a research recording: what this computer made for whom and when; `pcm`: the voice as it went out */
  trace?(e: Record<string, unknown>, pcm?: Int16Array): void;
}
interface Opening {
  line: Line;
  listeners: Set<string>;
  head: string;
  ends: number[];
  voice?: VoiceProfile;
  sent: boolean;
  task: Promise<boolean>;
  advance: (prior: Revision | undefined, next: Revision) => void;
  prune: (gone?: string) => void;
  cancel: () => void;
  close: () => void;
}
interface Job {
  who: Member;
  p: WirePiece;
  lang: Lang;
  to: string[];
  audio: boolean;
  text: Promise<string>;
  /** my voice for it was made simultaneously: resolves when that voice has ended, true when it was voiced */ simul?: Promise<boolean>;
  readyAt?: number;
  voiceOnly?: boolean;
  at: number;
  current: (id: string) => boolean;
  est: number;
  n: number;
}
/** how long translations of my own words may take to come back before this computer makes its own, for my eyes only */
const MIRROR_MS = 6000;
/** How often one line's live draft may go to one listener. */
const DRAFT_MS = 800;
/** lines of one person this close together may be halves of one sentence */
const AGAIN_MS = 10_000;
export class Interpreter {
  me: string;
  members = new Map<string, Member>();
  tone: 'auto' | 'casual' | 'polite' = 'auto';
  speakAloud = true;
  /** people I listen to in the original: captions only */ readonly plain = new Set<string>();
  /** people whose voice a cloud service translates for me here (low latency, experimental, 0.7.3): captions only from this side */ readonly cloud =
    new Set<string>();
  /** people who want to see how their own words were translated (`mt`): whoever translates them sends it back to them (`mtr`) */
  readonly echo = new Set<string>();
  /** Simultaneous interpretation (experimental, 0.7.8): voices this computer makes for me start while the other person is still talking.
   *  Only while its voice is ready here; set by the app. */
  simulOn = false;
  private simul?: Simul;
  /** I want to see that myself: what arrives is kept on my lines, and a language nobody sent within MIRROR_MS is translated here once */
  seeMine = false;
  private mirrorTimers = new Map<string, any>();
  private ai: Ai;
  private io: Io;
  private lines = new Map<string, Line>();
  private history: { who: string; text: string; uid: number; at: number }[] = [];
  private queues = new Map<string, { jobs: Job[]; busy: boolean; current?: string }>();
  private n = 0;
  /** sentences somebody else translates for me, until they arrive */
  private owed = new Map<string, { by: string; p: WirePiece; at: number; tries: number; timer: any }>();
  // A peer can leave and rejoin under the same key while a translation is in flight.
  private generations = new Map<string, number>();
  /** A codec may still be flushing after the listener has left or changed languages. */
  audioSession(speaker: string, listener: string) {
    const a = this.generations.get(speaker),
      b = this.generations.get(listener);
    return () => this.generations.get(speaker) === a && this.generations.get(listener) === b;
  }
  private bump(id: string) {
    this.simul?.cancel(k => id === this.me || k.startsWith(id + ':'));
    for (const o of this.openings.values()) {
      if (o.line.who === id) o.cancel();
      else o.prune(id);
    }
    this.generations.set(id, (this.generations.get(id) ?? 0) + 1);
  }
  private done = new Map<string, number>();
  /** lines being translated again together with their neighbours */
  private agains = new Map<string, { text: string; keys: string[]; timer: any; void?: boolean }>();
  callVoices = new Map<string, VoiceProfile>();
  /** what each person has sounded like so far in this call; in memory only, never sent */
  private heardVoice = new Map<string, { l?: Learned; at: string }>();
  /** the generic voice standing in for each person in this call, once chosen; it does not change (research 21) */
  private standIn = new Map<string, string>();
  /** people whose voice learned in this call came out clearly unlike them: a generic voice from now on */
  private offVoice = new Set<string>();
  /** how many sentences in a row came out far from the person: one alone says little, one sentence's pitch varies by 7 semitones */
  private offBy = new Map<string, number>();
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
  /** The language my voice for this line starts in while it is still spoken, when simultaneous interpretation takes it: on, a pair it knows,
   *  and this computer the one that speaks the line to me. Otherwise the ordinary voice speaks it after the end. */
  private simulLang(s: Member | undefined, from: Lang | undefined, l: Line): Lang | undefined {
    if (!this.simulOn || !s || s.id === this.me || !this.self || this.self.caps.paid || !this.speakAloud) return;
    if (this.plain.has(s.id) || this.cloud.has(s.id) || l.quiet || l.nonverbal || (l.fixed ?? 0) > 0) return;
    const to = this.self.hears[0];
    if (!simulPair(from, to) || !needs(from!, this.self)) return;
    const a = assignee(s, this.self, this.all());
    return a?.id === this.me && a.audio ? to : undefined;
  }
  /** lines whose end went to simultaneous interpretation */
  private handed = new Set<string>();
  /** A line ended without its end reaching simultaneous interpretation (a reaction, nothing said, another language, somebody else now
   *  speaks it to me): its turn goes, so it neither holds up the voice nor speaks an unfinished sentence. */
  private simulOrphan(line: string) {
    if (!this.simul?.hasLine(line)) return;
    setTimeout(() => {
      if (!this.handed.has(line)) this.simul?.cancel(k => k.startsWith(line + '>'));
      this.handed.delete(line);
    }, 4000);
  }
  private simulator() {
    const ai = this.ai;
    if (!ai.prefix || !ai.pacedSpeak || !ai.pacedFeed) return undefined;
    return (this.simul ??= new Simul(
      {
        prefix: (t, to, forced, lora) => ai.prefix!(t, to, forced, lora),
        paced: (r, f) => ai.pacedSpeak!(r, f),
        feed: (id, f) => ai.pacedFeed!(id, f),
      },
      {
        play: (who, clip, pcm, line, rate) => this.io.play(who, clip, pcm, line, rate),
        backlog: who => this.io.backlog(who),
        trace: e => this.io.trace?.(e),
      },
    ));
  }
  private simulStart(l: Line, to: Lang, p: WirePiece): SimulStart {
    const s = this.members.get(l.who)!;
    return {
      key: l.key + '>' + to,
      who: l.who,
      line: l.key,
      order: l.uid * 1000 + l.seq,
      from: l.lang!,
      to,
      // the first caption comes about half a second after the person started
      t0: performance.now() - (Date.now() - l.at) - 600,
      spk: this.steady(s, p).voice?.spk,
      now: s.voiceShare === 'none' || !!(s.gv && generic(s.gv)) || this.offVoice.has(s.id),
      chain: `${l.who}:${l.uid}>${to}`,
    };
  }
  private show(l: Line) {
    if (l.preview && !l.live && (l.state !== 'translating' || l.out || l.preview.lang !== l.outLang || l.nonverbal))
      l.preview = undefined;
    this.io.lines({ ...l });
  }
  partial(who: string, p: { uid: number; seq: number; text: string; lang?: Lang }) {
    const l = this.line(who, p.uid, p.seq);
    if (!l.live) return;
    if (p.text === l.text && (!p.lang || p.lang === l.lang)) return;
    this.revise(l, p);
    l.text = p.text;
    l.lang = p.lang ?? l.lang;
    this.show(l);
    const sl = this.simulLang(this.members.get(who), l.lang, l);
    if (sl && p.text.trim()) this.simulator()?.partial(this.simulStart(l, sl, {} as WirePiece), p.text);
    if (this.ai.preview && l.lang && p.text.trim() && this.self && !this.self.caps.paid) {
      for (const lang of this.targets(l).keys()) {
        this.pending.set(`${who}:${lang}`, { l, lang });
      }
      this.pumpPreview();
    }
  }
  // Only one speculative translation at a time. A busy computer skips intermediate
  // revisions instead of accumulating work in front of real sentences.
  private pending = new Map<string, { l: Line; lang: Lang }>();
  private previewing = false;
  streaming = true;
  readonly streamPeers = new Set<string>();
  private revisions = new WeakMap<Line, Map<Lang, ClauseHistory>>();
  private openings = new Map<string, Opening>();
  private discard(l: Line, unsentOnly = false) {
    for (const o of this.openings.values()) if (o.line === l && (!unsentOnly || !o.sent)) o.cancel();
  }
  // Share synthesis, not playback history. Each language may have a different
  // audience; listeners joining later must receive the entire utterance.
  private begin(l: Line, ids: string[], r: Revision) {
    const s = this.members.get(l.who),
      key = l.key + '>' + r.to;
    if (!this.ai.speakLocal || !s || this.self.caps.paid) return;
    const enabled = (id: string) =>
      id === this.me
        ? this.streaming && this.speakAloud && !this.plain.has(s.id) && !this.cloud.has(s.id) && !this.simulOn
        : this.streamPeers.has(id);
    const valid = (id: string) => {
      const speaker = this.members.get(s.id),
        target = this.members.get(id);
      if (
        !speaker?.connected ||
        !target?.connected ||
        this.self?.caps.paid ||
        target.hears[0] !== r.to ||
        !needs(r.from, target) ||
        l.lang !== r.from ||
        speaker.voiceShare !== s.voiceShare
      )
        return false;
      const a = assignee(speaker, target, this.all());
      return a?.id === this.me && a.audio;
    };
    const listeners = new Set(ids.filter(id => enabled(id) && valid(id)));
    if (!listeners.size) return;
    const revisions = this.revisions.get(l) ?? new Map<Lang, ClauseHistory>();
    this.revisions.set(l, revisions);
    const history = revisions.get(r.to) ?? new ClauseHistory();
    revisions.set(r.to, history);
    const prior = history.observe(r);
    if (r.src !== l.text || this.queues.get(s.id + '>' + r.to)?.busy) return;
    const existing = this.openings.get(key);
    if (existing) return existing.advance(prior, r);
    const initial = nextSpan(prior, r);
    if (!initial) return;
    if (listeners.has(this.me) && this.io.backlog(s.id) > 0.25) listeners.delete(this.me);
    if (!listeners.size) return;
    let id = '',
      source = '',
      ready = false;
    const voice = this.held(s, { uid: l.uid } as WirePiece, this.steady(s, {} as WirePiece).voice);
    const emit = (to: string, p: Int16Array | null) =>
      to === this.me ? this.io.play(s.id, id, p, l.key) : this.io.sendAudio(to, { s: s.id, u: l.uid, q: l.seq }, p);
    const closed = new Set<string>();
    const end = (to: string) => {
      if (o.sent && !closed.has(to)) {
        closed.add(to);
        emit(to, null);
      }
    };
    let abort!: () => void;
    const interrupted = new Promise<boolean>(resolve => {
      abort = () => resolve(false);
    });
    const o: Opening = {
      line: l,
      listeners,
      head: '',
      ends: [],
      advance: (before, next) => {
        if (
          !ready ||
          !l.live ||
          [...listeners].some(to => !enabled(to)) ||
          (listeners.has(this.me) && this.io.backlog(s.id) > 0.25)
        )
          return;
        const span = nextSpan(before, next, source, o.head);
        if (span) play(span);
      },
      voice,
      sent: false,
      task: interrupted,
      close: () => listeners.forEach(end),
      cancel: () => {
        if (this.openings.get(key) !== o) return;
        this.openings.delete(key);
        abort();
        this.ai.cancelSpeak(id);
        o.close();
      },
      prune: gone => {
        for (const to of listeners) {
          if (
            to === gone ||
            !valid(to) ||
            (!o.sent && !enabled(to)) ||
            (to === this.me && (!this.speakAloud || this.plain.has(s.id)))
          ) {
            end(to);
            listeners.delete(to);
          }
        }
        if (!listeners.size) o.cancel();
      },
    };
    this.openings.set(key, o);
    const play = (span: NonNullable<ReturnType<typeof nextSpan>>) => {
      ready = false;
      const clip = (id = 'open-' + ++this.n);
      let began = false;
      const render = async () => {
        const result = await this.ai.speakLocal!(
          { id: clip, text: span.head, lang: r.to, voice, seed: parseInt(s.id.slice(0, 6), 16) || 0 },
          p => {
            if (this.openings.get(key) !== o || id !== clip || !p.length) return;
            o.prune();
            if (!listeners.size || (!began && !l.live)) return;
            if (!began) {
              began = o.sent = true;
              source = span.source;
              o.head = span.spoken;
              o.ends.push(o.head.length);
              this.io.trace?.({ ev: 'opening', s: s.id, u: l.uid, q: l.seq, lang: r.to, clip, part: o.ends.length });
              closed.delete(this.me);
            }
            for (const to of listeners) emit(to, p);
          },
        );
        return began ? !result.mute : o.sent;
      };
      o.task = Promise.race([interrupted, render().catch(() => !began && o.sent)]).then(ok => {
        if (began && listeners.has(this.me)) end(this.me);
        ready = ok;
        return ok;
      });
    };
    play(initial);
  }
  private targets(l: Line) {
    const s = this.members.get(l.who),
      all = this.all(),
      targets = new Map<Lang, string[]>();
    if (
      !s ||
      !l.lang ||
      !this.self ||
      this.self.caps.paid ||
      !l.live ||
      this.lines.get(l.key) !== l ||
      (!s.connected && s.id !== this.me)
    )
      return targets;
    for (const d of duties(this.me, s, all))
      for (const id of d.to) {
        if (!needs(l.lang, this.members.get(id)!)) continue;
        if (!targets.has(d.lang)) targets.set(d.lang, []);
        targets.get(d.lang)!.push(id);
      }
    return targets;
  }
  private draftAt = new Map<string, number>();
  private async pumpPreview() {
    if (this.previewing || !this.ai.preview) return;
    this.previewing = true;
    try {
      for (const [key, { l, lang }] of this.pending) {
        // Final translations come first: a preview never runs while one is queued or being made (in 0.6.31 speculation ran only
        // when translation was slow). The latest draft stays pending and is made at the next chance.
        if ([...this.queues.values()].some(q => q.busy || q.jobs.length)) break;
        this.pending.delete(key);
        const ids = this.targets(l).get(lang),
          src = l.text,
          sl = l.lang;
        if (!ids || !src.trim() || !sl) continue;
        const generation = this.generations.get(l.who),
          initial = new Map(ids.map(id => [id, this.generations.get(id)]));
        let text: string;
        try {
          text = (await this.ai.preview(src, lang, this.opts(l.who, l.uid, src, sl))).trim();
        } catch {
          continue;
        }
        if (!text || l.lang !== sl || generation !== this.generations.get(l.who) || !this.extends(l.text, src))
          continue;
        const audience: string[] = [];
        for (const id of this.targets(l).get(lang) ?? []) {
          if (!initial.has(id) || initial.get(id) !== this.generations.get(id)) continue;
          if (id === this.me) this.paint(l, lang, text);
          else {
            // drafts share the control channel with final captions and pieces: at most one per line and listener every 0.8 s
            const k = `${l.key}>${id}`,
              now = performance.now();
            if (now - (this.draftAt.get(k) ?? -Infinity) >= DRAFT_MS) {
              this.draftAt.set(k, now);
              if (this.draftAt.size > 400) this.draftAt.delete(this.draftAt.keys().next().value!);
              this.io.send(id, { t: 'draft', s: l.who, u: l.uid, q: l.seq, sl, lang, src, text });
            }
          }
          audience.push(id);
        }
        this.begin(l, audience, { src, from: sl, to: lang, text });
      }
    } finally {
      this.previewing = false;
    }
  }
  private extends(current: string, src: string) {
    const stem = src.replace(/[。！？.!?]+$/u, '').trim();
    if (current === src) return true;
    if (!stem || !current.startsWith(stem)) return false;
    // A longer word or number can reverse a guess (can → cannot, 1 → 10).
    return !(
      /[\p{Script=Latin}\p{Script=Cyrillic}\d]$/u.test(stem) &&
      /^[\p{Script=Latin}\p{Script=Cyrillic}\d'’]/u.test(current.slice(stem.length))
    );
  }
  private revise(l: Line, p: { text: string; lang?: Lang }) {
    if ((p.lang && p.lang !== l.lang) || !this.extends(p.text, l.text)) {
      this.discard(l, true);
      if (p.lang && p.lang !== l.lang) this.revisions.delete(l);
      else this.revisions.get(l)?.forEach(history => history.invalidate());
      l.preview = undefined;
    }
  }
  private paint(l: Line, lang: Lang, text: string) {
    if (l.preview?.text === text && l.preview.lang === lang) return;
    l.preview = { lang, text };
    this.show(l);
  }
  draft(by: string, m: { s: string; u: number; q: number; sl: Lang; lang: Lang; src: string; text: string }) {
    const s = this.members.get(m.s),
      l = this.lines.get(`${m.s}:${m.u}:${m.q}`);
    if (
      !s?.connected ||
      !l?.live ||
      !this.self ||
      !this.expects(m.s, m.sl) ||
      l.lang !== m.sl ||
      m.lang !== this.self.hears[0] ||
      !m.text.trim() ||
      !m.src.trim() ||
      !this.extends(l.text, m.src)
    )
      return;
    if (by === this.me || !this.members.get(by)?.connected || assignee(s, this.self, this.all())?.id !== by) return;
    this.paint(l, m.lang, m.text);
  }
  /** Captions appeared but the piece turned out to be nothing (a cough, "um"). */
  drop(who: string, uid: number, seq: number) {
    const k = `${who}:${uid}:${seq}`,
      l = this.lines.get(k);
    this.simul?.cancel(x => x.startsWith(k + '>'));
    if (l?.live) {
      this.discard(l);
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
        void this.ai.translate(p.text, d.lang, this.opts(who, p.uid ?? -1, p.text, p.lang)).catch(() => {});
  }
  /** Context rescues short, ambiguous lines but costs accuracy on self-contained ones (docs/research/1-models.md), so it is rationed: earlier parts of the same utterance always, other people's turns only for short lines. */
  private opts(who: string, uid: number, text: string, lang?: Lang) {
    const short = speechUnits(text) < 13,
      now = Date.now(),
      s = this.members.get(who);
    const h = this.history
      .filter(t => (t.who === who && t.uid === uid) || (short && now - t.at < 90e3))
      .slice(short ? -4 : -1);
    const ids = [...new Set(h.map(t => t.who))];
    return {
      context: h.map(t => ({ who: String.fromCharCode(65 + ids.indexOf(t.who)), text: t.text })),
      tone: this.tone,
      ...(lang ? { src: lang } : {}),
      // where they speak like this: Mexican slang read as Mexican (docs/research/15-real-talk.md). Something people say about themselves, not for a paid service.
      ...(s?.from && lang && !this.self?.caps.paid ? { from: { region: s.from, lang } } : {}),
    };
  }
  piece(who: string, p: WirePiece) {
    const s = this.members.get(who);
    if (!s) return;
    this.simulOrphan(`${who}:${p.uid}:${p.seq}`);
    const order = p.uid * 1000 + p.seq;
    if ((this.done.get(who) ?? -1) >= order) return;
    this.done.set(who, order); // relays and reconnects may repeat a piece
    this.listenVoice(s, p);
    const l = this.line(who, p.uid, p.seq);
    this.discard(l, !p.nonverbal && p.lang === l.lang);
    this.revise(l, p);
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
    // between two people a reaction keeps its original voice; with more, who reacted to whom is not clear enough
    const all = this.all(),
      other = all.length === 2 ? all.find(m => m.id !== who) : undefined;
    l.quiet = other ? reaction(p.text, p.sec, who, other.id, this.history) : undefined;
    if (l.quiet) {
      this.io.trace?.({ ev: 'quiet', s: who, u: p.uid, q: p.seq, kind: l.quiet });
      if (mine) this.io.original(who, p.sec);
    }
    if (mine) {
      l.state = 'translating';
      l.outLang = this.self.hears[0];
    }
    this.show(l);
    if (mine) this.expect(l, s, p, new Set(), 0);
    this.work(s, p, 0);
    if (who === this.me) this.awaitMirror(l);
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
    for (const [k, o] of [...this.owed])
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
  /** "I didn't get that": a pause often cut the sentence, and its halves were translated apart ("inteligencia" / "artificial"). The line is translated
   *  again together with what the same person said right before and after it, and spoken again; the halves become one line. Whoever translates for me
   *  does it, through the same request an earlier version already answers. Returns false when there is nothing around it to add. */
  again(key: string): boolean {
    const l = this.lines.get(key),
      s = l && this.members.get(l.who);
    if (!l || !s || l.live || l.nonverbal || !l.lang || !this.expects(l.who, l.lang)) return false;
    const order = (x: Line) => x.uid * 1000 + x.seq,
      own = [...this.lines.values()]
        .filter(x => x.who === l.who && !x.live && !x.nonverbal && !x.gone && x.lang === l.lang)
        .sort((a, b) => order(a) - order(b)),
      i = own.indexOf(l),
      near = (a: Line, b: Line) => Math.abs(b.at - a.at) < AGAIN_MS;
    const parts = [
      ...(i > 0 && near(own[i - 1], l) ? [own[i - 1]] : []),
      l,
      ...(own[i + 1] && near(l, own[i + 1]) ? [own[i + 1]] : []),
    ];
    if (parts.length < 2) return false;
    l.quiet = undefined; // joined with its neighbours it is a sentence, not a reaction
    const text = parts
      .map(x => x.text.trim())
      .join(LANG[l.lang].cjk ? '' : ' ')
      .slice(0, 1200);
    const before = l.state,
      timer = setTimeout(() => {
        if (this.agains.get(key)?.text !== text) return;
        this.agains.delete(key);
        if (l.state === 'translating') {
          l.state = before;
          this.show(l);
        }
      }, 15_000);
    (timer as any).unref?.();
    clearTimeout(this.agains.get(key)?.timer);
    this.agains.set(key, { text, keys: parts.filter(x => x !== l).map(x => x.key), timer });
    const p: WirePiece = {
      uid: l.uid,
      seq: l.seq,
      text,
      lang: l.lang,
      sec: parts.reduce((n, x) => n + x.sec, 0),
      mood: l.mood ?? 0,
      spk: l.spk,
    };
    const a = assignee(s, this.self, this.all());
    if (!a) return false;
    l.state = 'translating';
    this.show(l);
    if (a.id === this.me) this.work(s, p, l.fixed ?? 0, this.me);
    else this.io.send(a.id, { t: 'redo', s: s.id, u: p.uid, q: p.seq, text, lang: p.lang, sec: p.sec, mood: p.mood });
    return true;
  }
  /** The translation of the joined text arrived: the neighbours it took in disappear into this line. */
  private joined(l: Line, src: string) {
    const a = this.agains.get(l.key);
    if (!a || a.void || a.text !== src) return;
    clearTimeout(a.timer);
    this.agains.delete(l.key);
    l.text = src;
    const parts = [...(l.parts ?? [{ uid: l.uid, seq: l.seq }])];
    for (const k of a.keys) {
      const x = this.lines.get(k);
      if (!x) continue;
      parts.push(...(x.parts ?? [{ uid: x.uid, seq: x.seq }]));
      this.lines.delete(k);
      this.io.lines({ ...x, gone: true });
    }
    l.parts = parts.sort((p, q) => p.uid - q.uid || p.seq - q.seq);
  }
  /** A listener asks me to take over a sentence somebody else did not finish. */
  redo(from: string, p: WirePiece & { who: string }) {
    const s = this.members.get(p.who);
    // the request carries no voice description; the line here may have one
    const l = this.lines.get(`${p.who}:${p.uid}:${p.seq}`);
    if (l) l.quiet = undefined; // asked for again, joined: no longer a reaction
    if (s && this.members.get(from)?.hears.length)
      this.work(s, { ...p, spk: p.spk ?? this.lines.get(`${p.who}:${p.uid}:${p.seq}`)?.spk }, 0, from);
  }
  /** Capabilities changed in the middle of a call. */
  update(m: Member) {
    const old = this.members.get(m.id);
    if (old && old.hears.join() !== m.hears.join()) {
      for (const l of this.lines.values())
        if ((m.id === this.me || l.who === m.id) && l.state === 'translating') {
          l.state = 'skipped';
          this.show(l);
        }
      for (const l of this.lines.values())
        if (l.preview && (m.id === this.me || l.who === m.id)) {
          l.preview = undefined;
          this.show(l);
        }
      this.bump(m.id);
      for (const [key, o] of this.owed)
        if (m.id === this.me || this.lines.get(key)?.who === m.id) {
          clearTimeout(o.timer);
          this.owed.delete(key);
        }
    }
    this.members.set(m.id, m);
    for (const o of this.openings.values()) o.prune();
    if (m.id !== this.me && old?.caps.translate && !m.caps.translate) this.reassign(m.id);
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
      const text = this.ai.translate(p.text, d.lang, this.opts(who, p.uid, p.text, p.lang));
      // It may wait behind earlier audio before run() awaits it.
      void text.catch(() => {});
      // simultaneous interpretation: the end goes to the voice that may already be speaking this sentence to me
      const sl = this.lines.get(`${who}:${p.uid}:${p.seq}`),
        simul =
          !n && !only && sl && d.audio && to.includes(this.me) && this.simulLang(s, p.lang, sl) === d.lang
            ? this.simulator()?.finish({ ...this.simulStart(sl, d.lang, p), from: p.lang }, p.text, text)
            : undefined;
      if (simul) this.handed.add(`${who}:${p.uid}:${p.seq}`);
      else if (to.includes(this.me)) this.simul?.cancel(k => k.startsWith(`${who}:${p.uid}:${p.seq}>`));
      const gen = new Map([who, ...to].map(id => [id, this.generations.get(id)]));
      const j: Job = {
        current: id => this.members.has(id) && gen.get(id) === this.generations.get(id),
        who: s,
        p,
        lang: d.lang,
        to,
        audio: d.audio,
        text,
        simul,
        at: performance.now(),
        est: speechUnits(p.text) / 4.5,
        n,
      };
      const k = `${who}>${d.lang}`;
      const q = this.queues.get(k) ?? { jobs: [], busy: false };
      this.queues.set(k, q);
      if (this.io.trace)
        void text.then(
          () => {
            j.readyAt = performance.now();
          },
          () => {},
        );
      q.jobs.push(j);
      void this.pump(k, q);
    }
  }
  /** The speaker corrected what the recogniser had made of their words: everybody's caption and voice follow. */
  amend(who: string, f: { uid: number; seq: number; text: string; lang: Lang }) {
    const s = this.members.get(who),
      l = this.lines.get(`${who}:${f.uid}:${f.seq}`);
    if (!s || !l || l.live || !f.text) return;
    this.simul?.cancel(x => x.startsWith(l.key + '>'));
    const old = l.text,
      mine = this.expects(who, f.lang),
      a = this.agains.get(l.key);
    if (a) a.void = true; // the speaker's own words win over a translation of the joined guess
    Object.assign(l, {
      text: f.text,
      lang: f.lang,
      out: undefined,
      unsure: false,
      fixed: (l.fixed ?? 0) + 1,
      state: mine ? 'translating' : undefined,
      outLang: mine ? this.self.hears[0] : undefined,
      mirror: undefined,
    });
    this.show(l);
    if (who === this.me) this.awaitMirror(l);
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
  /** What each person sounds like so far in this call: a stand-in until a profile exists. Same consent as the live description; in memory, never sent. */
  private listenVoice(s: Member, p: WirePiece) {
    if (s.voiceShare === 'none' || p.nonverbal || !usable(p.spk)) return;
    const h = this.heardVoice.get(s.id),
      l = learn(h?.l, { spk: p.spk, sec: p.sec, mood: p.mood }),
      // it moves only now and then: the second voice model records a new reference for every new one
      grown = !!l?.w && l !== h?.l && (!h?.l?.w || milestone(l.n));
    this.heardVoice.set(s.id, { l, at: (grown ? voiceOf(l) : undefined) ?? h?.at ?? p.spk });
  }
  /** One voice per person for the whole call (a web user without a profile alternated between the voice of each sentence and the model's own one).
   *  A line without a description of its own (shorter than 0.8 s, repeated on request, extraction failed) gets the profile or the stand-in; a
   *  description far from it (game sound, a laugh, somebody else at the microphone) colours nothing. */
  private steady(s: Member, p: WirePiece): { voice?: VoiceProfile; spk?: string } {
    // a generic voice they chose; or, without consent, neither the profile nor the live embedding but a generic voice (theirs, or a middle one)
    if ((s.gv && generic(s.gv)) || s.voiceShare === 'none') return { voice: this.genericFor(s, p) };
    const own = this.voiceFor(s),
      heard = this.offVoice.has(s.id) ? undefined : this.heardVoice.get(s.id)?.at,
      base = own?.spk ?? heard,
      live = usable(p.spk) && (own || heard) ? p.spk : undefined;
    // nothing of their voice yet (a first short sentence), or what was learned did not sound like them: a generic voice about as high as they speak
    if (!base && !live) return { voice: this.genericFor(s, p) };
    let near = true;
    try {
      near = !live || !base || likeness(live, base) >= OWN_VOICE;
    } catch {
      // a profile that is no vector: the engine refuses it anyway
    }
    return { voice: own ?? (base ? { v: 2, id: 'heard', spk: base } : undefined), spk: near ? live : undefined };
  }
  /** The voice somebody was last heard in here, by line: a newly learned or newly arrived voice takes over only at a new utterance after a pause,
   *  so the two halves of one sentence (two lines when the recogniser settles a clause early) never sound like two people (owner, 2026-12-31).
   *  A generic voice they chose, withdrawn consent and a learned voice that failed apply at once. */
  private voiced = new Map<string, { voice?: VoiceProfile; uid: number; at: number }>();
  private held(s: Member, p: WirePiece, voice?: VoiceProfile) {
    const v = this.voiced.get(s.id);
    if (!v?.voice || !voice || v.voice.spk === voice.spk) return voice;
    if (s.voiceShare === 'none' || (s.gv && generic(s.gv)) || this.offVoice.has(s.id)) return voice;
    return v.uid === p.uid || this.io.backlog(s.id) > 0.05 || Date.now() - v.at < 1500 ? v.voice : voice;
  }
  /** Which generic voice stands in for somebody: the one they chose; one as high as they speak, chosen once and kept for the call; else a middle one. */
  private genericFor(s: Member, p: WirePiece): VoiceProfile {
    let id = s.gv && generic(s.gv) ? s.gv : this.standIn.get(s.id);
    if (!id && s.voiceShare !== 'none' && p.f0 !== undefined) this.standIn.set(s.id, (id = nearestGeneric(p.f0).id));
    const g = generic(id ?? NEUTRAL) ?? GENERIC[0];
    return { v: 2, id: 'gen-' + g.id, spk: g.spk };
  }
  private async pump(k: string, q: { jobs: Job[]; busy: boolean; current?: string }) {
    if (q.busy) return;
    q.busy = true;
    try {
      for (let j; (j = q.jobs.shift());) {
        try {
          await this.run(j, q);
        } finally {
          const o = this.openings.get(j.who.id + ':' + j.p.uid + ':' + j.p.seq + '>' + j.lang);
          if (o && j.current(j.who.id) && j.to.some(id => j.current(id) && o.listeners.has(id))) o.cancel();
        }
      }
    } finally {
      q.busy = false;
      // a draft that waited for final translations goes now
      if (this.pending.size) void this.pumpPreview();
    }
  }
  private async run(j: Job, q: { jobs: Job[]; current?: string }) {
    const { p, who: s } = j,
      l = this.line(s.id, p.uid, p.seq),
      loud = this.speakAloud && !this.plain.has(s.id) && !this.cloud.has(s.id),
      q2 = Math.min(999, p.seq + j.n * 100),
      eligible = (id: string) => {
        const m = this.members.get(id);
        return j.current(id) && m?.connected && m.hears[0] === j.lang && needs(p.lang, m);
      },
      stale = () => !j.current(s.id) || (l.fixed ?? 0) !== j.n;
    let me = false,
      others: string[] = [];
    const recipients = () => {
      me = j.to.includes(this.me) && !!eligible(this.me);
      others = j.to.filter(id => id !== this.me && eligible(id));
      return me || others.length > 0;
    };
    const dequeued = performance.now();
    let text: string;
    if (stale() || !recipients()) return;
    try {
      text = await j.text;
    } catch {
      if (stale() || !recipients()) return;
      if (me) {
        l.state = 'failed';
        this.show(l);
      }
      this.io.trace?.({ ev: 'tr', s: s.id, u: p.uid, q: p.seq, n: j.n, lang: j.lang, to: j.to, src: p.text, fail: 1 });
      for (const o of others)
        this.io.send(o, { t: 'tr', s: s.id, u: p.uid, q: p.seq, lang: j.lang, fail: 1, src: p.text, sl: p.lang });
      return;
    }
    if (stale() || !recipients()) return;
    const tMs = performance.now() - j.at,
      key = { s: s.id, u: p.uid, q: p.seq, n: j.n, lang: j.lang };
    if (!j.voiceOnly) {
      this.io.trace?.({
        ev: 'tr',
        ...key,
        to: j.to,
        src: p.text,
        text,
        ms: Math.round(tMs),
        queueMs: Math.round(dequeued - j.at),
        mtRequestMs: Math.round((j.readyAt ?? performance.now()) - j.at),
        audio: j.audio,
      });
      for (const o of others) {
        const sent = this.io.send(o, {
          t: 'tr',
          s: s.id,
          u: p.uid,
          q: p.seq,
          lang: j.lang,
          text,
          src: p.text,
          sl: p.lang,
          audio: j.audio && !l.quiet ? 1 : 0,
        });
        if (sent === true && text) this.io.delivered?.(o, 'out');
      }
      // how my words were read: kept when I translated them myself, sent back to a speaker who asked for it
      if (s.id === this.me) this.mirror(l, j.lang, text);
      else if (this.echo.has(s.id)) this.io.send(s.id, { t: 'mtr', u: p.uid, q: p.seq, n: j.n, lang: j.lang, text });
      if (me) {
        l.out = text;
        l.state = j.audio && loud && !l.quiet ? 'speaking' : 'done';
        this.joined(l, p.text);
        this.show(l);
      }
    }
    // Simultaneous interpretation made (or is making) my voice for this line. The others get the ordinary voice now; mine falls back to it
    // only when nothing could be voiced simultaneously.
    if (j.simul && me && loud && j.audio && !l.quiet) {
      const sim = j.simul,
        mine = () => {
          if (me && l.state === 'speaking') {
            l.state = 'done';
            this.show(l);
          }
        };
      if (others.length) {
        const k = `${s.id}>${j.lang}`;
        void sim.then(voiced => {
          if (voiced) return mine();
          if (stale() || !eligible(this.me)) return;
          q.jobs.unshift({ ...j, to: [this.me], simul: undefined, voiceOnly: true });
          void this.pump(k, q as { jobs: Job[]; busy: boolean });
        });
        j = { ...j, to: j.to.filter(id => id !== this.me), simul: undefined };
        recipients();
      } else {
        const voiced = await sim;
        if (stale()) return;
        if (voiced) return mine();
        j = { ...j, simul: undefined };
        recipients();
      }
    }
    // Publish one complete caption to everyone before either voice waits on TTS.
    const openingKey = l.key + '>' + j.lang,
      opening = this.openings.get(openingKey);
    // A later revision can invalidate the last span without changing earlier ones.
    let matched = 0;
    if (opening)
      for (const end of opening.ends) {
        const offset = spokenOffset(text, opening.head.slice(0, end));
        if (offset && (end === opening.head.length || text.slice(offset).trim())) matched = offset;
      }
    if (opening && j.audio && !l.quiet && !j.n && matched) {
      const early = j.to.filter(id => opening.listeners.has(id) && eligible(id));
      const whole = j.to.filter(id => !opening.listeners.has(id) && eligible(id));
      if (early.length && whole.length) {
        q.jobs.unshift({ ...j, to: whole, voiceOnly: true });
        j = { ...j, to: early };
        recipients();
      }
    }
    const aloud = j.audio && !l.quiet && (others.length > 0 || (me && loud));
    if (!aloud) return;
    const pendingVoice = q.jobs.filter(x => !x.voiceOnly);
    const waiting = this.io.backlog(s.id) + pendingVoice.reduce((n, x) => n + x.est, 0);
    if (me && waiting > DROP_BACKLOG_SEC && pendingVoice.length) {
      l.state = 'skipped';
      this.show(l);
      if (!others.length) return;
    } // far behind: captions carry it, voice rejoins the present
    const id = `${this.me.slice(0, 6)}-${++this.n}`,
      clip = `${s.id}:${p.uid}:${q2}`;
    q.current = id;
    let first = 0;
    const playMe = me && loud && l.state !== 'skipped';
    let { voice, spk } = this.steady(s, p);
    const kept = this.held(s, p, voice);
    if (kept !== voice) spk = undefined; // the live description belongs to the new voice, not to the one kept for now
    voice = kept;
    if (opening && j.to.some(id => opening.listeners.has(id) && eligible(id))) {
      const timeout = setTimeout(opening.cancel, 2500);
      const ok = await opening.task;
      clearTimeout(timeout);
      if (stale() || !recipients()) return;
      if (this.openings.get(openingKey) === opening) {
        this.openings.delete(openingKey);
        if (ok && j.to.every(id => !eligible(id) || opening.listeners.has(id)) && !j.n && matched) {
          text = text.slice(matched).trimStart();
          voice = opening.voice;
          spk = undefined;
          if (!text) {
            opening.close();
            q.current = undefined;
            if (me) {
              l.state = 'done';
              this.show(l);
            }
            return;
          }
        }
      }
    }
    let played = false;
    const sentTo = new Set<string>();
    try {
      const cloud = s.voiceShare === 'none' ? undefined : s.cloud,
        seed = parseInt(s.id.slice(0, 6), 16) || 0;
      const requested = performance.now();
      // Who hears this clip is decided once, when it starts (as in 0.6.31): a clip is never cut in the middle because someone's connection or
      // eligibility flickered. Only a correction, the speaker leaving, or the listener leaving or rejoining (a new session) stops it, and whoever
      // got part of it in the same session always gets its end.
      const said = await this.ai.speak(
        { id, text, lang: j.lang, voice, spk, spkSec: p.sec, mood: p.mood, cloud, seed },
        pcm => {
          if (!first) {
            first = performance.now() - j.at;
            this.io.metric?.({ who: s.id, firstAudioMs: first, translateMs: tMs });
            this.io.trace?.({
              ev: 'voice',
              ...key,
              to: [...others, ...(playMe ? [this.me] : [])],
              ms: Math.round(first),
              ttsFirstMs: Math.round(performance.now() - requested),
            });
          }
          this.io.trace?.({ ev: 'pcm', ...key }, pcm);
          if (stale()) return;
          if (playMe) {
            this.io.play(s.id, clip, pcm);
            played = true;
          }
          for (const o of others)
            if (j.current(o)) {
              this.io.sendAudio(o, { s: s.id, u: p.uid, q: q2 }, pcm);
              sentTo.add(o);
            }
        },
      );
      this.voiced.set(s.id, { voice, uid: p.uid, at: Date.now() + this.io.backlog(s.id) * 1000 });
      // a voice learned in the call that came out nothing voiced, or twice in a row an octave away from the person: a generic one from now on
      if (voice?.id === 'heard' && said.seconds > 1.5 && p.f0 !== undefined) {
        const far = said.f0 !== undefined && Math.abs(said.f0 - p.f0) > 7,
          n = far ? (this.offBy.get(s.id) ?? 0) + 1 : 0;
        this.offBy.set(s.id, n);
        if (said.mute || n >= 2) {
          this.offVoice.add(s.id);
          this.io.trace?.({ ev: 'voice-off', s: s.id, f0: p.f0, out: said.f0, mute: said.mute });
        }
      }
    } catch {
      // the caption is there; only its voice is missing
    }
    if (played) this.io.play(s.id, clip, null);
    // the end goes to everyone who got part of the clip and is still in the same session (a rejoin starts new clips)
    for (const o of sentTo) if (j.current(o)) this.io.sendAudio(o, { s: s.id, u: p.uid, q: q2 }, null);
    if (first) this.io.trace?.({ ev: 'voice-end', ...key, ms: Math.round(performance.now() - j.at) });
    if (me && l.state === 'speaking') {
      l.state = 'done';
      this.show(l);
    }
  }
  /** Result computed for us by the speaker or a helper. */
  remote(
    m: {
      s: string;
      u: number;
      q: number;
      lang: Lang;
      text?: string;
      fail?: number;
      src: string;
      sl: Lang;
      audio?: number;
    },
    by?: string,
  ) {
    if (!this.members.has(m.s) || !this.expects(m.s, m.sl) || m.lang !== this.self.hears[0]) return;
    if (by && !this.members.get(by)?.connected) return;
    if (!m.fail && !m.text) return;
    const key = `${m.s}:${m.u}:${m.q}`;
    const prior = this.lines.get(key);
    if (prior?.fixed && prior.text !== m.src && this.agains.get(key)?.text !== m.src) return;
    const l = this.line(m.s, m.u, m.q),
      a = this.agains.get(l.key);
    if (a?.void && a.text === m.src && m.src !== l.text) return; // overtaken by a correction
    clearTimeout(this.owed.get(l.key)?.timer);
    this.owed.delete(l.key);
    l.live = false;
    l.text ||= m.src;
    l.lang ??= m.sl;
    l.outLang = m.lang;
    if (m.fail) l.state = this.agains.has(l.key) && l.out ? 'done' : 'failed';
    else {
      if (by && m.text) this.io.delivered?.(by, 'in');
      l.out = m.text;
      l.state = 'done';
      this.joined(l, m.src);
    }
    this.show(l);
  }
  /** Somebody's computer translated a sentence of mine and tells me how (`mtr`). One from before a correction is dropped. */
  mirrored(m: { u: number; q: number; n: number; lang: Lang; text: string }) {
    const l = this.lines.get(`${this.me}:${m.u}:${m.q}`);
    if (l && m.text && this.mirrorLangs(l.lang).includes(m.lang) && (l.fixed ?? 0) === m.n)
      this.mirror(l, m.lang, m.text);
  }
  private mirror(l: Line, lang: Lang, text: string) {
    if (!this.mirrorLangs(l.lang).includes(lang) || !this.seeMine || l.who !== this.me || l.mirror?.[lang] === text)
      return;
    l.mirror = { ...l.mirror, [lang]: text };
    this.show(l);
  }
  /** I asked about this line of mine just now: what nobody sent is translated here at once, where this computer can. */
  mirrorNow(key: string) {
    const l = this.lines.get(key);
    if (l && l.who === this.me && !l.live) this.awaitMirror(l, 0);
  }
  /** The languages the others read my line in. */
  mirrorLangs(lang: Lang | undefined): Lang[] {
    if (!lang) return [];
    const l = this.all().flatMap(m =>
      m.connected && m.id !== this.me && m.hears[0] && needs(lang, m) ? [m.hears[0]] : [],
    );
    return [...new Set(l)];
  }
  /** A language nobody tells me about (an earlier version translated it, or nobody did) is translated here once, only to be shown to me. Not with
   *  a paid service, and not where nothing can translate. */
  private awaitMirror(l: Line, ms = MIRROR_MS) {
    clearTimeout(this.mirrorTimers.get(l.key));
    this.mirrorTimers.delete(l.key);
    if (!this.seeMine || l.nonverbal || !l.lang || !l.text) return;
    const languages = this.mirrorLangs(l.lang);
    const n = l.fixed ?? 0,
      t = setTimeout(() => {
        this.mirrorTimers.delete(l.key);
        const me = this.self,
          src = l.lang;
        if (!this.seeMine || !me?.caps.translate || me.caps.paid || !src || (l.fixed ?? 0) !== n || l.gone) return;
        for (const lang of this.mirrorLangs(src))
          if (languages.includes(lang) && !l.mirror?.[lang] && (!me.caps.writes || me.caps.writes.includes(lang)))
            void this.ai.translate(l.text, lang, this.opts(this.me, l.uid, l.text, src)).then(
              x => (l.fixed ?? 0) === n && !l.mirror?.[lang] && x && this.mirror(l, lang, x),
              () => {},
            );
      }, ms);
    (t as any).unref?.();
    this.mirrorTimers.set(l.key, t);
  }
  expects(who: string, lang: Lang | undefined) {
    // whoever only helps hears nothing and needs nothing
    return !!lang && !!this.self?.hears.length && who !== this.me && needs(lang, this.self);
  }
  leave(who: string) {
    this.bump(who);
    for (const [k, o] of this.owed)
      if (this.lines.get(k)?.who === who) {
        clearTimeout(o.timer);
        this.owed.delete(k);
      }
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
    this.echo.delete(who);
    this.streamPeers.delete(who);
    this.callVoices.delete(who);
    this.heardVoice.delete(who);
    this.done.delete(who);
  }
  /** A participant rejoined with a fresh session: their counters restart. */
  reset(who: string) {
    this.streamPeers.delete(who);
    this.bump(who);
    this.dropLive(who);
    this.done.delete(who);
  }
  stop() {
    this.simul?.cancel(() => true);
    for (const t of this.mirrorTimers.values()) clearTimeout(t);
    this.mirrorTimers.clear();
    for (const o of this.owed.values()) clearTimeout(o.timer);
    for (const a of this.agains.values()) clearTimeout(a.timer);
    this.agains.clear();
    this.owed.clear();
    for (const id of [...this.members.keys()]) this.leave(id);
  }
}
const needsAny = (lang: Lang, ids: string[], m: Map<string, Member>) => ids.some(i => needs(lang, m.get(i)!));
/** below this a sentence's voice is taken for somebody else's (docs/research/5-voice.md: 0.75 separates people for sentences of 2 s and more; shorter ones scatter more) */
const OWN_VOICE = 0.6;
const usable = (x: string | undefined): x is string => {
  try {
    const v = x ? unpack(x) : undefined;
    return !!v && v.length === 1024 && v.every(Number.isFinite) && v.some(Boolean);
  } catch {
    return false;
  }
};
export { LANG };
