// Our own engine on a rented graphics card (cloud/serve.ts on Modal): the same recognition, translation and voices as on a desktop, so what the
// research brings to the desktop engine reaches the community cloud with the next deployment. No AI company in between: sound and text go to a
// container that keeps nothing.
//
// Money: the card is paid by the second while it runs, not per sentence. A sentence is charged the seconds the card worked on it, so that the
// day limit per person still means something; what the whole community may spend is decided from Modal's own bill (pool.ts).
import type { Ask } from './chat.ts';
import type { Ear, EarEvents, EarOpts, EarTask, Mind, Mouth, SpeakOpts } from './types.ts';

export interface OwnOpts {
  /** https://...modal.run */ url: string;
  token: string;
  /** what one second of the card costs, CPU and memory included, in dollars */ usdPerSec: number;
}
const MODEL = 'justchat-engine';
const call = async (o: OwnOpts, p: string, body: BodyInit, type: string, signal?: AbortSignal) => {
  const r = await fetch(o.url + p, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + o.token, 'content-type': type },
    body,
    signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(p === '/speak' ? 60e3 : 30e3)]),
  });
  if (!r.ok) {
    await r.body?.cancel();
    throw new Error(`own${p}: ${r.status}`);
  }
  return r;
};
const since = (t: number) => (performance.now() - t) / 1000;

/** Cold, the card needs a while before the first answer. People see "starting" rather than silence. */
export async function warm(o: OwnOpts, signal?: AbortSignal) {
  for (let i = 0; i < 120 && !signal?.aborted; i++) {
    const j: any = await fetch(o.url + '/health', { signal: AbortSignal.timeout(15e3) })
      .then(r => r.json())
      .catch(() => ({}));
    if (j.ready) return true;
    await new Promise(r => setTimeout(r, 2000));
  }
  return false;
}

export class OwnEar implements Ear {
  readonly model = MODEL;
  private o: OwnOpts;
  constructor(o: OwnOpts) {
    this.o = o;
  }
  warm() {
    void warm(this.o);
  }
  /** a minute of speech is recognised in a few seconds of the card */
  estimate(sec: number) {
    return Math.max(2, sec / 10) * this.o.usdPerSec;
  }
  begin(q: EarOpts, on: EarEvents): EarTask {
    const parts: Buffer[] = [],
      ac = new AbortController();
    let over = false;
    return {
      push: b => void (!over && parts.push(b)),
      commit: () => {
        if (over) return;
        over = true;
        const pcm = Buffer.concat(parts),
          t = performance.now(),
          langs = q.langs.slice(0, 3).join(',');
        call(this.o, '/hear?langs=' + langs, pcm, 'application/octet-stream', ac.signal)
          .then(r => r.json())
          .then(
            (j: any) => {
              on.text(String(j.text ?? ''), true, j.lang);
              on.usage(since(t) * this.o.usdPerSec, pcm.length / 32000);
            },
            e => {
              on.usage(since(t) * this.o.usdPerSec, pcm.length / 32000);
              on.error(e);
            },
          );
      },
      abort: () => {
        over = true;
        ac.abort();
      },
    };
  }
  close() {}
}

export class OwnMind implements Mind {
  readonly model = MODEL;
  private o: OwnOpts;
  constructor(o: OwnOpts) {
    this.o = o;
  }
  estimate() {
    return 2 * this.o.usdPerSec;
  }
  /** The engine writes its own instruction for its own translator; it gets the parts, never a finished prompt. */
  async ask(a: Ask, signal: AbortSignal) {
    const t = performance.now(),
      about = [...a.notes, ...a.terms.map(([x, y]) => `${x} = ${y}`)].join('\n');
    const j: any = await (
      await call(
        this.o,
        '/translate',
        JSON.stringify({
          text: a.text,
          to: a.to,
          context: a.context,
          ...(about ? { about } : {}),
          ...(a.tone === 'casual' || a.tone === 'polite' ? { tone: a.tone } : {}),
        }),
        'application/json',
        signal,
      )
    ).json();
    return { text: String(j.text ?? ''), usd: since(t) * this.o.usdPerSec, tokens: 0 };
  }
  async write(): Promise<never> {
    throw new Error('own: ask only');
  }
}

export class OwnMouth implements Mouth {
  readonly model = MODEL;
  readonly provider = 'justchat';
  readonly place = 'JustChat community cloud (Modal)';
  private o: OwnOpts;
  constructor(o: OwnOpts) {
    this.o = o;
  }
  estimate(text: string) {
    return Math.max(1, text.length / 15) * this.o.usdPerSec;
  }
  async speak(q: SpeakOpts, pcm: (b: Buffer) => void) {
    const t = performance.now();
    let bytes = 0;
    try {
      const r = await call(
        this.o,
        '/speak',
        JSON.stringify({ text: q.text, lang: q.lang, ...(q.voice ? { spk: q.voice } : {}) }),
        'application/json',
        q.signal,
      );
      let odd: Buffer | undefined;
      for await (const c of r.body as any as AsyncIterable<Uint8Array>) {
        let b = Buffer.from(c);
        if (odd) ((b = Buffer.concat([odd, b])), (odd = undefined));
        if (b.length & 1) ((odd = b.subarray(b.length - 1)), (b = b.subarray(0, b.length - 1)));
        bytes += b.length;
        if (b.length) pcm(b);
      }
    } catch (e) {
      throw Object.assign(e as Error, { usage: { usd: since(t) * this.o.usdPerSec, sec: bytes / 48000 } });
    }
    return { usd: since(t) * this.o.usdPerSec, sec: bytes / 48000 };
  }
  /** The engine keeps no voices: it describes this one (a few kilobytes of numbers, never the sound), and the description is what is stored
   *  in place of a provider's voice id. Deleting it deletes the voice. */
  async createVoice(wav: Buffer, _lang: string) {
    const { rate, pcm } = readWav(wav),
      x = rate === 24000 ? pcm : resample(pcm, rate, 24000),
      t = performance.now();
    const j: any = await (await call(this.o, '/voice', new Uint8Array(x), 'application/octet-stream')).json();
    if (typeof j.spk !== 'string') throw new Error('voice: none');
    return { id: j.spk, usd: since(t) * this.o.usdPerSec };
  }
  async deleteVoice() {}
  close() {}
}

function readWav(b: Buffer) {
  let i = 12,
    rate = 16000,
    ch = 1;
  while (i + 8 <= b.length) {
    const id = b.toString('latin1', i, i + 4),
      n = b.readUInt32LE(i + 4);
    if (id === 'fmt ') {
      ch = b.readUInt16LE(i + 10);
      rate = b.readUInt32LE(i + 12);
    } else if (id === 'data') {
      let d = b.subarray(i + 8, Math.min(b.length, i + 8 + n));
      if (ch > 1) {
        const m = Buffer.alloc((d.length / ch) & ~1);
        for (let k = 0; k < m.length / 2; k++) m.writeInt16LE(d.readInt16LE(k * 2 * ch), k * 2);
        d = m;
      }
      return { rate, pcm: d };
    }
    i += 8 + n + (n & 1);
  }
  throw new Error('bad-request');
}
function resample(b: Buffer, from: number, to: number) {
  const n = Math.floor(((b.length / 2) * to) / from),
    out = Buffer.alloc(n * 2);
  for (let k = 0; k < n; k++) {
    const x = (k * from) / to,
      i = Math.floor(x),
      f = x - i,
      a = b.readInt16LE(Math.min(i, b.length / 2 - 1) * 2),
      c = b.readInt16LE(Math.min(i + 1, b.length / 2 - 1) * 2);
    out.writeInt16LE(Math.round(a + (c - a) * f), k * 2);
  }
  return out;
}
