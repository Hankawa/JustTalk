// Pictures in a voice channel (0.4.7): a desktop program and a browser that came in by a link send each other a picture there.
import path from 'node:path';
import { launch, LAB, sleep } from './lib.mjs';
import { browse, serve } from './browser.mjs';
import { startRelay } from '../../relay/server.mjs';
const exe = process.argv.find(a => a.startsWith('--exe='))?.slice(6);
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
const relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  url = `ws://127.0.0.1:${relay.port}`,
  srv = await serve({ relays: [url] });
let a, b;
try {
  a = await launch('pic-a', {
    exe,
    models: path.join(LAB, 'nothing'),
    args: ['--mute-audio'],
    db: {
      onboarded: true,
      name: '小林',
      hears: ['zh'],
      settings: { publicRelays: false, relays: [url], ui: 'zh', sounds: false },
    },
  });
  await a.wait(s => s.relays.some(r => r.up), 30000);
  await a.page.evaluate(`window.__jt.createGroup('周末小队', [])`);
  const g = await a.state(s => s.groups[0].secret);
  await a.page.evaluate(`window.__jt.setChannel('${g}', undefined, { kind: 'voice', name: '游戏', about: '' })`);
  await a.wait(`(s, j) => j.channels(s.groups[0]).some(c => c.name === '游戏')`, 10000);
  const ch = await a.state(`(s, j) => j.channels(s.groups[0]).find(c => c.name === '游戏').id`);
  const link = await a.state(`(s, j) => j.channelLink(s.groups[0], '${ch}')`);
  ok(
    'a voice channel has a link of its own',
    /#join\/[a-z2-9]{20}\/.+\/v\.[a-z2-9]{8}$/.test(link),
    link.replace(/#join\/\w+/, '#join/…'),
  );
  await a.page.evaluate(`window.__jt.openChannel('${g}', '${ch}')`);
  await a.wait(s => !!s.call, 10000);

  // the newcomer: a fresh browser, the link, a name
  b = await browse('pic-b', srv.url, { link: link.slice(link.indexOf('#')), locale: 'en-US' });
  await b.page.waitForSelector('main.start', { timeout: 15000 });
  ok(
    'the start page says where the link leads',
    (await b.page.locator('main.start h1').innerText()).includes('voice chat'),
  );
  await b.page.evaluate(`window.__jt.setProfile({ name: 'Mia' })`); // the name is given; this test wants its own
  await b.page.locator('main.start form .btn.main').click();
  await b.wait(
    `s => s.groups.some(x => x.secret === '${g}') && s.call?.group === '${g}' && s.call.ch === '${ch}'`,
    30000,
  );
  ok('one click later they are a member and in that voice channel', true);
  await a.wait(`s => s.call?.people.some(p => p.name === 'Mia')`, 60000);
  ok('the others hear them there', true);
  await b.wait(`(s, j) => j.channels(s.groups.find(x => x.secret === '${g}')).some(c => c.name === '游戏')`, 60000);
  ok(
    'the group arrives around them: its name and channels',
    await b.state(`s => s.groups.find(x => x.secret === '${g}').name === '周末小队'`),
  );
  // pictures in the voice channel, both ways: the desktop program picks a file, the browser too
  const file = path.join(LAB, 'e2e', 'pic-src.png');
  await a.page.screenshot({ path: file });
  const sent = Date.now();
  await a.page.locator('.composer input[type=file]').setInputFiles(file);
  const h = await a.wait(`s => (s.gmsgs['${g}'] ?? []).find(m => m.p && m.who === s.me.pk)?.p`, 15000);
  const size = await a.state(`s => atob(s.pics['${h}'].split(',')[1]).length`);
  ok('a picture goes out small enough', size > 5000 && size <= 200 * 1024, `${Math.round(size / 1024)} KB`);
  await b.wait(`s => !!s.pics['${h}']`, 30000);
  ok('it arrives in the browser', true, `${Date.now() - sent} ms`);
  await b.page.evaluate(`window.__jt.openChannel('${g}', '${ch}')`);
  await b.page.locator(`.bub .pic img`).first().waitFor({ timeout: 10000 });
  ok('and shows in the voice channel', true);
  await b.page.locator('.bub .pic').first().click();
  ok('a click shows it whole', await b.page.locator('.picview img').isVisible());
  await b.shot('pictures-view');
  await b.page.keyboard.press('Escape');
  const file2 = path.join(LAB, 'e2e', 'pic-src2.png');
  await b.page.screenshot({ path: file2 });
  await b.page.locator('.composer input[type=file]').setInputFiles(file2);
  const h2 = await b.wait(`s => (s.gmsgs['${g}'] ?? []).find(m => m.p && m.who === s.me.pk)?.p`, 15000);
  await a.wait(`s => !!s.pics['${h2}']`, 30000);
  ok('and the other way round', h2 !== h);
  await a.page.locator('.bub .pic img').first().waitFor({ timeout: 10000 });
  await a.shot('pictures-desktop');
  const errs = [a, b].flatMap(x => x.errors);
  ok('no page errors', !errs.length, errs.slice(0, 2).join(' ').slice(0, 300));
} catch (e) {
  fail++;
  console.log('ABORT', e.message.slice(0, 500));
  await b?.shot('fail-pictures').catch(() => {});
}
await Promise.all([a, b].map(x => x?.close()));
await srv.close();
await relay.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
