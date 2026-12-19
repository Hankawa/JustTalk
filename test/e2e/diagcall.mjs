// What diagnostics keep of a real call (0.6.3): the same events as a research recording, with real recognition, translation and synthesis.
//   node test/e2e/diagcall.mjs [--built]          (needs the models in .lab/appmodels, the GPU, FLEURS clips and ffmpeg)
// A desktop program with models (Chinese) and a browser without (English) talk; the desktop recognises both and translates and speaks for both.
// Then the desktop sends feedback about the call: its report must hold, for the same sentences, the recognised pieces with their times, the
// translations made for the other with their times, the synthesised voices as Ogg Opus that ffmpeg decodes with each sentence's place in it, when
// each voice track began, and what reached the browser (`rx`).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { launch, LAB, sleep } from './lib.mjs';
import { browse, joined, serve, start } from './browser.mjs';
const J = JSON.stringify;
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
const SET = { zh: 'cmn_hans_cn', en: 'en_us' };
const clip = (l, i) => {
  const [, file] = fs
    .readFileSync(path.join(LAB, 'data/fleurs', SET[l] + '.tsv'), 'utf8')
    .trim()
    .split('\n')
    [i].split('\t');
  const b = execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-i',
      path.join(LAB, 'data/fleurs', SET[l], 'dev', file),
      '-ac',
      '1',
      '-ar',
      '24000',
      '-f',
      's16le',
      '-',
    ],
    { maxBuffer: 1 << 28 },
  );
  return Array.from(new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)));
};
/** Plays a recording into the microphone of a page, as browser.mjs `say` does. */
const say = (c, k) =>
  c.page.evaluate(
    `(()=>{const m=window.__jt.mixer,f=Float32Array.from(window.__clip['${k}'],v=>v/32768),a=m.ctx.createBuffer(1,f.length,24000);a.copyToChannel(f,0);const s=m.ctx.createBufferSource();s.buffer=a;s.connect(m.mic.gain);s.start();return f.length/24000})()`,
  );
/** The entries of a ZIP, as an unzip tool reads them. */
function unzip(z) {
  const v = new DataView(z.buffer, z.byteOffset),
    end = z.length - 22,
    n = v.getUint16(end + 10, true),
    out = {};
  let c = v.getUint32(end + 16, true);
  for (let i = 0; i < n; i++) {
    const method = v.getUint16(c + 10, true),
      size = v.getUint32(c + 20, true),
      len = v.getUint16(c + 28, true),
      at = v.getUint32(c + 42, true),
      name = new TextDecoder().decode(z.subarray(c + 46, c + 46 + len)),
      ln = v.getUint16(at + 26, true),
      body = z.subarray(at + 30 + ln, at + 30 + ln + size);
    out[name] = method === 8 ? new Uint8Array(zlib.inflateRawSync(body)) : body;
    c += 46 + len;
  }
  return out;
}
const srv = await serve({ feedback: 'e'.repeat(64) });
let d, w;
try {
  const silent = path.join(LAB, 'silence.wav');
  d = await launch('dc-desk', {
    wav: silent,
    args: ['--mute-audio'],
    db: {
      onboarded: true,
      name: '小林',
      hears: ['zh'],
      settings: {
        publicRelays: false,
        relays: [srv.relayUrl],
        ui: 'zh',
        sounds: false,
        learnTold: true,
        diagTold: true,
        volume: 0,
      },
    },
  });
  w = await browse('dc-web', srv.url, { locale: 'en-US', wav: silent });
  await start(w, 'Ana');
  await w.page.evaluate(() => window.__jt.setSetting({ diagTold: true }));
  await d.wait(
    s => s.engine?.translate === 'ready' && s.engine?.hear === 'ready' && s.engine?.speak === 'ready',
    300000,
  );
  for (const c of [d, w]) await c.page.evaluate(`window.__jt.join('diagcalldiagcalldiag','x','room')`);
  await Promise.all([d, w].map(c => joined(c, 1)));
  await sleep(4000);
  // a sentence each, then the other way round
  const clips = { en: clip('en', 3), zh: clip('zh', 3) };
  for (const c of [d, w]) await c.page.evaluate(`window.__clip=${J(clips)}`);
  const wpk0 = await w.state(s => s.me.pk);
  await say(w, 'en');
  await d.wait(`s => s.call?.lines.some(l => !l.live && l.who === ${J(wpk0)} && l.text)`, 90000);
  await say(d, 'zh');
  await w.wait(s => s.call?.lines.some(l => !l.live && l.who !== s.me.pk && l.out), 90000);
  await sleep(12000); // voices finish, rx comes back, recorders write
  ok('a real call: each heard the other in their own language', true);
  const wpk = await w.state(s => s.me.pk);
  await d.page.evaluate(`window.__jt.hangup()`);
  await w.page.evaluate(`window.__jt.hangup()`);
  await sleep(1500);
  // the report the desktop would send: bundled here, inspected as Hankawa would open it
  const parts = await d.page.evaluate(async () => {
    const a = window.__jt,
      call = a.state.rate,
      p = await a.diag.bundle({ test: 1 }, call);
    return p.map(x => btoa(Array.from(x, c => String.fromCharCode(c)).join('')));
  });
  const files = Object.assign({}, ...parts.map(b => unzip(new Uint8Array(Buffer.from(b, 'base64')))));
  const names = Object.keys(files),
    evName = names.find(n => n.endsWith('.events.jsonl')),
    ev = new TextDecoder()
      .decode(files[evName])
      .trim()
      .split('\n')
      .map(l => JSON.parse(l)),
    kinds = new Set(ev.map(e => e.ev));
  ok('the report holds the call’s events, as a research recording writes them', !!evName, [...kinds].join(' '));
  for (const k of ['line', 'asr', 'tr', 'voice', 'voice-end', 'voice-file', 'track', 'person', 'plan'])
    ok(`… with “${k}”`, kinds.has(k));
  const tr = ev.find(e => e.ev === 'tr' && e.lang === 'en' && e.text),
    asr = ev.find(e => e.ev === 'asr' && e.uid === tr?.u);
  ok(
    'the translation made for the other can be followed back to its recognised piece, with times',
    !!tr && !!asr && typeof tr.ms === 'number' && typeof asr.asrMs === 'number',
    J({ src: tr?.src, text: tr?.text, ms: tr?.ms, asrMs: asr?.asrMs }),
  );
  ok(
    'what reached the browser came back (rx)',
    ev.some(e => e.ev === 'rx' && e.from === wpk && e.out),
    J(ev.find(e => e.ev === 'rx')),
  );
  const vf = ev.find(e => e.ev === 'voice-file'),
    ogg = names.find(n => n.endsWith('.ogg'));
  ok('the voices synthesised here are kept as Ogg Opus, each sentence with its place', !!vf && !!ogg, J(vf));
  if (ogg) {
    const tmp = path.join(os.tmpdir(), 'jt-diag-check.ogg');
    fs.writeFileSync(tmp, files[ogg]);
    const info = execFileSync(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'format=duration:stream=codec_name', '-of', 'json', tmp],
      {
        encoding: 'utf8',
      },
    );
    const j = JSON.parse(info);
    ok(
      'and ffmpeg reads them',
      j.streams?.[0]?.codec_name === 'opus' && +j.format?.duration > 0.5,
      `${j.streams?.[0]?.codec_name} ${(+j.format?.duration).toFixed(1)} s`,
    );
    fs.rmSync(tmp, { force: true });
  }
  ok(
    'every voice of the call is there: mine, the other’s, what was played',
    ['.me-', `.${wpk.slice(0, 8)}-`, '.heard-'].every(k => names.some(n => n.includes(k) && n.endsWith('.webm'))),
    names.filter(n => n.endsWith('.webm')).join(' '),
  );
  ok(
    'and who allowed what',
    ev.some(e => e.ev === 'person' && e.who === wpk && e.dk === true && e.st === false),
  );
  const errs = [d, w].flatMap(x => x.errors);
  ok('no page errors', !errs.length, errs.slice(0, 2).join(' ').slice(0, 300));
} catch (e) {
  fail++;
  console.log('ABORT', e.message.slice(0, 600));
  for (const c of [d, w])
    if (c)
      console.log(
        c.name,
        await c
          .state(s =>
            JSON.stringify({
              engine: s.engine && { hear: s.engine.hear, translate: s.engine.translate, speak: s.engine.speak },
              people: s.call?.people.map(p => [p.name, p.ver, p.caps?.hear]),
              lines: s.call?.lines.map(l => [
                l.who.slice(0, 6),
                l.live,
                l.lang,
                l.state,
                l.text.slice(0, 40),
                l.out?.slice(0, 40),
              ]),
            }),
          )
          .catch(e => e.message),
      );
}
await Promise.all([d, w].map(x => x?.close()));
await srv.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
