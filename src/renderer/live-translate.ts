// Low latency (experimental): Google Gemini Live Translate for one person heard here, with the listener's own Google API key (0.7.3).
// It translates while they speak, in a preset voice chosen to sound like theirs (0.7.4; imitating their voice sounded worse). Their sound goes to Google only after they agreed in this call (app.ts).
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
/** the voice is chosen from about 0.8 s of their voiced speech (what they said earlier in the call counts: `heard`); a session that
 *  begins before that much was heard waits for it at most this long */
const VOICE_FRAMES = 40;
const VOICE_WAIT_MS = 1000;

export interface LiveEvents {
  /** translated voice, 24 kHz; `null` ends a stretch */
  audio(clip: string, pcm: Int16Array | null): void;
  /** what the model heard and said, as it comes */
  text?(heard: string, said: string): void;
  /** for diagnostics: first sound of a stretch, connection changes, failures */
  trace?(e: Record<string, unknown>): void;
  failed?(why: 'key' | 'quota' | 'region' | 'net' | 'other', detail: string): void;
}

/** 24 kHz -> 16 kHz (2:3): windowed-sinc low-pass at 7 kHz, 64 taps, two phases (0.7.4). The 0.7.3 one-pole filter let 9-11 kHz fold
 *  back into 5-7 kHz at only -7 to -9 dB (research 44). The input arrives in 480-sample frames from the mixer tap; delay 1.3 ms. */
const HALF = 32;
const KERNELS = [0, 0.5].map(frac => {
  const fc = 7000 / 24000,
    k = new Float32Array(2 * HALF);
  let sum = 0;
  for (let j = 0; j < 2 * HALF; j++) {
    const d = frac + HALF - 1 - j, // output position minus input position, in input samples
      u = d / HALF,
      w = Math.abs(u) >= 1 ? 0 : 0.42 + 0.5 * Math.cos(Math.PI * u) + 0.08 * Math.cos(2 * Math.PI * u),
      x = 2 * fc * d;
    k[j] = w * (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x));
    sum += k[j];
  }
  for (let j = 0; j < k.length; j++) k[j] /= sum;
  return k;
});
export class Down16 {
  private hist = new Float32Array(2 * HALF); // the newest input, enough for the filter on both sides
  private pos = HALF - 1; // next output, in input samples relative to hist[0]
  push(x: Float32Array): Int16Array {
    const h = new Float32Array(this.hist.length + x.length);
    h.set(this.hist);
    h.set(x, this.hist.length);
    const out: number[] = [];
    while (Math.floor(this.pos) + HALF < h.length) {
      const i0 = Math.floor(this.pos),
        k = KERNELS[this.pos - i0 < 0.25 ? 0 : 1],
        base = i0 - HALF + 1;
      let v = 0;
      for (let j = 0; j < k.length; j++) v += h[base + j] * k[j];
      out.push(Math.max(-1, Math.min(1, v)) * 32767);
      this.pos += 1.5;
    }
    const keep = Math.min(h.length, h.length - (Math.floor(this.pos) - HALF + 1));
    this.hist = h.slice(h.length - keep);
    this.pos -= h.length - keep;
    return Int16Array.from(out);
  }
}

/** The pitch of their voice as heard here (0.7.4): YIN over 20 ms at 12 kHz (it does not jump an octave up on a strong harmonic, as
 *  plain autocorrelation did on real voices), voiced frames only. It picks a preset voice like theirs; nothing about it leaves this
 *  computer. Stops after 400 voiced frames (8 s), which is plenty. */
export class Pitch {
  private buf = new Float32Array(480);
  private f0: number[] = [];
  get count() {
    return this.f0.length;
  }
  push(x: Float32Array) {
    if (this.f0.length >= 400) return;
    const b = this.buf,
      n = Math.min(x.length >> 1, b.length);
    b.copyWithin(0, n);
    for (let i = 0; i < n; i++) b[b.length - n + i] = (x[2 * i] + x[2 * i + 1]) / 2;
    let e = 0;
    for (let i = 0; i < b.length; i++) e += b[i] * b[i];
    if (Math.sqrt(e / b.length) < SPEECH * 2) return;
    // 70-400 Hz: lags 30-171 at 12 kHz
    const W = 240,
      MAX = 171,
      d = new Float32Array(MAX + 2);
    let run = 0;
    for (let t = 1; t <= MAX + 1; t++) {
      let s = 0;
      for (let j = 0; j < W; j++) {
        const v = b[j] - b[j + t];
        s += v * v;
      }
      run += s;
      d[t] = run ? (s * t) / run : 1;
    }
    for (let t = 30; t <= MAX; t++) {
      if (d[t] >= 0.15) continue;
      while (t < MAX && d[t + 1] < d[t]) t++;
      const den = d[t - 1] - 2 * d[t] + d[t + 1],
        off = den ? (0.5 * (d[t - 1] - d[t + 1])) / den : 0;
      this.f0.push(12000 / (t + off));
      return;
    }
  }
  /** a low quantile: the first words of a sentence are higher than the rest. With 0.25 and a boundary at 170 Hz, gender comes out
   *  right about 9 times in 10 on public recordings of known gender; more voice hardly helps (pitch alone can do no better) */
  quantile(q = 0.25) {
    if (!this.f0.length) return 0;
    const s = [...this.f0].sort((a, b) => a - b);
    return s[Math.floor(s.length * q)];
  }
}

/** Preset voices per target language (Google's labelled list, checked 2026-12-24): a man lower / higher, a woman lower / higher.
 *  Listening (research 44): a preset matched to the speaker sounded clearly better than imitating their voice. */
export const LIVE_VOICES: Record<Lang, [string, string, string, string]> = {
  zh: ['zh-cn-concierge-1', 'zh-cn-concierge-1', 'zh-cn-techagent-1', 'zh-cn-techagent-1'],
  en: ['achird', 'rasalgethi', 'callirrhoe', 'en-us-assistant-12'],
  ja: ['ja-jp-assistant-11', 'ja-jp-assistant-10', 'ja-jp-assistant-4', 'ja-jp-assistant-1'],
  ko: ['ko-kr-assistant-1', 'ko-kr-techagent-6', 'ko-kr-assistant-6', 'ko-kr-assistant-11'],
  de: ['de-de-assistant-1', 'de-de-podcaster-3', 'de-de-assistant-12', 'de-de-assistant-11'],
  fr: ['fr-fr-assistant-10', 'fr-fr-tutor-8', 'fr-fr-assistant-1', 'fr-fr-assistant-12'],
  es: ['es-es-assistant-3', 'es-es-assistant-3', 'es-es-concierge-3', 'es-es-training-12'],
  it: ['it-it-assistant-7', 'it-it-assistant-6', 'it-it-assistant-4', 'it-it-assistant-8'],
  pt: ['pt-br-assistant-11', 'pt-br-tutor-7', 'pt-br-assistant-1', 'pt-br-assistant-6'],
  ru: ['ru-ru-concierge-1', 'ru-ru-concierge-1', 'ru-ru-podcaster-1', 'ru-ru-podcaster-1'],
  id: ['id-id-assistant-1', 'id-id-podcaster-1', 'id-id-podcaster-2', 'id-id-podcaster-2'],
  th: ['th-th-storyteller-1', 'th-th-storyteller-1', 'th-th-podcaster-1', 'th-th-podcaster-1'],
  vi: ['vi-vn-assistant-3', 'vi-vn-assistant-3', 'vi-vn-assistant-2', 'vi-vn-assistant-8'],
  nl: ['nl-nl-assistant-3', 'nl-nl-tutor-8', 'nl-nl-assistant-2', 'nl-nl-tutor-5'],
  tr: ['tr-tr-storyteller-1', 'tr-tr-storyteller-1', 'tr-tr-tutor-1', 'tr-tr-tutor-1'],
  hi: ['hi-in-assistant-1', 'hi-in-podcaster-8', 'hi-in-assistant-2', 'hi-in-assistant-12'],
  ms: ['ms-my-concierge-1', 'ms-my-concierge-1', 'ms-my-advisor-1', 'ms-my-advisor-1'],
  ar: ['ar-001-assistant-2', 'ar-001-advisor-10', 'ar-001-tutor-1', 'ar-001-assistant-4'],
  pl: ['pl-pl-assistant-2', 'pl-pl-techagent-5', 'pl-pl-assistant-1', 'pl-pl-assistant-7'],
  sv: ['achird', 'rasalgethi', 'callirrhoe', 'leda'], // no Swedish voices: Google's multilingual ones
  yue: ['zh-cn-concierge-1', 'zh-cn-concierge-1', 'zh-cn-techagent-1', 'zh-cn-techagent-1'], // Mandarin voices for Traditional Chinese
};
/** the preset for a voice whose lower pitch (Pitch.quantile) is f0 Hz; 0 = not known: a woman's lower voice */
export function liveVoice(target: Lang, f0: number): string {
  const v = LIVE_VOICES[target] ?? LIVE_VOICES.en;
  if (!f0) return v[2];
  return f0 < 170 ? v[f0 < 118 ? 0 : 1] : v[f0 < 200 ? 2 : 3];
}
const isMan = (target: Lang, voice: string) => (LIVE_VOICES[target] ?? LIVE_VOICES.en).indexOf(voice) < 2;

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
  private pitch = new Pitch();
  /** chosen once per person and call, so every session sounds the same */
  private voice?: string;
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
  /** what they said earlier in this call (24 kHz, from the mixer's ring): only their pitch is taken from it, nothing is sent */
  heard(x: Float32Array) {
    for (let i = 0; i + 480 <= x.length; i += 480) this.pitch.push(x.subarray(i, i + 480));
  }
  /** 24 kHz frames of their voice as heard here. Speech in them opens the session (a browser speaker sends no 'talk' messages). */
  push(x: Float32Array) {
    if (this.closed) return;
    this.pitch.push(x);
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
    ws.onopen = () => this.setup(ws, began);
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
  /** the setup names a preset voice like theirs; until 0.8 s of their voice has been heard it waits (at most 1 s) */
  private setup(ws: Sock, began: number) {
    if (this.closed || this.ws !== ws) return;
    if (!this.voice && this.pitch.count < VOICE_FRAMES && this.now() - began < VOICE_WAIT_MS) {
      setTimeout(() => this.setup(ws, began), 50);
      return;
    }
    if (!this.voice) {
      this.voice = liveVoice(this.target, this.pitch.quantile());
      this.ev.trace?.({ ev: 'live-voice-choice', voice: this.voice, heard: this.pitch.count });
    } else if (this.pitch.count >= 150) {
      // a later session: with more of their voice heard, correct a first guess of the wrong gender (otherwise the voice stays)
      const v = liveVoice(this.target, this.pitch.quantile());
      if (isMan(this.target, v) !== isMan(this.target, this.voice)) {
        this.voice = v;
        this.ev.trace?.({ ev: 'live-voice-choice', voice: v, heard: this.pitch.count, corrected: true });
      }
    }
    try {
      ws.send(
        JSON.stringify({
          setup: {
            model: `models/${LIVE_MODEL}`,
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: this.voice } } },
              translationConfig: { targetLanguageCode: LIVE_LANG[this.target] ?? 'en', echoTargetLanguage: false },
            },
          },
        }),
      );
    } catch {
      /* closing */
    }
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
