import { request } from './http.ts';
import { wav16, RATE } from './audio.ts';
import { LANG, speechUnits, type Lang } from '../shared/langs.ts';
/** What a person shares when they allow others to hear them in another language: 1024 numbers describing their voice. No recording, nothing spoken. */
export interface VoiceProfile {
  v: 2;
  id: string;
  spk: string;
}
export interface SpeakOpts {
  spk?: string;
  seed?: number;
  signal?: AbortSignal;
  lang: Lang;
  text: string;
}
export const b64f32 = (b: string) => {
  const x = Buffer.from(b, 'base64');
  return new Float32Array(x.buffer.slice(x.byteOffset, x.byteOffset + x.length));
};
export const cosine = (a: Float32Array, b: Float32Array) => {
  let d = 0,
    x = 0,
    y = 0;
  for (let i = 0; i < a.length; i++) {
    d += a[i] * b[i];
    x += a[i] ** 2;
    y += b[i] ** 2;
  }
  return d / Math.sqrt(x * y || 1);
};
export function validProfile(p: any): p is VoiceProfile {
  if (
    !p ||
    p.v !== 2 ||
    typeof p.id !== 'string' ||
    !/^[\w-]{4,64}$/.test(p.id) ||
    typeof p.spk !== 'string' ||
    p.spk.length > 8000 ||
    Buffer.from(p.spk, 'base64').length !== 4096
  )
    return false;
  const v = b64f32(p.spk);
  return v.every(Number.isFinite) && v.some(x => x !== 0);
}
/** Moves a voice from its enrolled character (k = 0) towards how the person sounds right now (k = 1), keeping a natural vector length. */
export function blend(enrolled: string, now: string, k: number): string {
  const a = b64f32(enrolled),
    b = b64f32(now);
  if (k <= 0 || a.length !== b.length) return enrolled;
  if (k >= 1) return now;
  const len = (v: Float32Array) => Math.sqrt(v.reduce((s, x) => s + x * x, 0)),
    m = a.map((x, i) => x * (1 - k) + b[i] * k),
    s = (len(a) * (1 - k) + len(b) * k) / (len(m) || 1);
  return Buffer.from(m.map(x => x * s).buffer).toString('base64');
}
/** 12.5 codec frames per second; the cap stops a derailed generation within ~2x of a normal reading. */
export const frameCap = (text: string, lang: Lang) =>
  Math.min(760, Math.ceil(16 + speechUnits(text) * (LANG[lang].cjk ? 4.6 : 4.4))); // the server's cache holds 1024 positions including the prompt
export class Speaker {
  private base: () => string;
  private token: () => string;
  constructor(base: () => string, token: () => string) {
    this.base = base;
    this.token = token;
  }
  private async post(p: string, body: unknown, signal?: AbortSignal) {
    const r = await request(this.base() + p, {
      body: JSON.stringify(body),
      headers: { authorization: 'Bearer ' + this.token() },
      signal,
      timeoutMs: 60000,
    });
    if (!r.ok) throw new Error('voice: ' + (await r.text()).slice(0, 200));
    return r;
  }
  private said = 0;
  /** Sentences spoken since the server started. Its graphics memory creeps up with use (the driver keeps what was freed), so the engine renews it. */
  get used() {
    return this.said;
  }
  async extract(all: Float32Array, spkOnly: boolean): Promise<{ spk: string; rvq: string; frames: number }> {
    const pcm24k = spkOnly && all.length > RATE * 20 ? all.subarray(all.length - RATE * 20) : all;
    const j = await (
      await this.post('/v1/audio/voices/extract', {
        wav_b64: wav16(pcm24k, RATE).toString('base64'),
        spk_only: spkOnly,
      })
    ).json();
    return { spk: j.spk_b64, rvq: j.rvq_b64, frames: j.frames };
  }
  async *speak(o: SpeakOpts): AsyncGenerator<Int16Array> {
    this.said++;
    const r = await this.post(
      '/v1/audio/speech',
      {
        input: o.text,
        language: LANG[o.lang].tts,
        response_format: 'pcm',
        seed: o.seed ?? 7,
        max_new_tokens: frameCap(o.text, o.lang),
        ...(o.spk ? { spk_b64: o.spk } : {}),
      },
      o.signal,
    );
    let rest = Buffer.alloc(0);
    for await (const c of r.body) {
      const b = rest.length ? Buffer.concat([rest, c as Buffer]) : (c as Buffer),
        n = b.length & ~1;
      if (n) yield new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + n));
      rest = Buffer.from(b.subarray(n));
    }
  }
  async speakAll(o: SpeakOpts): Promise<Float32Array> {
    const p: Int16Array[] = [];
    let n = 0;
    for await (const c of this.speak(o)) {
      p.push(c);
      n += c.length;
    }
    const f = new Float32Array(n);
    let i = 0;
    for (const c of p) for (let k = 0; k < c.length; k++) f[i++] = c[k] / 32768;
    return f;
  }
}

/** The voice of simultaneous interpretation (experimental, 0.7.8): a second voice server whose model was taught to speak text that is still
 *  arriving (the paced adapters of the internal research). An utterance opens with its first words; more text, its end and how much audio the
 *  listener wants now follow through `feed`. One utterance at a time; the server holds the voice back until the listener needs more. */
export interface PacedFeed {
  text?: string;
  final?: boolean;
  /** generate frames up to this number (12.5 per second) */ allow?: number;
  stop?: boolean;
}
export class PacedSpeaker {
  private base: () => string;
  private token: () => string;
  constructor(base: () => string, token: () => string) {
    this.base = base;
    this.token = token;
  }
  async *speak(o: { id: string; text: string; spk?: string; signal?: AbortSignal }): AsyncGenerator<Int16Array> {
    const r = await request(this.base() + '/v1/audio/speech', {
      body: JSON.stringify({
        input: o.text,
        response_format: 'pcm',
        paced: o.id,
        seed: 7,
        // the sampling the paced adapters were evaluated with (lab.py)
        temperature: 0.9,
        top_k: 50,
        top_p: 1.0,
        repetition_penalty: 1.0,
        subtalker_temperature: 0.9,
        subtalker_top_k: 50,
        subtalker_top_p: 1.0,
        max_new_tokens: 900, // the server's cache holds 1024 positions including the prompt
        ...(o.spk ? { spk_b64: o.spk } : {}),
      }),
      headers: { authorization: 'Bearer ' + this.token() },
      signal: o.signal,
      timeoutMs: 120000,
    });
    if (!r.ok) throw new Error('voice: ' + (await r.text()).slice(0, 200));
    let rest = Buffer.alloc(0);
    for await (const c of r.body) {
      const b = rest.length ? Buffer.concat([rest, c as Buffer]) : (c as Buffer),
        n = b.length & ~1;
      if (n) yield new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + n));
      rest = Buffer.from(b.subarray(n));
    }
  }
  /** `step`: the frame the voice is at; `nxt`: the first position after the text so far; `eos`: where the text ends (-1 while it goes on) */
  async feed(id: string, f: PacedFeed): Promise<{ step: number; nxt: number; eos: number } | undefined> {
    const r = await request(this.base() + '/v1/audio/paced/' + encodeURIComponent(id), {
      body: JSON.stringify(f),
      headers: { authorization: 'Bearer ' + this.token() },
      timeoutMs: 5000,
    });
    if (r.status === 404) return undefined;
    if (!r.ok) throw new Error('voice: ' + (await r.text()).slice(0, 200));
    return (await r.json()) as { step: number; nxt: number; eos: number };
  }
}

/** 48 kHz -> 24 kHz, safe for any chunk size. */
export class Halve {
  private static K = (() => {
    const n = 15,
      k = Float32Array.from({ length: 2 * n + 1 }, (_, i) => {
        const x = (i - n) * 0.47 * Math.PI;
        return (x ? Math.sin(x) / x : 1) * (0.5 + 0.5 * Math.cos((Math.PI * (i - n)) / (n + 1)));
      }),
      s = k.reduce((a, b) => a + b, 0);
    return k.map(v => v / s);
  })();
  private h = new Float32Array(30);
  private skip = 0;
  push(x: Int16Array): Int16Array {
    const K = Halve.K,
      b = new Float32Array(this.h.length + x.length);
    b.set(this.h);
    b.set(Float32Array.from(x), this.h.length);
    const out: number[] = [];
    let i = this.skip;
    for (; i + K.length <= b.length; i += 2) {
      let s = 0;
      for (let j = 0; j < K.length; j++) s += b[i + j] * K[j];
      out.push(Math.max(-32768, Math.min(32767, Math.round(s))));
    }
    const keep = Math.max(0, b.length - K.length + 1);
    this.h = b.slice(keep);
    this.skip = i - keep;
    return Int16Array.from(out);
  }
}
/** The second voice model (VoxCPM2). It needs a short recording of the voice instead of a voice profile, so one is made once from the profile with the
 *  first model: people do not have to record anything again, and nobody's real recording is ever passed on. */
/** longest recording handed to the second model as the voice to follow */
const REF_SEC = 8;
export class WorldSpeaker {
  private refs = new Map<string, Promise<string>>();
  private base: () => string;
  private first: () => Speaker | undefined;
  constructor(base: () => string, first: () => Speaker | undefined) {
    this.base = base;
    this.first = first;
  }
  private reference(spk: string | undefined): Promise<string> {
    const k = spk ?? '',
      hit = this.refs.get(k);
    if (hit) return hit;
    const p = (async () => {
      const t = this.first();
      if (!t) throw new Error('voice-unavailable');
      let ref = await t.speakAll({ text: LANG.en.sample, lang: 'en', spk });
      // The sample takes about 5 s to read. Now and then the first model does not stop, and VoxCPM2 then refuses the whole recording
      // ("sample capacity exceeded"), so every voice in these languages for that person stays silent (seen in the mixed regression, 0.7.2).
      if (ref.length > RATE * REF_SEC) {
        console.warn(`world voice: reference ${(ref.length / RATE).toFixed(1)} s, kept ${REF_SEC} s`);
        ref = ref.subarray(0, RATE * REF_SEC);
      }
      return wav16(ref, RATE).toString('base64');
    })();
    this.refs.set(k, p);
    p.catch(() => this.refs.delete(k));
    if (this.refs.size > 12) this.refs.delete(this.refs.keys().next().value!);
    return p;
  }
  async prepare(spk?: string) {
    await this.reference(spk);
  }
  async *speak(o: SpeakOpts): AsyncGenerator<Int16Array> {
    const data = await this.reference(o.spk),
      sec = 2 + speechUnits(o.text) * 0.42; // far beyond any natural reading: a derailed generation ends here
    const r = await request(this.base() + '/v1/audio/speech', {
      body: JSON.stringify({
        model: 'world',
        input: o.text,
        language: o.lang,
        voice_ref: { type: 'base64', data },
        response_format: 'pcm',
        stream_format: 'audio',
        seed: o.seed ?? 7,
        options: {
          retry_badcase: 'false',
          num_inference_steps: '4', // 6 steps are no clearer and fall behind while a game shares the graphics card
          // follow the text more closely: about half the read-back errors and few sentences that say something else, same time and likeness (docs/research/28)
          guidance_scale: '3',
          stream_frames_per_event: '8',
          stream_left_context: '3',
        },
      }),
      signal: o.signal,
      timeoutMs: 60000,
    });
    if (!r.ok) throw new Error('voice: ' + (await r.text()).slice(0, 200));
    const half = new Halve();
    let rest = Buffer.alloc(0),
      left = Math.round(sec * RATE);
    for await (const c of r.body) {
      const b = rest.length ? Buffer.concat([rest, c as Buffer]) : (c as Buffer),
        n = b.length & ~1;
      rest = Buffer.from(b.subarray(n));
      if (!n) continue;
      const y = half.push(new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + n)));
      if (y.length) yield y;
      if ((left -= y.length) < 0) break;
    }
  }
}
