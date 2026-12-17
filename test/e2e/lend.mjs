// Two people in browsers talk while a friend's computer, whose owner is not in the call, translates for them. Also: own captions, learning a voice
// without any model on the device, messages translated by whoever wrote them, and what happens when the helping computer goes away.
//   node test/e2e/lend.mjs [--exe=<JustTalk.exe>] [--built]
import fs from 'node:fs';
import path from 'node:path';
import { devices } from 'playwright';
import { launch, LAB, sleep } from './lib.mjs';
import { browse, serve, start, say, ears, heard, joined, outs } from './browser.mjs';
import { startRelay } from '../../relay/server.mjs';
import { likeness } from '../../src/shared/voicebank.ts';
const exe = process.argv.find(a => a.startsWith('--exe='))?.slice(6),
  J = JSON.stringify;
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
/** Sentences of one person from a real dialogue. */
const talk = (name, who, skip, n) => {
  const f = path.join(LAB, 'data/conv/mdzh', name),
    b = fs.readFileSync(f + '.wav'),
    out = [];
  for (const l of fs.readFileSync(f + '.txt', 'utf8').split('\n')) {
    const m = l.match(/^\[([\d.]+),([\d.]+)\]\s+(\S+)\s+\S+\s*(.*)/);
    if (!m || m[3] !== who || m[2] - m[1] < 2.2 || m[2] - m[1] > 9 || /\[/.test(m[4])) continue;
    out.push(b.subarray(44 + Math.round(m[1] * 16000) * 2, 44 + Math.round(m[2] * 16000) * 2).toString('base64'));
  }
  return out.slice(skip, skip + n);
};
const relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  url = `ws://127.0.0.1:${relay.port}`,
  srv = await serve({ relays: [url] }),
  silent = path.join(LAB, 'silence.wav');
let d, a, b;
const friends = async (x, y) => {
  await x.page.evaluate(`window.__jt.addFriend('${await y.state(s => s.me.code)}')`);
  await y.wait(s => s.friends.some(f => f.state === 'in'), 20000);
  await y.page.evaluate(() => window.__jt.accept(window.__jt.state.friends.find(f => f.state === 'in').pk));
  const pk = await y.state(s => s.me.pk);
  await x.wait(`s=>s.friends.find(f=>f.pk==='${pk}')?.state==='friend'`, 20000);
};
try {
  [d, a, b] = await Promise.all([
    launch('lend-desk', {
      exe,
      wav: silent,
      args: ['--mute-audio'],
      db: {
        onboarded: true,
        name: '小林',
        hears: ['zh'],
        settings: { publicRelays: false, relays: [url], sounds: false, learnTold: true, ui: 'zh' },
      },
    }),
    browse('lend-a', srv.url, { wav: silent, locale: 'en-US' }),
    browse('lend-b', srv.url, { wav: silent, locale: 'ja-JP', device: devices['iPhone 15'] }),
  ]);
  await start(a, 'Ana');
  await start(b, 'ゆい');
  await d.wait(s => s.engine?.speak === 'ready' && !s.busy, 180000);
  await friends(a, d);
  await friends(a, b);
  const dpk = await d.state(s => s.me.pk),
    apk = await a.state(s => s.me.pk);
  const clips = {};
  for (const [l, x] of [
    ['en', 'Hi! I just got back from the beach, and my hair is full of sand.'],
    ['ja', 'いいなあ。私もずっと海に行きたいと思っていたんです。'],
    ['en2', 'Then come with us next weekend. We still have a free seat in the car.'],
    ['en3', 'Bring your swimsuit and something to eat, the rest is already packed.'],
  ])
    clips[l] = await d.page.evaluate(
      `(async()=>{const p=[];await window.__jt.ai.speak({id:'c',text:${J(x)},lang:'${l.slice(0, 2)}'},c=>p.push(...c));return p})()`,
    );
  for (const c of [a, b]) await c.page.evaluate(`window.__clip=${J(clips)}`);
  // ---- a message written on the desktop is translated by the desktop, for a browser that cannot
  await d.page.evaluate(`window.__jt.sendDm('${apk}','周末一起去海边吧')`);
  const out = await a.wait(`s=>s.dms['${dpk}']?.find(m=>m.out)?.out`, 20000).catch(() => '');
  ok('a friend’s computer translates its own message for the browser', /beach|sea|coast/i.test(out), out);
  // ---- the call
  const secret = await a.page.evaluate(() => window.__jt.newRoom('Beach').then(() => window.__jt.state.call.secret));
  await b.page.evaluate(`window.__jt.join('${secret}','Beach','room')`);
  await Promise.all([joined(a, 1), joined(b, 1)]);
  await a.wait(s => s.call.lost, 15000);
  ok('both notice that nobody can translate', true);
  await a.shot('lend-lost');
  await a.page.locator('.strip.lost .btn').first().click();
  await d.wait(s => s.wantsHelp, 15000);
  await d.shot('lend-asked');
  ok('the owner of the computer is asked', (await d.state(s => s.wantsHelp.name)) === 'Beach');
  let t = Date.now();
  await d.page.locator('.strip .btn').nth(2).click();
  await a.wait(s => s.call.people.some(p => p.helper && p.ready && p.caps.hear), 30000);
  await b.wait(s => s.call.people.some(p => p.helper && p.ready), 30000);
  ok('their computer joins as a helper', true, `${Date.now() - t} ms`);
  ok('and the owner is not in a call', await d.state(s => !s.call && !!s.lending), J(await d.state(s => s.lending)));
  await a.wait(s => !s.call.lost, 15000);
  await ears(a);
  await ears(b);
  await sleep(1500);
  await say(a, 'en');
  await b.wait(s => s.call.lines.some(l => l.out), 25000);
  await sleep(5000);
  ok('the phone hears the translation', (await heard(b)) > 1, `${(await heard(b)).toFixed(1)} s: ${await outs(b)}`);
  const own = await a.state(s =>
    s.call.lines
      .filter(l => l.who === s.me.pk)
      .map(l => l.text)
      .join(' '),
  );
  ok('people in a browser see their own words', /beach/i.test(own), own);
  await say(b, 'ja');
  await a.wait(s => s.call.lines.some(l => l.out), 25000);
  await sleep(4000);
  ok('and the answer arrives', (await heard(a)) > 1, `${(await heard(a)).toFixed(1)} s: ${await outs(a)}`);
  await d.shot('lend-now');
  await a.shot('lend-call');
  await b.shot('lend-phone');
  // ---- a correction reaches the one who translates
  const key = await a.state(s => s.call.lines.find(l => l.who === s.me.pk && /beach/i.test(l.text)).key);
  await a.page.evaluate(`window.__jt.fixLine('${key}','Hi! I just got back from the mountains.')`);
  const fixed = await b.wait(s => s.call.lines.find(l => l.fixed && l.out)?.out, 15000).catch(() => '');
  ok('a correction is translated again', /山/.test(fixed), fixed);
  // ---- the voice
  // real talk of one person (a public corpus, played into the microphone of a local browser); made-up voices differ from sentence to sentence
  const real = talk('A1012_S0004_0_G0019', 'G0019', 0, 14);
  for (const x of real) {
    const ms = await a.page.evaluate(
      `(()=>{const r=atob('${x}'),n=r.length/2,f=new Float32Array(n);for(let i=0;i<n;i++){const v=r.charCodeAt(2*i)|(r.charCodeAt(2*i+1)<<8);f[i]=(v>32767?v-65536:v)/32768}const m=window.__jt.mixer,b=m.ctx.createBuffer(1,n,16000);b.copyToChannel(f,0);const s=m.ctx.createBufferSource();s.buffer=b;s.connect(m.mic.gain);s.start();return n/16})()`,
    );
    await sleep(ms + 1400);
  }
  await sleep(2500);
  const v = await a.state(s => s.voice);
  ok('a voice is learned without a model on the device', !!v && v.only, J(v));
  const same = await d.page.evaluate(
    `(async()=>{const f=b=>{const r=atob(b),n=r.length/2,x=new Float32Array(Math.floor(n*1.5));for(let i=0;i<x.length;i++){const k=Math.floor(i/1.5),v=r.charCodeAt(2*k)|(r.charCodeAt(2*k+1)<<8);x[i]=(v>32767?v-65536:v)/32768}return x};const j=window.__jt.ai;return [await j.voiceFromCall(f('${talk('A1012_S0004_0_G0019', 'G0019', 20, 30).sort((x, y) => y.length - x.length)[0]}')),await j.voiceFromCall(f('${talk('A1091_S0004_0_G0021', 'G0021', 0, 30).sort((x, y) => y.length - x.length)[0]}'))].map(v=>v.spk)})()`,
  );
  const mine = await a.page.evaluate('window.__jt.voice?.spk'),
    like = mine ? same.map(x => +likeness(mine, x).toFixed(2)) : [0, 0];
  ok(
    'it sounds like the speaker and not like somebody else',
    like[0] > like[1] + 0.2,
    `own ${like[0]}, other ${like[1]}`,
  );
  const share = () => d.page.evaluate(`!!window.__jt.lend?.talk.members.get('${apk}')?.voice`);
  if (!exe) {
    ok('it is given to nobody before its owner has said so', !(await share()));
    await a.page.evaluate(() => window.__jt.setSetting({ voiceShare: 'all', voiceAsked: true }));
    await sleep(800);
    ok('and to the people in the call afterwards', await share());
  }
  // ---- the owner needs the computer
  await d.page.locator('.strip .btn').first().click();
  await a.wait(s => s.call.lost && !s.call.people.some(p => p.helper), 20000);
  ok('the owner can stop it at any time', await d.state(s => !s.lending));
  await d.page.evaluate(() => window.__jt.setSetting({ lend: 'yes' }));
  t = Date.now();
  await a.wait(s => s.call.people.some(p => p.helper && p.ready), 60000);
  ok('once allowed for good, help comes without asking', true, `${Date.now() - t} ms`);
  for (const c of [a, b]) await c.page.evaluate('window.__jt.hangup()');
  await d.wait(s => !s.lending, 45000);
  ok('the computer leaves when nobody is left', true);
  ok(
    'no page errors',
    ![d, a, b].some(c => c.errors.length),
    [d, a, b]
      .flatMap(c => c.errors)
      .slice(0, 3)
      .join(' | '),
  );
} catch (e) {
  fail++;
  console.log('ABORT', e.message.slice(0, 400));
  for (const c of [d, a, b])
    if (c) {
      await c.shot('fail-' + c.name).catch(() => {});
      console.log(
        c.name,
        c.errors.slice(0, 4),
        J(
          await c
            .state(s => ({
              l: s.lending,
              lends: window.__jt.lends,
              caps: window.__jt.caps,
              able: [...window.__jt.able],
              w: s.wantsHelp,
              f: s.friends.map(f => [f.name, f.state]),
              call: s.call && { lost: s.call.lost, asked: s.call.asked, p: s.call.people, l: s.call.lines.slice(-3) },
            }))
            .catch(() => ''),
        ).slice(0, 1500),
      );
    }
}
await Promise.all([d, a, b].map(c => c?.close()));
await srv.close();
await relay.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
