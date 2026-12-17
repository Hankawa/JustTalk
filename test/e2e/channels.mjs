// A group as a place: channels, voice rooms that are always there, who may change them, and members who were away or use an old version.
//   node test/e2e/channels.mjs [--exe=<JustTalk.exe>] [--old=<JustTalk.exe 0.2.x>] [--built]
import fs from 'node:fs';
import path from 'node:path';
import { launch, LAB, sleep } from './lib.mjs';
import { browse, ears, heard, joined, say, serve, start } from './browser.mjs';
import { startRelay } from '../../relay/server.mjs';
const arg = n => process.argv.find(a => a.startsWith(`--${n}=`))?.slice(n.length + 3),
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
  silent = path.join(LAB, 'silence.wav'),
  empty = path.join(LAB, 'nomodels');
fs.mkdirSync(empty, { recursive: true });
const set = { publicRelays: false, relays: [url], sounds: false, learnTold: true };
let d, a, b, o;
const befriend = async (x, y) => {
  const pk = await x.state(s => s.me.pk);
  await x.page.evaluate(`window.__jt.addFriend('${await y.state(s => s.me.code)}')`);
  await y.wait(`s=>s.friends.some(f=>f.pk==='${pk}')`, 20000);
  await y.page.evaluate(`window.__jt.accept('${pk}')`);
  await x.wait(`s=>s.friends.find(f=>f.pk==='${await y.state(s => s.me.pk)}')?.state==='friend'`, 20000);
};
try {
  [d, o, a, b] = await Promise.all([
    launch('ch-desk', {
      exe: arg('exe'),
      wav: silent,
      args: ['--mute-audio'],
      db: { onboarded: true, name: '小林', hears: ['zh'], settings: { ...set, ui: 'zh' } },
    }),
    arg('old')
      ? launch('ch-old', {
          exe: arg('old'),
          wav: silent,
          models: empty,
          args: ['--mute-audio'],
          db: { onboarded: true, name: 'Olaf', hears: ['de'], settings: { ...set, ui: 'en' } },
        })
      : undefined,
    browse('ch-a', srv.url, { wav: silent, locale: 'en-US' }),
    browse('ch-b', srv.url, { wav: silent, locale: 'ja-JP' }),
  ]);
  await start(a, 'Ana');
  await start(b, 'ゆい');
  for (const x of [a, b, o]) if (x) await befriend(d, x);
  await d.wait(s => s.engine?.speak === 'ready' && !s.busy, 180000);
  const pks = await d.state(s => s.friends.map(f => f.pk)),
    apk = await a.state(s => s.me.pk),
    bpk = await b.state(s => s.me.pk),
    dpk = await d.state(s => s.me.pk);
  // ---- founding
  await d.page.evaluate(`window.__jt.createGroup('周末',${J(pks)})`);
  let g = await d.state(s => s.groups[0].secret);
  for (const x of [a, b, o]) if (x) await x.wait(s => s.groups.length === 1, 20000);
  await d.page.locator('.side .item', { hasText: '周末' }).click();
  ok('a new group shows its two channels', (await d.page.locator('.side .cat').count()) === 2);
  await d.page.locator('.side .item.home').click();
  const add = (x, kind, name, about) =>
    x.page.evaluate(`window.__jt.setChannel('${g}',undefined,${J({ kind, name, about })})`);
  const games = await add(d, 'text', 'games', 'Everything about VRChat and other games'),
    movie = await add(d, 'voice', 'Movie night', 'Quiet company is fine');
  const names = x =>
    x.state(s =>
      window.__jt
        .place(s.groups[0])
        .channels.slice(2)
        .map(c => c.name),
    );
  for (const x of [a, b]) await x.wait(s => window.__jt.place(s.groups[0]).channels.slice(2).length === 2, 20000);
  ok('channels appear for everybody', (await names(a)).join() === 'games,Movie night');
  ok(
    'members know who founded the group',
    (await a.state(s => window.__jt.place(s.groups[0]).founder)) === dpk &&
      !(await a.state(s => window.__jt.mayManage(s.groups[0]))),
  );
  await add(a, 'text', 'mine', '');
  await sleep(1500);
  ok('others cannot add channels', (await names(d)).length === 2 && (await names(b)).length === 2);
  // ---- text
  await a.page.evaluate(`window.__jt.sendGroup('${g}','Who is up for a new world tonight?','${games}')`);
  await a.page.evaluate(`window.__jt.sendGroup('${g}','Hello everybody')`);
  await d.wait(`s=>window.__jt.messagesOf('${g}','${games}')[0]?.out`, 20000);
  const texts = (x, ch) => x.page.evaluate(`window.__jt.messagesOf('${g}','${ch}').map(m=>m.text)`);
  ok(
    'each channel has its own conversation',
    (await texts(d, games)).length === 1 && (await texts(d, '')).join() === 'Hello everybody',
    await d.page.evaluate(`window.__jt.messagesOf('${g}','${games}')[0].out`),
  );
  ok(
    'and its own unread number',
    (
      await d.state(s =>
        Object.entries(s.unread)
          .map(([k, n]) => [k.split(':')[1] ?? '', n])
          .sort(),
      )
    ).join() ===
      [
        ['', 1],
        [games, 1],
      ]
        .sort()
        .join(),
  );
  if (o) {
    await o.wait(s => Object.values(s.gmsgs)[0]?.length, 20000);
    ok(
      'an old version keeps the main conversation and nothing else',
      (await o.state(s => Object.values(s.gmsgs)[0].map(m => m.text))).join() === 'Hello everybody',
    );
    await d.page.evaluate(`window.__jt.go({k:'group',secret:'${g}',ch:'${games}'})`);
    await d.wait(s => window.__jt.behind(s.groups[0]).length === 1, 70000);
    ok('and the others are told', await d.page.locator('.oldies').isVisible());
  }
  await d.shot('ch-desk');
  // ---- somebody who was away
  await b.close();
  const later = await add(d, 'text', 'planning', 'Dates only');
  await d.page.evaluate(`window.__jt.sendGroup('${g}','周六晚上八点','${later}')`);
  await d.page.evaluate(`window.__jt.deleteChannel('${g}','${games}')`);
  await sleep(1500);
  b = await browse('ch-b', srv.url, { wav: silent, locale: 'ja-JP', fresh: false });
  await b.wait(
    s =>
      window.__jt
        .place(s.groups[0])
        .channels.slice(2)
        .map(c => c.name)
        .sort()
        .join() === 'Movie night,planning',
    30000,
  );
  await b.wait(`s=>window.__jt.messagesOf('${g}','${later}').length===1`, 30000);
  ok('who comes back finds new channels, no deleted ones, and what was written', true);
  // ---- a voice room that is always there
  const clips = {};
  for (const [l, x] of [
    ['zh', '这部电影太好笑了，你们看到哪里了？'],
    ['en', 'We just started, come and sit down.'],
  ])
    clips[l] = await d.page.evaluate(
      `(async()=>{const p=[];await window.__jt.ai.speak({id:'c',text:${J(x)},lang:'${l}'},c=>p.push(...c));return p})()`,
    );
  for (const x of [d, a, b]) await x.page.evaluate(`window.__clip=${J(clips)}`);
  await d.page.evaluate(`window.__jt.joinVoice('${g}','${movie}')`);
  await a.wait(`s=>window.__jt.inVoice('${g}','${movie}').includes('${dpk}')`, 20000);
  ok(
    'everybody sees who is waiting in a voice channel',
    !(await a.page.evaluate(`window.__jt.inVoice('${g}','').length`)),
  );
  await d.page.evaluate(`window.__heardSpeech=0,window.__jt.ai.on('speech',()=>window.__heardSpeech++)`);
  await say(d, 'zh');
  await sleep(5000);
  ok('nothing is recognised while somebody is alone', (await d.page.evaluate('window.__heardSpeech')) === 0);
  await sleep(58000);
  ok('after a minute the microphone is let go', await d.page.evaluate('!window.__jt.mixer.mic'));
  await a.page.evaluate(`window.__jt.go({k:'group',secret:'${g}',ch:'${movie}'})`);
  await a.shot('ch-voice');
  await a.page.locator('.top .btn.main').click();
  await Promise.all([joined(a, 1), joined(d, 1)]);
  await d.wait(() => !!window.__jt.mixer.mic, 10000);
  ok('somebody joins without calling anybody, and the microphone is back', true);
  await ears(a);
  await sleep(1200);
  await say(d, 'zh');
  await a.wait(s => s.call.lines.some(l => l.out), 20000);
  await sleep(4000);
  ok('they understand each other', (await heard(a)) > 1, await a.state(s => s.call.lines.map(l => l.out).join(' ')));
  // ---- silence costs nothing
  const sent = x =>
    x.page.evaluate(async () => {
      let n = 0;
      for (const p of window.__jt.mesh.peers.values())
        for (const r of (await p.pc.getStats()).values()) if (r.type === 'outbound-rtp') n += r.packetsSent;
      return n;
    });
  await d.page.evaluate('window.__jt.setMuted(true)');
  await sleep(500);
  const p0 = await sent(d);
  await sleep(4000);
  const p1 = await sent(d);
  await d.page.evaluate('window.__jt.setMuted(false)');
  await sleep(2000);
  ok(
    'a muted microphone sends nothing at all',
    p1 - p0 < 5,
    `${p1 - p0} packets in 4 s, afterwards ${(await sent(d)) - p1}`,
  );
  await a.page.evaluate('window.__n={}');
  await say(d, 'zh');
  await sleep(6500);
  ok('and is heard again at once when switched on', (await heard(a)) > 1);
  await a.page.evaluate(`window.__jt.sendChat('popcorn is ready')`);
  await d.wait(`s=>window.__jt.messagesOf('${g}','${movie}').length===1`, 15000);
  ok('what is typed in a voice channel stays in that channel', (await texts(d, '')).length === 1);
  // ---- moving between rooms
  await a.page.evaluate(`window.__jt.joinVoice('${g}','')`);
  await b.wait(
    `s=>window.__jt.inVoice('${g}','').join()==='${apk}'&&window.__jt.inVoice('${g}','${movie}').join()==='${dpk}'`,
    20000,
  );
  ok('people can change rooms and are seen in the right one', true);
  await b.shot('ch-home');
  for (const x of [a, d]) await x.page.evaluate('window.__jt.hangup()');
  // ---- permissions
  await d.page.evaluate(`window.__jt.setCrew('${g}',{admins:['${apk}']})`);
  await a.wait(s => window.__jt.mayManage(s.groups[0]), 20000);
  await add(a, 'text', 'books', '');
  await b.wait(
    s =>
      window.__jt
        .place(s.groups[0])
        .channels.slice(2)
        .some(c => c.name === 'books'),
    20000,
  );
  await d.page.evaluate(`window.__jt.setCrew('${g}',{admins:[]})`);
  await a.wait(s => !window.__jt.mayManage(s.groups[0]), 20000);
  await sleep(1000);
  ok(
    'an admin can be named and dismissed; what they made stays',
    (await names(b)).includes('books'),
    J(await names(b)),
  );
  // ---- removing somebody
  const before = g;
  await d.page.evaluate(`window.__jt.removeMember('${g}','${bpk}')`);
  g = await d.state(s => s.groups[0].secret);
  await a.wait(`s=>s.groups.length===1&&s.groups[0].secret==='${g}'`, 20000);
  await a.wait(s => window.__jt.place(s.groups[0]).channels.slice(2).length === 3, 30000);
  ok('after removing somebody the others move to a new key', g !== before, J(await names(a)));
  ok('with their conversation', (await texts(a, '')).join() === 'Hello everybody');
  await a.page.evaluate(`window.__jt.sendGroup('${g}','Only for us')`);
  await d.wait(`s=>window.__jt.messagesOf('${g}','').length===2`, 20000);
  await sleep(1500);
  ok('the removed person hears nothing more', !J(await b.state(s => s.gmsgs)).includes('Only for us'));
  await a.page.reload();
  await a.page.waitForFunction(() => window.__jt?.state.booted, null, { timeout: 20000 });
  ok('everything is still there after a restart', (await names(a)).length === 3 && (await texts(a, '')).length === 2);
  const bad = [d, a, b, o].flatMap(c => c?.errors ?? []);
  ok('no page errors', !bad.length, bad.slice(0, 3).join(' | '));
} catch (e) {
  fail++;
  console.log('ABORT', e.message.slice(0, 500));
  for (const c of [d, a, b, o])
    if (c) {
      await c.shot('fail-' + c.name).catch(() => {});
      console.log(
        c.name,
        c.errors.slice(0, 4),
        J(
          await c
            .state(s => ({
              g: s.groups.map(g => [
                g.name,
                g.secret.slice(0, 5),
                g.founder?.pk.slice(0, 5),
                g.recs?.map(r => [r.k, r.v?.name]),
              ]),
              live: s.live,
              f: s.friends.map(x => [x.name, x.state]),
              c: s.call && [s.call.group?.slice(0, 5), s.call.ch, s.call.people.map(p => [p.name, p.stats?.state])],
            }))
            .catch(() => ''),
        ).slice(0, 1200),
      );
    }
}
await Promise.all([d, a, b, o].map(c => c?.close()));
await srv.close();
await relay.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
