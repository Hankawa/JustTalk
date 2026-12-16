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
  async extract(pcm24k: Float32Array, spkOnly: boolean): Promise<{ spk: string; rvq: string; frames: number }> {
    const j = await (
      await this.post('/v1/audio/voices/extract', {
        wav_b64: wav16(pcm24k, RATE).toString('base64'),
        spk_only: spkOnly,
      })
    ).json();
    return { spk: j.spk_b64, rvq: j.rvq_b64, frames: j.frames };
  }
  async *speak(o: SpeakOpts): AsyncGenerator<Int16Array> {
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
