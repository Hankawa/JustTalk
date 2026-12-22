// Node only. Synthetic events, fake media and a memory-only engine port.
import assert from 'node:assert/strict';
import test from 'node:test';
import { listenTogether } from '../../src/renderer/pair.ts';
import { TEXTS } from '../../src/renderer/i18n.ts';

let link;
globalThis.window = {
  jt: { engineLink() {} },
  addEventListener(_, f) {
    link = f;
  },
};
const { EngineClient } = await import('../../src/renderer/engine-client.ts');
const tick = () => new Promise(resolve => setImmediate(resolve));
function fixture() {
  const messages = [],
    played = [],
    lines = [],
    events = [],
    controller = new AbortController();
  let stopped = 0,
    taps = 0,
    notify = () => {},
    hold = false,
    requested = 0;
  const ai = new EngineClient();
  const emit = (ev, d) => port.onmessage({ data: { ev, d } });
  const port = {
    close() {},
    postMessage(m) {
      messages.push(m);
      if (m.push || (m.m === 'translate' && hold)) return;
      if (m.m === 'speak') this.onmessage({ data: { i: m.i, pcm: Int16Array.of(123, -456) } });
      this.onmessage({ data: { i: m.i, r: m.m === 'translate' ? 'example' : true } });
    },
  };
  link({ source: window, data: 'jt:engine-port', ports: [port] });
  for (const ev of ['partial', 'piece', 'speech', 'tentative', 'dropped']) ai.on(ev, d => events.push(d));
  const state = {
    set: { volume: 1, dub: 1, micGain: 1 },
    engine: { hear: 'ready', translate: 'ready', speak: 'ready' },
  };
  const track = Object.assign(new EventTarget(), {
    readyState: 'live',
    stop() {
      stopped++;
    },
  });
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const media = {
    async getUserMedia() {
      requested++;
      return stream;
    },
  };
  Object.defineProperty(navigator, 'mediaDevices', { value: media, configurable: true });
  class Node {
    connect(n) {
      return n;
    }
    disconnect() {}
    gain = {};
    port = { close() {} };
    start() {
      played.push(this);
    }
    stop() {
      this.stopped = true;
    }
  }
  globalThis.AudioWorkletNode = class extends Node {
    constructor() {
      super();
      taps++;
    }
  };
  const ctx = {
    destination: { channelCount: 2 },
    currentTime: 0,
    resume() {},
    createMediaStreamSource: () => new Node(),
    createGain: () => new Node(),
    createBufferSource: () => new Node(),
    createBuffer(n, length, rate) {
      assert.equal(rate, 24000);
      const channels = Array.from({ length: n }, () => new Float32Array(length));
      return { duration: length / rate, getChannelData: i => channels[i] };
    },
  };
  const app = {
    ai,
    state,
    mixer: { ctx, ready: Promise.resolve() },
    subscribe(f) {
      notify = f;
      return () => {
        notify = () => {};
      };
    },
  };
  const stop = () => controller.abort();
  return {
    ai,
    events,
    state,
    media,
    stream,
    track,
    played,
    lines,
    messages,
    emit,
    stop,
    start: (yes = true, langs = ['zh', 'en']) =>
      listenTogether(app, langs, yes, controller.signal, l => lines.push(l), stop),
    call() {
      state.call = {};
      notify();
    },
    hold() {
      hold = true;
    },
    stats: () => [requested, taps, stopped],
    piece: (lang, extra = {}) => emit('piece', { stream: messages[0].a.id, text: 'sample', lang, ...extra }),
  };
}

test('no consent, duplicate languages, unavailable models or cloud never request a mic', async () => {
  const f = fixture();
  await assert.rejects(f.start(false));
  await assert.rejects(f.start(true, ['zh', 'zh']));
  f.state.engine.hear = 'loading';
  await assert.rejects(f.start());
  f.state.engine.hear = 'ready';
  f.state.set.cloudSelf = true;
  await assert.rejects(f.start());
  assert.deepEqual(f.stats(), [0, 0, 0]);
  assert.equal(f.messages.length, 0);
});
test('both directions, exactly one audible channel, no call events including late pieces', async () => {
  const f = fixture();
  await f.start();
  assert.equal(f.messages[0].a.expressive, false);
  f.piece('ja');
  f.piece('zh', { weak: ['noise'] });
  f.piece('en', { nonverbal: true });
  assert.equal(f.messages.length, 1);
  for (const [lang, ear] of [
    ['zh', 1],
    ['en', 0],
  ]) {
    f.piece(lang);
    await tick();
    const b = f.played.at(-1).buffer;
    assert.ok(b.getChannelData(ear).some(Boolean));
    assert.ok(!b.getChannelData(1 - ear).some(Boolean));
    assert.equal(f.lines.at(-1).ear, ear);
    assert.equal(f.messages.at(-1).a.lang, ear ? 'en' : 'zh');
    assert.equal(f.messages.at(-1).a.voice, undefined);
    if (ear === 1) {
      f.played[0].onended();
      await tick();
    }
  }
  f.call();
  assert.deepEqual(f.stats(), [1, 1, 1]);
  assert.ok(f.played.at(-1).stopped);
  f.piece('zh');
  assert.deepEqual(f.events, []);
  f.emit('piece', { stream: 'self' });
  assert.equal(f.events.length, 1);
  assert.equal(f.messages.at(-1).m, 'closeStream');
});
test('late microphone permission releases only the isolated track', async () => {
  const f = fixture();
  let release;
  f.media.getUserMedia = () =>
    new Promise(ok => {
      release = ok;
    });
  const pending = f.start();
  await tick();
  f.call();
  release(f.stream);
  await pending;
  assert.deepEqual(f.stats(), [0, 0, 1]);
});
test('engine swap mid-translation cancels playback and never sends to cloud', async () => {
  const f = fixture(),
    cloud = [];
  await f.start();
  f.hold();
  f.piece('zh');
  f.piece('en');
  assert.equal(f.lines.at(-1).warning, undefined);
  await f.ai.useCloud({ postMessage: m => cloud.push(m) });
  await tick();
  assert.deepEqual(f.stats(), [1, 1, 1]);
  assert.throws(() =>
    f.ai.localPair(
      () => {},
      () => {},
      () => {},
    ),
  );
  assert.deepEqual(cloud, []);
  assert.equal(f.played.length, 0);
});
test('disconnected mic stops immediately', async () => {
  const f = fixture();
  await f.start();
  f.track.dispatchEvent(new Event('ended'));
  assert.deepEqual(f.stats(), [1, 1, 1]);
});
test('all eight locales include all pair strings', () => {
  const keys = Object.keys(TEXTS.en).filter(k => k.startsWith('pair.'));
  assert.ok(keys.includes('pair.route') && keys.includes('pair.agree'));
  assert.equal(Object.keys(TEXTS).length, 8);
  for (const texts of Object.values(TEXTS)) for (const key of keys) assert.ok(texts[key]);
});

test('one immediate reply survives, overflow warns, next voice waits for actual playout', async () => {
  const f = fixture();
  await f.start();
  f.piece('zh');
  f.piece('en');
  f.piece('zh', { text: 'extra' });
  assert.equal(f.lines.at(-1).warning, true);
  await tick();
  assert.equal(f.played.length, 1);
  assert.equal(f.messages.filter(m => m.m === 'translate').length, 1);
  f.played[0].onended();
  await tick();
  assert.equal(f.played.length, 2);
  assert.deepEqual(
    f.messages.filter(m => m.m === 'speak').map(m => m.a.lang),
    ['en', 'zh'],
  );
  f.played[1].onended();
  await tick();
  assert.equal(f.lines.at(-1).source, 'extra');
  assert.equal(f.played.length, 2);
  f.stop();
});
test('exit disconnects active sound synchronously and discards the queued reply', async () => {
  const f = fixture();
  await f.start();
  f.piece('zh');
  await tick();
  f.piece('en');
  f.stop();
  assert.equal(f.played[0].stopped, true);
  assert.equal(f.played[0].onended, null);
  await tick();
  assert.equal(f.messages.filter(m => m.m === 'translate').length, 1);
  assert.equal(f.played.length, 1);
});

test('browser bridge cannot start local capture or open a pair stream', async () => {
  const f = fixture();
  window.jt.web = {};
  try {
    await assert.rejects(f.start(), /local-only/);
    assert.deepEqual(f.messages, []);
    assert.deepEqual(f.stats(), [0, 0, 0]);
  } finally {
    delete window.jt.web;
  }
});
