// The language mark and the country of one's way of speaking (`from`) between friends and in a group (research 36): it reaches programs of this
// version, follows a change, and programs of earlier versions go on as before (friends, messages, groups). Needs no models.
//   npm run build && node test/e2e/marks.mjs [--old=<JustChat Lab.exe of an earlier version>]
import path from 'node:path';
import { launch, LAB, sleep } from './lib.mjs';
import { startRelay } from '../../relay/server.mjs';
const old = process.argv.find(a => a.startsWith('--old='))?.slice(6),
  J = JSON.stringify,
  none = path.join(LAB, 'nothing');
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
const relay = await startRelay({ port: 0, host: '127.0.0.1' });
const net = {
  publicRelays: false,
  relays: [`ws://127.0.0.1:${relay.port}`],
  ui: 'en',
  theme: 'light',
  sounds: false,
  learnTold: true,
};
const make = (k, db, exe) =>
  launch('mk-' + k, {
    exe,
    models: none,
    size: [1240, 820],
    args: ['--mute-audio'],
    db: { settings: net, onboarded: true, ...db },
  });
const up = c => c.wait(s => s.relays.some(r => r.up), 30000);
const befriend = async (a, b) => {
  const pa = await a.state(s => s.me.pk);
  await a.page.evaluate(`window.__jt.addFriend(${J(await b.state(s => s.me.code))})`);
  await b.wait(`s => s.friends.some(f => f.pk === '${pa}')`, 30000);
  await b.page.evaluate(`window.__jt.accept('${pa}')`);
  const pb = await b.state(s => s.me.pk);
  await a.wait(`s => s.friends.find(f => f.pk === '${pb}')?.state === 'friend'`, 30000);
};
const cs = {};
try {
  [cs.a, cs.c, cs.o] = await Promise.all([
    make('a', { name: 'Mia', hears: ['en'], from: 'GB' }),
    make('c', { name: '小林', hears: ['zh'], settings: { ...net, ui: 'zh' } }),
    ...(old ? [make('o', { name: '朝音', hears: ['ja'] }, old)] : []),
  ]);
  const { a, c, o } = cs;
  await Promise.all([a, c, o].filter(Boolean).map(up));
  const pa = await a.state(s => s.me.pk),
    pc = await c.state(s => s.me.pk);
  await befriend(a, c);
  ok(
    'a friend of this version learns where she speaks English',
    await c.wait(`s => s.friends.find(f => f.pk === '${pa}')?.from === 'GB'`, 20000).then(
      () => true,
      () => false,
    ),
  );
  await c.page.evaluate(`window.__jt.go({k:'dm',pk:'${pa}'})`);
  await sleep(800);
  ok(
    'and sees it as a flag beside her picture',
    (await c.page.locator('.chat header .who .face .mark svg.flag').count()) === 1,
  );
  ok(
    'the flag says it in words',
    /英语|English/.test((await c.page.locator('.chat header .who .face .mark').getAttribute('title')) ?? ''),
  );
  await a.page.evaluate(`window.__jt.go({k:'dm',pk:'${pc}'})`);
  await sleep(800);
  ok(
    'Chinese shows China',
    /中文|Chinese/.test((await a.page.locator('.chat header .who .face .mark').getAttribute('title')) ?? ''),
  );
  await a.page.evaluate(`window.__jt.setProfile({from:'AU'})`);
  ok(
    'a change reaches friends',
    await c.wait(`s => s.friends.find(f => f.pk === '${pa}')?.from === 'AU'`, 30000).then(
      () => true,
      () => false,
    ),
  );
  await a.page.evaluate(
    `window.__jt.createGroup('Weekend', ['${pc}'${o ? `, '${await o.state(s => s.me.pk)}'` : ''}])`,
  );
  ok(
    'members of a group learn it too',
    await c.wait(`s => s.groups[0]?.members.find(m => m.pk === '${pa}')?.from === 'AU'`, 30000).then(
      () => true,
      () => false,
    ),
  );
  if (o) {
    const po = await o.state(s => s.me.pk),
      ver = await o.state(s => s.info?.version);
    await befriend(a, o);
    ok(`an earlier version (${ver}) becomes a friend as before`, true);
    ok(
      'and has her name and language',
      await o
        .wait(
          `s => { const f = s.friends.find(f => f.pk === '${pa}'); return f && f.name === 'Mia' && f.hears[0] === 'en'; }`,
          20000,
        )
        .then(
          () => true,
          () => false,
        ),
    );
    await a.page.evaluate(`window.__jt.sendDm('${po}', 'Hello')`);
    ok(
      'messages still arrive there',
      await o.wait(`s => s.dms['${pa}']?.some(m => m.text === 'Hello')`, 20000).then(
        () => true,
        () => false,
      ),
    );
    await o.page.evaluate(`window.__jt.sendDm('${pa}', 'こんにちは')`);
    ok(
      'and from there',
      await a.wait(`s => s.dms['${po}']?.some(m => m.text === 'こんにちは')`, 20000).then(
        () => true,
        () => false,
      ),
    );
    await a.page.evaluate(`window.__jt.go({k:'dm',pk:'${po}'})`);
    await sleep(800);
    ok(
      'somebody on an earlier version shows the country of their language',
      /日本語|Japanese/.test((await a.page.locator('.chat header .who .face .mark').getAttribute('title')) ?? ''),
    );
    ok(
      'nothing went wrong there',
      !(o.errors ?? []).some(e => !/WebSocket|ERR_CONNECTION/.test(e)),
      J((o.errors ?? []).slice(0, 3)),
    );
  }
  ok(
    'nothing went wrong here',
    ![...(a.errors ?? []), ...(c.errors ?? [])].some(e => !/WebSocket|ERR_CONNECTION/.test(e)),
    J([...(a.errors ?? []), ...(c.errors ?? [])].slice(0, 3)),
  );
} catch (e) {
  fail++;
  console.log('  FAIL', e.message);
} finally {
  await Promise.all(Object.values(cs).map(x => x?.close()));
  relay.close?.();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
