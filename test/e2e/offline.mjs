// A direct message for somebody whose program is closed waits in the relay's mailbox and arrives when it opens (0.4.1).
import path from 'node:path';
import { launch, LAB, sleep } from './lib.mjs';
import { startRelay } from '../../relay/server.mjs';
const exe = process.argv.find(a => a.startsWith('--exe='))?.slice(6),
  J = JSON.stringify;
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
const relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  net = { publicRelays: false, relays: [`ws://127.0.0.1:${relay.port}`], ui: 'zh', sounds: false },
  none = path.join(LAB, 'nothing'),
  make = (k, db, fresh = true) =>
    launch('off-' + k, { exe, models: none, fresh, args: ['--mute-audio'], db: db && { settings: net, ...db } }),
  up = c => c.wait(s => s.relays.some(r => r.up), 30000);
let a, b;
try {
  [a, b] = await Promise.all([
    make('a', { onboarded: true, name: '小林', hears: ['zh'] }),
    make('b', { onboarded: true, name: '朝音', hears: ['zh'] }),
  ]);
  await Promise.all([up(a), up(b)]);
  const pa = await a.state(s => s.me.pk),
    pb = await b.state(s => s.me.pk);
  await a.page.evaluate(`window.__jt.addFriend(${J(await b.state(s => s.me.code))})`);
  await b.wait(s => s.friends.some(f => f.state === 'in'), 30000);
  await b.page.evaluate(`window.__jt.accept('${pa}')`);
  await a.wait(s => s.friends[0]?.state === 'friend', 30000);
  await b.close();
  await sleep(1500);
  await a.page.evaluate(`window.__jt.sendDm('${pb}', '你下线了吗？上线后能看到这条吗')`);
  await a.wait(`s => s.dms['${pb}']?.[0]?.state === 'stored'`, 20000);
  ok('with the friend offline, the message waits in the mailbox', true);
  await a.page.evaluate(`window.__jt.go({ k: 'dm', pk: '${pb}' })`);
  await sleep(500);
  ok('and says so', await a.page.getByText('对方上线后送达').isVisible());
  await a.shot('offline-stored');
  await sleep(2000);
  b = await make('b', undefined, false);
  await up(b);
  await b.wait(`s => s.dms['${pa}']?.some(m => m.text === '你下线了吗？上线后能看到这条吗')`, 30000);
  ok('it arrives when the friend opens the program', true);
  await a.wait(`s => s.dms['${pb}']?.[0]?.state === 'sent'`, 30000);
  ok('and the writer learns it was delivered', true);
  await b.close();
  b = await make('b', undefined, false);
  await up(b);
  await sleep(4000);
  ok(
    'a second start does not show it twice',
    await b.state(`s => s.dms['${pa}'].filter(m => m.text.startsWith('你下线了吗')).length === 1`),
  );
  const errs = [a, b].flatMap(x => x.errors);
  ok('no page errors', !errs.length, errs.slice(0, 2).join(' ').slice(0, 300));
} catch (e) {
  fail++;
  console.log('ABORT', e.message.slice(0, 500));
}
await Promise.all([a, b].map(x => x?.close()));
await relay.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
