// An installed program that current versions can no longer work with: it has to say so, lead to the update, and keep everything.
//   node test/e2e/must.mjs --exe=<packaged JustTalk.exe>
import http from 'node:http';
import { launch } from './lib.mjs';
const exe = process.argv.find(a => a.startsWith('--exe='))?.slice(6);
let pass = 0,
  fail = 0,
  oldest = '0.2.0';
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
const feed = http.createServer((q, r) => {
  if (!q.url.includes('latest.yml')) return r.writeHead(404).end();
  r.end(
    `version: 9.9.0\nfiles:\n  - url: a.exe\n    sha512: ${Buffer.alloc(64).toString('base64')}\n    size: 1000\npath: a.exe\nsha512: ${Buffer.alloc(64).toString('base64')}\nvendor:\n  oldest: ${oldest}\nreleaseDate: '2026-12-17T00:00:00.000Z'\n`,
  );
});
await new Promise(f => feed.listen(0, '127.0.0.1', f));
const url = `http://127.0.0.1:${feed.address().port}`,
  pk = 'f'.repeat(64),
  start = db =>
    launch('must', {
      exe,
      db: {
        name: '小林',
        onboarded: true,
        settings: { ui: 'zh', publicRelays: false, relays: ['ws://127.0.0.1:9'], autoUpdate: false },
        ...db,
      },
      args: ['--mute-audio', `--update-feed=${url}`],
    }),
  notice = c => c.page.getByText('这个版本已无法与其他人正常交流');
const found = async c => {
  await c.page.evaluate('window.jt?.checkUpdate?.() ?? window.__jt.checkUpdate?.()');
  await c.wait(s => s.update.state === 'available', 20000);
};
try {
  let c = await start({});
  await found(c);
  ok('an ordinary update stays an offer', !(await c.state(s => s.update.must)) && !(await notice(c).isVisible()));
  await c.close();
  oldest = '9.0.0';
  c = await start({});
  await found(c);
  await notice(c).waitFor({ timeout: 5000 });
  ok('an update that is needed says so', await c.state(s => s.update.must));
  const strip = c.page.locator('.strip', { hasText: '这个版本已无法' });
  ok('the notice cannot be put away', (await strip.locator('button').count()) === 1);
  await strip.getByRole('button', { name: '更新' }).click();
  ok('it leads to the update', await c.page.locator('.about').isVisible());
  await c.close();
  // without a connection to the updates: a friend's version says it
  oldest = '0.2.0';
  c = await start({
    friends: [{ pk, name: '朝音', hue: 1, hears: ['ja'], state: 'friend', ver: '9.9.0', min: '9.0.0' }],
  });
  await notice(c).waitFor({ timeout: 8000 });
  ok('it also shows when a friend has a version that no longer works with mine', true);
  ok('friends are still there', (await c.state(s => s.friends.length)) === 1);
  await c.close();
} catch (e) {
  console.log('ABORT', String(e).slice(0, 400));
  fail++;
}
feed.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
