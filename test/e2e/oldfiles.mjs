// Files meet an earlier version (0.6.1 with a real earlier desktop program): it loses only the new function.
//   node test/e2e/oldfiles.mjs [--exe=<JustChat.exe>] [--old=<earlier JustChat exe>]
// * A direct message with a file shows its name there, nothing breaks.
// * A group message with a file is left out there (it cannot check the signature); the next ordinary message arrives as always.
// * The sender is told who will not see it.
import path from 'node:path';
import { launch, LAB, sleep } from './lib.mjs';
import { startRelay } from '../../relay/server.mjs';
const exe = process.argv.find(a => a.startsWith('--exe='))?.slice(6),
  old =
    process.argv.find(a => a.startsWith('--old='))?.slice(6) ??
    path.join(LAB, 'lab-release/0.5.0/win-unpacked/JustChat Lab.exe'),
  J = JSON.stringify;
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
const relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  net = { publicRelays: false, relays: [`ws://127.0.0.1:${relay.port}`], ui: 'en', sounds: false },
  make = (k, x, name) =>
    launch('oldf-' + k, {
      exe: x,
      models: path.join(LAB, 'nothing'),
      args: ['--mute-audio'],
      db: { onboarded: true, name, hears: ['en'], settings: net },
    });
let a, b;
try {
  [a, b] = await Promise.all([make('a', exe, 'New'), make('b', old, 'Old')]);
  await Promise.all([a, b].map(c => c.wait(s => s.relays.some(r => r.up), 30000)));
  const pa = await a.state(s => s.me.pk),
    pb = await b.state(s => s.me.pk);
  ok('the earlier program runs', true, await b.state(s => s.info.version));
  await a.page.evaluate(`window.__jt.addFriend(${J(await b.state(s => s.me.code))})`);
  await b.wait(s => s.friends.some(f => f.state === 'in'), 30000);
  await b.page.evaluate(`window.__jt.accept(${J(pa)})`);
  await a.wait(`s => s.friends.some(f => f.pk === ${J(pb)} && f.state === 'friend' && f.ver)`, 30000);
  await a.page.evaluate(
    `window.__jt.sendFile({ k: 'd', pk: ${J(pb)} }, new File([new Uint8Array(5000)], 'report.pdf', { type: 'application/pdf' }))`,
  );
  await b.wait(`s => s.dms[${J(pa)}]?.some(m => m.text === '📎 report.pdf')`, 30000);
  ok('a direct message with a file shows its name there', true);
  ok('the sender is told who cannot open it', /Old/.test((await a.state(s => s.toast?.text)) ?? ''));
  await a.page.evaluate(`window.__jt.createGroup('Mixed', [${J(pb)}])`);
  const g = await a.state(s => s.groups[0].secret);
  await b.wait(`s => s.groups.some(x => x.secret === ${J(g)})`, 30000);
  await sleep(3000);
  await a.page.evaluate(
    `window.__jt.sendFile({ k: 'g', secret: ${J(g)}, ch: '' }, new File([new Uint8Array(3000)], 'plan.txt'))`,
  );
  await a.page.evaluate(`window.__jt.sendGroup(${J(g)}, 'after the file')`);
  await b.wait(`s => s.gmsgs[${J(g)}]?.some(m => m.text === 'after the file')`, 30000);
  ok('the next ordinary group message arrives as always', true);
  ok(
    'the one with the file is left out there',
    (await b.state(`s => s.gmsgs[${J(g)}].length`)) === 1,
    String(await b.state(`s => s.gmsgs[${J(g)}].length`)),
  );
  await b.page.evaluate(`window.__jt.sendDm(${J(pa)}, 'still here')`);
  await a.wait(`s => s.dms[${J(pb)}]?.some(m => m.text === 'still here')`, 30000);
  ok('and both go on talking', true);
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
