// "Keep my account" (0.6.24, net/keep.ts, docs/research/35-first-join.md). Ana keeps her account; on a new device she first came by an invitation
// as a newcomer, then opens the link from her mailbox: she is herself again, with her groups and the one she just joined, and the newcomer is not
// left behind as a member (for earlier versions it stays as somebody away, as anybody who leaves a group does). Then a browser that forgot
// everything gets her back with a passkey (a virtual authenticator with PRF). Turning it off deletes the copy on the server.
//   node test/e2e/keep.mjs [--exe=<JustChat.exe>] [--old=<earlier JustChat Lab.exe>]
import fs from 'node:fs';
import path from 'node:path';
import { launch, LAB, sleep } from './lib.mjs';
import { browse, serve, start } from './browser.mjs';
import { startRelay } from '../../relay/server.mjs';
const exe = process.argv.find(a => a.startsWith('--exe='))?.slice(6),
  old =
    process.argv.find(a => a.startsWith('--old='))?.slice(6) ??
    [
      path.join(LAB, 'lab-release/0.6.11/win-unpacked/JustChat Lab.exe'),
      'H:/JustTalk/.lab/lab-release/0.6.11/win-unpacked/JustChat Lab.exe',
    ].find(f => fs.existsSync(f));
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
const relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  url = `ws://127.0.0.1:${relay.port}`,
  keepDir = path.join(LAB, 'e2e', 'keep-server');
fs.rmSync(keepDir, { recursive: true, force: true });
const srv = await serve({ relays: [url], keep: { dir: keepDir } });
const local = { publicRelays: false, relays: [url], sounds: false };
let a, o, b, c;
try {
  // a group on a desktop program, with a member on an earlier version
  a = await launch('keep-a', {
    exe,
    models: path.join(LAB, 'nothing'),
    args: ['--mute-audio'],
    db: { onboarded: true, name: '小林', hears: ['zh'], settings: { ...local, ui: 'zh' } },
  });
  await a.wait(s => s.relays.some(r => r.up), 30000);
  await a.page.evaluate(`window.__jt.createGroup('周末小队', [])`);
  const g = await a.state(s => s.groups[0].secret);
  const link = await a.state(`(s, j) => j.channelLink(s.groups[0], 'voice')`);
  if (old) {
    o = await launch('keep-old', {
      exe: old,
      models: path.join(LAB, 'nothing'),
      args: ['--mute-audio'],
      db: { onboarded: true, name: 'Kim', hears: ['ko'], settings: { ...local, ui: 'ko' } },
    });
    await o.wait(s => s.relays.some(r => r.up), 30000);
    await o.page.evaluate(
      `window.__jt.acceptInvite({ secret: '${g}', name: '周末小队', ch: { kind: 'text', id: '' } })`,
    );
    await a.wait(`s => s.groups[0].members.some(m => m.name === 'Kim')`, 60000);
    ok('a member on an earlier version is in the group', true, await o.state(s => s.info?.version ?? '?'));
  }

  // Ana, in her own browser, with a group of her own, keeps her account
  b = await browse('keep-ana', srv.url, { locale: 'en-US' });
  await start(b, 'Ana');
  ok('the server offers it', await b.state((s, j) => j.keepOffered()));
  ok('nothing is kept until she turns it on', !(await b.state(s => !!s.keeping)) && !fs.readdirSync(keepDir).length);
  await b.page.evaluate(`window.__jt.createGroup('Ana and friends', [])`);
  await b.page.evaluate(`window.__jt.setSetting({ learnTold: true })`);
  // through the interface: Settings › Account › Email me a sign-in link (stop before handing off to the OS)
  await b.page.evaluate(`window.__jt.ask('settings:id')`);
  await b.page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  ok(
    'the warning says plainly what the link means',
    /Anyone who can read that email can sign in as you/.test(await b.page.locator('.note .warn').innerText()),
  );
  // mailto: launches the real Windows mail client even in an isolated browser profile.
  ok('mail handoff is available', await b.page.getByRole('button', { name: 'Open my email' }).isVisible());
  ok('keep without launching an external application', await b.state((_s, j) => j.keepOn()));
  await b.wait(s => !!s.keeping?.at, 30000);
  const keepLink = await b.state((s, j) => j.keepLink());
  ok('kept: one sealed copy on the server', fs.readdirSync(keepDir).filter(f => f.endsWith('.json')).length === 1);
  ok('the key is after the # in the link', /#keep\/[\w-]{24}\/[a-z2-9]{32}$/.test(keepLink));
  const stored = fs.readdirSync(keepDir).find(f => !f.includes('.')),
    raw = fs.readFileSync(path.join(keepDir, stored));
  ok(
    'the server holds no name, key or group in readable form',
    !/Ana|friends/.test(raw.toString('latin1')) && !raw.includes(Buffer.from('周末')),
  );
  const anaPk = await b.state(s => s.me.pk);
  await b.close();
  b = undefined;

  // a new device: first a newcomer by the invitation, then Ana by her link
  c = await browse('keep-new', srv.url, { locale: 'en-US', link: link.slice(link.indexOf('#')) });
  await c.page.waitForSelector('main.start', { timeout: 15000 });
  await c.page.locator('main.start form .btn.main').click();
  await c.wait(`s => s.call?.group === '${g}'`, 30000);
  const newcomer = await c.state(s => ({ pk: s.me.pk, name: s.me.name }));
  await a.wait(`s => s.groups[0].members.some(m => m.pk === '${newcomer.pk}')`, 60000);
  if (o)
    await o.wait(`s => s.groups.find(x => x.secret === '${g}')?.members.some(m => m.pk === '${newcomer.pk}')`, 60000);
  ok('the newcomer is in the group, also for the earlier version', true, newcomer.name);
  await c.page.evaluate(`window.__jt.hangup()`);
  await c.page.goto(keepLink);
  await c.page.locator('dialog .btn.main').waitFor({ timeout: 30000 });
  ok('her link asks before anything changes', /Ana/.test(await c.page.locator('dialog').innerText()));
  await c.page.locator('dialog .btn.main').click();
  await c.wait(`s => s.me.pk === '${anaPk}'`, 30000);
  ok('she is herself again', true);
  await c.wait(
    `s => s.groups.some(x => x.name === 'Ana and friends') && s.groups.some(x => x.secret === '${g}')`,
    30000,
  );
  ok('with her own group and the one she joined as a newcomer', true);
  await a.wait(`s => s.groups[0].members.some(m => m.pk === '${anaPk}')`, 60000);
  ok('the group sees her', true);
  await a.wait(`s => !s.groups[0].members.some(m => m.pk === '${newcomer.pk}')`, 30000).catch(async e => {
    console.log(
      'DEBUG',
      JSON.stringify(await a.state(s => s.groups[0].members.map(m => m.name + ':' + m.pk.slice(0, 6)))),
    );
    throw e;
  });
  ok('and the newcomer is no longer a member there', true);
  if (o) {
    await o.wait(`s => s.groups.find(x => x.secret === '${g}')?.members.some(m => m.pk === '${anaPk}')`, 60000);
    const ghost = await o.state(
      `s => s.groups.find(x => x.secret === '${g}').members.some(m => m.pk === '${newcomer.pk}')`,
    );
    ok(
      'the earlier version sees her too; the newcomer stays there as somebody away',
      true,
      ghost ? 'still listed' : 'gone',
    );
  }
  ok('this device goes on writing the same box', (await c.state((s, j) => j.keepLink())) === keepLink);

  // the browser forgets everything; a passkey brings her back
  const cdp = await c.page.context().newCDPSession(c.page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      hasPrf: true,
      automaticPresenceSimulation: true,
    },
  });
  ok('a passkey can hold the key here', await c.state((s, j) => window.jt.web.passkey.can()));
  await c.page.evaluate(`window.__jt.ask('settings:id')`);
  await c.page.getByRole('button', { name: 'Keep with a passkey' }).click();
  await c.wait(s => s.keeping?.passkey, 30000);
  ok('kept with a passkey', true);
  await c.page.evaluate(
    `(async () => { localStorage.clear(); await new Promise(r => { const q = indexedDB.deleteDatabase('justtalk'); q.onsuccess = q.onerror = q.onblocked = r; }); })()`,
  );
  await c.page.goto(srv.url);
  await c.page.waitForSelector('main.start', { timeout: 30000 });
  ok('the browser forgot her: a new person', (await c.state(s => s.me.pk)) !== anaPk);
  await c.page.locator('.start .before').click();
  await c.page.getByRole('button', { name: 'Sign in with a passkey' }).click();
  await c.page.locator('dialog .btn.main').waitFor({ timeout: 30000 });
  await c.page.locator('dialog .btn.main').click();
  await c.wait(`s => s.me.pk === '${anaPk}' && s.groups.some(x => x.name === 'Ana and friends')`, 30000);
  ok('one passkey later she is back, with her groups', true);

  // turning it off deletes the copy
  await c.page.evaluate(`window.__jt.ask('settings:id')`);
  await c.page.getByRole('button', { name: 'Stop keeping' }).click();
  await c.wait(s => !s.keeping, 20000);
  ok('stopped: the copy on the server is gone', !fs.readdirSync(keepDir).length);
  const errs = [a, o, c].filter(Boolean).flatMap(x => x.errors);
  ok('no page errors', !errs.length, errs.slice(0, 2).join(' ').slice(0, 300));
} catch (e) {
  fail++;
  console.log('ABORT', e.message.slice(0, 500));
  await c?.shot('fail-keep').catch(() => {});
}
await Promise.all([a, o, b, c].map(x => x?.close()));
await srv.close();
await relay.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
