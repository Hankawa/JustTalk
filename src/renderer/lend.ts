// Lending this computer to a call its owner is not part of: friends on a phone or in a browser talk, and this computer listens along and translates.
// It takes part like everybody else, silently and visibly, so nobody is listened to without seeing it, and older versions need not know about it.
import type { EngineClient } from './engine-client.ts';
import { ClipSenders, type Mixer } from './audio.ts';
import { Interpreter } from '../net/interpreter.ts';
import { Mesh } from '../net/mesh.ts';
import { duties } from '../net/plan.ts';
import type { Signal } from '../net/signal.ts';
import { akas, background, caps, langs, num, ownWords, readPiece, region, str, writePiece } from '../net/wire.ts';
import { isLang, type Lang } from '../shared/langs.ts';
import type { Caps, LoreInput, Piece } from '../shared/types.ts';

/** streams of the engine that belong to a call I am only helping with */
export const LENT = 'h:';
const EMPTY_MS = 25e3;

/** What the engine heard, in the form that travels. */
export const fromEngine = (p: Piece) => ({
  uid: p.uid,
  seq: p.seq,
  text: p.text,
  lang: p.lang,
  sec: +((p.endMs - p.startMs) / 1000).toFixed(2),
  mood: p.mood,
  nonverbal: p.nonverbal,
  unsure: (p.conf ?? 1) < 0.85,
  spk: p.spk,
  f0: p.f0,
});

export interface LendIo {
  me: string;
  card(): Record<string, unknown>;
  caps(): Caps;
  changed(): void;
  done(): void;
  /** public language knowledge for what I translate here (app.ts `provideKnown`) */
  known?(o: { texts: string[]; speakers: { lang: Lang; from?: string }[]; langs: Lang[]; focus: string[] }): void;
}
export class Lend {
  readonly secret: string;
  readonly for: string;
  readonly since = Date.now();
  readonly people = new Map<string, string>();
  private ai: EngineClient;
  private mixer: Mixer;
  private io: LendIo;
  private mesh: Mesh;
  private talk: Interpreter;
  private senders = new ClipSenders();
  private listening = new Map<string, object>();
  private own = new Set<string>();
  private names = new Map<string, LoreInput['people'][number]>();
  private notes: LoreInput['words'] = [];
  /** what each of them often says */ private said = new Map<string, string[]>();
  private about = '';
  private empty = Date.now();
  private timer: any;
  private closed = false;
  constructor(
    secret: string,
    from: string,
    ai: EngineClient,
    mixer: Mixer,
    signal: Signal,
    ice: RTCIceServer[],
    io: LendIo,
  ) {
    this.secret = secret;
    this.for = from;
    this.ai = ai;
    this.mixer = mixer;
    this.io = io;
    this.talk = new Interpreter(io.me, ai, {
      lines: () => {},
      play: () => {},
      backlog: () => 0,
      original: () => {},
      send: (to, m) => void this.mesh.send(to, m),
      sendAudio: (to, h, p) => this.clip(to, h, p),
    });
    this.talk.speakAloud = false;
    this.mesh = new Mesh(signal, secret, null, ice, {
      join: () => {},
      leave: id => this.out(id),
      track: (id, s) =>
        void mixer.tap(LENT + id, s, x => {
          if (this.listening.has(id)) ai.push(LENT + id, x);
        }),
      open: id => {
        this.mesh.send(id, this.info());
        this.mesh.send(id, { t: 'mute', on: true });
      },
      message: (id, m) => this.message(id, m),
      bulk: () => {},
      stats: () => {},
    });
    this.refresh();
    this.mesh.start();
    this.timer = setInterval(() => {
      // other helpers do not count: two of them must not keep each other company
      if (this.people.size) this.empty = Date.now();
      else if (Date.now() - this.empty > EMPTY_MS) this.close();
    }, 3000);
  }
  handle(from: string, d: any, room?: string) {
    return this.mesh.handle(from, d, room);
  }
  private info() {
    const c = this.io.card();
    return {
      t: 'info',
      ...c,
      name: `${str(c.name, 27)} (PC)`, // versions up to 0.2.2 show this like any other name, so it says what it is
      bio: '',
      hears: [],
      aka: [],
      caps: this.io.caps(),
      share: 'none',
      helper: 1,
    };
  }
  /** My abilities changed, or I have just begun. */
  refresh() {
    const me = this.io.me;
    this.talk.members.set(me, {
      id: me,
      name: '',
      hears: [],
      caps: this.io.caps(),
      voiceShare: 'none',
      connected: true,
    });
    this.mesh.sendAll(this.info());
    void this.sync();
  }
  private out(id: string) {
    this.talk.leave(id);
    this.mixer.untap(LENT + id);
    if (this.listening.delete(id)) this.ai.closeStream(LENT + id);
    this.people.delete(id);
    this.names.delete(id);
    this.own.delete(id);
    this.io.changed();
    void this.sync();
  }
  private message(id: string, m: any) {
    const t = this.talk;
    if (!m || typeof m !== 'object') return;
    const uid = num(m.u, 0, 1e9, 0),
      seq = num(m.q, 0, 999, 0),
      text = str(m.text, 1200);
    switch (m.t) {
      case 'info': {
        const hears = langs(m.hears),
          name = str(m.name, 32) || '…';
        const old = t.members.get(id);
        if (old && old.hears.join() !== hears.join() && this.listening.delete(id)) this.ai.closeStream(LENT + id);
        t.update({
          id,
          name,
          hears,
          caps: caps(m.caps),
          voiceShare: m.share === 'self' || m.share === 'none' ? m.share : 'all',
          voice: t.members.get(id)?.voice,
          connected: true,
          from: region(m.from),
        });
        if (m.streamVoice === 1) t.streamPeers.add(id);
        else t.streamPeers.delete(id);
        if (m.mt) t.echo.add(id);
        else t.echo.delete(id);
        if (m.own) this.own.add(id);
        else this.own.delete(id);
        if (!m.helper) this.people.set(id, name);
        if (hears[0]) this.names.set(id, { name, lang: hears[0], aka: akas(m.aka) });
        this.said.set(id, ownWords(m.words));
        this.lore();
        this.io.changed();
        void this.sync();
        break;
      }
      case 'voice': {
        const x = t.members.get(id);
        if (x) x.voice = m.p && typeof m.p === 'object' && x.voiceShare === 'all' ? m.p : null;
        break;
      }
      case 'lore': {
        const b = background(m);
        if (!b) break;
        this.notes = b.words;
        this.about = str(m.place, 500) || b.about;
        this.lore();
        break;
      }
      case 'part':
        t.partial(id, { uid, seq, text: text.slice(0, 600), lang: isLang(m.lang) ? m.lang : undefined });
        break;
      case 'void':
        t.drop(id, uid, seq);
        break;
      case 'tent':
        if (isLang(m.lang)) t.tentative(id, { uid, text: text.slice(0, 600), lang: m.lang });
        break;
      case 'fix':
        if (isLang(m.lang)) t.amend(id, { uid, seq, text, lang: m.lang });
        break;
      case 'piece': {
        const p = readPiece(m);
        if (p) t.piece(id, p);
        break;
      }
      case 'redo': {
        const p = readPiece(m);
        if (p && p.text && typeof m.s === 'string') t.redo(id, { ...p, who: m.s });
        break;
      }
    }
  }
  /** Listens to those who cannot recognise their own speech, as far as somebody depends on me for it. */
  private async sync() {
    for (const id of [...this.talk.members.keys()]) {
      // looked up anew each time, see syncListening in app.ts
      const s = this.talk.members.get(id),
        all = [...this.talk.members.values()],
        c = this.io.caps();
      if (!s || id === this.io.me) continue;
      const mine = !s.caps.hear && c.hear && duties(this.io.me, s, all).length > 0,
        on = this.listening.has(s.id);
      if (mine && !on) {
        const request = {};
        this.listening.set(s.id, request);
        const ok = await this.ai.openStream(LENT + s.id, s.voiceShare !== 'none', s.hears).catch(() => false);
        if (this.closed) return;
        if (!ok && this.listening.get(s.id) === request) this.listening.delete(s.id);
      } else if (!mine && on) {
        this.listening.delete(s.id);
        this.ai.closeStream(LENT + s.id);
      }
    }
  }
  private lore() {
    const people = [...this.names.values()],
      words = [...[...this.said.values()].flat().map(w => ({ w, aka: [] })), ...this.notes];
    void this.ai
      .call('lore', { people, words, about: this.about, langs: [...new Set(people.map(p => p.lang))] })
      .catch(() => {});
    // the same public knowledge the people in the call get on their own computers
    const ms = [...this.talk.members.values()].filter(m => m.id !== this.io.me);
    this.io.known?.({
      texts: [this.about],
      speakers: ms.flatMap(m => (m.hears[0] ? [{ lang: m.hears[0], from: m.from }] : [])),
      langs: [...new Set(ms.flatMap(m => m.hears))],
      focus: this.about ? [this.about] : [],
    });
  }

  // ---- what the engine found in the streams above ------------------------------------------------------------------------------
  partial(d: { stream: string; uid: number; seq: number; text: string; lang?: any }) {
    this.talk.partial(d.stream.slice(LENT.length), d);
  }
  tentative(d: { stream: string; uid: number; text: string; lang: any }) {
    this.talk.tentative(d.stream.slice(LENT.length), d);
  }
  dropped(d: { stream: string; uid: number; seq: number }) {
    this.talk.drop(d.stream.slice(LENT.length), d.uid, d.seq);
  }
  piece(p: Piece) {
    const id = p.stream.slice(LENT.length),
      w = fromEngine(p);
    if (this.own.has(id)) this.mesh.send(id, { t: 'heard', ...writePiece(w), conf: p.conf, spk: w.spk });
    this.talk.piece(id, w);
  }
  private clip(to: string, h: { s: string; u: number; q: number }, pcm: Int16Array | null) {
    this.senders.push(
      to,
      h,
      pcm,
      () => this.talk.audioSession(h.s, to),
      b => this.mesh.sendBulk(to, b),
    );
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.timer);
    this.mesh.close();
    this.talk.stop();
    this.senders.clear();
    for (const id of this.listening.keys()) this.ai.closeStream(LENT + id);
    this.listening.clear();
    this.mixer.untap();
    this.io.done();
  }
}
