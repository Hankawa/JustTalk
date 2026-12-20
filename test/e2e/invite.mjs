// Somebody who never used JustChat opens a link to a voice channel: one click, and they are in it (0.4.2; since 0.6.23 without typing a name,
// in the browser and in a desktop program that the link opened for the first time).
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
let a, b, c;
try {
  a = await launch('inv-a', {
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
  b = await browse('inv-b', srv.url, { link: link.slice(link.indexOf('#')), locale: 'en-US' });
  await b.page.waitForSelector('main.start', { timeout: 15000 });
  ok(
    'the start page says where the link leads',
    (await b.page.locator('main.start h1').innerText()).includes('voice chat'),
  );
  const given = await b.state(s => s.me.name);
  ok(
    'a name in their language is already there, and Join can be pressed',
    !!given && (await b.page.locator('main.start form .btn.main').isEnabled()),
    given,
  );
  ok('so is the language of the browser', await b.state(s => s.me.hears[0] === 'en'));
  await b.page.locator('main.start form .btn.main').click();
  await b.wait(
    `s => s.groups.some(x => x.secret === '${g}') && s.call?.group === '${g}' && s.call.ch === '${ch}'`,
    30000,
  );
  ok('one click later they are a member and in that voice channel', true);
  await a.wait(`s => s.call?.people.some(p => p.name === '${given}')`, 60000);
  ok('the others hear them there, under the given name', true);
  // in the call: the given name can be changed in place, and the others see the new one
  await b.page.locator('.strip.newcomer .btn').click();
  await b.page.locator('.strip.newcomer input').fill('Mia');
  await b.page.locator('.strip.newcomer input').press('Enter');
  await a.wait(`s => s.call?.people.some(p => p.name === 'Mia')`, 30000);
  ok('renamed in the call, the others see it', !(await b.page.locator('.strip.newcomer').count()));
  await b.wait(`(s, j) => j.channels(s.groups.find(x => x.secret === '${g}')).some(c => c.name === '游戏')`, 60000);
  ok(
    'the group arrives around them: its name and channels',
    await b.state(`s => s.groups.find(x => x.secret === '${g}').name === '周末小队'`),
  );
  // a desktop program that the link opened for the first time: no set-up, the same one press
  c = await launch('inv-c', {
    exe,
    models: path.join(LAB, 'nothing'),
    args: ['--mute-audio', `justchat://join/${g}/v.${ch}#${encodeURIComponent('周末小队')}`],
    db: { settings: { publicRelays: false, relays: [url], ui: 'ja', sounds: false }, hears: ['ja'] },
  });
  await c.page.waitForSelector('main.start', { timeout: 15000 });
  ok(
    'the desktop program opens at the invitation, not at a set-up',
    !(await c.page.locator('main.ob:not(.start)').count()),
  );
  const cname = await c.state(s => s.me.name);
  await c.page.locator('main.start form .btn.main').click();
  await c.wait(`s => s.onboarded && s.call?.group === '${g}' && s.call.ch === '${ch}'`, 30000);
  await a.wait(`s => s.call?.people.some(p => p.name === '${cname}')`, 60000);
  ok('and is in the voice channel too', true, cname);
  const errs = [a, b, c].flatMap(x => x.errors);
  ok('no page errors', !errs.length, errs.slice(0, 2).join(' ').slice(0, 300));
} catch (e) {
  fail++;
  console.log('ABORT', e.message.slice(0, 500));
  await b?.shot('fail-invite').catch(() => {});
}
await Promise.all([a, b, c].map(x => x?.close()));
await srv.close();
await relay.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
