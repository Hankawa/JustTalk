// The engine of the browser version. It answers the same calls as the desktop engine, so the app above it stays the same, but it owns no models: it
// notices when somebody speaks, and the rest is done by friends' computers or, if the person has agreed and nobody else can, by the paid service.
import { hexToBytes } from '../net/crypto.ts';
import { Lore } from '../engine/lore.ts';
import { CATALOG } from '../shared/catalog.ts';
import { LANGS, type Lang } from '../shared/langs.ts';
import { phrase } from '../shared/phrases.ts';
import { detector, SileroNet } from '../shared/vad.ts';
import type { Caps, EngineStatus, SpeakRequest } from '../shared/types.ts';
import { Cloud, LiveEar, type CloudState } from './cloud.ts';
import { data } from './db.ts';

const ALL = LANGS.map(l => l.code),
  // our own engine in the community cloud has only the first voice model: the second one has no Linux build yet
  FIRST_VOICE = LANGS.filter(l => !l.world).map(l => l.code);

/** 24 kHz sound as a 16-bit WAV file, base64. */
function wav(x: Float32Array): string {
  const b = new Uint8Array(44 + x.length * 2),
    v = new DataView(b.buffer),
    s = (o: number, t: string) => [...t].forEach((c, i) => (b[o + i] = c.charCodeAt(0)));
  s(0, 'RIFF');
  v.setUint32(4, 36 + x.length * 2, true);
  s(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 24000, true);
  v.setUint32(28, 48000, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  s(36, 'data');
  v.setUint32(40, x.length * 2, true);
  for (let i = 0; i < x.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x[i])) * 32767, true);
  let o = '';
  for (let i = 0; i < b.length; i += 0x8000) o += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(o);
}

export class WebEngine {
  private port?: MessagePort;
  private net?: Promise<Uint8Array>;
  private streams = new Map<string, LiveEar>();
  private base: string;
  private cloud?: Cloud;
  /** the service does my part of the call; otherwise it only translates messages */
  private full = false;
  private mic = false;
  private enabled = false;
  private lore = new Lore(() => Promise.resolve(undefined));
  private memo = new Map<string, Promise<string>>();
  private speaking = new Map<string, number>();
  private key?: () => Uint8Array | undefined;
  /** `key`: the identity, when it is not the browser's own storage (the desktop program using the community cloud) */
  /** the service's voice is our own engine's (config.json `cloud.ours`) */
  private ours = false;
  constructor(base: string, key?: () => Uint8Array | undefined) {
    this.base = base;
    this.key = key;
    void fetch(base + 'config.json', { cache: 'no-store' })
      .then(r => r.json())
      .then(c => void (this.ours = !!c?.cloud?.ours))
      .catch(() => {});
  }
  serve(port: MessagePort) {
    this.port?.close();
    this.port = port;
    port.onmessage = ({ data: m }) => {
      if (m.push) return this.streams.get(m.push)?.push(m.pcm);
      const f = this.api[m.m];
      Promise.resolve()
        .then(() => {
          if (!f) throw new Error('not-available');
          return f(m.a, pcm => port.postMessage({ i: m.i, pcm }));
        })
        .then(
          r => port.postMessage({ i: m.i, r }),
          e => port.postMessage({ i: m.i, e: String(e?.message ?? e) }),
        );
    };
  }
  private fire(ev: string, d: unknown) {
    this.port?.postMessage({ ev, d });
  }
  get canText() {
    return !!this.cloud?.state.translate;
  }
  private status(): EngineStatus {
    const c = this.caps(),
      st = (b: boolean) => (b ? 'ready' : 'stopped');
    return {
      hear: st(c.hear),
      translate: st(c.translate),
      speak: st(c.speak),
      world: st(c.speak),
      device: '',
      onGpu: false,
      gpus: [],
      errors: [],
      pids: [],
      probe: { asrMs: 0, mtMs: 0, voiceFirstMs: 0, voiceRtf: 0, verdict: 'ok', at: 0 },
    };
  }
  private caps(): Caps {
    const s = this.cloud?.state;
    if (!this.full || !s?.up) return { hear: false, translate: false, speak: false, power: 0 };
    // power 1: never chosen to work for strangers in the call
    return {
      hear: this.mic && s.hear,
      translate: s.translate,
      speak: s.speak,
      writes: ALL,
      // a language it cannot speak is left to somebody in the call who can, or to captions
      says: this.ours ? FIRST_VOICE : ALL,
      power: 1,
      paid: true,
    };
  }
  private api: Record<string, (a: any, pcm: (p: Int16Array) => void) => unknown> = {
    status: () => this.status(),
    start: () => this.status(),
    stop: () => {},
    caps: () => this.caps(),
    models: () => ({
      list: CATALOG.map(m => ({ id: m.id, have: 0, bytes: m.bytes, status: 'missing' })),
      free: 0,
      dir: '',
    }),
    shareable: () => [],
    setProbe: () => {},
    probe: () => this.status().probe,
    lore: a => this.lore.set(a),
    lexicon: a => this.lore.setKnown(a.shards ?? [], a.focus ?? []),
    world: () => {},
    friendHas: () => {},
    friendGone: () => {},
    openStream: a => this.openStream(a.id, a.langs ?? []),
    closeStream: a => {
      this.streams.get(a.id)?.close();
      this.streams.delete(a.id);
    },
    flushStream: a => this.streams.get(a.id)?.flush(),
    translate: a => this.translate(a.text, a.to, a.o ?? {}),
    // a voice message's words: written by the computer of whoever recorded it, when it can (renderer/app.ts)
    transcribe: () => ({ text: '' }),
    speak: (a, pcm) => this.speak(a, pcm),
    cancelSpeak: a => {
      const i = this.speaking.get(a.id);
      if (i !== undefined) this.cloud?.stop(i);
    },
    cloud: a => this.use(a.on, a.full, a.mic),
    redeem: a => this.need().ask('redeem', { code: a.code }),
    voiceMake: a => this.need().ask('voice.make', { wav: wav(a.pcm), to: a.lang, agreed: true }),
    voiceDrop: () => this.need().ask('voice.drop', {}),
  };
  private need() {
    if (!this.cloud?.state.up) throw new Error('cloud-lost');
    return this.cloud;
  }
  private async use(on: boolean, full: boolean, mic = true) {
    const was = JSON.stringify(this.caps());
    this.enabled = on;
    this.full = on && full;
    const next = this.full && mic;
    if (this.mic && !next) for (const ear of this.streams.values()) ear.pause();
    this.mic = next;
    if (on && !this.cloud) {
      const sk = this.key
        ? this.key()
        : await data.all().then(d => (typeof d.sk === 'string' ? hexToBytes(d.sk) : undefined));
      if (!sk || !this.enabled || this.cloud) return;
      this.cloud = new Cloud(this.base.replace(/^http/, 'ws') + 'cloud', sk);
      this.cloud.onState = (s: CloudState) => {
        this.fire('cloud', s);
        this.fire('status', this.status());
      };
    } else if (!on && this.cloud) {
      this.cloud.onState = () => {};
      this.cloud.close();
      this.fire('cloud', { up: false, hear: false, translate: false, speak: false, left: 0 });
      this.cloud = undefined;
    }
    this.cloud?.warm(this.full);
    if (JSON.stringify(this.caps()) !== was) this.fire('status', this.status());
  }
  private translate(
    text: string,
    to: Lang,
    o: { context?: { who: string; text: string }[]; tone?: string; about?: string; src?: Lang },
  ) {
    const fixed = o.tone === 'casual' ? undefined : phrase(text, to);
    if (fixed) return fixed;
    const k = `${to}|${o.tone ?? ''}|${this.lore.version}|${o.about ?? ''}|${text}`,
      had = this.memo.get(k);
    if (had) return had;
    const h = this.lore.empty && !o.about ? { terms: [], notes: [] } : this.lore.hints(text, to, o.about, o.src),
      p = this.need()
        .ask<string>('translate', { text, to, tone: o.tone, context: o.context, ...h })
        .then(x => (this.lore.empty ? x : this.lore.show(x, to)));
    this.memo.set(k, p);
    p.catch(() => this.memo.delete(k));
    if (this.memo.size > 200) this.memo.delete(this.memo.keys().next().value!);
    return p;
  }
  private async speak(r: SpeakRequest, pcm: (p: Int16Array) => void) {
    try {
      return await this.need().ask<{ seconds: number }>(
        'speak',
        { text: this.lore.say(r.text, r.lang), to: r.lang, voice: r.cloud, seed: r.seed ?? 0 },
        pcm,
        i => this.speaking.set(r.id, i),
      );
    } finally {
      this.speaking.delete(r.id);
    }
  }
  private async openStream(id: string, langs: Lang[]) {
    if (id !== 'self') return false; // other people's voices are never sent anywhere from here
    this.net ??= fetch(this.base + 'vad.onnx')
      .then(async r => {
        if (!r.ok) throw new Error('vad');
        return new Uint8Array(await r.arrayBuffer());
      })
      .catch(e => {
        this.net = undefined;
        throw e;
      });
    const on = (ev: string) => (d: object) => this.fire(ev, { stream: id, ...d });
    const ear = new LiveEar(
      () => (this.mic ? this.cloud : undefined),
      detector(new SileroNet(await this.net)),
      langs,
      () => this.lore.hearing(langs).names.slice(0, 60),
      Math.floor(Date.now() / 1000) - 1_700_000_000, // like the desktop engine: whoever listens later uses higher numbers
      {
        speech: (uid, active) => this.fire('speech', { stream: id, uid, active }),
        partial: on('partial'),
        tentative: d => this.fire('tentative', { stream: id, ...d, text: this.lore.unify(d.text, d.lang) }),
        piece: p => this.fire('piece', { stream: id, ...p, text: this.lore.unify(p.text, p.lang) }),
        dropped: on('dropped'),
      },
    );
    this.streams.get(id)?.close();
    this.streams.set(id, ear);
    return true;
  }
}
