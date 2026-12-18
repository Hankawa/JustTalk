// Signing in on another device with one click (0.4.11): the desktop program makes a link, a fresh browser opens it and, after one confirmation, is the same
// account with its group; then that browser makes a link and a fresh desktop program opens it as an app link. Letters wait in the relay's mailbox.
//   node test/e2e/handoff.mjs        (needs `npm run build` and `npm run build:web`)
import path from 'node:path';
import { launch, LAB, sleep } from './lib.mjs';
import { browse, serve } from './browser.mjs';
import { startRelay } from '../../relay/server.mjs';
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
const relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  url = `ws://127.0.0.1:${relay.port}`,
  srv = await serve({ relays: [url] });
const settings = { publicRelays: false, relays: [url], ui: 'en', sounds: false };
let a, b, c;
/** opens Settings › Account from one's own picture and makes a link */
async function makeLink(x) {
  await x.page.locator('.mebar .item.me').click();
  await x.page.locator('.pop button', { hasText: 'Account' }).click();
  await x.page.locator('dialog[open] .btn.main', { hasText: 'Sign in on another device' }).click();
  await x.page.locator('dialog[open] .btn.main', { hasText: 'Make sign-in link' }).click();
  const f = x.page.locator('dialog[open] input.holink');
  await f.waitFor({ timeout: 20000 });
  return f.inputValue();
}
try {
  a = await launch('ho-a', {
    models: path.join(LAB, 'nothing'),
    args: ['--mute-audio'],
    db: { onboarded: true, name: '小林', hears: ['zh'], settings },
  });
  await a.wait(s => s.relays.some(r => r.up), 30000);
  await a.page.evaluate(`window.__jt.createGroup('周末小队', [])`);
  const pk = await a.state(s => s.me.pk);
  const link = await makeLink(a);
  ok(
    'the desktop program makes a sign-in link',
    /#login\/[0-9a-f]{64}\/[a-z2-9]{20,}$/.test(link),
    link.replace(/login\/.*/, 'login/…'),
  );
  await a.shot('handoff-made');

  // a fresh browser opens it
  b = await browse('ho-b', srv.url, { link: link.slice(link.indexOf('#')), locale: 'en-US' });
  await b.page.locator('dialog[open] .item b', { hasText: '小林' }).waitFor({ timeout: 30000 });
  ok(
    'the browser asks before anything changes',
    /Sign in on this device/.test(await b.page.locator('dialog[open]').innerText()),
  );
  ok('the link is gone from the address bar', !(await b.page.evaluate(() => location.hash)).includes('login'));
  await b.shot('handoff-ask');
  await Promise.all([
    b.page.waitForEvent('load', { timeout: 20000 }),
    b.page.locator('dialog[open] .btn.main').click(),
  ]);
  await b.wait(`s => s.me.pk === '${pk}' && s.onboarded`, 20000);
  ok('and is the same account', true);
  await b.wait(`s => s.groups.some(g => g.name === '周末小队')`, 10000);
  ok('with its group', true);

  // the other way: the browser makes a link, a fresh desktop program opens it as an app link
  const link2 = await makeLink(b);
  const app = 'justchat://' + link2.slice(link2.indexOf('#') + 1);
  c = await launch('ho-c', { models: path.join(LAB, 'nothing'), args: ['--mute-audio', app], db: { settings } });
  await c.page.locator('dialog[open] .item b', { hasText: '小林' }).waitFor({ timeout: 30000 });
  ok(
    'a fresh desktop program opens the app link and asks',
    /Sign in on this device/.test(await c.page.locator('dialog[open]').innerText()),
  );
  await c.shot('handoff-ask-desktop');
  await Promise.all([
    c.page.waitForEvent('load', { timeout: 30000 }),
    c.page.locator('dialog[open] .btn.main').click(),
  ]);
  await sleep(1500);
  await c.wait(`s => s.me.pk === '${pk}' && s.onboarded`, 30000);
  ok('and is the same account too', true);
  await c.wait(`s => s.groups.some(g => g.name === '周末小队')`, 10000);
  await sleep(4000);
  const devs = await a.state(s => Object.keys(s.devices).length);
  ok('the first device sees the others', devs >= 2, `${devs} more`);
  const errs = [a, b, c].flatMap(x => x?.errors ?? []).filter(e => !/favicon|Autofill/.test(e));
  ok('no page errors', !errs.length, errs.slice(0, 2).join(' ').slice(0, 300));
} catch (e) {
  fail++;
  console.log('ABORT', e.message.slice(0, 600));
  await b?.shot('fail-handoff').catch(() => {});
  await c?.shot('fail-handoff-c').catch(() => {});
}
await Promise.all([a, b, c].map(x => x?.close()));
await srv.close();
await relay.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
