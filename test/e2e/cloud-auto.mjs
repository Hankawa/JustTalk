import fs from 'node:fs';
import http from 'node:http';
import { browse, serve, start, joined, say, ears, heard } from './browser.mjs';
import { startRelay } from '../../relay/server.mjs';
import assert from 'node:assert/strict';
import * as S from '../../dist-server/server.mjs';
import { LAB, sleep } from './lib.mjs';
process.argv.push('--built');
const requests = [];
// After build:web, pass an invented, spoken 16 kHz mono PCM16 WAV. All audio stays on loopback.
const wav = fs.readFileSync(process.argv[2]);
assert.equal(wav.readUInt32LE(24), 16000);
assert.equal(wav.readUInt16LE(22), 1);
assert.equal(wav.readUInt16LE(34), 16);
const pcm = wav.subarray(wav.indexOf('data') + 8);
const clip = Array.from({ length: Math.floor(pcm.length * 0.75) }, (_, i) =>
  pcm.readInt16LE(Math.floor((i * 2) / 3) * 2),
);
let lang = 'zh';
const vendor = http.createServer(async (q, r) => {
  q.resume();
  requests.push(q.url);
  r.end(
    q.url === '/health'
      ? '{"ready":true}'
      : q.url.startsWith('/hear')
        ? JSON.stringify({ text: lang === 'zh' ? '我们明天去公园吧。' : 'That sounds like fun.', lang })
        : q.url === '/translate'
          ? JSON.stringify({ text: lang === 'zh' ? 'Let us go to the park tomorrow.' : '听起来很有趣。' })
          : Buffer.alloc(48000, 32),
  );
});
await new Promise(r => vendor.listen(0, '127.0.0.1', r));
const o = { url: 'http://127.0.0.1:' + vendor.address().port, token: 'test', usdPerSec: 0.001 };
const g = new S.Gateway(new S.Purse(':memory:', { day: 1, month: 10, personDay: 0.5, free: 10, open: true }), {
  ear: () => new S.OwnEar(o),
  minds: [new S.OwnMind(o)],
  mouth: new S.OwnMouth(o),
  ownOnly: true,
  names: 'JustChat community cloud',
});
const relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  srv = await serve({ cloud: g, relays: ['ws://127.0.0.1:' + relay.port] });
let cs = [];
try {
  for (let [name, locale] of [
    ['wx36', 'zh-CN'],
    ['wy36', 'en-US'],
  ]) {
    const c = await browse(name, srv.url, { wav: LAB + '/silence.wav', locale });
    cs.push(c);
    assert.equal(await c.page.locator('main.start .switch').count(), 0);
    await start(c, name);
    await c.page.evaluate(x => {
      window.__clip = { x };
    }, clip);
  }
  let [a, b] = cs;
  const secret = await a.page.evaluate(() => window.__jt.newRoom('Cloud').then(() => window.__jt.state.call.secret));
  await b.page.evaluate(x => window.__jt.join(x, 'Cloud', 'room'), secret);
  await Promise.all(cs.map(c => joined(c, 1)));
  await Promise.all(cs.map(ears));
  await Promise.all(cs.map(c => c.page.locator('.strip.lost .btn.main').waitFor({ timeout: 8000 })));
  assert.deepEqual(requests, []);
  await Promise.all(cs.map(c => c.page.locator('.strip.lost .btn.main').click()));
  for (const c of cs) {
    await c.wait(s => s.cloud?.busy && !s.call.lost, 12000);
    assert.equal(await c.state(s => s.set.cloud), false);
    assert.equal(await c.state(s => s.set.cloudCalls), true);
    lang = c === a ? 'zh' : 'en';
    await say(c, 'x');
    const other = c === a ? b : a;
    await other.wait(s => s.call.lines.some(l => l.out), 12000);
    await other.wait(() => Object.values(window.__n).some(n => n > 0), 4000);
    assert.ok((await heard(other)) > 0);
  }
  const pc = async present =>
    Promise.all(
      cs.map(c =>
        c.page.evaluate(present => {
          const j = window.__jt,
            id = 'f'.repeat(64);
          if (present)
            j.talk.update({
              id,
              connected: true,
              name: 'Lab',
              hears: ['zh'],
              voiceShare: 'all',
              caps: { localFirst: true, power: 3, hear: true, translate: true, speak: true },
            });
          else j.talk.members.delete(id);
          j.lostSoon();
        }, present),
      ),
    );
  await pc(true);
  await Promise.all(cs.map(c => c.wait((s, j) => !j.caps.paid && !s.cloud?.busy, 2400)));
  const n = requests.length;
  await say(a, 'x');
  await sleep(clip.length / 24 + 1600);
  assert.equal(requests.length, n);
  await pc(false);
  await Promise.all(cs.map(c => c.wait(s => s.cloud?.busy, 8000)));
  await b.page.evaluate(() => window.__jt.setSetting({ cloud: false }));
  await b.wait(s => !s.cloud?.busy && !s.cloud?.up);
  await b.page.evaluate(() => window.__jt.hearFirst('zh'));
  await a.wait(s => s.call.people[0].hears[0] === 'zh' && s.cloud?.busy);
  lang = 'zh';
  const m = requests.length;
  await say(a, 'x');
  await a.wait(s => s.call.lines.length >= 3, 12000);
  assert.deepEqual(
    requests.slice(m).filter(x => x !== '/health'),
    ['/hear?langs=zh'],
  );
  console.log('PASS automatic two-way captions and voice, PC takeover and return, opt out, shared-language captions');
} finally {
  for (let c of cs) await c.close();
  await srv.close();
  await relay.close();
  vendor.close();
}
