// Low latency (experimental): the Gemini Live Translate session, against a fake socket.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Down16, LiveTranslate, LIVE_MODEL } from '../../src/renderer/live-translate.ts';

class FakeSock {
  sent: any[] = [];
  readyState: 0 | 1 | 2 | 3 = 1;
  onopen: ((e: any) => void) | null = null;
  onmessage: ((e: { data: any }) => void) | null = null;
  onclose: ((e: { code: number; reason: string }) => void) | null = null;
  onerror: ((e: any) => void) | null = null;
  closed?: number;
  url = '';
  send(s: string) {
    this.sent.push(JSON.parse(s));
  }
  close(code?: number) {
    this.closed = code ?? 1000;
  }
}
const frame = (v = 0.3) => Float32Array.from({ length: 480 }, (_, i) => v * Math.sin(i / 3));
const out = (v: number, n = 2400) => {
  const p = Int16Array.from({ length: n }, (_, i) => Math.round(v * 32767 * Math.sin(i / 5)));
  return {
    serverContent: { modelTurn: { parts: [{ inlineData: { data: Buffer.from(p.buffer).toString('base64') } }] } },
  };
};
const flush = () => new Promise(r => setTimeout(r, 0));

function make(t = { now: 0 }) {
  const socks: FakeSock[] = [],
    clips: [string, number | null][] = [],
    fails: string[] = [];
  const lt = new LiveTranslate(
    'K',
    'ja',
    { audio: (c, p) => clips.push([c, p ? p.length : null]), failed: w => fails.push(w) },
    url => {
      const s = new FakeSock();
      s.url = url;
      socks.push(s);
      return s;
    },
    () => t.now,
  );
  return { lt, socks, clips, fails, t };
}

test('speech opens the session; the moment before it and what is said while connecting are sent once it is up', async () => {
  const { lt, socks } = make();
  for (let i = 0; i < 50; i++) lt.push(frame(0.001)); // a second of near silence: nothing opens
  assert.equal(socks.length, 0);
  for (let i = 0; i < 3; i++) lt.push(frame()); // 60 ms of speech
  assert.equal(socks.length, 1);
  assert.match(socks[0].url, /BidiGenerateContent\?key=K$/);
  socks[0].onopen!({});
  const setup = socks[0].sent[0].setup;
  assert.equal(setup.model, 'models/' + LIVE_MODEL);
  assert.equal(setup.generationConfig.translationConfig.targetLanguageCode, 'ja');
  for (let i = 0; i < 10; i++) lt.push(frame()); // 200 ms more before the setup is done
  assert.equal(socks[0].sent.length, 1);
  socks[0].onmessage!({ data: JSON.stringify({ setupComplete: {} }) });
  await flush();
  const audio = socks[0].sent.slice(1).map(m => m.realtimeInput.audio);
  // 0.6 s kept from before + 60 ms + 200 ms = 0.86 s -> eight whole chunks of 100 ms at 16 kHz
  assert.equal(audio.length, 8);
  assert.equal(audio[0].mimeType, 'audio/pcm;rate=16000');
  assert.equal(Buffer.from(audio[0].data, 'base64').length, 3200);
  lt.close();
});

test("a 'talk' message opens it too", () => {
  const { lt, socks } = make();
  lt.talking(true);
  assert.equal(socks.length, 1);
  lt.close();
});

test('voiced output becomes a clip; silence inside it is kept, silence after it ends it; silence alone plays nothing', async () => {
  const { lt, socks, clips } = make();
  lt.talking(true);
  socks[0].onopen!({});
  const say = async (m: any) => {
    socks[0].onmessage!({ data: JSON.stringify(m) });
    await flush();
  };
  await say({ setupComplete: {} });
  await say(out(0)); // the model's silence before it speaks
  assert.equal(clips.length, 0);
  await say(out(0.3));
  await say(out(0)); // 100 ms pause inside the phrase
  await say(out(0.3));
  assert.deepEqual(
    clips.map(c => c[0]),
    ['live-1', 'live-1', 'live-1'],
  );
  for (let i = 0; i < 8; i++) await say(out(0)); // 800 ms of silence
  assert.deepEqual(clips.at(-1), ['live-1', null]);
  await say(out(0.3));
  assert.equal(clips.at(-1)![0], 'live-2');
});

test('a long silence closes the session; the next word opens a new one', async () => {
  const t = { now: 0 },
    { lt, socks } = make(t);
  lt.talking(true);
  socks[0].onopen!({});
  socks[0].onmessage!({ data: JSON.stringify({ setupComplete: {} }) });
  await flush();
  lt.talking(false);
  t.now = 95_000;
  await new Promise(r => setTimeout(r, 5100)); // the idle check runs every 5 s
  assert.equal(socks[0].closed, 1000);
  assert.ok(socks[0].sent.some(m => m.realtimeInput?.audioStreamEnd));
  lt.talking(true);
  assert.equal(socks.length, 2);
  lt.close();
});

test('a refused key is reported once and not retried endlessly', () => {
  const { lt, socks, fails } = make();
  for (let i = 0; i < 6; i++) {
    lt.talking(true);
    socks.at(-1)!.onclose!({ code: 1007, reason: 'API key not valid. Please pass a valid API key.' });
  }
  assert.ok(socks.length <= 3);
  assert.equal(fails[0], 'key');
  lt.close();
});

test('24 kHz frames become 16 kHz at two thirds of the length', () => {
  const d = new Down16();
  let n = 0;
  for (let i = 0; i < 100; i++) n += d.push(frame()).length;
  assert.ok(Math.abs(n - 32000) <= 2, String(n));
});
