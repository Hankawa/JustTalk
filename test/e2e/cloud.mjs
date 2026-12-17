// The paid service in real browsers: nobody here has a model. The providers are stand-ins that follow the published protocols, with the local engine behind
// them, so speech, text, voices and money take the real way through our side. How good, fast or dear a real provider is cannot be seen here.
//   node --experimental-strip-types test/e2e/cloud.mjs [--built] [--soniox] [--sentences=12] [--delays=ear,mind,mouth]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { launch, LAB, ROOT, sleep } from './lib.mjs';
import { browse, ears, heard, joined, outs, say, serve, start } from './browser.mjs';
import { makeEngine } from '../engine/harness.ts';
import { KEY, startVendors } from '../mock/vendors.ts';
import { startRelay } from '../../relay/server.mjs';
const arg = n => process.argv.find(a => a.startsWith(`--${n}=`))?.slice(n.length + 3),
  J = JSON.stringify,
  SONIOX = process.argv.includes('--soniox'),
  COUNT = +(arg('sentences') ?? 12);
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
const e = makeEngine('auto', 'cloud');
await e.start();
const prints = new Map(),
  f32 = b => Float32Array.from({ length: b.length >> 1 }, (_, i) => b.readInt16LE(i * 2) / 32768),
  up24 = x => Float32Array.from({ length: Math.floor(x.length * 1.5) }, (_, i) => x[Math.floor(i / 1.5)]);
const brain = {
  hear: async b => e.hear(f32(b)),
  translate: async (t, system) => {
    const name = system.match(/into ([\w ]+)\./)[1],
      to = { Chinese: 'zh', 'Simplified Chinese': 'zh', English: 'en', Japanese: 'ja' }[name];
    return e.translate(t, to);
  },
  speak: async (text, lang, voice, pcm) => {
    const spk = prints.get(voice);
    await e.speak({ id: 'x' + Math.random(), text, lang, ...(spk ? { voice: { v: 2, id: 'vvvv', spk } } : {}) }, c =>
      pcm(Buffer.from(c.buffer, c.byteOffset, c.byteLength)),
    );
  },
  voice: async (id, wav) => void prints.set(id, (await e.voiceFromCall(f32(wav.subarray(44)))).spk),
};
const vendors = await startVendors(brain);
const [de = 0, dm = 0, dv = 0] = (arg('delays') ?? '').split(',').map(Number);
Object.assign(vendors.delay, { ear: de || 0, mind: dm || 0, mouth: dv || 0 });
const relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  url = `ws://127.0.0.1:${relay.port}`,
  silent = path.join(LAB, 'silence.wav');
process.argv.includes('--built') ||
  (await import('node:child_process')).execFileSync(process.execPath, ['scripts/build-web.mjs'], { cwd: ROOT });
process.argv.push('--built');
const S = await import(pathToFileURL(path.join(ROOT, 'dist-server/server.mjs')).href);
const purseFile = path.join(LAB, 'e2e', 'purse.db');
for (const x of ['', '-wal', '-shm']) fs.rmSync(purseFile + x, { force: true });
const ali = { key: KEY, base: vendors.url, region: ':sg', voices: ['preset-1', 'preset-2'] },
  w = vendors.url.replace('http', 'ws'),
  son = {
    key: KEY,
    voices: ['preset-1'],
    urls: { ear: w + '/transcribe-websocket', mouth: w + '/tts-websocket', api: vendors.url + '/v1' },
  };
const gateway = () => {
  const purse = new S.Purse(purseFile, { day: 1, month: 10, personDay: 0.5 });
  return new S.Gateway(purse, {
    ear: () => (SONIOX ? new S.SonioxEar(son) : new S.AlibabaEar(ali)),
    minds: [
      new S.Chat({
        url: vendors.url + '/compatible-mode/v1/chat/completions',
        key: KEY,
        model: 'qwen3.8-flash',
        region: ':sg',
        extra: { enable_thinking: false },
      }),
    ],
    mouth: SONIOX ? new S.SonioxMouth(son) : new S.AlibabaMouth(ali),
    names: 'Example Cloud (Singapore)',
  });
};
let g = gateway(),
  srv = await serve({ relays: [url], cloud: g }),
  a,
  b,
  d;
const port = srv.port;
/** Short real sentences, as in latency.mjs, cut where the sound ends. They never leave this computer. */
const real = () => {
  const out = [];
  for (const f of fs.readdirSync(path.join(LAB, 'data/conv/mdzh')).filter(f => /^A.*wav$/.test(f))) {
    const x = fs.readFileSync(path.join(LAB, 'data/conv/mdzh', f)),
      who = f.slice(-9, -4);
    for (const l of fs.readFileSync(path.join(LAB, 'data/conv/mdzh', f.replace('wav', 'txt')), 'utf8').split('\n')) {
      const m = l.match(/^\[([\d.]+),([\d.]+)\]\s+(\S+)\s+\S+\s*(.*)/);
      if (!m || m[3] !== who || m[2] - m[1] < 1.2 || m[2] - m[1] > 3.5 || /\[/.test(m[4]) || m[4].trim().length < 6)
        continue;
      const s = new Int16Array(
          x.buffer.slice(
            x.byteOffset + 44 + Math.round(m[1] * 16000) * 2,
            x.byteOffset + 44 + Math.round(m[2] * 16000) * 2,
          ),
        ),
        loud = Math.max(...s.map(Math.abs)) * 0.04;
      let z = s.length;
      while (z > 0 && Math.abs(s[z - 1]) < loud) z--;
      out.push(Array.from(s.subarray(0, z)));
    }
  }
  const step = out.length / COUNT;
  return Array.from({ length: COUNT }, (_, i) => out[Math.floor(i * step)]);
};
try {
  [a, b] = await Promise.all([
    browse('cloud-a', srv.url, { wav: silent, locale: 'zh-CN' }),
    browse('cloud-b', srv.url, { wav: silent, locale: 'en-US' }),
  ]);
  await start(a, '小林');
  await start(b, 'Sam');
  const clips = {};
  for (const [l, x] of [
    ['zh', '你好，听得到我说话吗？今天我们用浏览器聊天。'],
    ['en', 'Yes, I can hear you very well. It really works.'],
  ]) {
    const p = [];
    await e.speak({ id: 'c', text: x, lang: l }, c => p.push(...c));
    clips[l] = p;
  }
  for (const c of [a, b]) await c.page.evaluate(`window.__clip=${J(clips)}`);
  const secret = await a.page.evaluate(() => window.__jt.newRoom('Cloud').then(() => window.__jt.state.call.secret));
  await b.page.evaluate(`window.__jt.join('${secret}','Cloud','room')`);
  await Promise.all([joined(a, 1), joined(b, 1)]);
  await a.wait(s => s.call.lost, 15000);
  await say(a, 'zh');
  await sleep(4000);
  ok(
    'nothing is sent to anybody before somebody agrees',
    vendors.seen.sockets === 0 && vendors.seen.chats.length === 0,
  );
  // ---- agreeing
  for (const c of [a, b]) {
    await c.page.locator('.strip.lost .btn').last().click();
    if (c === a) await c.shot('cloud-ask');
    await c.page.locator('dialog .switch input').click();
    await c.page.locator('dialog form input').fill(g.purse.makeCode(c.name, 0.5));
    if (c === a) await c.shot('cloud-code');
    await c.page.locator('dialog form .btn.main').click();
    await c.wait(s => s.cloud?.up && !s.cloud.no, 10000);
  }
  await a.wait(s => !s.call.lost && s.cloud.busy, 15000);
  await b.wait(s => !s.call.lost && s.cloud.busy, 15000);
  ok('with a code both can be understood', true);
  await sleep(1000);
  await ears(a);
  await ears(b);
  await say(a, 'zh');
  await b.wait(s => s.call.lines.some(l => l.out), 20000);
  await sleep(4500);
  ok(
    'the other side hears the translation',
    (await heard(b)) > 1,
    `${(await heard(b)).toFixed(1)} s: ${await outs(b)}`,
  );
  ok('the speaker sees their own words', (await a.state(s => s.call.lines.filter(l => l.who === s.me.pk).length)) > 0);
  await say(b, 'en');
  await a.wait(s => s.call.lines.some(l => l.out), 20000);
  await sleep(4000);
  ok('and back', (await heard(a)) > 1, `${(await heard(a)).toFixed(1)} s: ${await outs(a)}`);
  await a.shot('cloud-call');
  // ---- how long it takes and what it costs, on real short sentences
  await b.page.evaluate(
    `(()=>{const m=window.__jt.mixer,p=m.play.bind(m);m.play=(i,k,x)=>{if(x)(window.__first??=Date.now());p(i,k,x)}})()`,
  );
  const list = real(),
    waits = [],
    before = g.purse.report(),
    sec0 = vendors.seen.asrSec,
    t0 = Date.now();
  let spoken = 0;
  for (const x of list) {
    await b.page.evaluate('window.__first=undefined');
    const end = await a.page.evaluate(
      `new Promise(ok=>{const m=window.__jt.mixer,f=Float32Array.from(${J(x)},v=>v/32768),c=m.ctx.createBuffer(1,f.length,16000);c.copyToChannel(f,0);const s=m.ctx.createBufferSource();s.buffer=c;s.connect(m.mic.gain);s.onended=()=>ok(at+c.duration*1000);const at=Date.now();s.start()})`,
    );
    spoken += x.length / 16000;
    const first = await b.wait(() => window.__first, 9000).catch(() => undefined);
    if (first) waits.push(first - end);
    await sleep(2600);
  }
  const s = waits.slice().sort((p, q) => p - q),
    after = g.purse.report(),
    usd = after.today - before.today,
    sent = vendors.seen.asrSec - sec0;
  ok('real sentences are translated', waits.length >= COUNT * 0.8, `${waits.length}/${COUNT}`);
  console.log(
    `  end of speech -> translated voice: median ${s[s.length >> 1]} ms, slowest tenth ${s[Math.floor(s.length * 0.9)]} ms (stand-in providers, delays ${J(vendors.delay)})`,
  );
  console.log(
    `  ${((Date.now() - t0) / 1000).toFixed(0)} s of call, ${spoken.toFixed(1)} s of speech, ${sent.toFixed(1)} s sent to be recognised, $${usd.toFixed(5)} at list prices = $${((usd / spoken) * 60).toFixed(4)} per minute of speech`,
  );
  ok('silence is not sent', sent < spoken * 1.7 + COUNT * 0.3, `${(sent / spoken).toFixed(2)} x speech`);
  // ---- own voice
  const agree = await a.page.evaluate(
    `window.__jt.makeCloudVoice(Float32Array.from(${J(clips.zh)}.concat(${J(clips.zh)}),v=>v/32768)).then(()=>'ok',e=>e.message)`,
  );
  ok('a recording becomes a voice at the provider', agree === 'ok' && vendors.seen.voices.size === 1, agree);
  await b.wait(`s=>window.__jt.talk.members.get('${await a.state(s => s.me.pk)}')?.cloud`, 10000);
  await say(a, 'zh');
  await sleep(6000);
  ok(
    'translations use it',
    vendors.seen.voices.has(vendors.seen.spoken.at(-1).voice),
    vendors.seen.spoken.at(-1).voice,
  );
  await a.page.evaluate(() => window.__jt.dropCloudVoice());
  ok('deleting it deletes it there', vendors.seen.voices.size === 0);
  // ---- a computer joins: from now on nobody pays
  d = await launch('cloud-desk', {
    wav: silent,
    args: ['--mute-audio'],
    db: {
      onboarded: true,
      name: 'ハル',
      hears: ['ja'],
      settings: { publicRelays: false, relays: [url], sounds: false, learnTold: true, ui: 'ja' },
    },
  });
  await d.wait(s => s.engine?.speak === 'ready' && !s.busy, 180000);
  let took = 0,
    paid = 0;
  for (let round = 0; round < 4; round++) {
    await d.page.evaluate(`window.__jt.join('${secret}','Cloud','room')`);
    await Promise.all([joined(a, 2), joined(b, 2), joined(d, 2)]);
    await Promise.all([a, b].map(c => c.wait(s => !s.cloud.busy, 30000)));
    const count = () => vendors.seen.asrTasks + vendors.seen.chats.length + vendors.seen.spoken.length,
      n0 = count();
    await b.page.evaluate('window.__n={}');
    await say(a, 'zh');
    await sleep(7000);
    paid += count() - n0;
    if ((await heard(b)) > 1) took++;
    else
      for (const c of [a, b, d])
        console.log(
          c.name,
          J(
            await c.page.evaluate(
              `({m:[...window.__jt.talk.members.values()].map(m=>[m.name,m.hears,m.caps,m.connected]),listening:[...window.__jt.listening],done:[...window.__jt.talk.done],lines:window.__jt.state.call.lines.slice(-2),e:window.__jt.state.engine?.hear})`,
            ),
          ).slice(0, 1800),
        );
    await d.page.evaluate('window.__jt.hangup()');
    await Promise.all([a, b].map(c => c.wait(s => s.cloud.busy && s.call.people.length === 1, 90000)));
    await say(a, 'zh');
    await sleep(5500);
  }
  ok('when a desktop friend joins, their computer takes over', took === 4, `${took} of 4 times`);
  ok('and nothing is paid meanwhile', paid === 0);
  await d.close();
  d = undefined;
  // ---- trouble
  vendors.broken.add('mouth');
  for (let i = 0; i < 3; i++) {
    await say(a, 'zh');
    await sleep(6500);
  }
  const lines = await b.state(s => s.call.lines.slice(-2).map(l => [l.state, !!l.out]));
  ok(
    'without a voice there are still captions',
    lines.every(l => l[1]),
    J(lines),
  );
  vendors.broken.delete('mouth');
  await srv.close();
  await a.wait(s => !s.cloud.up, 10000);
  ok('a restart of the server does not end the call', (await b.state(s => s.call.people.length)) === 1);
  g = gateway();
  srv = await S.start({ port, host: '127.0.0.1', root: path.join(ROOT, 'dist-web'), relays: [url], cloud: g });
  await Promise.all([a, b].map(c => c.wait(s => s.cloud.up && !s.cloud.no && s.cloud.busy, 45000)));
  await b.page.evaluate('window.__n={}');
  await say(a, 'zh');
  await sleep(6000);
  ok('and it goes on by itself afterwards', (await heard(b)) > 1);
  g.purse.set('limit.day', '0.0000001');
  await say(a, 'zh');
  await a.wait(s => s.cloud.no === 'day-limit', 15000);
  await b.wait(s => s.call.lost, 20000);
  ok('when the budget is used up people are told', true, await a.state(s => s.cloud.no));
  await b.shot('cloud-empty');
  ok('our messages follow the published protocols', !vendors.seen.wrong.length, J(vendors.seen.wrong));
  const bad = [a, b].flatMap(c => c.errors);
  ok('no page errors', !bad.length, bad.slice(0, 3).join(' | '));
} catch (x) {
  fail++;
  console.log('ABORT', x.message.slice(0, 400));
  for (const c of [a, b, d])
    if (c) {
      await c.shot('fail-' + c.name).catch(() => {});
      console.log(
        c.name,
        c.errors.slice(0, 4),
        J(
          await c
            .state(s => ({
              cloud: s.cloud,
              set: s.set.cloud,
              call: s.call && {
                lost: s.call.lost,
                p: s.call.people.map(p => [p.name, p.caps, p.stats?.state]),
                l: s.call.lines.slice(-3),
              },
            }))
            .catch(() => ''),
        ).slice(0, 1500),
      );
    }
}
await Promise.all([a, b, d].map(c => c?.close()));
await srv.close().catch(() => {});
await vendors.close();
await relay.close();
await e.stop();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
