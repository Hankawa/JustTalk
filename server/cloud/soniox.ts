// Soniox: one long stream for recognition, and one socket that speaks several sentences at once.
//   docs: https://docs.soniox.com/api-reference/stt/websocket-api and https://docs.soniox.com/api-reference/tts/websocket-api
import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';
import { cost, PRICES, tokens } from './prices.ts';
import type { Ear, EarEvents, EarOpts, EarTask, Mouth, SpeakOpts } from './types.ts';

export interface SonioxOpts {
  key: string;
  /** "" (US), "eu.", "jp." or "in."; each region has its own key */ region?: string;
  /** tests only */ urls?: { ear: string; mouth: string; api: string };
  voices?: string[];
}
const QUIET_MS = 8000; // an open stream costs money in silence as well
const urls = (o: SonioxOpts) =>
  o.urls ?? {
    ear: `wss://stt-rt.${o.region ?? ''}soniox.com/transcribe-websocket`,
    mouth: `wss://tts-rt.${o.region ?? ''}soniox.com/tts-websocket`,
    api: `https://api.${o.region ?? ''}soniox.com/v1`,
  };

interface Said {
  on: EarEvents;
  done: string;
  lang?: string;
  sec: number;
  commit: boolean;
  wait: Buffer[];
  guard?: NodeJS.Timeout;
}
/** One stream carries all utterances, one after the other. If somebody goes on before the last sentence is settled, the new one waits its turn. */
export class SonioxEar implements Ear {
  readonly model = 'stt-rt-v6';
  private o: SonioxOpts;
  private ws?: WebSocket;
  private setup = '';
  private line: Said[] = [];
  private quiet?: NodeJS.Timeout;
  constructor(o: SonioxOpts) {
    this.o = o;
  }
  warm() {} // the stream needs to know the languages and words first
  private connect(q: EarOpts) {
    const key = JSON.stringify([q.langs, q.words]);
    if (this.ws && this.ws.readyState <= 1 && (this.setup === key || this.line.length > 1)) return;
    this.hang();
    this.setup = key;
    const ws = (this.ws = new WebSocket(urls(this.o).ear, {
      headers: { authorization: 'Bearer ' + this.o.key },
      handshakeTimeout: 6000,
    }));
    ws.on('open', () => {
      ws.send(
        JSON.stringify({
          model: this.model,
          audio_format: 'pcm_s16le',
          sample_rate: 16000,
          num_channels: 1,
          language_hints: q.langs.slice(0, 4),
          enable_language_identification: true,
          enable_endpoint_detection: false, // the browser says when the sentence is over
          context: { general: [{ key: 'setting', value: 'Friends chatting' }], terms: q.words.slice(0, 60) },
          client_reference_id: randomUUID(),
        }),
      );
      this.flow();
    });
    ws.on('message', d => {
      if (this.ws !== ws) return;
      try {
        this.got(JSON.parse(String(d)));
      } catch {
        /* not for us */
      }
    });
    const lost = (e?: Error) => {
      if (this.ws !== ws) return;
      this.ws = undefined;
      for (const s of this.line.splice(0)) this.settle(s, e ?? new Error('ear-lost'));
    };
    ws.on('close', () => lost());
    ws.on('error', lost);
  }
  /** Passes on what the first in line has been waiting with. */
  private flow() {
    const s = this.line[0];
    if (!s || this.ws?.readyState !== 1) return;
    for (const b of s.wait.splice(0)) this.ws.send(b);
    if (s.commit && !s.guard) {
      this.ws.send('{"type":"finalize"}');
      s.guard = setTimeout(() => {
        if (this.line[0] === s) this.next(new Error('ear-timeout'));
      }, 5000);
    }
  }
  private got(m: any) {
    const s = this.line[0];
    if (!s) return;
    if (m.error_code) return this.next(new Error('ear: ' + (m.error_type ?? m.error_code)));
    if (!Array.isArray(m.tokens)) return;
    let open = '',
      fin = false;
    for (const t of m.tokens) {
      if (t.text === '<fin>') fin = true;
      else if (t.text !== '<end>') {
        if (t.is_final) s.done += t.text;
        else open += t.text;
        s.lang = t.language ?? s.lang;
      }
    }
    if (fin && s.commit) {
      s.on.text(s.done, true, s.lang);
      this.next();
    } else if (m.tokens.length) s.on.text(s.done + open, false, s.lang);
  }
  private settle(s: Said, e?: Error) {
    clearTimeout(s.guard);
    s.on.usage(cost(this.model, s.sec * PRICES[this.model].perSec!, tokens(s.done) * 1.1), s.sec);
    if (e) s.on.error(e);
  }
  private next(e?: Error) {
    const s = this.line.shift();
    if (s) this.settle(s, e);
    if (e) return this.close();
    if (this.line.length) return this.flow();
    clearTimeout(this.quiet);
    this.quiet = setTimeout(() => this.close(), QUIET_MS);
    this.quiet.unref();
  }
  begin(q: EarOpts, on: EarEvents): EarTask {
    clearTimeout(this.quiet);
    const me: Said = { on, done: '', sec: 0, commit: false, wait: [] };
    this.line.push(me);
    this.connect(q);
    const here = () => this.line.includes(me);
    return {
      push: b => {
        if (!here() || me.commit) return;
        me.sec += b.length / 32000;
        me.wait.push(b);
        if (this.line[0] === me) this.flow();
      },
      commit: () => {
        if (!here() || me.commit) return;
        me.commit = true;
        if (this.line[0] === me) this.flow();
      },
      abort: () => {
        if (!here()) return;
        this.line = this.line.filter(x => x !== me);
        this.settle(me);
        if (!this.line.length) this.close(); // what it has heard must not end up in the next sentence
      },
    };
  }
  private hang() {
    const ws = this.ws;
    this.ws = undefined;
    if (ws?.readyState === 1) ws.send(''); // the documented way to end a stream
    if (ws) setTimeout(() => ws.terminate(), 500).unref();
  }
  close() {
    clearTimeout(this.quiet);
    this.hang();
    for (const s of this.line.splice(0)) this.settle(s, new Error('ear-lost'));
  }
}

export class SonioxMouth implements Mouth {
  readonly model = 'tts-rt-v2';
  readonly provider = 'soniox';
  readonly place: string;
  private o: SonioxOpts;
  private ws?: WebSocket;
  private open?: Promise<WebSocket>;
  private beat?: NodeJS.Timeout;
  private last = 0;
  private jobs = new Map<string, { pcm(b: Buffer): void; end(e?: Error): void }>();
  constructor(o: SonioxOpts) {
    this.o = o;
    this.place =
      ({ '': 'USA', 'eu.': 'EU', 'jp.': 'Japan', 'in.': 'India' } as Record<string, string>)[o.region ?? ''] ?? 'USA';
  }
  estimate(text: string) {
    return cost(this.model, tokens(text), Math.max(1.5, tokens(text) / 2.5) * PRICES[this.model].perSec!);
  }
  private ready(): Promise<WebSocket> {
    if (this.ws?.readyState === 1) return Promise.resolve(this.ws);
    return (this.open ??= new Promise((ok, no) => {
      const ws = new WebSocket(urls(this.o).mouth, {
        headers: { authorization: 'Bearer ' + this.o.key },
        handshakeTimeout: 6000,
      });
      ws.on('open', () => {
        this.ws = ws;
        this.open = undefined;
        this.beat = setInterval(() => {
          if (!this.jobs.size && Date.now() - this.last > 60e3) ws.close();
          else ws.send('{"keep_alive":true}');
        }, 20e3);
        this.beat.unref();
        ok(ws);
      });
      ws.on('message', d => {
        let m: any;
        try {
          m = JSON.parse(String(d));
        } catch {
          return;
        }
        const j = this.jobs.get(m.stream_id);
        if (!j) return;
        if (m.audio) j.pcm(Buffer.from(m.audio, 'base64'));
        if (m.error_code) j.end(new Error('mouth: ' + (m.error_type ?? m.error_code)));
        else if (m.terminated) j.end();
      });
      const lost = (e?: Error) => {
        clearInterval(this.beat);
        if (this.ws === ws) this.ws = undefined;
        this.open = undefined;
        no(e ?? new Error('closed'));
        for (const j of [...this.jobs.values()]) j.end(new Error('mouth-lost'));
      };
      ws.on('close', () => lost());
      ws.on('error', lost);
    }));
  }
  async speak(q: SpeakOpts, pcm: (b: Buffer) => void) {
    const ws = await this.ready(),
      id = randomUUID();
    let bytes = 0;
    const bill = () => ({
      usd: cost(this.model, bytes ? tokens(q.text) : 0, (bytes / 48000) * PRICES[this.model].perSec!),
      sec: bytes / 48000,
    });
    try {
      await new Promise<void>((ok, no) => {
        const guard = setTimeout(() => no(new Error('mouth-timeout')), 20e3);
        this.jobs.set(id, {
          pcm: b => {
            bytes += b.length;
            pcm(b);
          },
          end: e => {
            clearTimeout(guard);
            e ? no(e) : ok();
          },
        });
        q.signal.addEventListener(
          'abort',
          () => {
            ws.send(JSON.stringify({ stream_id: id, cancel: true }));
            no(new Error('aborted'));
          },
          { once: true },
        );
        const v = this.o.voices ?? [];
        ws.send(
          JSON.stringify({
            stream_id: id,
            model: this.model,
            language: q.lang,
            voice: q.voice ?? v[q.seed % Math.max(1, v.length)],
            audio_format: 'pcm_s16le',
            sample_rate: 24000,
            reduce_silence: true,
          }),
        );
        ws.send(JSON.stringify({ stream_id: id, text: q.text, text_end: true }));
      });
    } catch (e) {
      throw Object.assign(e as Error, { usage: bill() });
    } finally {
      this.jobs.delete(id);
      this.last = Date.now();
    }
    return bill();
  }
  async createVoice(wav: Buffer) {
    const f = new FormData(),
      auth = { authorization: 'Bearer ' + this.o.key },
      api = urls(this.o).api;
    f.set('name', 'v-' + randomUUID()); // never a person's name
    f.set('file', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'voice.wav');
    const r = await fetch(api + '/voices', {
      method: 'POST',
      headers: auth,
      body: f,
      signal: AbortSignal.timeout(30e3),
    });
    if (!r.ok) throw new Error('voice: ' + r.status);
    const { id } = (await r.json()) as { id: string };
    for (let i = 0; i < 20; i++) {
      const v: any = await (
          await fetch(`${api}/voices/${id}`, { headers: auth, signal: AbortSignal.timeout(10e3) })
        ).json(),
        s = v.models?.find((m: any) => m.model === this.model)?.status;
      if (s === 'ready') return { id, usd: 0 };
      if (s === 'failed') break;
      await new Promise(r => setTimeout(r, 1000));
    }
    await this.deleteVoice(id).catch(() => {});
    throw new Error('voice-refused');
  }
  async deleteVoice(id: string) {
    const r = await fetch(`${urls(this.o).api}/voices/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { authorization: 'Bearer ' + this.o.key },
      signal: AbortSignal.timeout(15e3),
    });
    if (!r.ok && r.status !== 404) throw new Error('voice: ' + r.status);
  }
  close() {
    clearInterval(this.beat);
    this.ws?.close();
  }
}
