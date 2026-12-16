// Friends, direct messages, ringing, helping a computer without AI, TURN-only networks — over the real public relays by default.
//   node test/e2e/social.mjs [--local]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { launch, LAB, sleep } from './lib.mjs';
import { startRelay } from '../../relay/server.mjs';
import { startShared } from './shared-engine.mjs';
const Turn = createRequire(import.meta.url)('node-turn');
const LOCAL = process.argv.includes('--local'),
  exe = process.argv.find(a => a.startsWith('--exe='))?.slice(6);
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
const relay = LOCAL ? await startRelay({ port: 0, host: '127.0.0.1' }) : undefined;
const shared = await startShared();
const empty = path.join(LAB, 'nomodels');
fs.rmSync(empty, { recursive: true, force: true });
fs.mkdirSync(empty);
const ip =
  Object.values(os.networkInterfaces())
    .flat()
    .find(i => i.family === 'IPv4' && !i.internal && /^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(i.address))
    ?.address ?? '127.0.0.1'; // sockets bound to a real interface cannot reach loopback on Windows
const turn = new Turn({
  listeningPort: 34780,
  listeningIps: [ip],
  relayIps: [ip],
  authMech: 'long-term',
  credentials: { jt: 'secret' },
  debugLevel: 'OFF',
});
turn.start();
const net = { publicRelays: !LOCAL, relays: LOCAL ? [`ws://127.0.0.1:${relay.port}`] : [] };
const silent = path.join(LAB, 'silence.wav');
const J = JSON.stringify;
let a, b;
try {
  [a, b] = await Promise.all([
    launch('soc-a', {
      exe,
      wav: silent,
      args: ['--mute-audio'],
      env: { JT_ATTACH: shared.file },
      db: { onboarded: true, name: '小林', hears: ['zh'], settings: { ...net, ui: 'zh' } },
    }),
    launch('soc-b', {
      exe,
      wav: silent,
      models: empty,
      args: ['--mute-audio'],
      db: { onboarded: true, name: 'Maya', hears: ['en'], settings: { ...net, ui: 'en' } },
    }),
  ]);
  await Promise.all([a, b].map(c => c.wait(s => s.relays.some(r => r.up), 20000)));
  ok('rendezvous servers reachable', true, (await a.state(s => s.relays.filter(r => r.up).length)) + ' up');
  await a.wait(s => s.engine?.speak === 'ready' && !s.busy, 120000);
  await b.wait(s => !!s.engine && !s.busy, 30000);
  const code = await b.state(s => s.me.code);
  await a.page.locator('.tile').nth(2).click();
  await a.page.locator('dialog input').fill(code);
  await a.page.locator('dialog form .main').click();
  let t = Date.now();
  await b.wait(s => s.friends.some(f => f.state === 'in' && f.name === '小林'), 60000);
  ok('friend request arrives', true, `${Date.now() - t} ms`);
  await a.page.keyboard.press('Escape');
  await b.page.getByRole('button', { name: 'Accept' }).click();
  await Promise.all([
    a.wait(s => s.friends[0]?.state === 'friend' && s.friends[0].name === 'Maya', 60000),
    b.wait(s => s.friends[0]?.state === 'friend'),
  ]);
  await Promise.all([a, b].map(c => c.wait((s, j) => j.online(s.friends[0].pk), 60000)));
  ok('both are friends and online', true);
  t = Date.now();
  await b.page.locator('.list .item').first().click();
  await b.page.locator('.composer textarea').fill('Are you free to talk tonight?');
  await b.page.keyboard.press('Enter');
  await a.wait(s => Object.values(s.dms)[0]?.some(m => m.out), 60000);
  ok(
    'direct message arrives translated',
    true,
    `${Date.now() - t} ms: ${await a.state(s => Object.values(s.dms)[0][0].out)}`,
  );
  await b.wait(s => Object.values(s.dms)[0][0].state === 'sent', 30000);
  ok('delivery is confirmed', true);
  await b.shot('dm-B');
  t = Date.now();
  await a.page.locator('.list .item').first().click();
  await a.page.locator('.chat header .main').click();
  await b.wait(s => s.incoming, 60000);
  ok('the call rings', true, `${Date.now() - t} ms`);
  await b.shot('ring-B');
  await b.page.getByRole('button', { name: 'Answer' }).click();
  t = Date.now();
  await Promise.all(
    [a, b].map(c => c.wait(s => s.call?.people[0]?.ready && s.call.people[0].stats?.state === 'direct', 60000)),
  );
  ok('answering connects directly', true, `${Date.now() - t} ms`);
  const say = (c, text, lang) =>
    c.page.evaluate(
      `(async()=>{const j=window.__jt,m=j.mixer;const p=window.__clip[${J(lang)}];const f=Float32Array.from(p,v=>v/32768),a=m.ctx.createBuffer(1,f.length,24000);a.copyToChannel(f,0);const s=m.ctx.createBufferSource();s.buffer=a;s.connect(m.mic.gain);s.start();return f.length/24})()`,
    );
  const clips = {};
  for (const [l, x] of [
    ['zh', '你好，听得到我说话吗？我们终于聊上了。'],
    ['en', 'Hi! Yes, I can hear you clearly. This is amazing.'],
  ])
    clips[l] = await a.page.evaluate(
      `(async()=>{const p=[];await window.__jt.ai.speak({id:'c',text:${J(x)},lang:'${l}'},c=>p.push(...c));return p})()`,
    );
  for (const c of [a, b]) await c.page.evaluate(`window.__clip=${J(clips)}`);
  await b.page.evaluate(
    `(()=>{const m=window.__jt.mixer,p=m.play.bind(m);window.__n=0;m.play=(i,c,x)=>{if(x)window.__n+=x.length;p(i,c,x)}})()`,
  );
  await say(a, '', 'zh');
  await b.wait(s => s.call.lines.some(l => !l.live && l.out && /[a-z]/i.test(l.out)), 30000);
  // the greeting is often translated on its own; the rest of the sentence has to follow
  const all = await b
    .wait(s => /talk|chat|finally/i.test(s.call.lines.map(l => l.out ?? '').join(' ')), 12000)
    .catch(() => false);
  await sleep(2500);
  ok('the whole sentence arrives', all);
  ok(
    'a computer without AI hears the translation (made by the friend)',
    (await b.page.evaluate('window.__n')) > 24000,
    await b.state(s =>
      s.call.lines
        .filter(l => l.out)
        .map(l => l.out)
        .join(' '),
    ),
  );
  await say(b, '', 'en');
  await a.wait(s => s.call.lines.some(l => l.out && /[一-鿿]/.test(l.out)), 30000);
  ok(
    'and is understood (the friend also does the listening)',
    true,
    await a.state(s =>
      s.call.lines
        .filter(l => /[一-鿿]/.test(l.out ?? ''))
        .map(l => l.out)
        .join(' '),
    ),
  );
  await sleep(1500);
  await b.shot('room-noai');
  await a.page.evaluate('window.__jt.hangup()');
  await b.wait(s => !s.call?.people.length, 10000);
  await b.page.evaluate('window.__jt.hangup()');
  for (const c of [a, b])
    await c.page.evaluate(
      `window.__jt.setSetting({turn:{url:'turn:${ip}:34780',user:'jt',pass:'secret'},relayOnly:true})`,
    );
  const sec = await a.page.evaluate(`window.__jt.newRoom('turn').then(()=>window.__jt.state.call.secret)`);
  await b.page.evaluate(`window.__jt.join('${sec}','turn','room')`);
  const relayed = await Promise.all(
    [a, b].map(c =>
      c
        .wait(s => s.call?.people[0]?.stats?.state === 'relayed' && s.call.people[0].ready, 45000)
        .then(
          () => true,
          () => false,
        ),
    ),
  );
  ok('works when only a TURN relay is possible', relayed.every(Boolean));
  ok(
    'no page errors',
    !a.errors.length && !b.errors.length,
    [...a.errors, ...b.errors].slice(0, 2).join(' ').slice(0, 200),
  );
} catch (e) {
  fail++;
  console.log('ABORT', e.message.slice(0, 300));
  for (const c of [a, b])
    if (c) {
      await c.shot('fail-' + c.name).catch(() => {});
      console.log(
        c.name,
        c.errors.slice(0, 3),
        J(
          await c
            .state(s => ({
              r: s.relays,
              f: s.friends,
              call: s.call && { p: s.call.people, l: s.call.lines.slice(-3) },
              e: s.engine && [s.engine.hear, s.engine.speak, s.busy],
            }))
            .catch(() => ''),
        ).slice(0, 1200),
      );
    }
}
await Promise.all([a, b].map(c => c?.close()));
await shared.stop();
turn.stop();
await relay?.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
