// Stand-ins for the providers, written from their documentation (docs/research/8-providers.md). They are strict about the order and the shape of messages,
// count what they would charge, and can be told to fail. What they understand and say comes from a `Brain`: made-up answers in unit tests, the local
// engine in end-to-end tests, so that real speech goes all the way through. They prove that our side works, not how good or fast a provider is.
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { WebSocketServer, type WebSocket } from 'ws';

export interface Brain {
  hear(pcm16k: Buffer): Promise<{ text: string; lang?: string }>;
  translate(text: string, system: string): Promise<string>;
  /** 24 kHz PCM */ speak(
    text: string,
    lang: string,
    voice: string | undefined,
    pcm: (b: Buffer) => void,
  ): Promise<void>;
  voice?(id: string, wav: Buffer): Promise<void>;
}
export const KEY = 'test-key-not-a-secret';
export interface Vendors {
  url: string;
  /** what has been asked of them */ seen: {
    asrSec: number;
    asrTasks: number;
    chats: { system: string; user: string }[];
    spoken: { text: string; voice?: string }[];
    voices: Set<string>;
    sockets: number;
    wrong: string[];
  };
  /** 'mind' | 'ear' | 'mouth' fail while they are in here */ broken: Set<string>;
  /** milliseconds added to each stage, to imitate a distance */ delay: { ear: number; mind: number; mouth: number };
  close(): Promise<void>;
}
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export async function startVendors(brain: Brain): Promise<Vendors> {
  const seen: Vendors['seen'] = {
      asrSec: 0,
      asrTasks: 0,
      chats: [],
      spoken: [],
      voices: new Set(),
      sockets: 0,
      wrong: [],
    },
    broken = new Set<string>(),
    delay = { ear: 0, mind: 0, mouth: 0 },
    wrong = (s: string) => void seen.wrong.push(s);
  const body = async (q: http.IncomingMessage) => {
    const l: Buffer[] = [];
    for await (const c of q) l.push(c as Buffer);
    return Buffer.concat(l);
  };
  const server = http.createServer(async (q, r) => {
    const json = (code: number, v: unknown) => {
      r.writeHead(code, { 'content-type': 'application/json' });
      r.end(JSON.stringify(v));
    };
    const b = await body(q);
    if (q.headers.authorization !== 'Bearer ' + KEY) return json(401, { code: 'InvalidApiKey' });
    if (q.url === '/compatible-mode/v1/chat/completions') {
      const m = JSON.parse(String(b));
      if (m.enable_thinking !== false) wrong('thinking is on');
      if (m.messages?.length !== 2 || m.messages[0].role !== 'system') wrong('chat messages');
      const system = m.messages[0].content,
        user = m.messages[1].content;
      seen.chats.push({ system, user });
      await sleep(delay.mind);
      if (broken.has('mind')) return json(503, { error: { message: 'secret details of the provider' } });
      const content = await brain.translate(user, system);
      return json(200, {
        choices: [{ message: { role: 'assistant', content } }],
        usage: { prompt_tokens: 300, completion_tokens: 20 },
      });
    }
    if (q.url === '/api/v1/services/audio/tts/customization') {
      const { model, input } = JSON.parse(String(b));
      if (model !== 'voice-enrollment') wrong('voice model');
      if (input.action === 'create_voice') {
        if (!/^[a-z0-9]{1,10}$/i.test(input.prefix)) wrong('voice prefix');
        const id = `${input.target_model}-${input.prefix}-${randomUUID().slice(0, 6)}`;
        seen.voices.add(id);
        await brain.voice?.(id, Buffer.from(String(input.audio).split(',')[1], 'base64'));
        return json(200, { output: { voice_id: id }, usage: { count: 1 } });
      }
      if (input.action === 'query_voice')
        return json(200, { output: { status: seen.voices.has(input.voice_id) ? 'OK' : 'UNDEPLOYED' } });
      if (input.action === 'delete_voice') return json(seen.voices.delete(input.voice_id) ? 200 : 400, { output: {} });
    }
    if (q.url === '/v1/voices' && q.method === 'POST') {
      const id = randomUUID(),
        at = b.indexOf('RIFF');
      seen.voices.add(id);
      await brain.voice?.(id, b.subarray(at));
      return json(201, { id, models: [{ model: 'tts-rt-v2', status: 'processing' }] });
    }
    const v = q.url?.match(/^\/v1\/voices\/([\w-]+)$/)?.[1];
    if (v && q.method === 'DELETE') {
      r.writeHead(seen.voices.delete(v) ? 204 : 404);
      return void r.end();
    }
    if (v) return json(200, { id: v, models: [{ model: 'tts-rt-v2', status: 'ready' }] });
    json(404, {});
  });
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (q, s, h) => {
    if (q.headers.authorization !== 'Bearer ' + KEY) return void s.destroy();
    wss.handleUpgrade(q, s, h, ws => {
      seen.sockets++;
      if (q.url === '/api-ws/v1/inference') alibaba(ws);
      else if (q.url === '/transcribe-websocket') sonioxEar(ws);
      else if (q.url === '/tts-websocket') sonioxMouth(ws);
      else ws.close();
    });
  });

  // ---- Alibaba ---------------------------------------------------------------------------------------------------------------------
  function alibaba(ws: WebSocket) {
    let task:
      { id: string; kind: string; p: any; pcm: Buffer[]; text: string; started: boolean; last: number } | undefined;
    const send = (event: string, payload: unknown = {}, id = task?.id) =>
        ws.send(JSON.stringify({ header: { task_id: id, event }, payload })),
      usage = () => {
        const sec = Buffer.concat(task!.pcm).length / 32000;
        return { input_tokens: Math.round(sec * 12.5), output_tokens: 10, total_tokens: 0 };
      };
    const sentence = async (end: boolean) => {
      const t = task!,
        all = Buffer.concat(t.pcm);
      if (all.length < 16000 && !end) return;
      const { text } = await brain.hear(all);
      if (task !== t) return;
      send('result-generated', {
        output: { sentence: { sentence_id: 1, begin_time: 0, text, sentence_end: end } },
        usage: usage(),
      });
    };
    ws.on('message', async (d, binary) => {
      if (binary) {
        if (!task?.started || task.kind !== 'asr') return wrong('sound before task-started');
        const t = task,
          b = d as Buffer;
        t.pcm.push(b);
        seen.asrSec += b.length / 32000;
        if (seen.asrSec - t.last > 0.5) {
          t.last = seen.asrSec;
          await sentence(false);
        }
        return;
      }
      const m = JSON.parse(String(d)),
        h = m.header;
      if (h.streaming !== 'duplex') wrong('streaming');
      if (h.action === 'run-task') {
        if (task) return wrong('two tasks on one socket');
        const kind = m.payload.task;
        task = { id: h.task_id, kind, p: m.payload.parameters, pcm: [], text: '', started: false, last: seen.asrSec };
        if (kind === 'asr') {
          seen.asrTasks++;
          if (task.p.sample_rate !== 16000 || task.p.format !== 'pcm') wrong('asr format');
        } else if (!task.p.voice) wrong('no voice');
        const what = kind === 'asr' ? 'ear' : 'mouth';
        if (broken.has(what)) {
          ws.send(
            JSON.stringify({
              header: { task_id: h.task_id, event: 'task-failed', error_code: 'Throttling', error_message: 'x' },
            }),
          );
          return ws.close();
        }
        task.started = true;
        return send('task-started');
      }
      if (h.task_id !== task?.id) return wrong('another task');
      if (h.action === 'continue-task') task!.text += m.payload.input.text;
      else if (h.action === 'finish-task') {
        const t = task!;
        if (t.kind === 'asr') {
          await sleep(delay.ear);
          await sentence(true);
          send('task-finished', { output: {}, usage: usage() });
        } else {
          seen.spoken.push({ text: t.text, voice: t.p.voice });
          await sleep(delay.mouth);
          let n = 0;
          await brain.speak(t.text, t.p.language_hints?.[0] ?? 'en', t.p.voice, b => {
            n += b.length;
            send('result-generated', { output: { type: 'sentence-synthesis' } }, t.id);
            ws.send(b);
          });
          const u = { input_tokens: t.text.length, output_tokens: Math.round((n / 48000) * 12.5) };
          send('task-finished', { output: {}, usage: u }, t.id);
        }
        task = undefined;
      }
    });
  }

  // ---- Soniox ------------------------------------------------------------------------------------------------------------------------
  function sonioxEar(ws: WebSocket) {
    let first = true,
      pcm: Buffer[] = [],
      last = 0;
    const tell = async (fin: boolean) => {
      const all = Buffer.concat(pcm);
      if (all.length < 16000 && !fin) return;
      if (fin) pcm = [];
      const { text, lang } = all.length ? await brain.hear(all) : { text: '', lang: undefined };
      const tokens: any[] = text ? [{ text, is_final: fin, language: lang, confidence: 0.9 }] : [];
      if (fin) tokens.push({ text: '<fin>', is_final: true });
      ws.send(JSON.stringify({ tokens, final_audio_proc_ms: 0, total_audio_proc_ms: 0 }));
    };
    ws.on('message', async (d, binary) => {
      if (binary) {
        if (first) return wrong('sound before the settings');
        const b = d as Buffer;
        pcm.push(b);
        seen.asrSec += b.length / 32000;
        if (seen.asrSec - last > 0.5) {
          last = seen.asrSec;
          await tell(false);
        }
        return;
      }
      const s = String(d);
      if (s === '') return ws.close();
      const m = JSON.parse(s);
      if (first) {
        first = false;
        seen.asrTasks++;
        if (m.api_key) wrong('the key belongs in the header');
        if (m.model !== 'stt-rt-v6' || m.audio_format !== 'pcm_s16le') wrong('soniox settings');
        if (broken.has('ear')) {
          ws.send(JSON.stringify({ error_code: 503, error_type: 'service_unavailable', error_message: 'x' }));
          ws.close();
        }
      } else if (m.type === 'finalize') {
        await sleep(delay.ear);
        await tell(true);
      }
    });
  }
  function sonioxMouth(ws: WebSocket) {
    const open = new Map<string, { text: string; voice?: string; lang: string }>();
    ws.on('message', async d => {
      const m = JSON.parse(String(d));
      if (m.keep_alive) return;
      if (m.model) {
        if (!m.voice) wrong('no voice');
        return void open.set(m.stream_id, { text: '', voice: m.voice, lang: m.language });
      }
      const s = open.get(m.stream_id);
      if (!s) return wrong('unknown stream');
      if (m.cancel) return void open.delete(m.stream_id);
      s.text += m.text;
      if (!m.text_end) return;
      const id = m.stream_id;
      if (broken.has('mouth'))
        return ws.send(JSON.stringify({ stream_id: id, error_code: 503, error_type: 'service_unavailable' }));
      seen.spoken.push({ text: s.text, voice: s.voice });
      await sleep(delay.mouth);
      await brain.speak(s.text, s.lang, s.voice, b => {
        if (open.has(id)) ws.send(JSON.stringify({ stream_id: id, audio: b.toString('base64'), audio_end: false }));
      });
      ws.send(JSON.stringify({ stream_id: id, audio: '', audio_end: true }));
      ws.send(JSON.stringify({ stream_id: id, terminated: true }));
      open.delete(id);
    });
  }
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${(server.address() as any).port}`,
    seen,
    broken,
    delay,
    close: () =>
      new Promise(r => {
        for (const c of wss.clients) c.terminate();
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
}
