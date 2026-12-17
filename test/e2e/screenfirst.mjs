// How long from "watch" to the first picture, and where the time goes: asking, the offer, connecting, the first frame decoded and shown.
//   node test/e2e/screenfirst.mjs [--exe=<JustTalk.exe>] [--built] [--fps=60] [--times=3]
// The desktop program shows a window of bench/scene.cjs; a browser watches it, stops, and watches again. All on one computer: no network delay.
import path from 'node:path';
import { spawn } from 'node:child_process';
import { launch, LAB, mute, ROOT, sleep } from './lib.mjs';
import { browse, joined, serve, start } from './browser.mjs';
import { startRelay } from '../../relay/server.mjs';
const arg = k => process.argv.find(a => a.startsWith(`--${k}=`))?.slice(k.length + 3),
  exe = arg('exe'),
  fps = arg('fps') ?? '60',
  times = +(arg('times') ?? 3);
const relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  url = `ws://127.0.0.1:${relay.port}`,
  srv = await serve({ relays: [url] }),
  silent = path.join(LAB, 'silence.wav');
const scene = spawn(
  path.join(ROOT, 'node_modules/electron/dist/electron.exe'),
  ['bench/scene.cjs', '1', fps, '1280', '720'],
  { cwd: ROOT },
);
/** Marks on both sides, in Date.now() of this computer, so that the two processes can be put side by side. */
const probeSharer = c =>
  c.page.evaluate(() => {
    const sc = window.__jt.screens,
      t = (window.__t = {}),
      mark = k => (t[k] ??= Date.now()),
      handle = sc.handle.bind(sc),
      send = sc.io.send;
    window.__reset = () => {
      for (const k of Object.keys(t)) delete t[k];
    };
    sc.handle = (from, m) => {
      if (m?.t === 'swant' && !m.off) mark('swant');
      if (m?.t === 'ssdp' && m.k === 'answer') mark('answer-in');
      return handle(from, m);
    };
    sc.io.send = (to, m) => {
      if (m?.t === 'ssdp') mark('offer-out');
      return send.call(sc.io, to, m);
    };
    const feed = sc.mine?.feed;
    if (feed) {
      const want = feed.want.bind(feed);
      feed.want = (w, h, f) => {
        if (w) mark('want');
        return want(w, h, f);
      };
    }
    setInterval(async () => {
      for (const o of sc.out.values()) {
        if (o.pc.connectionState === 'connected') mark('connected-out');
        const s = await o.pc.getStats();
        s.forEach(v => {
          if (v.type === 'outbound-rtp' && v.kind === 'video' && v.framesEncoded > 0) mark('encoded');
          if (v.type === 'outbound-rtp' && v.kind === 'video' && v.framesSent > 0) mark('sent');
        });
      }
    }, 5);
    return !!feed;
  });
const watchOnce = async (a, who) => {
  await a.page.evaluate(who => {
    const sc = window.__jt.screens,
      t = (window.__t = {}),
      mark = k => (t[k] ??= Date.now());
    if (!window.__hooked) {
      window.__hooked = true;
      const handle = sc.handle.bind(sc),
        send = sc.io.send;
      sc.handle = (from, m) => {
        if (m?.t === 'ssdp' && m.k === 'offer') window.__t && (window.__t.offer ??= Date.now());
        return handle(from, m);
      };
      sc.io.send = (to, m) => {
        if (m?.t === 'swant' && !m.off) window.__t && (window.__t.ask ??= Date.now());
        if (m?.t === 'ssdp') window.__t && (window.__t.answer ??= Date.now());
        return send.call(sc.io, to, m);
      };
    }
    let v;
    window.__poll = setInterval(async () => {
      const x = sc.in.get(who);
      if (x?.pc && ['connected', 'completed'].includes(x.pc.iceConnectionState)) mark('ice');
      if (x?.pc?.connectionState === 'connected') mark('connected');
      if (x?.pc) {
        const s = await x.pc.getStats();
        s.forEach(r => {
          if (r.type === 'inbound-rtp' && r.kind === 'video' && r.framesDecoded > 0) mark('decoded');
          if (r.type === 'inbound-rtp' && r.kind === 'video' && r.bytesReceived > 0) mark('bytes');
        });
      }
      if (x?.stream && !v) {
        mark('track');
        v = Object.assign(document.createElement('video'), {
          muted: true,
          srcObject: new MediaStream(x.stream.getVideoTracks()),
          playsInline: true,
        });
        v.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:.01';
        document.body.append(v);
        v.requestVideoFrameCallback(() => mark('frame'));
        void v.play();
      }
    }, 5);
  }, who);
  const t0 = Date.now();
  await a.page.locator('.showcard .btn.main').first().click();
  for (let i = 0; i < 300; i++) {
    if (await a.page.evaluate('!!window.__t.frame')) break;
    await sleep(50);
  }
  await sleep(300);
  const t = await a.page.evaluate('clearInterval(window.__poll), window.__t');
  return { t0, t };
};
let d, a;
try {
  [d, a] = await Promise.all([
    launch('sf-desk', {
      exe,
      real: true,
      models: path.join(LAB, 'nomodels'),
      db: {
        onboarded: true,
        name: '小林',
        hears: ['zh'],
        settings: { publicRelays: false, relays: [url], sounds: false, learnTold: true, ui: 'zh', volume: 0 },
      },
    }),
    browse('sf-a', srv.url, { wav: silent, locale: 'en-US' }),
  ]);
  await mute(d);
  await start(a, 'Ana');
  for (const c of [d, a]) await c.page.evaluate(`window.__jt.join('screenfirstscreenfi','x','room')`);
  await Promise.all([d, a].map(c => joined(c, 1)));
  const dpk = await d.state(s => s.me.pk);
  // every message about pictures, both ways, from before anything is shown
  for (const c of [d, a])
    await c.page.evaluate(() => {
      const sc = window.__jt.screens,
        log = (window.__log = []),
        h = sc.handle.bind(sc),
        send = sc.io.send;
      sc.handle = (f, m) => (
        log.push([Date.now(), 'in', m.t, m.k ?? (m.pre ? 'pre' : (m.on ?? m.off ?? ''))]),
        h(f, m)
      );
      sc.io.send = (to, m) => (
        log.push([Date.now(), 'out', m.t, m.k ?? (m.pre ? 'pre' : (m.on ?? m.off ?? ''))]),
        send.call(sc.io, to, m)
      );
    });
  const s0 = Date.now();
  await d.page.locator('.bar .ctl', { hasText: '共享' }).click();
  const tile = d.page.locator('.sources button', { hasText: 'JustTalk test scene' });
  await tile.waitFor({ timeout: 20000 });
  const s1 = Date.now();
  await tile.click();
  await d.wait(s => s.call.show, 20000);
  const s2 = Date.now();
  await a.wait(s => s.call.shows.length === 1, 10000);
  const s3 = Date.now();
  console.log(
    `sharing: list of windows ${s1 - s0} ms, chosen to shown ${s2 - s1} ms, the others know ${s3 - s2} ms later`,
  );
  await sleep(2000);
  for (const [n, c] of [
    ['desk', d],
    ['web', a],
  ])
    console.log(
      n,
      (await c.page.evaluate('window.__log')).map(x => `${x[0] - s2} ${x.slice(1).join(':')}`).join(' | '),
    );
  console.log('native capture:', await probeSharer(d));
  for (let i = 0; i < times; i++) {
    await d.page.evaluate('window.__reset()');
    const { t0, t } = await watchOnce(a, dpk),
      ts = await d.page.evaluate('window.__t'),
      all = { ...t, ...Object.fromEntries(Object.entries(ts).map(([k, v]) => ['>' + k, v])) };
    console.log(
      `watch ${i + 1}: ` +
        Object.entries(all)
          .sort((x, y) => x[1] - y[1])
          .map(([k, v]) => `${k} ${v - t0}`)
          .join(', '),
    );
    await a.page.locator('.showcard .btn, .watch .btn, [aria-label="Stop watching"]').first().isVisible();
    await a.page.evaluate(who => window.__jt.screens.leave(who), dpk);
    await sleep(3000);
  }
} catch (e) {
  console.log('ABORT', e.message.slice(0, 500));
}
scene.kill();
await Promise.all([d, a].map(x => x?.close()));
await srv.close();
await relay.close();
process.exit(0);
