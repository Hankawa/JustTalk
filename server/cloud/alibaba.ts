// Alibaba Model Studio: recognition and voices over its "run-task" WebSocket protocol. Beijing and Singapore speak the same one.
//   docs: https://www.alibabacloud.com/help/en/model-studio/qwen-audio-asr-streaming-client-events and .../qwen-audio-tts-client-events
import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';
import { cost, PRICES, tokens } from './prices.ts';
import type { Ear, EarEvents, EarOpts, EarTask, Mouth, SpeakOpts } from './types.ts';

export interface AlibabaOpts {
  key: string;
  /** https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com or ...ap-southeast-1... */ base: string;
  /** ":sg" selects the prices of Singapore */ region?: '' | ':sg';
  ear?: string;
  mouth?: string;
  /** voices for people who have none of their own */ voices?: string[];
}
const wsUrl = (base: string) => base.replace(/^http/, 'ws') + '/api-ws/v1/inference';
const head = (action: string, id: string) => ({ action, task_id: id, streaming: 'duplex' });

/** One socket carries one task at a time and is used again for the next. */
class Line {
  private ws?: WebSocket;
  private open?: Promise<WebSocket>;
  busy = false;
  onEvent: (e: any) => void = () => {};
  onBinary: (b: Buffer) => void = () => {};
  onLost: () => void = () => {};
  private o: AlibabaOpts;
  private idle?: NodeJS.Timeout;
  constructor(o: AlibabaOpts) {
    this.o = o;
  }
  ready(): Promise<WebSocket> {
    clearTimeout(this.idle);
    if (this.ws?.readyState === 1) return Promise.resolve(this.ws);
    return (this.open ??= new Promise<WebSocket>((ok, no) => {
      const ws = new WebSocket(wsUrl(this.o.base), {
        headers: { authorization: 'Bearer ' + this.o.key },
        handshakeTimeout: 6000,
      });
      ws.on('open', () => {
        this.ws = ws;
        this.open = undefined;
        ok(ws);
      });
      ws.on('message', (d, binary) => {
        if (binary) return this.onBinary(d as Buffer);
        try {
          this.onEvent(JSON.parse(String(d)));
        } catch {
          /* not for us */
        }
      });
      const end = (e?: Error) => {
        if (this.ws === ws) this.ws = undefined;
        this.open = undefined;
        no(e ?? new Error('closed'));
        this.onLost();
      };
      ws.on('close', () => end());
      ws.on('error', end);
    }));
  }
  send(m: unknown) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m));
  }
  audio(b: Buffer) {
    if (this.ws?.readyState === 1) this.ws.send(b);
  }
  /** Kept for a moment, because the next sentence usually follows soon. */
  rest() {
    this.busy = false;
    clearTimeout(this.idle);
    this.idle = setTimeout(() => this.close(), 50e3);
    this.idle.unref();
  }
  close() {
    clearTimeout(this.idle);
    this.ws?.close();
    this.ws = undefined;
  }
}

export class AlibabaEar implements Ear {
  readonly model: string;
  private o: AlibabaOpts;
  private line: Line;
  constructor(o: AlibabaOpts) {
    this.o = o;
    this.model = (o.ear ?? 'qwen-audio-3.1-asr-flash-streaming') + (o.region ?? '');
    this.line = new Line(o);
  }
  warm() {
    void this.line.ready().catch(() => {});
  }
  begin(q: EarOpts, on: EarEvents): EarTask {
    const id = randomUUID(),
      line = this.line.busy ? (this.line = new Line(this.o)) : this.line,
      said = new Map<number, string>(),
      wait: Buffer[] = [];
    let started = false,
      ended = false,
      commit = false,
      sec = 0,
      used: { in: number; out: number } | undefined;
    line.busy = true;
    const done = (e?: Error) => {
      if (ended) return;
      ended = true;
      clearTimeout(guard);
      line.onEvent = line.onLost = () => {};
      const rate = PRICES[this.model].perSec ?? 25,
        u = used ?? { in: sec * rate, out: tokens([...said.values()].join('')) };
      on.usage(cost(this.model, u.in, u.out), sec);
      if (e) {
        line.close();
        on.error(e);
      } else line.rest();
    };
    let guard = setTimeout(() => done(new Error('ear-timeout')), 9000);
    const text = () =>
      [...said]
        .sort((a, b) => a[0] - b[0])
        .map(x => x[1])
        .join('');
    line.onLost = () => done(new Error('ear-lost'));
    line.onEvent = m => {
      if (m.header?.task_id !== id) return;
      const ev = m.header.event;
      if (ev === 'task-started') {
        started = true;
        clearTimeout(guard);
        for (const b of wait.splice(0)) line.audio(b);
        if (commit) finish();
      } else if (ev === 'result-generated') {
        const s = m.payload?.output?.sentence,
          u = m.payload?.usage;
        if (u?.input_tokens !== undefined) used = { in: u.input_tokens, out: u.output_tokens ?? 0 };
        if (!s || s.heartbeat) return;
        said.set(s.sentence_id ?? 0, String(s.text ?? ''));
        on.text(text(), false);
      } else if (ev === 'task-finished') {
        const u = m.payload?.usage;
        if (u?.input_tokens !== undefined) used = { in: u.input_tokens, out: u.output_tokens ?? 0 };
        on.text(text(), true);
        done();
      } else if (ev === 'task-failed') done(new Error('ear: ' + (m.header.error_code ?? 'failed')));
    };
    const finish = () => {
      line.send({ header: head('finish-task', id), payload: { input: {} } });
      guard = setTimeout(() => done(new Error('ear-timeout')), 6000);
    };
    line.ready().then(
      () =>
        line.send({
          header: head('run-task', id),
          payload: {
            task_group: 'audio',
            task: 'asr',
            function: 'recognition',
            model: this.model.replace(':sg', ''),
            parameters: {
              format: 'pcm',
              sample_rate: 16000,
              ...(q.langs.length ? { language_hints: q.langs.slice(0, 3) } : {}),
              max_sentence_silence: 800, // the browser says when the sentence is over
              ...(q.words.length ? { vocabulary: Object.fromEntries(q.words.slice(0, 60).map(w => [w, 4])) } : {}),
            },
            input: q.before ? { context: [{ role: 'user', content: [{ type: 'input_text', text: q.before }] }] } : {},
          },
        }),
      e => done(e),
    );
    return {
      push: b => {
        if (ended || commit) return;
        sec += b.length / 32000;
        if (started) line.audio(b);
        else wait.push(b);
      },
      commit: () => {
        if (commit || ended) return;
        commit = true;
        if (started) finish();
      },
      abort: () => {
        if (!ended) {
          line.close();
          done();
        }
      },
    };
  }
  close() {
    this.line.close();
  }
}

export class AlibabaMouth implements Mouth {
  readonly model: string;
  readonly provider = 'alibaba';
  readonly place: string;
  private o: AlibabaOpts;
  private lines: Line[] = [];
  constructor(o: AlibabaOpts) {
    this.o = o;
    this.model = (o.mouth ?? 'qwen-audio-3.1-tts-flash') + (o.region ?? '');
    this.place = o.region ? 'Singapore' : 'Beijing';
  }
  estimate(text: string) {
    const sec = Math.max(1.5, tokens(text) / 2.5);
    return cost(this.model, tokens(text) + 20, sec * (PRICES[this.model].perSec ?? 25));
  }
  async speak(q: SpeakOpts, pcm: (b: Buffer) => void) {
    let line = this.lines.find(l => !l.busy);
    if (!line) this.lines.push((line = new Line(this.o)));
    const l = line,
      id = randomUUID();
    l.busy = true;
    let bytes = 0,
      used: { in: number; out: number } | undefined;
    try {
      await l.ready();
      await new Promise<void>((ok, no) => {
        const guard = setTimeout(() => no(new Error('mouth-timeout')), 20e3),
          end = (e?: Error) => {
            clearTimeout(guard);
            e ? no(e) : ok();
          };
        l.onLost = () => end(new Error('mouth-lost'));
        l.onBinary = b => {
          bytes += b.length;
          pcm(b);
        };
        l.onEvent = m => {
          if (m.header?.task_id !== id) return;
          const u = m.payload?.usage;
          if (u?.input_tokens !== undefined) used = { in: u.input_tokens, out: u.output_tokens ?? 0 };
          if (m.header.event === 'task-started') {
            l.send({ header: head('continue-task', id), payload: { input: { text: q.text } } });
            l.send({ header: head('finish-task', id), payload: { input: {} } });
          } else if (m.header.event === 'task-finished') end();
          else if (m.header.event === 'task-failed') end(new Error('mouth: ' + (m.header.error_code ?? 'failed')));
        };
        q.signal.addEventListener(
          'abort',
          () => {
            l.close(); // the surest way to stop paying
            end(new Error('aborted'));
          },
          { once: true },
        );
        l.send({
          header: head('run-task', id),
          payload: {
            task_group: 'audio',
            task: 'tts',
            function: 'SpeechSynthesizer',
            model: this.model.replace(':sg', ''),
            parameters: {
              text_type: 'PlainText',
              voice: q.voice ?? this.preset(q.seed),
              format: 'pcm',
              sample_rate: 24000,
              language_hints: [q.lang],
            },
            input: {},
          },
        });
      });
      l.rest();
    } catch (e) {
      l.close();
      this.lines = this.lines.filter(x => x !== l);
      throw Object.assign(e as Error, { usage: this.bill(q.text, bytes, used) });
    } finally {
      l.onEvent = l.onBinary = l.onLost = () => {};
    }
    return this.bill(q.text, bytes, used);
  }
  private bill(text: string, bytes: number, used?: { in: number; out: number }) {
    const sec = bytes / 48000,
      u = used ?? { in: bytes ? tokens(text) + 20 : 0, out: sec * (PRICES[this.model].perSec ?? 25) };
    return { usd: cost(this.model, u.in, u.out), sec };
  }
  private preset(seed: number) {
    const v = this.o.voices ?? [];
    if (!v.length) throw new Error('no-voice');
    return v[seed % v.length];
  }
  private async manage(input: Record<string, unknown>) {
    const r = await fetch(this.o.base + '/api/v1/services/audio/tts/customization', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + this.o.key, 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'voice-enrollment', input }),
        signal: AbortSignal.timeout(30e3),
      }),
      j: any = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error('voice: ' + (j.code ?? r.status));
    return j.output ?? {};
  }
  async createVoice(wav: Buffer, lang: string) {
    const { voice_id } = await this.manage({
      action: 'create_voice',
      target_model: this.model.replace(':sg', ''),
      prefix: 'v' + randomUUID().replace(/-/g, '').slice(0, 8), // never a name
      audio: 'data:audio/wav;base64,' + wav.toString('base64'),
      language_hints: [lang],
      max_prompt_audio_length: 20,
    });
    if (typeof voice_id !== 'string') throw new Error('voice: no id');
    for (let i = 0; i < 20; i++) {
      const { status } = await this.manage({ action: 'query_voice', voice_id });
      if (status === 'OK') return { id: voice_id, usd: 0 };
      if (status === 'UNDEPLOYED') break;
      await new Promise(r => setTimeout(r, 1500));
    }
    await this.deleteVoice(voice_id).catch(() => {});
    throw new Error('voice-refused');
  }
  async deleteVoice(id: string) {
    await this.manage({ action: 'delete_voice', voice_id: id });
  }
  close() {
    for (const l of this.lines) l.close();
  }
}
