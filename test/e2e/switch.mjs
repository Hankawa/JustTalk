// From the browser to the desktop program in the middle of a group call (0.6.6): the browser offers the program, the installer is downloaded under a
// name with a code, a desktop program nobody has used yet finds it in the downloads folder, asks once, and goes on with the same account and the same
// call; the browser steps out of it. Needs no models.   npm run build && node test/e2e/switch.mjs [--built]
import fs from 'node:fs';
import path from 'node:path';
import { launch, LAB, sleep } from './lib.mjs';
import { browse, joined, serve, start } from './browser.mjs';
import { startRelay } from '../../relay/server.mjs';
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
const relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  url = `ws://127.0.0.1:${relay.port}`,
  srv = await serve({ relays: [url] }),
  none = path.join(LAB, 'nomodels'),
  dl = path.join(LAB, 'e2e', 'sw-downloads');
fs.rmSync(dl, { recursive: true, force: true });
fs.mkdirSync(dl, { recursive: true });
fs.mkdirSync(none, { recursive: true });
const settings = { publicRelays: false, relays: [url], sounds: false, learnTold: true };
let d, a, e;
try {
  [d, a] = await Promise.all([
    launch('sw-d', {
      models: none,
      args: ['--mute-audio'],
      db: { onboarded: true, name: '小林', hears: ['zh'], settings: { ...settings, ui: 'zh' } },
    }),
    browse('sw-a', srv.url, { locale: 'en-US' }),
  ]);
  await start(a, 'Ana');
  // the account carries its settings to the desktop program: there too, only the test's relay
  await a.page.evaluate(`window.__jt.setSetting({ publicRelays: false, relays: ['${url}'] })`);
  const apk = await a.state(s => s.me.pk);
  await a.page.evaluate(`window.__jt.addFriend('${await d.state(s => s.me.code)}')`);
  await d.wait(`s=>s.friends.some(f=>f.pk==='${apk}')`, 20000);
  await d.page.evaluate(`window.__jt.accept('${apk}')`);
  await d.page.evaluate(`window.__jt.createGroup('周末',['${apk}'])`);
  await a.wait(s => s.groups.length === 1, 20000);
  const g = await d.state(s => s.groups[0].secret);
  await d.page.evaluate(`window.__jt.joinVoice('${g}','')`);
  await a.page.evaluate(`window.__jt.joinVoice('${g}','')`);
  await Promise.all([joined(d, 1), joined(a, 1)]);
  ok('a browser and a desktop program talk in a group', true);
  // the download goes to our files on R2; here nothing leaves the test
  await a.page.context().route('https://models.justchat.party/**', r => r.fulfill({ body: 'ok' }));
  await a.page.evaluate(() => window.__jt.go({ k: 'home' }));
  const hint = a.page.locator('.apphint .btn', { hasText: 'Download for Windows' });
  ok('the browser offers the desktop program', await hint.isVisible());
  const [tab] = await Promise.all([a.page.context().waitForEvent('page'), hint.click()]);
  await tab.waitForURL(/get\.html#latest~/, { timeout: 30000 });
  const code = tab.url().split('~')[1];
  ok('and downloads it under a name with a code', /^[a-z2-9]{16}$/.test(code), code.slice(0, 3) + '…');
  ok('the call goes on meanwhile', await a.state(s => !!s.call));
  await a.page.locator('.apphint', { hasText: 'call included' }).waitFor({ timeout: 5000 });
  ok('the browser says what happens next', true);
  await a.shot('sw-web-waiting');
  fs.writeFileSync(path.join(dl, `JustChat-Setup-0.6.6-${code}.exe`), 'installer');

  // nobody has used this program yet; only the test's relay is set, as everything else in this test
  e = await launch('sw-e', {
    models: none,
    fresh: true,
    db: { settings },
    args: ['--mute-audio', `--downloads=${dl}`],
  });
  await e.page.locator('dialog[open] .item b', { hasText: 'Ana' }).waitFor({ timeout: 30000 });
  const asks = await e.page.locator('dialog[open]').innerText();
  ok('the newly installed program finds it and asks once', /Ana/.test(asks), asks.replace(/\s+/g, ' ').slice(0, 120));
  ok('naming the call that goes on', asks.includes('语音') || asks.includes('Voice') || asks.includes('周末'));
  await e.shot('sw-desk-ask');
  await Promise.all([
    e.page.waitForEvent('load', { timeout: 30000 }),
    e.page.locator('dialog[open] .btn.main').click(),
  ]);
  await e.wait(`s => s.me.pk === '${apk}' && s.onboarded`, 30000);
  ok('it is the same account', true);
  await e.wait(`s => !!s.call && s.call.group === '${g}'`, 30000);
  ok('and it is in the same call', true);
  ok('the browser steps out of it', !!(await a.wait(s => !s.call, 30000).catch(() => false)));
  console.log(
    '    d',
    JSON.stringify(await d.state(s => s.call?.people.map(p => [p.id.slice(0, 6), p.name, p.ready]))),
  );
  console.log(
    '    e',
    JSON.stringify(
      await e.state(s => [
        s.call?.group?.slice(0, 6),
        s.call?.ch,
        s.call?.people.map(p => [p.id.slice(0, 6), p.name, p.ready]),
      ]),
    ),
  );
  console.log(
    '    d.call',
    JSON.stringify(await d.state(s => [s.call?.group?.slice(0, 6), s.call?.ch, s.call?.secret?.slice(0, 6)])),
    JSON.stringify(await e.state(s => s.call?.secret?.slice(0, 6))),
  );
  await d.wait(`s => s.call?.people.filter(p => p.id === '${apk}').length === 1`, 30000);
  ok('the friend sees Ana once, now on the desktop', true);
  await sleep(1500);
  await e.shot('sw-desk-call');
  const errs = [a, d, e].flatMap(x => x?.errors ?? []).filter(x => !/favicon|Autofill/.test(x));
  ok('no page errors', !errs.length, errs.slice(0, 2).join(' ').slice(0, 300));
} catch (x) {
  fail++;
  console.log('  FAIL', x.message.slice(0, 500));
  await a?.shot('sw-fail-web').catch(() => {});
  await e?.shot('sw-fail-desk').catch(() => {});
} finally {
  for (const x of [a, d, e]) await x?.close().catch(() => {});
  await srv.close?.();
  relay.close?.();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
