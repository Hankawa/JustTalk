// How many people without any model can one computer serve? One desktop program with models, up to seven browsers with none, real read speech
// (FLEURS, brought to normal speech loudness: many recordings are 40 dB quieter than a microphone) in each person's language. For every sentence: from the end of the speech to the first translated sound at each listener; sentences that
// never arrive; sentences that arrive as captions only. Beside it, what the computer is doing.
//   node test/e2e/capacity.mjs [--exe=<JustChat.exe>] [--langs=mixed|same] [--steps=1,2,3,4,5,6,7] [--each=8] [--overlap] [--game="6 90 1600 900"] [--built]
// Everything runs on this computer, so the browsers' own decoding is paid here as well; the network between them is the loopback.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { launch, LAB, ROOT, sleep } from './lib.mjs';
import { browse, serve, start } from './browser.mjs';
import { startRelay } from '../../relay/server.mjs';
const arg = (n, d) => process.argv.find(a => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? d,
  steps = arg('steps', '1,2,3,4,5,6,7').split(',').map(Number),
  each = +arg('each', 8),
  overlap = process.argv.includes('--overlap'),
  same = arg('langs', 'mixed') === 'same',
  game = arg('game'),
  J = JSON.stringify;
// the people in the browsers: language, the browser's locale, FLEURS set
const PEOPLE = [
  ['en', 'en-US', 'en_us'],
  ['ja', 'ja-JP', 'ja_jp'],
  ['ko', 'ko-KR', 'ko_kr'],
  ['ru', 'ru-RU', 'ru_ru'],
  ['es', 'es-419', 'es_419'],
  ['de', 'de-DE', 'de_de'],
  ['fr', 'fr-FR', 'fr_fr'],
].map((p, i) => (same ? ['en', 'en-US', 'en_us', i] : [...p, i]));
/** sentences of 3 to 7 s, as 16 kHz samples */
const clips = set => {
  const rows = fs
    .readFileSync(path.join(LAB, 'data/fleurs', set + '.tsv'), 'utf8')
    .trim()
    .split('\n')
    .map(l => l.split('\t'))
    .filter(r => +r[5] / 16000 > 3 && +r[5] / 16000 < 7);
  const seen = new Set();
  return rows
    .filter(r => !seen.has(r[0]) && seen.add(r[0]))
    .slice(0, 40)
    .map(r => path.join(LAB, 'data/fleurs', set, 'dev', r[1]));
};
const pcm = f => {
  const b = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', f, '-af', 'loudnorm=I=-23:TP=-2', '-ac', '1', '-ar', '16000', '-f', 's16le', '-'],
    {
      maxBuffer: 1 << 26,
    },
  );
  return Array.from(new Int16Array(b.buffer, b.byteOffset, b.length / 2));
};
const gpu = () =>
  execFileSync('nvidia-smi', ['--query-gpu=utilization.gpu,memory.used', '--format=csv,noheader,nounits'])
    .toString()
    .split(',')
    .map(Number);
const q = (a, p) =>
  a.length ? a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] : NaN;
// ---- the place
const relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  url = `ws://127.0.0.1:${relay.port}`,
  srv = await serve({ relays: [url] }),
  silent = path.join(LAB, 'silence.wav'),
  room = 'capacitycapacitycap2';
// the stand-in game reports its frame rate and frame times every second; `phase` says what the rest was doing meanwhile
let scene,
  phase = 'alone';
const frames = [],
  gameAt = ph => {
    const f = frames.filter(x => x.phase === ph);
    return f.length
      ? {
          fps: q(
            f.map(x => x.fps),
            0.5,
          ),
          ms: q(
            f.map(x => x.ms),
            0.5,
          ),
          p99: q(
            f.map(x => x.p99),
            0.5,
          ),
          worstP99: Math.max(...f.map(x => x.p99)),
        }
      : undefined;
  };
if (game) {
  scene = spawn(path.join(ROOT, 'node_modules/electron/dist/electron.exe'), ['bench/scene.cjs', ...game.split(' ')], {
    cwd: ROOT,
  });
  let rest = '';
  scene.stdout.on('data', b => {
    const all = (rest + b).split('\n');
    rest = all.pop();
    for (const l of all)
      try {
        frames.push({ phase, ...JSON.parse(l) });
      } catch {}
  });
  await sleep(20000);
  phase = 'loading';
}
const P = await launch('cap-p', {
  exe: arg('exe'),
  wav: silent,
  args: ['--mute-audio'],
  db: {
    onboarded: true,
    name: 'Provider',
    hears: ['zh'],
    settings: { publicRelays: false, relays: [url], sounds: false, learnTold: true, ui: 'zh' },
  },
});
await P.wait(s => s.engine?.speak === 'ready' && s.engine.translate === 'ready' && !s.busy, 240000);
await P.page.evaluate(`window.__jt.join('${room}','cap','room')`);
if (game) {
  phase = 'models idle';
  await sleep(20000);
}
/** listens for first translated sounds: speaker -> times */
const ears = c =>
  c.page.evaluate(
    `(()=>{const m=window.__jt.mixer,p=m.play.bind(m),seen=new Set();window.__got=[];m.play=(i,k,x)=>{if(x&&!seen.has(i+k)){seen.add(i+k);window.__got.push([i,Date.now()])}p(i,k,x)}})()`,
  );
await ears(P);
/** plays a sentence into somebody's microphone: [start, end] in this computer's time */
const speak = (c, x) =>
  c.page.evaluate(
    `new Promise(ok=>{const m=window.__jt.mixer,f=Float32Array.from(${J(x)},v=>v/32768),b=m.ctx.createBuffer(1,f.length,16000);b.copyToChannel(f,0);const s=m.ctx.createBufferSource();s.buffer=b;s.connect(m.mic.gain);const at=Date.now();s.onended=()=>ok([at,at+b.duration*1000]);s.start()})`,
  );
const zh = clips('cmn_hans_cn');
const B = [],
  results = [];
const pk = c => c.state(s => s.me.pk);
try {
  const ppk = await pk(P);
  for (const n of steps) {
    while (B.length < n) {
      const [lang, locale, set, i] = PEOPLE[B.length],
        c = await browse('cap-' + i, srv.url, { wav: silent, locale });
      await start(c, `${lang}-${i}`);
      await c.page.evaluate(`window.__jt.setProfile({hears:['${lang}']})`);
      await c.page.evaluate(`window.__jt.join('${room}','cap','room')`);
      await ears(c);
      c.lang = lang;
      c.clips = clips(set);
      c.pk = await pk(c);
      B.push(c);
    }
    // everybody connected to everybody, and the provider knows who needs it
    await P.wait(
      `s=>s.call&&s.call.people.length===${n}&&s.call.people.every(p=>p.ready&&p.stats?.state==='direct')`,
      90000,
    );
    for (const c of B) await c.wait(`s=>s.call&&s.call.people.length===${n}&&s.call.people.every(p=>p.ready)`, 90000);
    await sleep(3000);
    // the newest person says one sentence that is not counted: first use of a stream, first voice for a language
    await speak(B[n - 1], pcm(B[n - 1].clips[39 % B[n - 1].clips.length]));
    await sleep(8000);
    phase = n;
    const load = [],
      timer = setInterval(() => load.push(gpu()), 1000),
      delays = [],
      fromStart = [],
      lostLog = [],
      missing = { audio: 0, text: 0 },
      expected = { n: 0 };
    let cpu0 = process.cpuUsage();
    for (let k = 0; k < each; k++) {
      // who talks: one browser after another, the provider every fourth time; with --overlap two at once
      const who = k % 4 === 3 ? [P] : [B[k % n], ...(overlap && n > 1 ? [B[(k + 1) % n]] : [])];
      const listeners = [P, ...B].filter(c => !who.includes(c));
      const marks = await Promise.all(listeners.map(c => c.page.evaluate('window.__got.length')));
      const ends = await Promise.all(
        who.map(s => (s === P ? speak(P, pcm(zh[k % zh.length])) : speak(s, pcm(s.clips[k % s.clips.length])))),
      );
      await sleep(9000);
      for (const [li, l] of listeners.entries()) {
        const got = (await l.page.evaluate('window.__got')).slice(marks[li]);
        for (const [si, s] of who.entries()) {
          const spk = s === P ? ppk : s.pk;
          // a listener with the speaker's own language hears the original only
          const sameLang = (s === P ? 'zh' : s.lang) === (l === P ? 'zh' : l.lang);
          if (sameLang) continue;
          expected.n++;
          const g = got.find(([i]) => i === spk);
          if (g) {
            delays.push(g[1] - ends[si][1]);
            fromStart.push(g[1] - ends[si][0]);
          } else {
            const lines = await l.state(
              `s=>s.call.lines.filter(x=>x.who==='${spk}'&&x.at>${ends[si][0] - 2000}).map(x=>({text:x.text,out:x.out,outLang:x.outLang,at:x.at}))`,
            );
            missing[lines.some(x => x.out) ? 'audio' : 'text']++;
            lostLog.push({ k, from: s === P ? 'provider' : s.lang, to: l === P ? 'provider' : l.lang, lines });
          }
        }
      }
    }
    clearInterval(timer);
    phase = 'joining';
    const cpu = process.cpuUsage(cpu0),
      e = await P.state((s, a) => ({ caps: a.caps, slow: s.engine?.slow })),
      row = {
        browsers: n,
        langs: [...new Set(B.map(c => c.lang))].length,
        overlap,
        heard: `${delays.length}/${expected.n}`,
        p50: q(delays, 0.5),
        startP50: q(fromStart, 0.5),
        lostLog,
        providerLines: await P.state(s =>
          s.call.lines.map(x => ({ who: x.who.slice(0, 6), at: x.at, text: x.text, out: x.out, outLang: x.outLang })),
        ),
        p90: q(delays, 0.9),
        captionsOnly: missing.audio,
        lost: missing.text,
        gpu: Math.round(load.reduce((a, x) => a + x[0], 0) / Math.max(1, load.length)),
        gpuMax: Math.max(...load.map(x => x[0])),
        vramMB: Math.max(...load.map(x => x[1])),
        providerSlow: e.slow,
        power: e.caps?.power,
        testCpuS: Math.round((cpu.user + cpu.system) / 1e6),
        game: gameAt(n),
      };
    results.push(row);
    console.log(
      (n === steps[0] && game
        ? `game alone ${J(gameAt('alone'))}, beside idle models ${J(gameAt('models idle'))}\n`
        : '') +
        `${String(n).padStart(2)} browsers, ${row.langs} languages${overlap ? ', two at once' : ''}: heard ${row.heard}, from end of speech: median ${row.p50} ms, slowest tenth ${row.p90} ms (from start ${row.startP50}), captions only ${row.captionsOnly}, lost ${row.lost} | GPU ${row.gpu}% (max ${row.gpuMax}), ${row.vramMB} MB, provider ${row.providerSlow ? 'falling behind' : 'keeps up'}, power ${row.power}${game ? ' | game ' + J(row.game) : ''}`,
    );
  }
} catch (e) {
  console.log('ABORT', String(e.message ?? e).slice(0, 400));
}
scene?.kill();
fs.mkdirSync(path.join(LAB, 'capacity'), { recursive: true });
fs.writeFileSync(
  path.join(
    LAB,
    'capacity',
    `cap-${same ? 'same' : 'mixed'}${overlap ? '-overlap' : ''}${game ? '-game' : ''}-${Date.now()}.json`,
  ),
  JSON.stringify({ results, frames }, null, 1),
);
await Promise.all([P, ...B].map(c => c.close().catch(() => {})));
await srv.close();
await relay.close();
process.exit(0);
