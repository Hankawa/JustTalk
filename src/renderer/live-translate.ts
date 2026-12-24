// Low latency (experimental): Google Gemini Live Translate for one person heard here, with the listener's own Google API key (0.7.3).
// It translates while they speak, and its voice follows theirs. Their sound goes to Google only after they agreed in this call (app.ts).
// The key stays on this computer; nothing passes our servers. Browser-safe: WebSocket, no Node.
// Protocol: https://aistudio.google.com/docs/live-api/live-translate (checked 2026-12-24).
import type { Lang } from '../shared/langs.ts';

export const LIVE_MODEL = 'gemini-4-live-translate';
export const LIVE_URL =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
/** Our languages as Gemini's BCP-47 target codes. */
export const LIVE_LANG: Record<Lang, string> = {
  zh: 'zh-Hans',
  en: 'en',
  ja: 'ja',
  ko: 'ko',
  de: 'de',
  fr: 'fr',
  es: 'es',
  it: 'it',
  pt: 'pt-BR',
  ru: 'ru',
  id: 'id',
  th: 'th',
  vi: 'vi',
  nl: 'nl',
  tr: 'tr',
  hi: 'hi',
  ms: 'ms',
  ar: 'ar',
  pl: 'pl',
  sv: 'sv',
  yue: 'zh-Hant', // Cantonese as a target is not on Google's list (2026-12-24): Traditional Chinese
};
/** below this the model's output is silence it sends between phrases: not played, so the original is not ducked for nothing */
const VOICED = 0.012;
/** a translated stretch ends after this much silence; the next one is a new clip */
const QUIET_END_MS = 700;
/** 100 ms of 16 kHz audio per message, as the documentation asks */
const CHUNK = 1600;
/** what is said while the connection is being made is kept and sent once it is up */
const HOLD = 16000 * 4;
/** a frame this loud (about -45 dBFS) is speech; three in a row (60 ms) open the session */
const SPEECH = 0.0056;
/** kept all the time and sent first, so that the start of the first word is not lost while the session opens */
const PREROLL = 24000 * 0.6;
/** the service closes a session after 120 s without input: close it ourselves a little earlier, reopen when they speak again */
const IDLE_MS = 90_000;

export interface LiveEvents {
  /** translated voice, 24 kHz; `null` ends a stretch */
  audio(clip: string, pcm: Int16Array | null): void;
  /** what the model heard and said, as it comes */
  text?(heard: string, said: string): void;
  /** for diagnostics: first sound of a stretch, connection changes, failures */
  trace?(e: Record<string, unknown>): void;
  failed?(why: 'key' | 'quota' | 'region' | 'net' | 'other', detail: string): void;
}

/** 24 kHz -> 16 kHz (2:3), linear interpolation with a light low-pass; the input arrives in 480-sample frames from the mixer tap. */
export class Down16 {
  private prev = 0;
  private pos = 0; // position of the next output sample, in input samples, relative to the start of the current frame
  private lp = 0;
  push(x: Float32Array): Int16Array {
    const out: number[] = [];
    // one-pole low-pass at about 7 kHz, enough against aliasing for speech
    const y = new Float32Array(x.length);
    for (let i = 0; i < x.length; i++) y[i] = this.lp = this.lp + 0.75 * (x[i] - this.lp);
    while (this.pos < y.length) {
      const i = Math.floor(this.pos),
        f = this.pos - i,
        a = i === 0 ? this.prev : y[i - 1],
        b = y[i];
      // sample at pos - 1 between a (i-1) and b (i)
      const v = a + (b - a) * f;
      out.push(Math.max(-1, Math.min(1, v)) * 32767);
      this.pos += 1.5;
    }
    this.pos -= y.length;
    this.prev = y[y.length - 1] ?? this.prev;
    return Int16Array.from(out);
  }
}

const b64 = (u: Uint8Array) => {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s: string) => {
  const b = atob(s),
    u = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
  return u;
};
const rms = (p: Int16Array) => {
  let e = 0;
  for (let i = 0; i < p.length; i++) e += (p[i] / 32768) ** 2;
  return Math.sqrt(e / Math.max(1, p.length));
};

type Sock = Pick<WebSocket, 'send' | 'close' | 'readyState'> & {
  onopen: ((e: any) => void) | null;
  onmessage: ((e: { data: any }) => void) | null;
  onclose: ((e: { code: number; reason: string }) => void) | null;
  onerror: ((e: any) => void) | null;
};

/** One person, one target language. Feed it their sound; it opens when they speak and closes after a long silence. */
export class LiveTranslate {
  private ws?: Sock;
  private ready = false;
  private down = new Down16();
  private pend = new Int16Array(0);
  private held: Int16Array[] = [];
  private heldN = 0;
  private lastTalk = 0;
  private closed = false;
  private n = 0;
  private clip?: string;
  private quiet: Int16Array[] = [];
  private quietMs = 0;
  private talkAt = 0;
  private timer?: ReturnType<typeof setInterval>;
  /** consecutive failures to connect: stops trying after a few, so a wrong key does not hammer the service */
  private fails = 0;
  private loudRun = 0;
  private pre: Float32Array[] = [];
  private preN = 0;
  private key: string;
  private target: Lang;
  private ev: LiveEvents;
  private open: (url: string) => Sock;
  private now: () => number;
  constructor(
    key: string,
    target: Lang,
    ev: LiveEvents,
    open: (url: string) => Sock = url => new WebSocket(url) as unknown as Sock,
    now: () => number = () => performance.now(),
  ) {
    this.key = key;
    this.target = target;
    this.ev = ev;
    this.open = open;
    this.now = now;
    this.timer = setInterval(() => {
      if (this.ws && this.now() - this.lastTalk > IDLE_MS) this.disconnect('idle');
    }, 5000);
  }
  /** a session is open or being opened */
  get connected() {
    return !!this.ws;
  }
  /** they started or stopped speaking (their 'talk' messages): opens the session at the first word */
  talking(on: boolean) {
    if (this.closed) return;
    if (on) {
      this.lastTalk = this.now();
      if (!this.talkAt) this.talkAt = this.now();
      if (!this.ws && this.fails < 3) this.connect();
    } else this.talkAt = 0;
  }
  /** 24 kHz frames of their voice as heard here. Speech in them opens the session (a browser speaker sends no 'talk' messages). */
  push(x: Float32Array) {
    if (this.closed) return;
    let e = 0;
    for (let i = 0; i < x.length; i++) e += x[i] * x[i];
    this.loudRun = Math.sqrt(e / Math.max(1, x.length)) >= SPEECH ? this.loudRun + 1 : 0;
    if (this.talkAt || this.loudRun >= 3) this.lastTalk = this.now();
    if (!this.ws) {
      // between sessions nothing is sent; the last moment is kept for when they start
      this.pre.push(x);
      this.preN += x.length;
      while (this.preN - this.pre[0].length >= PREROLL) this.preN -= this.pre.shift()!.length;
      if (this.loudRun >= 3 && this.fails < 3) {
        this.connect();
        const before = this.pre.splice(0);
        this.preN = 0;
        for (const f of before) this.feed(f);
      }
      return;
    }
    this.feed(x);
  }
  private feed(x: Float32Array) {
    const y = this.down.push(x),
      j = new Int16Array(this.pend.length + y.length);
    j.set(this.pend);
    j.set(y, this.pend.length);
    this.pend = j;
    while (this.pend.length >= CHUNK) {
      const c = this.pend.slice(0, CHUNK);
      this.pend = this.pend.slice(CHUNK);
      if (this.ready) this.sendAudio(c);
      else {
        this.held.push(c);
        this.heldN += c.length;
        while (this.heldN > HOLD) this.heldN -= this.held.shift()!.length;
      }
    }
  }
  close() {
    this.closed = true;
    clearInterval(this.timer);
    this.endClip();
    this.disconnect('closed');
  }
  private sendAudio(c: Int16Array) {
    try {
      this.ws?.send(
        JSON.stringify({
          realtimeInput: {
            audio: {
              mimeType: 'audio/pcm;rate=16000',
              data: b64(new Uint8Array(c.buffer, c.byteOffset, c.byteLength)),
            },
          },
        }),
      );
    } catch {
      /* closing */
    }
  }
  private connect() {
    const ws = this.open(`${LIVE_URL}?key=${encodeURIComponent(this.key)}`),
      began = this.now();
    this.ws = ws;
    this.ready = false;
    ws.onopen = () =>
      ws.send(
        JSON.stringify({
          setup: {
            model: `models/${LIVE_MODEL}`,
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            generationConfig: {
              responseModalities: ['AUDIO'],
              translationConfig: { targetLanguageCode: LIVE_LANG[this.target] ?? 'en', echoTargetLanguage: false },
            },
          },
        }),
      );
    ws.onmessage = e => {
      if (this.ws !== ws) return;
      void this.message(ws, e.data, began);
    };
    ws.onerror = () => {};
    ws.onclose = e => {
      if (this.ws !== ws) return;
      this.ws = undefined;
      this.ready = false;
      this.endClip();
      this.ev.trace?.({ ev: 'live-close', code: e.code, why: String(e.reason ?? '').slice(0, 120) });
      if (e.code === 1000 || this.closed) return;
      this.fails++;
      const r = String(e.reason ?? '');
      const why = /api key|API_KEY|permission|PERMISSION|unauth|UNAUTH/i.test(r)
        ? 'key'
        : /quota|RESOURCE_EXHAUSTED|rate/i.test(r)
          ? 'quota'
          : /location|region|country/i.test(r)
            ? 'region'
            : e.code === 1006
              ? 'net'
              : 'other';
      if (why !== 'net' || this.fails >= 3) this.ev.failed?.(why, r.slice(0, 200));
    };
  }
  private async message(ws: Sock, data: any, began: number) {
    const raw =
      typeof data === 'string'
        ? data
        : data instanceof ArrayBuffer
          ? new TextDecoder().decode(data)
          : await (data as Blob).text();
    let j: any;
    try {
      j = JSON.parse(raw);
    } catch {
      return;
    }
    if (j.setupComplete) {
      this.ready = true;
      this.fails = 0;
      this.ev.trace?.({ ev: 'live-open', ms: Math.round(this.now() - began) });
      for (const c of this.held.splice(0)) this.sendAudio(c);
      this.heldN = 0;
      return;
    }
    const sc = j.serverContent;
    if (sc?.inputTranscription?.text || sc?.outputTranscription?.text)
      this.ev.text?.(sc.inputTranscription?.text ?? '', sc.outputTranscription?.text ?? '');
    for (const p of sc?.modelTurn?.parts ?? []) {
      const d = p.inlineData?.data;
      if (typeof d !== 'string') continue;
      const u = unb64(d),
        pcm = new Int16Array(u.buffer, u.byteOffset, u.byteLength >> 1);
      this.audio(pcm);
    }
    if (j.goAway) {
      // the service will close this session soon: the next words open a fresh one
      this.ev.trace?.({ ev: 'live-goaway' });
      setTimeout(() => this.ws === ws && this.disconnect('goaway'), 1000);
    }
  }
  /** voiced stretches become clips; silence inside one is kept (timing), silence after it ends it */
  private audio(pcm: Int16Array) {
    const loud = rms(pcm) >= VOICED,
      ms = (pcm.length / 24000) * 1000;
    if (!this.clip) {
      if (!loud) return;
      this.clip = `live-${++this.n}`;
      this.ev.trace?.({
        ev: 'live-voice',
        clip: this.clip,
        sinceTalkMs: this.talkAt ? Math.round(this.now() - this.talkAt) : -1,
      });
    }
    if (loud) {
      for (const q of this.quiet.splice(0)) this.ev.audio(this.clip, q);
      this.quietMs = 0;
      this.ev.audio(this.clip, pcm);
    } else {
      this.quiet.push(pcm);
      this.quietMs += ms;
      if (this.quietMs >= QUIET_END_MS) this.endClip();
    }
  }
  private endClip() {
    if (this.clip) this.ev.audio(this.clip, null);
    this.clip = undefined;
    this.quiet = [];
    this.quietMs = 0;
  }
  private disconnect(why: string) {
    const ws = this.ws;
    this.ws = undefined;
    this.ready = false;
    this.held = [];
    this.heldN = 0;
    this.pend = new Int16Array(0);
    if (!ws) return;
    this.ev.trace?.({ ev: 'live-end', why });
    try {
      ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
    } catch {
      /* already closed */
    }
    try {
      ws.close(1000);
    } catch {
      /* already closed */
    }
  }
}
