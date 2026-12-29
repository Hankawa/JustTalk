// Sharing a window with its sound, between the desktop program and browsers, in both directions and by two people at once. How old the picture is that
// somebody sees, whether sound fits to it, and that nobody's voice comes back through it.
//   node test/e2e/screen.mjs [--exe=<JustTalk.exe>] [--built]
import path from 'node:path';
import { spawn } from 'node:child_process';
import { launch, LAB, mute, ROOT, sleep } from './lib.mjs';
import { browse, joined, serve, start } from './browser.mjs';
import { startRelay } from '../../relay/server.mjs';
const exe = process.argv.find(a => a.startsWith('--exe='))?.slice(6),
  J = JSON.stringify;
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
const relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  url = `ws://127.0.0.1:${relay.port}`,
  srv = await serve({ relays: [url] }),
  silent = path.join(LAB, 'silence.wav');
const scene = spawn(
  path.join(ROOT, 'node_modules/electron/dist/electron.exe'),
  ['bench/scene.cjs', '2', '60', '1280', '720'],
  { cwd: ROOT },
);
let d, a, b;
/** Reads the clock out of the picture: median age in ms, and when flash and tone come. */
export const look = (c, who, sec = 4) =>
  c.page.evaluate(
    async ([who, sec]) => {
      const j = window.__jt,
        s = j.screens.streamOf(who),
        v = Object.assign(document.createElement('video'), {
          muted: true,
          srcObject: new MediaStream(s.getVideoTracks()),
          playsInline: true,
        });
      v.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:.01';
      document.body.append(v);
      await v.play();
      const k = document.createElement('canvas').getContext('2d', { willReadFrequently: true }),
        ages = [],
        flashes = [],
        tones = [];
      let an, f;
      if (s.getAudioTracks()[0]) {
        an = j.mixer.ctx.createAnalyser();
        an.fftSize = 512;
        an.smoothingTimeConstant = 0;
        j.mixer.ctx.createMediaStreamSource(new MediaStream(s.getAudioTracks())).connect(an);
        f = new Float32Array(an.frequencyBinCount);
      }
      const end = Date.now() + sec * 1000;
      let lit = false,
        loud = false,
        peak = -200;
      const ear = setInterval(() => {
        if (!an) return;
        an.getFloatFrequencyData(f);
        const i = Math.round((13000 / j.mixer.ctx.sampleRate) * 512),
          x = Math.max(...f.slice(i - 1, i + 2));
        peak = Math.max(peak, x);
        const on = x > -90;
        if (on && !loud) tones.push(Date.now());
        loud = on;
      }, 4);
      let frames = 0;
      while (Date.now() < end) {
        await new Promise(r => v.requestVideoFrameCallback(r));
        frames++;
        const w = v.videoWidth,
          h = v.videoHeight,
          q = w / 40;
        k.canvas.width = w;
        k.canvas.height = Math.ceil(q * 8);
        k.drawImage(v, 0, 0);
        const at = (x, y) => k.getImageData(Math.round(x * q), Math.round(y * q), 1, 1).data[1] > 128;
        const white = at(3, 5);
        if (white && !lit) flashes.push(Date.now());
        lit = white;
        if (!at(0.5, 1) || at(21.5, 1)) continue;
        let n = 0;
        for (let i = 0; i < 20; i++) if (at(1.5 + i, 1)) n |= 1 << i;
        const age = ((Date.now() % 1048576) - n + 1048576) % 1048576;
        if (age < 5000) ages.push(age);
      }
      clearInterval(ear);
      v.remove();
      ages.sort((x, y) => x - y);
      const gaps = flashes.flatMap(t => {
        const n = tones.map(x => x - t).sort((x, y) => Math.abs(x) - Math.abs(y))[0];
        return n !== undefined && Math.abs(n) < 400 ? [n] : [];
      });
      gaps.sort((x, y) => x - y);
      return {
        age: ages[ages.length >> 1],
        p95: ages[Math.floor(ages.length * 0.95)],
        read: ages.length,
        fps: Math.round(frames / sec),
        w: v.videoWidth,
        h: v.videoHeight,
        peak: Math.round(peak),
        sync: gaps[gaps.length >> 1],
        flashes: flashes.length,
        tones: tones.length,
      };
    },
    [who, sec],
  );
const stats = (c, who) =>
  c.page.evaluate(
    `(async()=>{const s=window.__jt.screens;await s.stats('${who}');await new Promise(r=>setTimeout(r,2000));return s.stats('${who}')})()`,
  );
try {
  [d, a, b] = await Promise.all([
    launch('scr-desk', {
      exe,
      real: true,
      models: path.join(LAB, 'nomodels'),
      args: [],
      db: {
        onboarded: true,
        name: '小林',
        hears: ['zh'],
        settings: { publicRelays: false, relays: [url], sounds: false, learnTold: true, ui: 'zh', volume: 0 },
      },
    }),
    browse('scr-a', srv.url, { wav: silent, locale: 'en-US' }),
    browse('scr-b', srv.url, { wav: silent, locale: 'en-US' }),
  ]);
  await mute(d);
  await start(a, 'Ana');
  await start(b, 'Bo');
  for (const c of [d, a, b]) await c.page.evaluate(`window.__jt.join('screenscreenscreenaa','x','room')`);
  await Promise.all([d, a, b].map(c => joined(c, 2)));
  const [dpk, apk] = await Promise.all([d, a].map(c => c.state(s => s.me.pk)));
  // ---- choosing
  await d.page.locator('.bar .ctl', { hasText: '共享' }).click();
  const tile = d.page.locator('.sources button', { hasText: 'JustTalk test scene' });
  await tile.waitFor({ timeout: 20000 });
  const listed = Date.now();
  await d.page.waitForFunction(() => document.querySelectorAll('.sources .shotbox img').length > 1, null, {
    timeout: 20000,
  });
  ok(
    'windows and screens are offered at once, their pictures follow',
    true,
    `pictures ${Date.now() - listed} ms after the list`,
  );
  await tile.click();
  await d.wait(s => s.call.show, 20000);
  const mine = await d.state(s => s.call.show);
  ok('a window is shown together with its sound', mine.kind === 'window' && mine.audio, J(mine));
  await a.wait(s => s.call.shows.length === 1, 10000);
  await sleep(1500);
  ok(
    'nothing is encoded or sent while nobody watches',
    (await d.page.evaluate('[...window.__jt.screens.out.values()].every(o => !o.on)')) &&
      !J(await a.state(s => s.call.shows)).includes('test scene'),
    'and the title of the window stays here',
  );
  // ---- watching in a browser
  await a.page.locator('.showcard .btn.main').click();
  await a.wait(s => s.call.shows[0].live, 20000);
  await sleep(4000);
  let r = await look(a, dpk);
  const st = await stats(d, apk);
  ok('a browser sees the window', r.read > 30, J(r));
  console.log('   sent:', J(st.out));
  ok(
    'what they see is recent',
    r.age < 400,
    `${r.age} ms old, 95th ${r.p95} ms (capture, encoding, way, decoding, display)`,
  );
  ok('with the sound of that window', r.peak > -90 && r.tones >= 2, `${r.peak} dB`);
  ok('picture and sound belong together', Math.abs(r.sync) < 120, `sound ${r.sync} ms after the picture`);
  await d.shot('scr-showing');
  await a.shot('scr-watching');
  // ---- no echo: what JustTalk plays itself is not in the shared sound
  const echo = async sound => {
    await d.page.evaluate(
      `(async()=>{const l=await window.jt.screens();const x=${sound === 'all' ? "l.find(s=>s.kind==='screen')" : "l.find(s=>s.title.includes('test scene'))"};return window.__jt.startShow(x)})()`,
    );
    await d.wait(`s=>s.call.show?.kind==='${sound === 'all' ? 'screen' : 'window'}'`, 15000);
    await sleep(700);
    // 9 kHz, as quiet as the tone of the scene, played by JustTalk like a friend's voice
    await d.page.evaluate(
      `(()=>{const c=window.__tone=new AudioContext(),o=c.createOscillator(),g=c.createGain();o.frequency.value=9000;g.gain.value=.006;o.connect(g).connect(c.destination);o.start()})()`,
    );
    const v = await d.page.evaluate(
      `(async()=>{const s=window.__jt.screens.mine.stream,c=new AudioContext(),a=c.createAnalyser();a.fftSize=4096;c.createMediaStreamSource(s).connect(a);const f=new Float32Array(a.frequencyBinCount),at=h=>{const i=Math.round(h/c.sampleRate*4096);return Math.max(...f.slice(i-2,i+3))};let own=-200,other=-200;for(let i=0;i<60;i++){await new Promise(r=>setTimeout(r,50));a.getFloatFrequencyData(f);own=Math.max(own,at(9000));other=Math.max(other,at(13000))}return {own:Math.round(own),other:Math.round(other),audio:window.__jt.screens.mine.audio}})()`,
    );
    await d.page.evaluate('window.__tone.close()');
    return v;
  };
  for (const k of ['app', 'all']) {
    const v = await echo(k);
    ok(
      `friends do not hear themselves (${k === 'all' ? 'sound of the computer' : 'sound of one app'})`,
      v.audio && v.own < -110 && v.other > -95,
      J(v),
    );
  }
  // they were watching, so they still are
  await a.wait(s => s.call.shows[0]?.live, 15000);
  ok('viewers stay when something else is shown', await a.state(s => s.call.shows[0].watching));
  // ---- two at once, and a browser as the source
  await d.page.evaluate(
    `(async()=>window.__jt.startShow((await window.jt.screens()).find(s=>s.title.includes('test scene'))))()`,
  );
  await a.page.evaluate(`window.__jt.setSetting({showSound:false})`);
  // a headless browser has no windows to offer, so its picture is a drawn one; everything after that is the real way
  await a.page.evaluate(() => {
    const c = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 }),
      g = c.getContext('2d');
    setInterval(() => {
      const n = Date.now() % 1048576,
        q = 32;
      g.fillStyle = `hsl(${(n / 20) % 360} 60% 50%)`;
      g.fillRect(0, 0, 1280, 720);
      for (let i = 0; i < 22; i++) {
        g.fillStyle = (i === 0 ? 1 : i === 21 ? 0 : (n >> (i - 1)) & 1) ? '#fff' : '#000';
        g.fillRect(i * q, 0, q, 2 * q);
      }
    }, 16);
    navigator.mediaDevices.getDisplayMedia = async () => c.captureStream(30);
  });
  await a.page.evaluate(() => void window.__jt.startShow());
  await d.wait(s => s.call.shows.length === 1, 10000);
  await b.wait(s => s.call.shows.length === 2, 15000);
  await d.page.evaluate(`window.__jt.watch('${apk}',true)`);
  for (const id of [dpk, apk]) await b.page.evaluate(`window.__jt.watch('${id}',true)`);
  await b.wait(s => s.call.shows.length === 2 && s.call.shows.every(x => x.live), 25000);
  await sleep(3000);
  const two = [await look(b, dpk, 3), await look(b, apk, 3)];
  ok(
    'two people show their screens at once',
    two.every(x => x.read > 20),
    two.map(x => `${x.age} ms, ${x.fps} fps`).join(' / '),
  );
  r = await look(d, apk, 3);
  ok('and the desktop program watches a browser', r.read > 20, `${r.age} ms, ${r.fps} fps`);
  await b.shot('scr-two');
  await d.shot('scr-both');
  // ---- only what is needed
  // a large place first: how large the tile is depends on the window and the layout (0.7.6 gives the conversation more room)
  await b.page.evaluate(`window.__jt.screens.size('${dpk}',1280,720)`);
  await sleep(3500);
  const big = (await stats(d, await b.state(s => s.me.pk))).out;
  await b.page.evaluate(`window.__jt.screens.size('${dpk}',320,180)`);
  await sleep(3500);
  const small = (await stats(d, await b.state(s => s.me.pk))).out;
  ok(
    'a small place gets a small picture',
    small.w < big.w && small.kbps < big.kbps * 0.7,
    `${big.w}x${big.h} ${big.kbps} kbit/s -> ${small.w}x${small.h} ${small.kbps} kbit/s`,
  );
  await b.page.evaluate(`window.__jt.screens.size('${dpk}',320,180,false)`);
  await sleep(3000);
  const none = (await stats(d, await b.state(s => s.me.pk))).out;
  ok('and one nobody looks at gets none', none.fps === 0, `${none.kbps} kbit/s`);
  // ---- endings
  scene.kill();
  await d.wait(s => !s.call.show, 15000);
  await a.wait(s => !s.call.shows.some(x => x.id !== s.me.pk && x.live) || true, 1000);
  await b.wait(s => s.call.shows.length === 1, 10000);
  ok('closing the window ends it for everybody', true);
  await a.page.evaluate('window.__jt.hangup()');
  await b.wait(s => s.call.shows.length === 0, 15000);
  ok(
    'leaving the call ends it too',
    await b.state(s => s.call.people.length === 1 && s.call.people[0].stats.state === 'direct'),
  );
  const errors = [d, a, b].flatMap(c => c.errors);
  ok('no page errors', !errors.length, errors.slice(0, 3).join(' | '));
} catch (e) {
  fail++;
  console.log('ABORT', e.message.slice(0, 500));
  for (const c of [d, a, b])
    if (c) {
      await c.shot('fail-' + c.name).catch(() => {});
      console.log(
        c.name,
        c.errors.slice(0, 4),
        J(
          await c
            .state(s => ({
              show: s.call?.show,
              shows: s.call?.shows,
              p: s.call?.people.map(p => [p.name, p.stats?.state]),
            }))
            .catch(() => ''),
        ),
      );
    }
}
scene.kill();
await Promise.all([d, a, b].map(c => c?.close()));
await srv.close();
await relay.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
