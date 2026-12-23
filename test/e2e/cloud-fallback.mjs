// Real browser and app. A local relay, simulated peer capability changes and a counting cloud socket.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { serve } from './browser.mjs';
const host = await serve();
let b;
try {
  b = await chromium.launch({
    channel: 'msedge',
    headless: true,
    args: ['--disable-gpu', '--mute-audio', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  });
  const p = await b.newPage({ locale: 'en-US', serviceWorkers: 'block' });
  p.setDefaultTimeout(7000);
  p.on('pageerror', e => console.error(e.message));
  await p.route('**/*', r => (r.request().url().startsWith(host.url) ? r.continue() : r.abort()));
  await p.route('**/config.json', r => r.fulfill({ json: { relays: [host.relayUrl], cloud: { by: 'Lab' } } }));
  const requests = [];
  await p.routeWebSocket('**/cloud', ws => {
    ws.onMessage(m => {
      if (typeof m !== 'string') return;
      const q = JSON.parse(m);
      requests.push(q.t ?? q.m);
      if (q.i) ws.send(JSON.stringify({ i: q.i, r: 'cloud reply' }));
    });
    ws.send(JSON.stringify({ t: 'state', translate: true, hear: true, speak: true, left: 1 }));
  });
  await p.goto(host.url);
  await p.locator('main.start form .btn.main').click();
  await p.waitForFunction(() => window.__jt.state.onboarded);
  assert.equal(await p.evaluate(() => window.__jt.state.set.translationMode), 'sentence');
  await p.evaluate(() => window.__jt.setSetting({ translationMode: 'stream' }));
  await p.reload();
  await p.waitForFunction(() => window.__jt?.state.onboarded);
  assert.equal(await p.evaluate(() => window.__jt.state.set.translationMode), 'stream');
  await p.evaluate(() => window.__jt.setSetting({ translationMode: 'sentence' }));
  await p.reload();
  await p.waitForFunction(() => window.__jt?.state.onboarded);
  assert.equal(await p.evaluate(() => window.__jt.state.set.translationMode), 'sentence');
  await p.evaluate(() => {
    const j = window.__jt;
    j.setSetting({ sounds: false, cloud: true, meaningTold: true, learnTold: true });
    j.setProfile({ hears: ['en'] });
  });
  await p.waitForFunction(() => window.__jt.state.cloud?.up);
  await p.evaluate(() => window.__jt.newRoom('Lab'));
  await p.waitForFunction(() => window.__jt.talk?.members.size);
  await p.evaluate(() => {
    const j = window.__jt;
    if (j.talk.streaming || j.card().streamVoice !== 0) throw Error('sentence preference was lost');
    j.setSetting({ translationMode: 'stream' });
    if (!j.talk.streaming || j.card().streamVoice !== 1) throw Error('stream preference not applied');
  });
  const peer = translate =>
    p.evaluate(translate => {
      const j = window.__jt,
        id = 'a'.repeat(64);
      j.talk.update({
        id,
        connected: true,
        name: 'Peer',
        hears: ['zh'],
        voiceShare: 'all',
        caps: { localFirst: true, power: 3, hear: true, translate, speak: false },
      });
      j.lostSoon();
    }, translate);
  await peer(true);
  await p.evaluate(() => {
    const j = window.__jt;
    j.lookAround();
    if (j.state.call.via?.length) throw Error('idle plan reported as work');
    const id = 'a'.repeat(64);
    const send = m => j.onPeer(id, { u: 1, q: 0, ...m });
    j.mesh.ev.join(id);
    j.talk.update({
      id,
      connected: true,
      name: 'Peer',
      hears: ['zh'],
      voiceShare: 'all',
      caps: { localFirst: true, power: 3, hear: true, translate: true, speak: false },
    });
    send({ t: 'part', lang: 'zh', text: '试试' });
    send({ t: 'draft', s: id, sl: 'zh', lang: 'en', src: '试试', text: 'Try it' });
  });
  await p.locator('.said.live .bub p').filter({ hasText: 'Try it' }).waitFor();
  await p.evaluate(() => {
    const j = window.__jt,
      id = 'a'.repeat(64);
    if (j.state.call.via?.length) throw Error('preview reported as work');
    j.onPeer(id, { t: 'part', u: 1, q: 0, lang: 'zh', text: '试试看' });
    j.onPeer(id, { t: 'draft', s: id, u: 1, q: 0, sl: 'zh', lang: 'en', src: '试试看', text: 'Give it a try' });
  });
  await p.locator('.said.live .bub p').filter({ hasText: 'Give it a try' }).waitFor();
  await p.evaluate(() => {
    const j = window.__jt,
      id = 'a'.repeat(64);
    j.talk.remote({ s: id, u: 1, q: 0, sl: 'zh', lang: 'en', src: '试试看', text: 'Try it out' }, id);
  });
  await p.locator('.said:not(.live) .bub p').filter({ hasText: 'Try it out' }).waitFor();
  await p.waitForFunction(() => window.__jt.state.call.via?.length === 1);
  assert.ok(!requests.includes('warm'));
  await p.evaluate(() => {
    const j = window.__jt,
      id = 'a'.repeat(64),
      text = '这是一条普通的实验消息';
    j.putDm(id, { id: 'fixture', mine: false, text, at: Date.now() });
    const send = j.signal.send.bind(j.signal);
    j.signal.send = (to, d, ...args) =>
      d.t === 'trq' ? j.gotOut(to, { id: d.id, out: 'computer reply' }) : send(to, d, ...args);
    j.catchUp();
  });
  await p.waitForFunction(() => window.__jt.state.dms['a'.repeat(64)].some(x => x.out === 'computer reply'));
  assert.ok(!requests.includes('translate'));
  await p.evaluate(() => {
    const j = window.__jt,
      author = 'a'.repeat(64);
    j.signal.send = () => {};
    j.putDm(author, { id: 'late', mine: false, text: '没有收到对方的翻译结果', at: Date.now() });
    j.catchUp();
  });
  await p.waitForFunction(() => window.__jt.state.dms['a'.repeat(64)].some(x => x.out === 'cloud reply'));
  assert.equal(requests.filter(x => x === 'translate').length, 1);
  await peer(false);
  await p.waitForFunction(() => window.__jt.caps.paid);
  assert.ok(requests.includes('warm'));
  await peer(true);
  await p.waitForFunction(() => !window.__jt.caps.paid && !window.__jt.state.cloud.busy, null, { timeout: 1400 });
  console.log('PASS captions-only peer, text reply, automatic fallback and shutdown', requests);
} finally {
  await b?.close();
  await host.close();
}
