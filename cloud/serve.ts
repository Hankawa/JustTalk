// The JustChat engine on a rented graphics card: the same src/engine as on a desktop, behind a small HTTP interface for our own server's gateway
// (server/cloud/own.ts). Nothing is stored or logged: sound and text pass through memory only.
//
//   GET  /health                      {ready, stages, gpu}; no key needed
//   POST /hear?langs=zh,en            16 kHz mono PCM16 in        -> {text, lang, ms}
//   POST /translate                   {text, to, context?, about?, src?, tone?} -> {text, ms}
//   POST /speak                       {text, lang, spk?}          -> 24 kHz mono PCM16, streamed
//   POST /voice                       24 kHz mono PCM16 in        -> {spk}: a voice description, never the sound
//
//   node --experimental-strip-types cloud/serve.ts   (JT_CLOUD_TOKEN, JT_NATIVE, JT_MODELS, PORT)
import http from 'node:http';
import path from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import { Engine } from '../src/engine/engine.ts';
import { ModelStore } from '../src/engine/models.ts';
import { isLang, type Lang } from '../src/shared/langs.ts';
import { Tongues } from '../src/engine/speech.ts';

const ROOT = path.resolve(import.meta.dirname, '..'),
  TOKEN = process.env.JT_CLOUD_TOKEN ?? '',
  MODELS = process.env.JT_MODELS ?? '/models',
  WANT = [
    'asr',
    'asr-audio',
    'mt',
    'tts',
    'tts-codec',
    ...(process.env.JT_EXTRA_MODELS ?? '').split(',').filter(Boolean),
  ];
/** Fetches what is missing; in the image this has already happened at build time. */
export async function fetchModels() {
  const s = new ModelStore(MODELS);
  for (const id of WANT) if (!s.ready([id])) await s.download(id);
}
if (process.argv.includes('--fetch')) {
  await fetchModels();
  process.exit(0);
}
if (TOKEN.length < 20) throw new Error('JT_CLOUD_TOKEN of at least 20 characters is needed');

const engine = new Engine({
  nativeDir: process.env.JT_NATIVE ?? path.join(ROOT, 'native-linux'),
  modelsDir: MODELS,
  logDir: process.env.JT_LOGS ?? '/tmp/jt-logs',
  vadModel: path.join(ROOT, 'resources/silero_vad.onnx'),
  device: 'auto',
});
const t0 = performance.now();
let ready = false,
  startMs = 0;
engine.on('fault', m => console.log('fault', String(m).slice(0, 200)));
void engine.start(['hear', 'translate', 'speak']).then(s => {
  ready = s.hear === 'ready' && s.translate === 'ready' && s.speak === 'ready';
  startMs = Math.round(performance.now() - t0);
  console.log('engine', JSON.stringify(s), startMs, 'ms');
});
/** the engine's own recogniser with its hints and checks, set when it has started */
const hear = (pcm: Float32Array, o: { langs?: string[] }): Promise<{ text: string; lang?: string }> =>
  (engine as any).hear(pcm, o);

const key = Buffer.from('Bearer ' + TOKEN);
const allowed = (q: http.IncomingMessage) => {
  const a = Buffer.from(String(q.headers.authorization ?? ''));
  return a.length === key.length && timingSafeEqual(a, key);
};
const body = (q: http.IncomingMessage, max: number) =>
  new Promise<Buffer>((ok, no) => {
    const parts: Buffer[] = [];
    let n = 0;
    q.on('data', (c: Buffer) => {
      n += c.length;
      if (n > max) {
        no(new Error('too-big'));
        q.destroy();
      } else parts.push(c);
    });
    q.on('end', () => ok(Buffer.concat(parts)));
    q.on('error', no);
  });
const f32 = (b: Buffer) => {
  const x = new Float32Array(b.length >> 1);
  for (let i = 0; i < x.length; i++) x[i] = b.readInt16LE(i * 2) / 32768;
  return x;
};
const json = (r: http.ServerResponse, code: number, x: unknown) => {
  r.writeHead(code, { 'content-type': 'application/json' });
  r.end(JSON.stringify(x));
};
let speakNo = 0;

http
  .createServer(async (q, r) => {
    const u = new URL(q.url ?? '/', 'http://x');
    try {
      if (u.pathname === '/health') return json(r, 200, { ready, startMs, status: engine.status() });
      if (!allowed(q)) return json(r, 401, { e: 'who' });
      // the first sentence after a cold start waits for the engine instead of failing
      for (let i = 0; !ready && i < 240; i++) await new Promise(f => setTimeout(f, 500));
      if (!ready) return json(r, 503, { e: 'starting' });
      const t = performance.now(),
        ms = () => Math.round(performance.now() - t);
      if (u.pathname === '/hear') {
        const pcm = f32(await body(q, 16000 * 2 * 61)),
          langs = (u.searchParams.get('langs') ?? '').split(',').filter(isLang);
        const h = await hear(pcm, langs.length ? { langs } : {});
        // Malay from somebody who speaks Indonesian is Indonesian (Tongues.near)
        return json(r, 200, { text: h.text, lang: new Tongues(langs).near(h.lang as Lang | undefined), ms: ms() });
      }
      if (u.pathname === '/translate') {
        const a = JSON.parse(String(await body(q, 64e3)));
        if (!isLang(a.to) || typeof a.text !== 'string') return json(r, 400, { e: 'bad' });
        const text = await engine.translate(a.text.slice(0, 1200), a.to, {
          ...(Array.isArray(a.context) ? { context: a.context.slice(-4) } : {}),
          ...(typeof a.about === 'string' ? { about: a.about.slice(0, 2000) } : {}),
          ...(isLang(a.src) ? { src: a.src } : {}),
          ...(['casual', 'polite'].includes(a.tone) ? { tone: a.tone } : {}),
        });
        return json(r, 200, { text, ms: ms() });
      }
      if (u.pathname === '/speak') {
        const a = JSON.parse(String(await body(q, 64e3)));
        if (!isLang(a.lang) || typeof a.text !== 'string') return json(r, 400, { e: 'bad' });
        const id = 'cloud-' + ++speakNo;
        r.on('close', () => !r.writableFinished && engine.cancelSpeak(id)); // the listener left; the request's own 'close' comes as soon as its body is read
        // the answer starts with the first sound, so that a refusal (a voice description that is not valid) can still be said as an error
        await engine.speak(
          {
            id,
            text: a.text.slice(0, 1200),
            lang: a.lang,
            ...(typeof a.spk === 'string' ? { voice: { v: 2, id: 'voice-' + speakNo, spk: a.spk } } : {}),
          } as any,
          c => {
            if (!r.headersSent) r.writeHead(200, { 'content-type': 'audio/L16;rate=24000' });
            r.write(Buffer.from(c.buffer, c.byteOffset, c.byteLength));
          },
        );
        if (!r.headersSent) r.writeHead(200, { 'content-type': 'audio/L16;rate=24000' });
        return r.end();
      }
      if (u.pathname === '/voice') {
        const v = await engine.voiceFromCall(f32(await body(q, 24000 * 2 * 31)));
        return v ? json(r, 200, { spk: v.spk, ms: ms() }) : json(r, 400, { e: 'too-short' });
      }
      json(r, 404, { e: 'what' });
    } catch (e) {
      if (!r.headersSent) json(r, 500, { e: String((e as Error).message).slice(0, 120) });
      else r.destroy();
    }
  })
  .listen(+(process.env.PORT ?? 8000), '0.0.0.0');
