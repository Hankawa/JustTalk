// Resources and long-call stability. A = GPU, B = processor only; each runs its own engine, as on two real computers.
//   node test/e2e/perf.mjs [minutes=3]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { launch, LAB, sleep } from './lib.mjs';
import { startRelay } from '../../relay/server.mjs';
const MIN = +(process.argv[2] ?? 3);
const relay = await startRelay({ port: 0, host: '127.0.0.1' });
const net = { publicRelays: false, relays: [`ws://127.0.0.1:${relay.port}`] };
const silent = path.join(LAB, 'silence.wav');
const ps = c =>
  JSON.parse(execFileSync('powershell', ['-NoProfile', '-Command', c], { maxBuffer: 1e8 }).toString() || '[]');
const tree = async c => {
  const pids = [
    ...(await c.app.evaluate(({ app }) => app.getAppMetrics().map(m => [m.pid, m.type, m.serviceName ?? '']))),
    ...(await c.state(s => s.engine.pids)).map((p, i) => [p, ['ear', 'mind', 'mouth'][i], '']),
  ];
  const q = ps(
    `Get-Process -Id ${pids.map(p => p[0]).join()} -ErrorAction SilentlyContinue | Select-Object Id,@{n='ws';e={$_.PrivateMemorySize64}},@{n='cpu';e={$_.TotalProcessorTime.TotalSeconds}} | ConvertTo-Json -Compress`,
  );
  const by = new Map([].concat(q).map(x => [x.Id, x]));
  return pids.map(([p, t, s]) => ({
    t: t === 'Utility' ? (s.includes('node') ? 'engine' : 'util') : t,
    mb: (by.get(p)?.ws ?? 0) / 1e6,
    cpu: by.get(p)?.cpu ?? 0,
  }));
};
const sum = (x, k, f = () => true) => x.filter(f).reduce((n, y) => n + y[k], 0);
const med = x => [...x].sort((a, b) => a - b)[x.length >> 1],
  p95 = x => [...x].sort((a, b) => a - b)[Math.floor(x.length * 0.95)];
const gpu = () => {
  try {
    return +execFileSync('nvidia-smi', ['--query-gpu=memory.used', '--format=csv,noheader,nounits']).toString();
  } catch {
    return NaN;
  }
};
const ai = t => ['ear', 'mind', 'mouth'].includes(t.t);
const g0 = gpu();
const mk = (n, name, l, dev) =>
  launch('perf-' + n, {
    wav: silent,
    args: ['--mute-audio', `--device=${dev}`],
    db: { onboarded: true, name, hears: [l], settings: { ...net, ui: l } },
  });
const a = await mk('a', '小林', 'zh', 'auto');
await a.wait(s => s.engine?.speak === 'ready' && !s.busy, 120000);
const g1 = gpu();
const b = await mk('b', 'Maya', 'en', 'cpu');
await b.wait(s => s.engine?.speak === 'ready' && !s.busy, 180000);
const out = {
  gpuMB: g1 - g0,
  probeGpu: await a.state(s => s.engine.probe),
  probeCpu: await b.state(s => s.engine.probe),
};
console.log(
  'A probe',
  JSON.stringify(out.probeGpu),
  '\nB probe',
  JSON.stringify(out.probeCpu),
  '\nvideo memory for A',
  out.gpuMB,
  'MB',
);
const L = {
  zh: [
    '昨天晚上我看了一部特别有意思的电影。',
    '你那边天气怎么样？',
    '我觉得这个主意不错，我们试试看吧。',
    '等一下，我先去倒杯水。',
    '哈哈，太好笑了，真有你的。',
    '下个月我打算去海边玩几天。',
  ],
  en: [
    'I just finished work and I am finally home.',
    'Do you want to play something later?',
    'Honestly, I did not expect it to be that difficult.',
    'Let me check and get back to you in a minute.',
    'That was the best meal I have had in a long time.',
    'What time works for you tomorrow?',
  ],
};
const clips = {};
for (const l of ['zh', 'en'])
  clips[l] = await a.page.evaluate(
    `(async()=>{const r=[];for(const t of ${JSON.stringify(L[l])}){const p=[];await window.__jt.ai.speak({id:'c'+Math.random(),text:t,lang:'${l}'},c=>p.push(...c));let a=0,z=p.length;while(a<z&&Math.abs(p[a])<400)a++;while(z>a&&Math.abs(p[z-1])<400)z--;r.push(p.slice(a,z))}return r})()`,
  );
await a.page.evaluate(`window.__jt.newRoom('soak')`);
const sec = await a.wait(s => s.call?.secret);
await b.page.evaluate(`window.__jt.join('${sec}','soak','room')`);
await Promise.all(
  [a, b].map(c => c.wait(s => s.call?.people[0]?.ready && s.call.people[0].stats?.state === 'direct', 30000)),
);
for (const c of [a, b])
  await c.page.evaluate(
    `(()=>{const m=window.__jt.mixer,play=m.play.bind(m),seen=new Set();window.__clips=${JSON.stringify(clips)};window.__heard=[];m.play=(i,c,p)=>{play(i,c,p);const v=m.voice(i);if(p&&!seen.has(c)&&v.nodes.size){seen.add(c);window.__heard.push(Date.now())}};window.__say=(l,k)=>{const f=Float32Array.from(window.__clips[l][k],v=>v/32768),a=m.ctx.createBuffer(1,f.length,24000);a.copyToChannel(f,0);const s=m.ctx.createBufferSource();s.buffer=a;s.connect(m.mic.gain);s.onended=()=>{s.disconnect();s.buffer=null};s.start();return Date.now()+f.length/24}})()`,
  );
const t0 = Date.now(),
  idle0 = await Promise.all([a, b].map(tree));
await sleep(8000);
const idle1 = await Promise.all([a, b].map(tree));
const pct = (x, y, f) => ((sum(y, 'cpu', f) - sum(x, 'cpu', f)) / 8) * 100;
out.idle = [0, 1].map(i => ({
  appCpu: +pct(idle0[i], idle1[i], t => !ai(t)).toFixed(0),
  aiCpu: +pct(idle0[i], idle1[i], ai).toFixed(0),
}));
console.log('in a silent call, CPU (100 = one core)', JSON.stringify(out.idle));
const lat = { onGpu: [], onCpu: [] },
  rows = [];
let k = 0,
  missed = 0,
  busy0 = await Promise.all([a, b].map(tree)),
  tb = Date.now();
while (Date.now() - t0 < MIN * 60000) {
  const fromA = k % 2 === 0,
    s = fromA ? a : b,
    l = fromA ? b : a,
    i = (k >> 1) % 6;
  await l.page.evaluate('window.__heard.length=0');
  const end = await s.page.evaluate(`window.__say('${fromA ? 'zh' : 'en'}',${i})`);
  const w = Date.now();
  let h;
  while (Date.now() - w < 20000) {
    h = await l.page.evaluate('window.__heard[0]');
    if (h && Date.now() > end) break;
    await sleep(60);
  }
  if (h) lat[fromA ? 'onCpu' : 'onGpu'].push(h - end);
  else missed++;
  await sleep(2600);
  k++;
  if (k % 12 === 0) {
    const m = await Promise.all([a, b].map(tree));
    const r = {
      min: +((Date.now() - t0) / 60000).toFixed(1),
      aApp: Math.round(sum(m[0], 'mb', t => !ai(t))),
      aAi: Math.round(sum(m[0], 'mb', ai)),
      bApp: Math.round(sum(m[1], 'mb', t => !ai(t))),
      bAi: Math.round(sum(m[1], 'mb', ai)),
      gpu: gpu() - g0,
      gpuLat: Math.round(med(lat.onGpu.slice(-6))),
      cpuLat: Math.round(med(lat.onCpu.slice(-6))),
    };
    const cdp = await (a.cdp ??= a.page.context().newCDPSession(a.page));
    await cdp.send('HeapProfiler.collectGarbage');
    r.heap = Math.round((await cdp.send('Runtime.getHeapUsage')).usedSize / 1e6);
    r.parts = Object.fromEntries(m[0].filter(t => !ai(t)).map(t => [t.t, Math.round(t.mb)]));
    rows.push(r);
    console.log(JSON.stringify(r));
  }
}
const busy1 = await Promise.all([a, b].map(tree)),
  dt = (Date.now() - tb) / 1000;
out.talk = [0, 1].map(i => ({
  appCpu: Math.round(((sum(busy1[i], 'cpu', t => !ai(t)) - sum(busy0[i], 'cpu', t => !ai(t))) / dt) * 100),
  aiCpu: Math.round(((sum(busy1[i], 'cpu', ai) - sum(busy0[i], 'cpu', ai)) / dt) * 100),
}));
out.lat = Object.fromEntries(
  Object.entries(lat).map(([n, x]) => [
    n,
    {
      n: x.length,
      p50: Math.round(med(x)),
      p95: Math.round(p95(x)),
      firstQuarter: Math.round(med(x.slice(0, Math.ceil(x.length / 4)))),
      lastQuarter: Math.round(med(x.slice(-Math.ceil(x.length / 4)))),
    },
  ]),
);
out.rows = rows;
out.missed = missed;
out.turns = k;
out.restarts = await Promise.all([a, b].map(c => c.state(s => s.engine.errors.length)));
out.net = await a.state(s => s.call.people[0].stats);
console.log(JSON.stringify({ ...out, rows: undefined }, null, 1));
fs.writeFileSync(path.join(LAB, 'out', `perf-${MIN}min.json`), JSON.stringify(out, null, 1));
console.log('errors', a.errors.length, b.errors.length);
await Promise.all([a.close(), b.close()]);
await relay.close();
process.exit();
