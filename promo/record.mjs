// Records the promotional video's call: real programs, a real call, translated and spoken live. Only the people are made up (promo/cast.ts).
// Every window is filmed on its own (Chromium's screencast: sharp frames with their times) and its sound is taken where it leaves the program, so
// that promo/compose.mjs can show and play any of them. Nothing is sped up; waiting between lines is decided by what really arrived.
//   node --experimental-strip-types promo/cast.ts      (once)
//   node promo/record.mjs [--take=name]               -> .lab/promo/takes/<name>/
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { devices } from 'playwright';
import { launch, LAB, sleep } from '../test/e2e/lib.mjs';
import { browse, serve } from '../test/e2e/browser.mjs';
import { startRelay } from '../relay/server.mjs';

const take =
    process.argv.find(a => a.startsWith('--take='))?.slice(7) ??
    new Date().toISOString().slice(0, 16).replace(/[-:T]/g, ''),
  OUT = path.join(LAB, 'promo', 'takes', take),
  cast = JSON.parse(fs.readFileSync(path.join(LAB, 'promo', 'cast.json'), 'utf8')),
  J = JSON.stringify,
  log = [],
  mark = (what, o = {}) => {
    log.push({ at: Date.now(), what, ...o });
    console.log(new Date().toISOString().slice(11, 23), what, J(o).slice(0, 120));
  };
fs.mkdirSync(OUT, { recursive: true });
const { LINES, TYPED, GROUP } = await import('./script.ts');

/** Films one window: its frames as they change, and what it plays. */
async function film(page, name, shots = false) {
  const dir = path.join(OUT, name);
  fs.mkdirSync(dir, { recursive: true });
  const cdp = await page.context().newCDPSession(page),
    times = [];
  let going = true;
  if (shots)
    void (async () => {
      while (going) {
        const t = Date.now(),
          b = await page.screenshot({ type: 'jpeg', quality: 92 }).catch(() => undefined);
        if (!b) break;
        fs.writeFileSync(path.join(dir, `${times.length}.jpg`), b);
        times.push(t);
        await sleep(Math.max(0, 66 - (Date.now() - t)));
      }
    })();
  else {
    cdp.on('Page.screencastFrame', f => {
      fs.writeFileSync(path.join(dir, `${times.length}.jpg`), Buffer.from(f.data, 'base64'));
      times.push(Math.round(f.metadata.timestamp * 1000));
      cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
    });
    await cdp.send('Page.startScreencast', {
      format: 'jpeg',
      quality: 93,
      maxWidth: 3000,
      maxHeight: 3000,
      everyNthFrame: 1,
    });
  }
  await page.evaluate(() => {
    const m = window.__jt.mixer,
      d = m.ctx.createMediaStreamDestination();
    m.master.connect(d);
    const r = new MediaRecorder(d.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 256000 });
    window.__rec = { r, parts: [], t0: 0 };
    r.ondataavailable = e => window.__rec.parts.push(e.data);
    r.onstart = () => (window.__rec.t0 = Date.now());
    r.start(500);
  });
  return {
    async stop() {
      going = false;
      await sleep(150);
      await cdp.send('Page.stopScreencast').catch(() => {});
      const [b64, t0] = await page.evaluate(async () => {
        const R = window.__rec;
        await new Promise(ok => {
          R.r.onstop = ok;
          R.r.stop();
        });
        const buf = new Uint8Array(await new Blob(R.parts).arrayBuffer());
        let s = '';
        for (let i = 0; i < buf.length; i += 32768) s += String.fromCharCode(...buf.subarray(i, i + 32768));
        return [btoa(s), R.t0];
      });
      fs.writeFileSync(path.join(dir, 'sound.webm'), Buffer.from(b64, 'base64'));
      fs.writeFileSync(path.join(dir, 'frames.json'), J({ times, sound: t0 }));
    },
  };
}
/** Counts the translated voices a window plays, by whose speech they are. */
const ears = c =>
  c.page.evaluate(() => {
    const m = window.__jt.mixer,
      p = m.play.bind(m);
    window.__heard = {};
    m.play = (i, k, x) => {
      if (x) {
        const h = (window.__heard[k] ??= { who: i, at: Date.now(), n: 0 });
        h.n += x.length;
        h.end = Math.max(h.end ?? 0, h.at + (h.n / 24000) * 1000);
      }
      p(i, k, x);
    };
  });
const heardFrom = (c, pk) => c.page.evaluate(pk => Object.values(window.__heard).filter(h => h.who === pk).length, pk);
const pcm = f => {
  const b = execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-ac', '1', '-ar', '16000', '-f', 's16le', '-'], {
    maxBuffer: 1 << 26,
  });
  return Array.from(new Int16Array(b.buffer, b.byteOffset, b.length / 2));
};
/** Somebody says a line: it goes into their microphone, as if they spoke it. */
const say = async (c, file) => {
  const x = pcm(path.join(LAB, 'promo', file));
  return c.page.evaluate(
    x =>
      new Promise(ok => {
        const m = window.__jt.mixer,
          f = Float32Array.from(x, v => v / 32768),
          b = m.ctx.createBuffer(1, f.length, 16000);
        b.copyToChannel(f, 0);
        const s = m.ctx.createBufferSource();
        s.buffer = b;
        s.connect(m.mic.gain);
        const at = Date.now();
        s.onended = () => ok([at, Date.now()]);
        s.start();
      }),
    x,
  );
};

const relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  url = `ws://127.0.0.1:${relay.port}`,
  srv = await serve({ relays: [url] }),
  silent = path.join(LAB, 'silence.wav'),
  set = (ui, o = {}) => ({
    publicRelays: false,
    relays: [url],
    ui,
    theme: 'light',
    sounds: false,
    learnTold: true,
    voiceAsked: true,
    voiceShare: 'all',
    bed: 0,
    ...o,
  });
const P = cast.lin,
  H = cast.haruto,
  K = cast.jiwoo,
  person = (p, ui) => ({
    onboarded: true,
    name: p.name,
    hue: p.hue,
    face: p.face,
    hears: [p.lang],
    voice: p.voice,
    settings: set(ui),
  });
let lin, haruto, jiwoo;
const films = [];
try {
  [lin, haruto] = await Promise.all([
    launch('promo-lin', { wav: silent, args: ['--mute-audio'], size: [1280, 800], db: person(P, 'zh') }),
    launch('promo-haruto', {
      wav: silent,
      args: ['--mute-audio'],
      size: [1280, 800],
      models: path.join(LAB, 'nothing'),
      db: person(H, 'ja'),
    }),
  ]);
  await lin.wait(s => s.engine?.speak === 'ready' && s.engine.translate === 'ready' && !s.busy, 300000);
  mark('provider ready');
  const lpk = await lin.state(s => s.me.pk),
    hpk = await haruto.state(s => s.me.pk);
  await lin.page.evaluate(c => window.__jt.addFriend(c), await haruto.state(s => s.me.code));
  await haruto.wait(s => s.friends.some(f => f.state === 'in'), 30000);
  await haruto.page.evaluate(pk => window.__jt.accept(pk), lpk);
  await lin.wait(s => s.friends[0]?.state === 'friend', 30000);
  await lin.page.evaluate(([n, pk]) => window.__jt.createGroup(n, [pk]), [GROUP.name, hpk]);
  const g = await lin.state(s => s.groups[0].secret);
  await haruto.wait(s => s.groups.length === 1, 30000);
  await lin.page.evaluate(
    ([g, n]) => window.__jt.setChannel(g, undefined, { kind: 'voice', name: n, about: '' }),
    [g, GROUP.channel],
  );
  await lin.wait(`(s, j) => j.channels(s.groups[0]).some(c => c.name === ${J(GROUP.channel)})`, 20000);
  const ch = await lin.state(`(s, j) => j.channels(s.groups[0]).find(c => c.name === ${J(GROUP.channel)}).id`);
  await haruto.wait(`(s, j) => j.channels(s.groups[0]).some(c => c.id === '${ch}')`, 30000);
  // a little history in the group's conversation, so that it is a place people already use
  await haruto.page.evaluate(g => window.__jt.sendGroup(g, '金曜の夜、みんな何時から遊べる？'), g);
  await sleep(2500);
  await lin.page.evaluate(g => window.__jt.sendGroup(g, '我九点以后都可以。'), g);
  await sleep(4000);
  for (const c of [lin, haruto]) await ears(c);
  await lin.page.evaluate(([g, ch]) => window.__jt.openChannel(g, ch), [g, ch]);
  await sleep(1500);
  await haruto.page.evaluate(([g, ch]) => window.__jt.openChannel(g, ch), [g, ch]);
  await lin.wait(`s => s.call?.people.some(p => p.id === '${hpk}' && p.ready)`, 60000);
  await haruto.wait(`s => s.call?.people.some(p => p.id === '${lpk}' && p.ready)`, 60000);
  await sleep(2500);
  films.push(['lin', await film(lin.page, 'lin')], ['haruto', await film(haruto.page, 'haruto')]);
  mark('filming');
  await sleep(2500);
  const speak = async (c, who, i, listeners) => {
    const before = await Promise.all(listeners.map(l => heardFrom(l, who)));
    const [a, b] = await say(c, cast[LINES[i].who].clips.find(x => x.line === i).file);
    mark('said', { line: i, who: LINES[i].who, from: a, to: b });
    for (const [k, l] of listeners.entries()) {
      const t0 = Date.now();
      while ((await heardFrom(l, who)) <= before[k] && Date.now() - t0 < 20000) await sleep(100);
    }
    mark('heard', { line: i });
    // until every listener's translated voice has played out, and nothing new came for a moment; then a natural pause
    for (const l of listeners)
      for (let quiet = 0; quiet < 8;) {
        const end = await l.page.evaluate(
          pk =>
            Math.max(
              0,
              ...Object.values(window.__heard)
                .filter(h => h.who === pk)
                .map(h => h.end),
            ),
          who,
        );
        quiet = Date.now() > end + 300 ? quiet + 1 : 0;
        await sleep(100);
      }
    mark('played', { line: i });
    await sleep(1100);
  };
  await speak(lin, lpk, 0, [haruto]);
  await speak(haruto, hpk, 1, [lin]);
  await speak(lin, lpk, 2, [haruto]);
  // ---- somebody new, on a phone, with a link
  const link = await lin.state(`(s, j) => j.channelLink(s.groups[0], '${ch}')`);
  jiwoo = await browse('promo-jiwoo', srv.url, {
    link: link.slice(link.indexOf('#')),
    locale: 'ko-KR',
    device: devices['iPhone 15'],
  });
  await jiwoo.page.waitForSelector('main.start', { timeout: 20000 });
  films.push(['jiwoo', await film(jiwoo.page, 'jiwoo', true)]);
  mark('link opened');
  await sleep(1800);
  // she allows that a computer in the call takes her voice for the translation, for this call only
  await jiwoo.page.evaluate(() => window.__jt.setSetting({ callVoice: true, voiceAsked: true, sounds: false, bed: 0 }));
  await jiwoo.page.evaluate(([hue, face]) => window.__jt.setProfile({ hue, face }), [K.hue, K.face]);
  await jiwoo.page.locator('main.start input').first().pressSequentially(K.name, { delay: 260 });
  await sleep(900);
  await jiwoo.page.locator('main.start form .btn.main').click();
  mark('joined');
  const kpk = await jiwoo.wait(s => s.call && s.me.pk, 30000);
  await ears(jiwoo);
  await lin.wait(`s => s.call?.people.some(p => p.id === '${kpk}' && p.ready)`, 60000);
  await jiwoo.wait(`s => s.call?.people.filter(p => p.ready).length === 2 && s.call.via?.length`, 60000);
  mark('jiwoo in');
  await sleep(3500);
  await speak(jiwoo, kpk, 3, [lin, haruto]);
  await speak(haruto, hpk, 4, [lin, jiwoo]);
  await speak(lin, lpk, 5, [haruto, jiwoo]);
  await lin.page.evaluate(t => window.__jt.sendChat(t), TYPED.text);
  mark('typed');
  await sleep(6000);
  // what each of them saw, for the captions
  const lines = {};
  for (const [n, c] of [
    ['lin', lin],
    ['haruto', haruto],
    ['jiwoo', jiwoo],
  ])
    lines[n] = await c.state(s =>
      s.call.lines.map(l => ({ who: l.who, at: l.at, text: l.text, out: l.out, lang: l.lang, outLang: l.outLang })),
    );
  for (const [, f] of films) await f.stop();
  mark('done');
  fs.writeFileSync(
    path.join(OUT, 'take.json'),
    J(
      { log, lines, people: { lin: lpk, haruto: hpk, jiwoo: kpk }, link: link.replace(/#join\/\w+/, '#join/…') },
      null,
      1,
    ),
  );
  console.log('take', OUT);
} catch (e) {
  console.log('ABORT', String(e.message).slice(0, 600));
  for (const [, f] of films) await f.stop().catch(() => {});
  for (const c of [lin, haruto, jiwoo]) await c?.shot('promo-fail-' + c.name).catch(() => {});
}
await Promise.all([lin, haruto, jiwoo].map(c => c?.close()));
await srv.close();
await relay.close();
process.exit(0);
