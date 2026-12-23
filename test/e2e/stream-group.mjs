// Invented speech. Real browser mesh and Opus, deterministic local-engine stand-in on one peer.
import assert from 'node:assert/strict';
import { serve, browse, start, joined, ears, heard } from './browser.mjs';
const host = await serve(),
  clients = [];
try {
  for (const [i, lang] of ['en', 'zh', 'zh', 'ja'].entries()) {
    const c = await browse('stream-group-' + i, host.url);
    clients.push(c);
    await start(c, 'Test ' + i);
    await c.page.evaluate(
      ({ lang, i }) => {
        const j = window.__jt;
        j.setProfile({ hears: [lang] });
        j.setSetting({ aloud: true, cloud: false, translationMode: i === 2 ? 'sentence' : 'stream' });
      },
      { lang, i },
    );
  }
  const [a, b, c, d] = clients;
  const room = await a.page.evaluate(async () => {
    const j = window.__jt;
    await j.newRoom('Local test');
    return j.state.call.secret;
  });
  for (const x of [b, c, d]) await x.page.evaluate(s => window.__jt.join(s, 'Local test', 'room'), room);
  await Promise.all(clients.map(x => joined(x, 3, 18000)));
  for (const x of [b, c, d]) await ears(x);
  await a.page.evaluate(() => {
    const j = window.__jt,
      t = j.talk;
    const caps = { power: 3, translate: true, hear: true, speak: true, writes: ['zh', 'ja'], says: ['zh', 'ja'] };
    t.update({ ...t.members.get(t.me), caps });
    j.mesh.sendAll({ ...j.card(), caps });
    window.__voices = [];
    t.ai.preview = t.ai.translate = async (s, l) =>
      l === 'zh' ? '灯都灭了，所以我点了蜡烛。' : '電気が消えたので、ろうそくをつけた。';
    t.ai.speakLocal = t.ai.speak = async (r, cb) => {
      window.__voices.push([r.lang, r.text]);
      cb(Int16Array.from({ length: 12000 }, (_, i) => Math.sin(0.12 * i) * 9000));
      return { seconds: 0.5 };
    };
  });
  await a.page.waitForFunction(() => window.__jt.talk.streamPeers.size === 2, null, { timeout: 4000 });
  for (const text of ['The lights went out, so I', 'The lights went out, so I lit a candle']) {
    await a.page.evaluate(text => {
      const t = window.__jt.talk;
      t.partial(t.me, { uid: 137, seq: 0, lang: 'en', text });
    }, text);
  }
  const received = (x, n) =>
    x.page.waitForFunction(n => Object.values(window.__n).reduce((s, x) => s + x, 0) >= n, n, { timeout: 4500 });
  await Promise.all([received(b, 8000), received(d, 8000)]);
  assert.equal(await heard(c), 0);
  await a.page.evaluate(() => {
    const t = window.__jt.talk;
    t.piece(t.me, { uid: 137, seq: 0, lang: 'en', text: 'The lights went out, so I lit a candle.', sec: 4, mood: 0 });
  });
  await Promise.all([received(b, 22000), received(c, 11000), received(d, 22000)]);
  const durations = await Promise.all([b, c, d].map(heard));
  console.log('decoded seconds', durations);
  durations.forEach((n, i) => assert.ok(Math.abs(n - [1, 0.5, 1][i]) < 0.06));
  assert.equal(await a.page.evaluate(() => window.__voices.length), 5);
  // The previously sentence-only browser switches in place. Another browser
  // speaks; the first peer now recognises on behalf of this new speaker.
  await c.page.evaluate(() => window.__jt.setSetting({ translationMode: 'stream' }));
  await a.page.waitForFunction(() => window.__jt.talk.streamPeers.size === 3, null, { timeout: 4500 });
  for (const x of [b, c, d])
    await x.page.evaluate(() => {
      window.__n = {};
    });
  const speaker = await d.state(s => s.me.pk);
  await a.page.evaluate(speaker => {
    const t = window.__jt.talk;
    window.__voices = [];
    window.__put = (text, final) => {
      const p = { uid: 138, seq: 0, lang: 'ja', text, sec: 5, mood: 0 };
      if (final) t.piece(speaker, p);
      else t.partial(speaker, p);
    };
    window.__put('電気が消えたので、私は');
  }, speaker);
  await a.page.evaluate(() => window.__put('電気が消えたので、私はろうそくを'));
  await Promise.all([received(b, 8000), received(c, 8000)]);
  await a.page.evaluate(() => window.__put('電気が消えたので、私はろうそくをつけた。', true));
  await Promise.all([received(b, 22000), received(c, 22000)]);
  assert.equal(await heard(d), 0);
  assert.deepEqual(await a.page.evaluate(() => window.__voices.filter(([l]) => l === 'zh').map(v => v[1])), [
    '灯都灭了，',
    '所以我点了蜡烛。',
  ]);
  assert.deepEqual(
    clients.flatMap(x => x.errors),
    [],
  );
} finally {
  await Promise.all(clients.map(x => x.close()));
  await host.close();
}
