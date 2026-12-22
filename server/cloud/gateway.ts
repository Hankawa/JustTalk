// The paid service as the browser sees it: one WebSocket per person. It proves who they are with the key they already have, checks the purse before
// every call, and passes sound and text on to whichever provider is set up. Nothing that is said is stored or logged.
//
//   browser -> {t:'hi', event}            signed answer to the first message {t:'nonce'}
//              {t:'ear', u, langs, words, before}, then sound as binary frames (16 kHz PCM), then {t:'end', u} or {t:'drop', u}
//              {i, m, a}                  translate, speak, redeem, voice.make, voice.drop
//              {t:'stop', i}              no longer needed
//   server  -> {t:'state', ...}           what is possible right now; sent again whenever that changes
//              {t:'text', u, text, final, lang}
//              {i, r} or {i, e}, and for speech binary frames: the number i (4 bytes), then 24 kHz PCM
import { randomBytes } from 'node:crypto';
import type http from 'node:http';
import { verifyEvent } from 'nostr-tools/pure';
import { WebSocketServer, type WebSocket } from 'ws';
import { limiter, log } from '../util.ts';
import { LANGS, prompt, type Ask } from './chat.ts';
import { PRICES } from './prices.ts';
import type { Purse, Stage } from './purse.ts';
import { Shared } from './shared.ts';
import type { Ear, EarTask, Mind, Mouth } from './types.ts';

export interface Providers {
  /** every person gets an ear of their own */ ear?: () => Ear;
  /** tried in this order */ minds: Mind[];
  mouth?: Mouth;
  ownOnly?: boolean;
  /** named to people before they agree: who receives their voice and words, and where */ names: string;
}
const HI = 22242; // the kind Nostr uses for "this is really me"
const MAX_TEXT = 1200,
  MAX_UTTERANCE_SEC = 60,
  MAX_SPEAK = 4,
  FAILS = 3,
  DOWN_MS = 30e3;

/** A provider that keeps failing is left alone for a while, so that people get captions or a friend's help instead of waiting. */
class Health {
  private bad = new Map<string, { n: number; until: number }>();
  onChange: () => void = () => {};
  up(k: string) {
    return (this.bad.get(k)?.until ?? 0) < Date.now();
  }
  ok(k: string) {
    this.bad.delete(k);
  }
  fail(k: string) {
    const b = this.bad.get(k) ?? { n: 0, until: 0 };
    if (++b.n >= FAILS) {
      b.until = Date.now() + DOWN_MS;
      b.n = FAILS - 1; // one more failure is enough next time
      this.onChange();
      setTimeout(() => this.onChange(), DOWN_MS + 50).unref();
    }
    this.bad.set(k, b);
  }
}
const str = (x: unknown, n: number) => (typeof x === 'string' ? x.slice(0, n) : '');
const list = (x: unknown, n: number, len: number) =>
  Array.isArray(x)
    ? x
        .map(v => str(v, len))
        .filter(Boolean)
        .slice(0, n)
    : [];

export class Gateway {
  readonly wss = new WebSocketServer({ noServer: true, maxPayload: 3 * 1024 * 1024 });
  readonly purse: Purse;
  private p: Providers;
  private health = new Health();
  private people = new Map<string, Set<Session>>();
  private guess = limiter(8, 600e3);
  private timer: NodeJS.Timeout;
  readonly stats = { errors: 0 };
  constructor(purse: Purse, p: Providers) {
    this.purse = purse;
    this.p = p;
    const all = () => this.each(s => s.state());
    this.health.onChange = all;
    purse.onChange = all;
    this.timer = setInterval(() => void this.tidy(), 6 * 3600e3);
    this.timer.unref();
    void this.tidy();
  }
  /** What the page may know before anybody signs in. */
  get public() {
    // `ours`: the voice is our own engine's, which keeps a description of the voice and never the recording
    return {
      by: this.p.names,
      voices: !!this.p.mouth,
      ...(this.p.ownOnly && this.purse.open ? { auto: true } : {}),
      ...(this.p.mouth?.provider === 'justchat' ? { ours: true } : {}),
    };
  }
  /** For everybody, signed in or not: how much of the community's month is left. Nothing about anybody. */
  pool() {
    const p = this.purse.pool,
      c = this.can();
    return {
      on: this.purse.on && (c.hear || c.translate || c.speak),
      ...(p ? { left: Math.round(this.purse.poolLeft() * 1000) / 1000 } : {}),
    };
  }
  get open() {
    let n = 0;
    this.each(() => n++);
    return n;
  }
  private each(f: (s: Session) => void) {
    for (const l of this.people.values()) for (const s of l) f(s);
  }
  accept(q: http.IncomingMessage, socket: any, head: Buffer, address: string) {
    this.wss.handleUpgrade(q, socket, head, ws => new Session(this, ws, String(q.headers.host ?? ''), address));
  }
  // ---- used by the sessions ------------------------------------------------------------------------------------------------------
  enter(pk: string, s: Session) {
    let l = this.people.get(pk);
    if (!l) this.people.set(pk, (l = new Set()));
    for (const o of l) o.close('elsewhere'); // an identity is in use in one place
    l.add(s);
  }
  exit(pk: string, s: Session) {
    const l = this.people.get(pk);
    l?.delete(s);
    if (!l?.size) this.people.delete(pk);
  }
  can() {
    const h = this.health;
    return {
      hear: !!this.p.ear && h.up('ear'),
      translate: this.p.minds.some(m => h.up(m.model)),
      speak: !!this.p.mouth && h.up('mouth'),
    };
  }
  ear() {
    return this.p.ear?.();
  }
  heard(ok: boolean) {
    if (ok) this.health.ok('ear');
    else {
      this.stats.errors++;
      this.health.fail('ear');
    }
  }
  private texts = new Shared<string>();
  private voices = new Shared<{ seconds: number }>();
  /** Whoever is first pays; a copy costs nothing, but is for people with access only. */
  private allowed(pk: string) {
    const no = this.purse.refuse(pk);
    if (no) throw new Error(no);
  }
  async translate(pk: string, a: Ask, signal: AbortSignal): Promise<string> {
    this.allowed(pk);
    return this.texts.get(
      prompt(a),
      signal,
      () => {},
      s => this.write(pk, a, s),
    );
  }
  private async write(pk: string, a: Ask, signal: AbortSignal): Promise<string> {
    const { system, user } = prompt(a);
    let last: unknown = new Error('unavailable');
    for (const m of this.p.minds) {
      if (!this.health.up(m.model)) continue;
      const h = this.purse.hold(pk, m.estimate(system, user));
      try {
        const r = m.ask ? await m.ask(a, signal) : await m.write(system, user, signal);
        h.settle('translate', m.model, r.usd, r.tokens);
        this.health.ok(m.model);
        const out = r.text.trim().replace(/^["“「『](.*)["”」』]$/s, '$1');
        if (out && out.length < 200 + user.length * 8) return out;
        last = new Error('implausible');
      } catch (e) {
        h.settle('translate', m.model, 0, 0);
        if (signal.aborted) throw e;
        this.health.fail(m.model);
        this.stats.errors++;
        log('provider', { stage: 'translate', model: m.model, error: String((e as Error).message).slice(0, 80) });
        last = e;
      }
    }
    throw last;
  }
  async speak(
    pk: string,
    a: { text: string; lang: string; grant: string; seed: number },
    signal: AbortSignal,
    pcm: (b: Buffer) => void,
  ) {
    this.allowed(pk);
    return this.voices.get(a, signal, pcm, (s, out) => this.voice(pk, a, s, out));
  }
  private async voice(
    pk: string,
    a: { text: string; lang: string; grant: string; seed: number },
    signal: AbortSignal,
    pcm: (b: Buffer) => void,
  ) {
    const m = this.p.mouth;
    if (!m || !this.health.up('mouth')) throw new Error('unavailable');
    const v = a.grant ? this.purse.granted(a.grant) : undefined,
      h = this.purse.hold(pk, m.estimate(a.text));
    try {
      const r = await m.speak(
        { text: a.text, lang: a.lang, voice: v?.provider === m.provider ? v.id : undefined, seed: a.seed, signal },
        pcm,
      );
      h.settle('speak', m.model, r.usd, r.sec);
      this.health.ok('mouth');
      return { seconds: r.sec };
    } catch (e) {
      const u = (e as any).usage; // half a sentence costs money too
      h.settle('speak', m.model, u?.usd ?? 0, u?.sec ?? 0);
      if (!signal.aborted) {
        this.health.fail('mouth');
        this.stats.errors++;
        log('provider', { stage: 'speak', model: m.model, error: String((e as Error).message).slice(0, 80) });
      }
      throw e;
    }
  }
  async makeVoice(pk: string, wav: Buffer, lang: string): Promise<string> {
    const m = this.p.mouth;
    if (!m) throw new Error('unavailable');
    const no = this.purse.refuse(pk);
    if (no) throw new Error(no);
    const { id, usd } = await m.createVoice(wav, lang),
      old = this.purse.voice(pk);
    this.purse.spend(pk, 'voice', m.model, usd, 1);
    const g = this.purse.keepVoice(pk, m.provider, id);
    if (old?.provider === m.provider)
      await m.deleteVoice(old.id).catch(() => log('voice-left', { provider: m.provider }));
    return g;
  }
  async dropVoice(pk: string) {
    const v = this.purse.voice(pk);
    if (!v) return;
    if (v.provider === this.p.mouth?.provider) await this.p.mouth.deleteVoice(v.id); // if this fails, the person hears about it
    this.purse.forgetVoice(pk);
  }
  /** Guessing invitation codes must not pay off. */
  redeem(pk: string, code: string, address: string) {
    if (!this.guess(address) || !this.guess(pk)) throw new Error('slow-down');
    if (!this.purse.redeem(pk, code)) throw new Error('bad-code');
  }
  private async tidy() {
    this.purse.tidy();
    for (const v of this.purse.staleVoices())
      if (v.provider === this.p.mouth?.provider)
        await this.p.mouth.deleteVoice(v.id).then(
          () => this.purse.forgetVoice(v.pk),
          () => {},
        );
  }
  close() {
    clearInterval(this.timer);
    // what is still running is stopped first, so that it is paid for before the books are closed
    this.each(s => s.finish('restart'));
    this.p.mouth?.close();
    this.wss.close();
    this.purse.close();
  }
}

class Session {
  private g: Gateway;
  private ws: WebSocket;
  private host: string;
  private address: string;
  private nonce = randomBytes(16).toString('hex');
  private pk = '';
  private ear?: Ear;
  private task?: { u: number; t: EarTask; sec: number; over?: boolean };
  private calls = new Map<number, { ac: AbortController; m: string }>();
  private pace = limiter(240, 60e3);
  private alive = true;
  private beat: NodeJS.Timeout;
  constructor(g: Gateway, ws: WebSocket, host: string, address: string) {
    this.g = g;
    this.ws = ws;
    this.host = host;
    this.address = address;
    const late = setTimeout(() => !this.pk && this.close('late'), 10e3);
    this.beat = setInterval(() => {
      if (!this.alive) return ws.terminate();
      this.alive = false;
      ws.ping();
    }, 25e3);
    ws.on('pong', () => (this.alive = true));
    ws.on('error', () => {});
    ws.on('close', () => {
      clearTimeout(late);
      clearInterval(this.beat);
      this.end();
      if (this.pk) g.exit(this.pk, this);
    });
    ws.on('message', (d, binary) => {
      if (binary) return this.sound(d as Buffer);
      let m: any;
      try {
        m = JSON.parse(String(d));
      } catch {
        return;
      }
      if (!this.pk) return m?.t === 'hi' ? this.hi(m.event) : undefined;
      if (!this.pace('')) return m.i !== undefined ? this.send({ i: m.i, e: 'slow-down' }) : undefined;
      if (m.t) this.told(m);
      else if (Number.isInteger(m.i) && m.i >= 0 && m.i < 2 ** 32) void this.asked(m.i, String(m.m), m.a ?? {});
    });
    this.send({ t: 'nonce', n: this.nonce });
  }
  private send(m: unknown) {
    if (this.ws.readyState === 1) this.ws.send(JSON.stringify(m));
  }
  close(why: string) {
    this.send({ t: 'bye', why });
    this.ws.close();
  }
  finish(why: string) {
    for (const c of this.calls.values()) c.ac.abort();
    this.task?.t.abort();
    this.task = undefined;
    this.ear?.close();
    this.close(why);
  }
  private hi(e: any) {
    const tag = (k: string) => e?.tags?.find?.((t: unknown[]) => t?.[0] === k)?.[1];
    if (
      e?.kind !== HI ||
      tag('challenge') !== this.nonce ||
      tag('relay') !== this.host ||
      Math.abs(Date.now() / 1000 - e.created_at) > 600 ||
      !verifyEvent(e)
    )
      return this.close('who');
    this.pk = e.pubkey;
    this.g.enter(this.pk, this);
    this.state();
  }
  state() {
    if (!this.pk) return;
    const no = this.g.purse.refuse(this.pk),
      c = this.g.can(),
      v = this.g.purse.voice(this.pk);
    this.send({
      t: 'state',
      ...(no ? { hear: false, translate: false, speak: false, no } : c),
      left: this.g.purse.left(this.pk).share,
      ...(this.g.purse.pool ? { pool: this.g.purse.poolLeft() } : {}),
      ...(v ? { voice: v.grant_ } : {}),
    });
  }

  // ---- hearing -------------------------------------------------------------------------------------------------------------------
  private told(m: any) {
    const u = Number(m.u);
    if (m.t === 'ear') this.begin(u, m);
    // a call that needs the service has begun: a card that sleeps needs a while to wake, so it starts now rather than at the first sentence
    else if (m.t === 'warm') {
      if (!this.g.purse.refuse(this.pk)) (this.ear ??= this.g.ear())?.warm();
    } else if (m.t === 'end' && this.task?.u === u) {
      this.task.over = true;
      this.task.t.commit();
    } else if (m.t === 'drop' && this.task?.u === u) this.end();
    else if (m.t === 'stop') this.calls.get(Number(m.i))?.ac.abort();
  }
  private end() {
    const t = this.task;
    this.task = undefined;
    t?.t.abort();
    for (const c of this.calls.values()) if (this.ws.readyState !== 1) c.ac.abort();
    if (this.ws.readyState !== 1) this.ear?.close();
  }
  private begin(u: number, m: any) {
    if (!Number.isFinite(u)) return;
    if (this.task && !this.task.over) this.task.t.abort(); // a sentence that is over may still be on its way to becoming text
    this.task = undefined;
    if (!this.g.can().hear) return this.send({ t: 'deaf', u });
    const ear = (this.ear ??= this.g.ear()),
      pk = this.pk;
    if (!ear) return;
    const rate = PRICES[ear.model];
    let paid: ReturnType<Purse['hold']>;
    try {
      // the longest utterance there can be, with twice as many words as anybody can say
      paid = this.g.purse.hold(
        pk,
        ear.estimate
          ? ear.estimate(MAX_UTTERANCE_SEC)
          : (MAX_UTTERANCE_SEC * ((rate.perSec ?? 25) * (rate.in ?? 0) + 8 * (rate.out ?? 0))) / 1e6,
      );
    } catch {
      this.send({ t: 'deaf', u });
      return this.state();
    }
    const task = ear.begin(
      {
        langs: list(m.langs, 4, 3).filter(l => LANGS.includes(l)), // three letters: yue
        words: list(m.words, 80, 40),
        before: str(m.before, 300),
      },
      {
        text: (text, final, lang) => {
          this.send({ t: 'text', u, text: text.slice(0, 4000), final, ...(lang ? { lang } : {}) });
          if (final) this.g.heard(true);
        },
        error: e => {
          this.g.heard(false);
          log('provider', { stage: 'hear', model: ear.model, error: e.message.slice(0, 80) });
          this.send({ t: 'deaf', u });
        },
        usage: (usd, sec) => {
          paid.settle('hear', ear.model, usd, sec);
          if (this.g.purse.refuse(pk)) this.state();
        },
      },
    );
    this.task = { u, t: task, sec: 0 };
  }
  private sound(b: Buffer) {
    const t = this.task;
    if (!t || b.length > 64000) return;
    t.sec += b.length / 32000;
    if (t.sec > MAX_UTTERANCE_SEC) return t.t.commit();
    t.t.push(b);
  }

  // ---- everything that has an answer ---------------------------------------------------------------------------------------------
  private async asked(i: number, m: string, a: any) {
    if (this.calls.has(i)) return;
    const running = [...this.calls.values()].filter(c => c.m === m).length;
    if (running >= MAX_SPEAK) return this.send({ i, e: 'busy' });
    const ac = new AbortController();
    this.calls.set(i, { ac, m });
    try {
      this.send({ i, r: (await this.run(i, m, a, ac.signal)) ?? null });
    } catch (e) {
      const why = String((e as Error).message);
      this.send({ i, e: /^[a-z-]{2,20}$/.test(why) ? why : 'failed' }); // what a provider says is not for everybody
      if (this.g.purse.refuse(this.pk)) this.state();
    } finally {
      this.calls.delete(i);
    }
  }
  private async run(i: number, m: string, a: any, signal: AbortSignal): Promise<unknown> {
    const text = str(a.text, MAX_TEXT).trim(),
      to = str(a.to, 3);
    switch (m) {
      case 'translate':
        if (!text || !LANGS.includes(to)) throw new Error('bad-request');
        return this.g.translate(
          this.pk,
          {
            text,
            to,
            tone: str(a.tone, 8),
            context: (Array.isArray(a.context) ? a.context : [])
              .slice(-4)
              .map((c: any) => ({ who: str(c?.who, 24), text: str(c?.text, 300) })),
            terms: (Array.isArray(a.terms) ? a.terms : [])
              .slice(0, 30)
              .map((t: any) => [str(t?.[0], 40), str(t?.[1], 60)] as [string, string]),
            notes: list(a.notes, 12, 300),
          },
          signal,
        );
      case 'speak':
        if (!text || !LANGS.includes(to)) throw new Error('bad-request');
        return this.g.speak(
          this.pk,
          { text, lang: to, grant: str(a.voice, 40), seed: Math.abs(Number(a.seed) | 0) },
          signal,
          b => {
            if (this.ws.readyState !== 1) return;
            const f = Buffer.alloc(4 + b.length);
            f.writeUInt32BE(i);
            b.copy(f, 4);
            this.ws.send(f);
          },
        );
      case 'redeem':
        this.g.redeem(this.pk, str(a.code, 40), this.address);
        this.state();
        return true;
      case 'voice.make': {
        const wav = Buffer.from(str(a.wav, 2_800_000), 'base64');
        if (a.agreed !== true || wav.length < 100_000 || wav.toString('latin1', 0, 4) !== 'RIFF')
          throw new Error('bad-request');
        const g = await this.g.makeVoice(this.pk, wav, LANGS.includes(to) ? to : 'en');
        this.state();
        return g;
      }
      case 'voice.drop':
        await this.g.dropVoice(this.pk);
        this.state();
        return true;
    }
    throw new Error('unknown');
  }
}
export type { Stage };
