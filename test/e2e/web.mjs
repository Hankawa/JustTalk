// The browser version together with the desktop program: friends, messages, calls, groups, moving an identity.
//   node test/e2e/web.mjs [--exe=<JustTalk.exe>] [--built] [--engine=firefox] [--url=https://…]
// --url: the page as it is deployed, and the public relays instead of local ones.
// --exe: a packaged program, also of an earlier version. Without it the desktop side runs from this folder.
import fs from 'node:fs';
import path from 'node:path';
import { devices } from 'playwright';
import { launch, LAB, sleep } from './lib.mjs';
import { browse, ears, heard, joined, outs, say, serve } from './browser.mjs';
import { startRelay } from '../../relay/server.mjs';
const arg = n => process.argv.find(a => a.startsWith(`--${n}=`))?.slice(n.length + 3),
  exe = arg('exe'),
  engine = arg('engine') ?? 'edge',
  J = JSON.stringify;
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
const live = arg('url'),
  relay = live ? undefined : await startRelay({ port: 0, host: '127.0.0.1' }),
  srv = live
    ? { url: live.replace(/\/*$/, '/'), close: async () => {} }
    : await serve({ relays: [`ws://127.0.0.1:${relay.port}`] }),
  silent = path.join(LAB, 'silence.wav'),
  net = { publicRelays: !!live, relays: live ? [] : [`ws://127.0.0.1:${relay.port}`], sounds: false, learnTold: true };
let d, w, p;
try {
  d = await launch('web-desk', {
    exe,
    wav: silent,
    args: ['--mute-audio'],
    db: { onboarded: true, name: '小林', hears: ['zh'], settings: { ...net, ui: 'zh' } },
  });
  // ---- first visit
  w = await browse('ana', srv.url, { wav: silent, locale: 'en-US', engine });
  ok('the page opens without anything to install', await w.page.getByRole('heading').first().isVisible());
  await w.shot('web-start');
  await w.page.evaluate(() => window.__jt.setProfile({ name: 'Ana' })); // a name is given since 0.6.23; this test wants its own
  await w.page.getByRole('button', { name: 'Start', exact: true }).click();
  await w.wait(s => s.onboarded);
  await w.wait(s => s.relays.some(r => r.up), 20000);
  await w.page.evaluate(() => window.__jt.setSetting({ sounds: false }));
  ok('a name and a language are enough', (await w.state(s => s.me.hears[0])) === 'en');
  await w.shot('web-home');
  // ---- friends and messages
  await d.wait(s => s.engine?.speak === 'ready' && !s.busy, 180000);
  const code = await d.state(s => s.me.code);
  await w.page.evaluate(u => (location.hash = u), `#add/${code}`);
  await w.page.locator('dialog .btn.main').click();
  await d.wait(s => s.friends.some(f => f.state === 'in' && f.name === 'Ana'), 20000);
  await d.page.evaluate(() => window.__jt.accept(window.__jt.state.friends.find(f => f.state === 'in').pk)); // 0.2.0 looks different
  await w.wait(s => s.friends[0]?.state === 'friend', 20000);
  ok('a link is enough to become friends', (await w.state(s => s.friends[0].name)) === '小林');
  await w.page.evaluate(() => document.querySelector('dialog')?.close());
  const dpk = await d.state(s => s.me.pk),
    wpk = await w.state(s => s.me.pk);
  await w.page.evaluate(`window.__jt.sendDm('${dpk}','Are you free tonight?')`);
  const m1 = await d.wait(`s=>s.dms['${wpk}']?.[0]?.out`, 20000).catch(() => '');
  ok('a message from the browser arrives translated', /今晚/.test(m1), m1);
  await d.page.evaluate(`window.__jt.sendDm('${wpk}','有空，八点吧！')`);
  await w.wait(`s=>s.dms['${dpk}']?.some(m=>!m.mine)`, 20000);
  ok('and the answer reaches the browser', true);
  // ---- a call between the two
  const clips = {};
  for (const [l, x] of [
    ['zh', '你好，听得到我说话吗？我们终于聊上了。'],
    ['en', 'Hi! Yes, I can hear you clearly. This is amazing.'],
    ['ja', 'こんにちは。今日はとてもいい天気ですね。'],
  ])
    clips[l] = await d.page.evaluate(
      `(async()=>{const p=[];await window.__jt.ai.speak({id:'c',text:${J(x)},lang:'${l}'},c=>p.push(...c));return p})()`,
    );
  for (const c of [d, w]) await c.page.evaluate(`window.__clip=${J(clips)}`);
  await ears(d);
  await ears(w);
  await d.page.evaluate(`window.__jt.callFriend('${wpk}')`);
  await w.wait(s => s.incoming, 30000);
  await w.shot('web-ring');
  await w.page.getByRole('button', { name: 'Answer' }).click();
  await Promise.all([joined(d, 1), joined(w, 1)]);
  ok('the desktop program calls the browser', true, await w.state(s => s.call.people[0].stats.state));
  await sleep(800);
  await say(d, 'zh');
  await w.wait(s => s.call.lines.some(l => l.out), 20000).catch(() => {});
  await sleep(4000);
  ok('the browser hears the translation', (await heard(w)) > 1, `${(await heard(w)).toFixed(1)} s: ${await outs(w)}`);
  await say(w, 'en');
  await d.wait(s => s.call.lines.some(l => l.out), 20000).catch(() => {});
  await sleep(4000);
  ok(
    'the desktop hears what was said into the browser',
    (await heard(d)) > 1,
    `${(await heard(d)).toFixed(1)} s: ${await outs(d)}`,
  );
  // 0.2.0 knows neither versions nor messages in groups
  const first = await d.state(s => s.info.version.startsWith('0.2.0'));
  if (first) console.log('  ----  0.2.0: no versions, no group messages');
  else ok('the desktop knows the version of the browser', !!(await d.state(s => s.call.people[0].ver)));
  await w.shot('web-call');
  // ---- a phone follows the invitation
  const link = await w.page.evaluate(() => window.__jt.inviteLink(window.__jt.state.call.secret, 'Friday'));
  ok('the invitation is a web address', link.startsWith(srv.url + '#join/'), link.replace(/join\/.{14}/, 'join/…'));
  p = await browse('yui', '', { wav: silent, locale: 'ja-JP', device: devices['Pixel 7'], engine: 'edge', link });
  await p.shot('web-phone-start');
  await p.page.evaluate(() => window.__jt.setProfile({ name: 'ゆい' }));
  await p.page.locator('form .btn.main').tap();
  await Promise.all([joined(p, 2), joined(d, 2), joined(w, 2)]);
  ok('a phone joins with one press', true, 'three people, three languages');
  await p.page.evaluate(`window.__clip=${J(clips)}`);
  await ears(p);
  await d.page.evaluate('window.__n={}');
  await w.page.evaluate('window.__n={}');
  await sleep(1000);
  await say(p, 'ja');
  await Promise.all(
    [d, w].map(c => c.wait(s => s.call.lines.some(l => l.lang === 'ja' && l.out), 25000).catch(() => {})),
  );
  await sleep(4500);
  ok(
    'two browsers understand each other through the desktop',
    (await heard(w)) > 1,
    `${(await heard(w)).toFixed(1)} s: ${(await outs(w)).slice(-60)}`,
  );
  ok('and the desktop hears it in Chinese', (await heard(d)) > 1, (await outs(d)).slice(-40));
  await say(w, 'en');
  await p.wait(s => s.call.lines.some(l => l.lang === 'en' && l.out), 25000).catch(() => {});
  await sleep(4000);
  ok('the phone hears English in Japanese', (await heard(p)) > 1, `${(await heard(p)).toFixed(1)} s: ${await outs(p)}`);
  await p.shot('web-phone-call');
  await w.shot('web-call3');
  for (const c of [p, w, d]) await c.page.evaluate('window.__jt.hangup()');
  // ---- a group
  await d.page.evaluate(`window.__jt.createGroup('周末',['${wpk}'])`);
  await w.wait(s => s.groups.length === 1, 20000);
  const g = await w.state(s => s.groups[0].secret);
  await w.page.evaluate(`window.__jt.sendGroup('${g}','See you on Saturday')`);
  if (!first) {
    const gm = await d.wait(`s=>s.gmsgs['${g}']?.find(m=>m.who==='${wpk}'&&m.out)?.out`, 20000).catch(() => '');
    ok('group messages cross over', /周六|星期六/.test(gm), gm);
  }
  ok(
    'no page errors',
    ![d, w, p].some(c => c.errors.length),
    [d, w, p]
      .flatMap(c => c.errors)
      .slice(0, 3)
      .join(' | ')
      .slice(0, 300),
  );
} catch (e) {
  fail++;
  console.log('ABORT', e.message.slice(0, 400));
  for (const c of [d, w, p])
    if (c) {
      await c.shot('fail-' + c.name).catch(() => {});
      console.log(
        c.name,
        c.errors.slice(0, 4),
        J(
          await c
            .state(s => ({
              r: s.relays,
              f: s.friends,
              call: s.call && { p: s.call.people, l: s.call.lines.slice(-3) },
              e: s.engine && [s.engine.hear, s.engine.speak, s.busy],
            }))
            .catch(() => ''),
        ).slice(0, 1500),
      );
    }
}
await Promise.all([d, w, p].map(c => c?.close()));
await srv.close();
await relay?.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
