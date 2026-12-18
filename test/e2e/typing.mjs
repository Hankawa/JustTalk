// Writing in a call and in a group: somebody who came by the invitation of a group's call writes, and everybody sees it;
// "… is typing" appears in a call, in a channel and with a friend, and goes away again. Needs no models.
//   node test/e2e/typing.mjs [--exe=<JustTalk.exe>]
import fs from 'node:fs';
import path from 'node:path';
import { launch, LAB, sleep } from './lib.mjs';
import { browse, joined, serve, start } from './browser.mjs';
import { startRelay } from '../../relay/server.mjs';
const J = JSON.stringify;
const arg = n => process.argv.find(a => a.startsWith(`--${n}=`))?.slice(n.length + 3);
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
let d, a, b;
/** what a page shows over its composer */
const line = x =>
  x.page
    .locator('.composer > .typing')
    .innerText()
    .catch(() => '');
const until = async (f, ms = 15000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await f()) return true;
    await sleep(250);
  }
  return false;
};
try {
  [d, a] = await Promise.all([
    launch('typ-desk', {
      exe: arg('exe'),
      wav: silent,
      models: empty,
      args: ['--mute-audio'],
      db: { onboarded: true, name: '小林', hears: ['zh'], settings: { ...set, ui: 'zh' } },
    }),
    browse('typ-a', srv.url, { wav: silent, locale: 'en-US' }),
  ]);
  await start(a, 'Ana');
  const apk = await a.state(s => s.me.pk),
    dpk = await d.state(s => s.me.pk);
  await a.page.evaluate(`window.__jt.addFriend('${await d.state(s => s.me.code)}')`);
  await d.wait(`s=>s.friends.some(f=>f.pk==='${apk}')`, 20000);
  await d.page.evaluate(`window.__jt.accept('${apk}')`);
  await a.wait(`s=>s.friends.find(f=>f.pk==='${dpk}')?.state==='friend'`, 20000);
  await d.wait(`s=>window.__jt.online('${apk}')`, 20000);
  // ---- with a friend
  await d.page.evaluate(`window.__jt.go({k:'dm',pk:'${apk}'})`);
  await a.page.evaluate(`window.__jt.go({k:'dm',pk:'${dpk}'})`);
  await a.page.locator('.composer textarea').pressSequentially('Are you', { delay: 40 });
  ok('a friend sees that I am writing', await until(async () => /Ana/.test(await line(d))), await line(d));
  ok('but not what', !(await d.page.locator('.composer > .typing').innerText()).includes('Are you'));
  await a.page.locator('.composer textarea').press('Enter');
  ok('the message ends it at once', await until(async () => !(await line(d)), 4000));
  // ---- in a channel of a group
  await d.page.evaluate(`window.__jt.createGroup('周末',['${apk}'])`);
  await a.wait(s => s.groups.length === 1, 20000);
  const g = await d.state(s => s.groups[0].secret);
  await d.page.evaluate(`window.__jt.go({k:'group',secret:'${g}'})`);
  await a.page.evaluate(`window.__jt.go({k:'group',secret:'${g}'})`);
  await sleep(1000);
  await a.page.locator('.composer textarea').pressSequentially('Saturday', { delay: 40 });
  ok('members of a group see who is writing in the channel', await until(async () => /Ana/.test(await line(d))));
  const t0 = Date.now();
  ok(
    'and it goes away when the writing stops',
    await until(async () => !(await line(d)), 12000),
    `${Date.now() - t0} ms`,
  );
  await a.page.locator('.composer textarea').fill('');
  // ---- somebody follows the invitation of the group's call
  await d.page.evaluate(`window.__jt.joinVoice('${g}','')`);
  await d.wait(s => !!s.call, 10000);
  const link = await d.page.evaluate(() =>
    window.__jt.inviteLink(window.__jt.state.call.secret, window.__jt.state.call.name),
  );
  // the desktop's link leads to the public page: the same invitation, on the page of this test
  b = await browse('typ-b', '', { wav: silent, locale: 'ja-JP', link: srv.url + link.slice(link.indexOf('#')) });
  await b.page.locator('input').first().fill('ゆい');
  await b.page.locator('form .btn.main').click();
  await Promise.all([joined(b, 1), joined(d, 1)]);
  ok('the guest is not a member of the group', !(await b.state(s => s.groups.length)));
  await b.page.locator('.composer textarea').pressSequentially('こんにちは', { delay: 60 });
  ok('who writes in a call is seen', await until(async () => /ゆい/.test(await line(d))), await line(d));
  await b.page.locator('.composer textarea').press('Enter');
  ok(
    'what the guest writes appears in the group call on the desktop',
    await until(() => d.page.locator('.talk .msg', { hasText: 'こんにちは' }).isVisible()),
  );
  await d.shot('typ-desk-call');
  await d.page.evaluate(`window.__jt.sendChat('欢迎！')`);
  ok(
    'and the answer reaches the guest',
    await until(() => b.page.locator('.talk .msg', { hasText: '欢迎' }).isVisible()),
  );
  await d.page.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 64, height: 48 }),
      x = c.getContext('2d');
    x.fillStyle = '#e86';
    x.fillRect(0, 0, 64, 48);
    const b = await new Promise(r => c.toBlob(r, 'image/webp', 0.8));
    window.__jt.sendChat('', new Uint8Array(await b.arrayBuffer()));
  });
  ok(
    'a picture sent in the group’s call reaches the guest',
    await until(() => b.page.locator('.talk .msg img').isVisible(), 20000),
  );
  await b.shot('typ-guest-pic');
  ok(
    'the guest’s words stay out of the group’s history',
    !(await d.state(s => (s.gmsgs[Object.keys(s.gmsgs)[0]] ?? []).some(m => m.text === 'こんにちは'))),
  );
  // ---- two at once
  await a.page.evaluate(`window.__jt.joinVoice('${g}','')`);
  await joined(d, 2);
  await Promise.all([
    a.page.locator('.composer textarea').pressSequentially('one moment', { delay: 50 }),
    b.page.locator('.composer textarea').pressSequentially('ちょっと', { delay: 80 }),
  ]);
  const two = await line(d);
  ok('two people writing are one line', /Ana/.test(two) && /ゆい/.test(two), two);
  await d.shot('typ-desk-two');
} catch (e) {
  fail++;
  console.log('  FAIL', e.message);
  for (const x of [b, d])
    if (x)
      console.log(
        J(
          await x
            .state(s => ({
              view: s.view,
              invite: s.invite,
              call: s.call && {
                kind: s.call.kind,
                group: !!s.call.group,
                people: s.call.people.map(p => [p.ready, p.stats?.state]),
              },
            }))
            .catch(e => e.message),
        ),
      );
  await b?.shot('typ-b-fail').catch(() => {});
} finally {
  for (const x of [d, a, b]) await x?.close().catch(() => {});
  await srv.close();
  relay.close?.();
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
