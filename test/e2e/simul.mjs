// Low latency on this computer (simultaneous interpretation, 0.7.8) in a real call: computers speak invented sentences into their microphones,
// one listens with or without the option. Measures, from the start of each sentence, when its voice is first heard and when it has been heard to
// the end, and checks that every sentence is voiced, and voiced once (never simultaneously and again as a whole).
//   node test/e2e/simul.mjs [on|off] [speaker language zh|en|ja] [listener language] [speaker models: none|full] [exe]
//   SCN=toggle  switch the option off after four sentences and on again after eight (the ordinary voice must take over and give back)
//   SCN=lang    the listener changes the language they hear after four sentences (another voice model)
//   SCN=long    one continuous 98-second monologue instead of sentences
//   SCN=three   a third person speaking English alternates with the first (listener hears Japanese)
//   SCN=game    a stand-in game keeps the graphics card busy (bench/game.cjs)
// Material: .lab/simul-test/ (invented sentences voiced by the first voice model, see the lab's mktest.py).
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { launch, LAB, ROOT, sleep } from './lib.mjs';
import { startRelay } from '../../relay/server.mjs';
const [mode = 'on', from = 'zh', toArg = 'en', speakerModels = 'none', exe] = process.argv.slice(2),
  scn = new Set((process.env.SCN ?? '').split(',').filter(Boolean)),
  to = scn.has('three') ? 'ja' : toArg;
const dir = path.join(LAB, 'simul-test');
const load = prefix =>
  fs
    .readdirSync(dir)
    .filter(f => f.startsWith(prefix))
    .sort()
    .map(f => {
      const b = fs.readFileSync(path.join(dir, f));
      return { f, pcm: b.subarray(44).toString('base64'), sec: (b.length - 44) / 32000 };
    });
let plan = load(scn.has('long') ? 'long-' + from : from + '10-').map(c => ({ ...c, who: 'a' }));
if (scn.has('three')) {
  const en = load('en10-').map(c => ({ ...c, who: 'c' }));
  plan = plan.slice(0, 6).flatMap((c, i) => [c, en[i]]);
}
let game;
if (scn.has('game')) {
  game = spawn(path.join(ROOT, 'node_modules/electron/dist/electron.exe'), ['bench/game.cjs', '9', '90'], {
    cwd: ROOT,
  });
  await sleep(8000);
}
const relay = await startRelay({ port: 0, host: '127.0.0.1' });
const make = (k, name, lang, models, simul) =>
  launch('simul-' + k, {
    exe,
    models,
    wav: path.join(LAB, 'silence.wav'),
    args: ['--mute-audio'],
    db: {
      onboarded: true,
      name,
      hears: [lang],
      settings: { publicRelays: false, relays: [`ws://127.0.0.1:${relay.port}`], ui: 'en', sounds: false, simul },
    },
  });
const nothing = path.join(LAB, 'nothing');
const a = await make('a', 'Lin', from, speakerModels === 'full' ? undefined : nothing, false),
  b = await make('b', 'Sam', to, undefined, mode === 'on'),
  c = scn.has('three') ? await make('c', 'Kai', 'en', nothing, false) : undefined,
  all = [a, b, ...(c ? [c] : [])],
  speakers = { a, c };
await b.wait(s => s.engine?.speak === 'ready' && s.engine?.translate === 'ready' && !s.busy, 240000);
if (speakerModels === 'full') await a.wait(s => s.engine?.hear === 'ready' && !s.busy, 240000);
if (mode === 'on') await b.wait(s => s.simulReady, 180000);
for (const x of all) await x.wait(s => s.relays.some(r => r.up), 20000);
for (const x of all) await x.page.evaluate(`window.__jt.join('simulsimulsimulsimu12','x','room')`);
await Promise.all(
  all.map(x =>
    x.wait(
      `s => s.call?.people.length === ${all.length - 1} && s.call.people.every(p => p.ready && p.stats?.state === 'direct')`,
      60000,
    ),
  ),
);
await b.page.evaluate(() => {
  const m = window.__jt.mixer,
    play = m.play.bind(m);
  window.__clips = [];
  m.play = (i, c, p, line, live, rate) => {
    play(i, c, p, line, live, rate);
    let x = window.__clips.find(k => k.clip === c);
    if (!x) window.__clips.push((x = { clip: c, who: i, line, first: 0, end: 0, n: 0, rate }));
    if (p) {
      if (!x.first) x.first = Date.now();
      x.n += p.length;
      (x.pcm ??= []).push(p.slice());
      if (x.rate !== rate) x.rates = [...new Set([...(x.rates ?? [x.rate]), rate])];
    } else x.end = Date.now() + m.backlog(i) * 1000; // when what was queued has played
  };
});
// TRACE=1: the listener's interpreter events (simul-*, quiet), with their time, into .lab/e2e-logs/simul-trace.jsonl
if (process.env.TRACE)
  await b.page.evaluate(() => {
    const app = window.__jt,
      f = app.researchTrace.bind(app);
    window.__trace = [];
    app.researchTrace = (e, pcm) => {
      if (!pcm) window.__trace.push({ t: Date.now(), ...e });
      return f(e, pcm);
    };
  });
await sleep(2000);
const rows = [],
  events = [],
  traced = [],
  seen = [];
const say = (x, pcm) =>
  x.page.evaluate(
    ([s]) => {
      const f = Float32Array.from(
          new Int16Array(Uint8Array.from(atob(s), ch => ch.charCodeAt(0)).buffer),
          v => v / 32768,
        ),
        m = window.__jt.mixer,
        k = m.ctx.createBuffer(1, f.length, 16000),
        n = m.ctx.createBufferSource();
      k.copyToChannel(f, 0);
      n.buffer = k;
      n.connect(m.mic.gain);
      n.start();
      return Date.now();
    },
    [pcm],
  );
// what was heard, recognised again by the listener's own recogniser, against the captions of the same lines: repeated or missing words
const readback = (got, t0) =>
  b.page.evaluate(
    async ([keys, t0, lang]) => {
      const clips = window.__clips.filter(k => keys.includes(k.clip)).sort((x, y) => x.first - y.first);
      const parts = clips.flatMap(k => k.pcm ?? []),
        n = parts.reduce((a, p) => a + p.length, 0);
      if (!n) return {};
      const x = new Float32Array(Math.floor((n * 2) / 3));
      let all = new Float32Array(n),
        o = 0;
      for (const p of parts) for (let i = 0; i < p.length; i++) all[o++] = p[i] / 32768;
      for (let i = 0; i < x.length; i++) {
        const s = i * 1.5,
          a = Math.floor(s),
          f = s - a;
        x[i] = (all[a] ?? 0) * (1 - f) + (all[a + 1] ?? 0) * f;
      }
      all = null;
      const heard = (await window.__jt.ai.transcribe(x, [lang])).text ?? '',
        lines = window.__jt.state.call.lines
          .filter(l => l.out && clips.some(k => (k.line ?? k.clip) === l.key))
          .map(l => l.out),
        words = s => s.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [],
        h = words(heard),
        c = words(lines.join(' ')),
        tri = new Map();
      for (let i = 0; i + 2 < h.length; i++) {
        const k = h.slice(i, i + 3).join(' ');
        tri.set(k, (tri.get(k) ?? 0) + 1);
      }
      const capTri = new Set(c.map((_, i) => c.slice(i, i + 3).join(' ')));
      return {
        heardWords: h.length,
        captionWords: c.length,
        repeated3: [...tri].filter(([k, v]) => v > 1 && !capTri.has(k)).length,
      };
    },
    [got.map(k => k.clip), t0, to],
  );
for (const [i, cl] of plan.entries()) {
  if (scn.has('toggle') && (i === 4 || i === 8)) {
    const on = i === 8;
    await b.page.evaluate(on => window.__jt.setSetting({ simul: on }), on);
    const t = Date.now();
    await b.wait(
      on ? s => s.simulReady : s => !s.simulReady && s.engine?.simul === 'stopped' && s.engine?.translate === 'ready',
      120000,
    );
    events.push({ at: i, ev: on ? 'option on' : 'option off', ms: Date.now() - t });
  }
  if (scn.has('lang') && i === 4) {
    const t = Date.now();
    await b.page.evaluate(() => window.__jt.hearFirst('ja'));
    await sleep(500);
    await b.wait(s => s.simulReady && s.engine?.simul === 'ready', 120000);
    events.push({ at: i, ev: 'listener now hears ja', ms: Date.now() - t });
  }
  const sp = speakers[cl.who],
    t0 = await say(sp, cl.pcm);
  let got = [];
  for (const t = Date.now(); Date.now() - t < (scn.has('long') ? 140000 : 25000); await sleep(150)) {
    got = await b.page.evaluate(t0 => window.__clips.filter(k => k.first >= t0 - 200), t0);
    if (Date.now() - t0 > cl.sec * 1000 + 1500 && got.length && got.every(k => k.end && k.end < Date.now())) break;
  }
  const first = got.length ? Math.min(...got.map(k => k.first)) : 0,
    end = got.length ? Math.max(...got.map(k => k.end || 0)) : 0;
  for (const k of got) seen.push(k.clip);
  rows.push({
    clip: cl.f,
    who: cl.who,
    sec: +cl.sec.toFixed(1),
    firstFromStart: first ? +((first - t0) / 1000).toFixed(2) : null,
    heardEndAfterSpeech: end ? +((end - t0) / 1000 - cl.sec).toFixed(2) : null,
    clips: got.length,
    simul: got.filter(k => k.clip.startsWith('simul:')).length,
    // a simultaneous clip names its line; an ordinary clip's id is its line (speaker:uid:seq)
    lines: new Set(got.map(k => k.line ?? k.clip)).size,
    voicedSec: +(got.reduce((n, k) => n + k.n, 0) / 24000).toFixed(1),
    rateChanges: got.filter(k => k.rates).length,
    ...(await readback(got, t0)),
  });
  console.log(JSON.stringify(rows[rows.length - 1]));
  if (process.env.TRACE) traced.push({ t: t0, ev: 'said', clip: cl.f, who: cl.who });
  await sleep(1500);
}
if (process.env.TRACE) {
  const all = [...traced, ...(await b.page.evaluate(() => window.__trace))].sort((x, y) => x.t - y.t);
  fs.mkdirSync(path.join(LAB, 'e2e-logs'), { recursive: true });
  fs.writeFileSync(path.join(LAB, 'e2e-logs', 'simul-trace.jsonl'), all.map(e => JSON.stringify(e)).join('\n') + '\n');
}
// clips that began between two sentences' windows: counted nowhere above (a line voiced late, or a sentence's last line)
const counted = new Set(seen),
  strays = (
    await b.page.evaluate(() => window.__clips.map(k => ({ clip: k.clip, line: k.line, first: k.first, n: k.n })))
  ).filter(k => !counted.has(k.clip));
const st = await b.state(s => ({
  lines: s.call?.lines.length,
  failed: s.call?.lines.filter(l => l.state === 'failed').length,
  simul: s.engine?.simul,
  errors: s.engine?.errors,
}));
const med = k => {
  const v = rows
    .map(r => r[k])
    .filter(x => x !== null)
    .sort((x, y) => x - y);
  return v.length ? v[v.length >> 1] : null;
};
console.log(
  JSON.stringify({
    mode,
    scn: [...scn],
    pair: `${from}>${to}`,
    speakerModels,
    sentences: rows.length,
    firstFromStartMedian: med('firstFromStart'),
    heardEndAfterSpeechMedian: med('heardEndAfterSpeech'),
    unheard: rows.filter(r => !r.clips).length,
    // the same line voiced by more than one clip: simultaneously and again as a whole
    voicedTwice: rows.filter(r => r.clips > r.lines).length,
    simulClips: rows.reduce((n, r) => n + r.simul, 0),
    rateChanges: rows.reduce((n, r) => n + r.rateChanges, 0),
    // heard against captioned words: well below 1 means words were left out, well above means some were said twice
    heardPerCaption: +(
      rows.reduce((n, r) => n + (r.heardWords ?? 0), 0) /
      Math.max(
        1,
        rows.reduce((n, r) => n + (r.captionWords ?? 0), 0),
      )
    ).toFixed(2),
    repeated3: rows.reduce((n, r) => n + (r.repeated3 ?? 0), 0),
    strays: strays.map(k => ({ line: k.line ?? k.clip, sec: +(k.n / 24000).toFixed(1) })),
    events,
    listener: st,
    errors: all.flatMap(x => x.errors).slice(0, 5),
  }),
);
await Promise.all(all.map(x => x.close()));
await relay.close();
if (game) execFileSync('taskkill', ['/PID', String(game.pid), '/T', '/F'], { stdio: 'ignore' });
process.exit();
