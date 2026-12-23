// Invented input; the clients, WebRTC, Opus and audio clock are real. No model downloads.
import assert from 'node:assert/strict';
import path from 'node:path';
import { launch, LAB } from './lib.mjs';
import { serve, browse, start, joined } from './browser.mjs';
const host = await serve();
let a, b;
try {
  a = await launch('legacy-call-desktop', {
    models: path.join(LAB, 'e2e', 'legacy-call-desktop', 'empty'),
    args: ['--mute-audio', '--disable-gpu'],
    db: {
      onboarded: true,
      name: 'Desk',
      hears: ['ja'],
      settings: { ui: 'en', publicRelays: false, relays: [host.relayUrl], cloud: false, sounds: false },
    },
  });
  b = await browse('legacy-call-browser', host.url, {
    init: () => {
      Object.defineProperty(navigator, 'languages', { get: () => ['zh-Hans-CN', 'en-US'] });
    },
  });
  assert.equal(await b.state(s => s.set.ui), 'zh');
  await start(b, 'Listener');
  await b.page.evaluate(() => {
    const j = window.__jt;
    j.setProfile({ hears: ['zh'] });
    j.setSetting({ cloud: false, aloud: true, ui: 'ja' });
  });
  await b.page.waitForFunction(() => document.documentElement.lang.startsWith('ja'), null, { timeout: 3000 });
  await b.page.waitForTimeout(350);
  await b.page.reload();
  await b.page.waitForFunction(() => window.__jt?.state.booted);
  assert.equal(await b.state(s => s.set.ui), 'ja');
  const room = await a.page.evaluate(async () => {
    const j = window.__jt;
    await j.newRoom('Test');
    return j.state.call.secret;
  });
  for (const round of [1, 2]) {
    await b.page.evaluate(s => window.__jt.join(s, 'Test', 'room'), room);
    await Promise.all([joined(a, 1, 18000), joined(b, 1, 18000)]);
    await b.page.evaluate(() => {
      const j = window.__jt;
      if (j.talk.streaming || j.card().streamVoice) throw Error('expected sentence');
      window.events = [];
      j.mixer.onFirst = (_, clip, x) => window.events.push([clip, x.waitMs, x.leadMs]);
    });
    await a.page.evaluate(async uid => {
      const j = window.__jt,
        t = j.talk;
      if (t.streaming || t.streamPeers.size) throw Error('unexpected streaming');
      const caps = { power: 3, translate: true, hear: true, speak: true, writes: ['zh'], says: ['zh'] };
      t.update({ ...t.members.get(t.me), caps });
      j.mesh.sendAll({ ...j.card(), caps });
      window.calls = [];
      t.ai.preview = async () => '灯都灭了，所以我点了蜡烛。';
      t.ai.translate = async s => (s.startsWith('電') ? '灯都灭了。' : '我点了蜡烛。');
      t.ai.speakLocal = async () => {
        window.calls.push('early');
        throw Error('early');
      };
      t.ai.speak = async (r, cb) => {
        window.calls.push(r.text);
        cb(Int16Array.from({ length: 12000 }, (_, i) => 9000 * Math.sin(0.1 * i)));
        return { seconds: 0.5 };
      };
      const p = { uid, seq: 0, lang: 'ja', sec: 2, mood: 0 };
      for (const text of ['電気が消えたので、私は', '電気が消えたので、私はろうそくを']) {
        t.partial(t.me, { ...p, text });
        await new Promise(r => setTimeout(r, 20));
      }
      window.commit = () => {
        for (const [seq, text] of ['電気が消えた。', 'ろうそくをつけた。'].entries()) {
          t.piece(t.me, { ...p, seq, text });
          t.piece(t.me, { ...p, seq, text });
        }
      };
    }, round);
    assert.deepEqual(await a.page.evaluate(() => window.calls), []);
    await a.page.evaluate(() => window.commit());
    await b.page.waitForFunction(() => window.events.length >= 2, null, { timeout: 5000 });
    await b.page.waitForFunction(
      () => !window.__jt.mixer.playingLines().size && [...window.__jt.mixer.voices.values()].every(v => !v.nodes.size),
      null,
      { timeout: 5000 },
    );
    const events = await b.page.evaluate(() => window.events);
    console.log(round, events);
    assert.deepEqual(
      events.map(e => e[0]),
      [`r${round}:0`, `r${round}:1`],
    );
    assert.deepEqual(await a.page.evaluate(() => window.calls), ['灯都灭了。', '我点了蜡烛。']);
    await b.page.evaluate(() => window.__jt.hangup());
    await a.page.waitForFunction(() => !window.__jt.state.call?.people.length, null, { timeout: 5000 });
  }
  assert.deepEqual([...a.errors, ...b.errors], []);
} finally {
  await b?.close();
  await a?.close();
  await host.close();
}
