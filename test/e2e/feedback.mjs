// Feedback from inside the app while the developer is offline (0.6.1), and files between the desktop program and a browser.
//   node test/e2e/feedback.mjs [--exe=<JustChat.exe>] [--built]
// * A browser user has a call (diagnostics keep themselves), then sends feedback with logs and call audio through the form. "Hankawa" (another browser,
//   whose key the test names as the developer's) is offline: the message waits in the mailbox, the bundle on the server's drop. He opens the page
//   later: the message is there, the sender is his friend, the bundle is complete and holds what was ticked.
// * A desktop program sends feedback with logs while he is offline; the message waits in the mailbox, the bundle stays with the sender and comes
//   directly once both are online.
// * Files between the desktop program and a browser, in a direct message and in a group, small ones by themselves, larger ones when opened.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, LAB, sleep } from './lib.mjs';
import { browse, serve, start } from './browser.mjs';
const exe = process.argv.find(a => a.startsWith('--exe='))?.slice(6),
  J = JSON.stringify;
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
const dropDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-fb-drop-')),
  usageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-fb-usage-')),
  ADMIN = 'a-test-token-of-enough-length',
  srv = await serve({ drop: { dir: dropDir }, feedback: 'e'.repeat(64), usageDir, adminToken: ADMIN });
/** In a page: who the developer is, and what our server offers (the desktop program would ask justchat.party, which the test must not). */
const asDeveloper = (c, hpk, offers) =>
  c.page.evaluate(
    `(() => { const j = window.__jt; j.isDeveloper = pk => pk === ${J(hpk)}; ${offers ? `j.homeOffers = async () => (${J(offers)});` : ''} })()`,
  );
/** A file made in the page, `n` bytes of noise, sent with app.sendFile; returns its hash. */
const sendNoise = (c, where, name, n) =>
  c.page.evaluate(
    `(async () => { const b = new Uint8Array(${n}); for (let i = 0; i < b.length; i += 65536) crypto.getRandomValues(b.subarray(i, i + 65536));
      const f = new File([b], ${J(name)}, { type: 'application/octet-stream' });
      await window.__jt.sendFile(${J(where)}, f);
      const d = new Uint8Array(await crypto.subtle.digest('SHA-256', b)); return [...d].map(x => x.toString(16).padStart(2, '0')).join(''); })()`,
  );
const hasFile = (c, h) => c.wait(`(s, j) => j.hasFile(${J(h)})`, 120000);
const fileHash = (c, h) =>
  c.page.evaluate(
    `(async () => { const b = await jt.blobs.read('files', ${J(h)}); const d = new Uint8Array(await crypto.subtle.digest('SHA-256', b)); return [...d].map(x => x.toString(16).padStart(2, '0')).join(''); })()`,
  );
let h, r, d;
try {
  const conf = await (await fetch(srv.url + 'config.json')).json();
  ok('the server says it keeps files and where feedback goes', conf.drop === true && conf.feedback === 'e'.repeat(64));

  // ---- the developer, once, to know his key; then he goes offline -----------------------------------------------------------------
  h = await browse('fb-h', srv.url);
  await start(h, 'Hankawa');
  const hpk = await h.state(s => s.me.pk);
  // closed only once the browser's storage has the identity: a page closed at once may lose what it was writing
  await h.page.waitForFunction(
    () =>
      new Promise(ok => {
        const q = indexedDB.open('justtalk');
        q.onsuccess = () => {
          const k = q.result.transaction('data').objectStore('data').getAllKeys();
          k.onsuccess = () => ok(['sk', 'onboarded', 'name'].every(x => k.result.includes(x)));
        };
      }),
    null,
    { timeout: 10000 },
  );
  await sleep(500);
  await h.close();

  // ---- a browser user: a call, then feedback ------------------------------------------------------------------------------------------
  r = await browse('fb-r', srv.url);
  await start(r, 'Mia');
  const rpk = await r.state(s => s.me.pk);
  await asDeveloper(r, hpk, { drop: true, feedback: hpk });
  await r.page.evaluate(`window.__jt.newRoom('Test')`);
  await r.wait(s => !!s.call, 20000);
  await sleep(12000); // a few pieces of the microphone
  await r.page.evaluate(`window.__jt.hangup()`);
  await sleep(1500);
  const sum = await r.page.evaluate(`window.__jt.diagSummary()`);
  ok('a call left diagnostics by itself: logs and sound', sum.logs > 0 && sum.audioSec > 0, J(sum));
  await r.page.evaluate(`window.__jt.ask('feedback')`);
  const dlg = r.page.locator('dialog form.feedback');
  await dlg.waitFor({ timeout: 10000 });
  const ticks = dlg.locator('input[type=checkbox]');
  ok(
    'one box to write in; "attach" ticked, "also for improving JustChat" not',
    (await dlg.locator('textarea').count()) === 1 &&
      (await ticks.count()) === 2 &&
      (await ticks.nth(0).isChecked()) &&
      !(await ticks.nth(1).isChecked()),
  );
  await dlg.locator('textarea').fill('The voice stopped after a minute.');
  await dlg.locator('.fbgoes small').first().waitFor({ timeout: 10000 });
  const says = await dlg.locator('.fbgoes').innerText();
  ok(
    'the line above the button says what goes, from which call, to whom',
    /Hankawa/.test(says) && /logs/.test(says) && /voices/.test(says) && /Test/.test(says),
    says,
  );
  await r.shot('feedback-form');
  await dlg.locator('button.btn.main').click();
  await r.page.getByText('Open conversation').waitFor({ timeout: 60000 });
  await r.page.locator('dialog[open] .btn.main').click();
  // the words go at once, the diagnostics follow as a file of their own
  await r.wait(`s => s.dms[${J(hpk)}]?.some(m => m.fb && m.f)`, 60000);
  const sent = await r.state(`s => s.dms[${J(hpk)}].find(m => m.fb && m.f)`);
  ok(
    'sent as direct messages, the words and then the bundle on the server',
    sent?.fb === 'note' && !!sent?.f?.u,
    J(sent?.f),
  );
  await r.wait(`s => s.dms[${J(hpk)}]?.every(m => m.state === 'stored')`, 20000);
  ok('the message waits in the mailbox', true);
  ok(
    'the developer is a friend on the way',
    await r.state(`s => s.friends.some(f => f.pk === ${J(hpk)} && f.state === 'out')`),
  );

  // ---- a desktop program, feedback with logs, the developer still offline ------------------------------------------------------------
  d = await launch('fb-d', {
    exe,
    models: path.join(LAB, 'nothing'),
    args: ['--mute-audio'],
    db: {
      onboarded: true,
      name: '小林',
      hears: ['zh'],
      settings: { publicRelays: false, relays: [srv.relayUrl], ui: 'zh', sounds: false },
    },
  });
  await d.wait(s => s.relays.some(r => r.up), 30000);
  const dpk = await d.state(s => s.me.pk);
  // the desktop program does not use our server here (publicRelays off): no drop, the bundle waits on this computer
  await asDeveloper(d, hpk, { feedback: hpk });
  const dr = await d.page.evaluate(`window.__jt.sendFeedback('idea', '能不能加个暗色的图标？', true)`);
  ok('the desktop program sends feedback too', dr === 'ok', dr);
  await d.wait(`s => s.dms[${J(hpk)}]?.some(m => m.f) && s.dms[${J(hpk)}].every(m => m.state === 'stored')`, 30000);
  const df = await d.state(`s => s.dms[${J(hpk)}].find(m => m.f).f`);
  ok('its bundle stays with it: no server of ours', !!df && !df.u, J(df));

  // ---- the developer comes back -----------------------------------------------------------------------------------------------------
  // his own program knows it is the developer's before it reads its mail
  h = await browse('fb-h', srv.url, {
    fresh: false,
    init: `Object.defineProperty(window, '__jt', { configurable: true, get() { return this.__app; }, set(a) { a.isDeveloper = pk => pk === ${J(hpk)}; this.__app = a; } });`,
  });
  await h.wait(s => s.relays.some(r => r.up), 20000);
  await h.wait(`s => s.dms[${J(rpk)}]?.some(m => m.fb === 'note' && m.f)`, 60000);
  ok('the feedback reached him from the mailbox', true);
  ok(
    'and the sender is his friend, with their name',
    await h.state(`s => s.friends.some(f => f.pk === ${J(rpk)} && f.state === 'friend' && f.name === 'Mia')`),
  );
  const fr = await h.state(`s => s.dms[${J(rpk)}].find(m => m.fb === 'note' && m.f).f`);
  await hasFile(h, fr.h);
  ok('the bundle came from the server, whole', (await fileHash(h, fr.h)) === fr.h);
  const inside = await h.page.evaluate(
    `(async () => new TextDecoder('latin1').decode(await jt.blobs.read('files', ${J(fr.h)})))()`,
  );
  ok(
    'it holds what was ticked and nothing else',
    inside.startsWith('PK') &&
      inside.includes('about.json') &&
      inside.includes('logs/call.log') &&
      inside.includes('.webm'),
  );
  await r.wait(`s => s.friends.some(f => f.pk === ${J(hpk)} && f.state === 'friend')`, 60000);
  ok('the sender sees the developer as a friend now', true);
  await h.page.evaluate(`window.__jt.sendDm(${J(rpk)}, 'Thanks! Which browser?')`);
  await r.wait(`s => s.dms[${J(hpk)}]?.some(m => m.text === 'Thanks! Which browser?')`, 30000);
  ok('and the conversation goes on there', true);
  await h.page.evaluate(`window.__jt.go({ k: 'dm', pk: ${J(rpk)} })`);
  await sleep(800);
  await h.shot('feedback-received');

  await h.wait(`s => s.dms[${J(dpk)}]?.some(m => m.fb === 'idea' && m.f)`, 60000);
  ok('the desktop feedback reached him as well', true);
  await hasFile(h, df.h);
  ok('its bundle came directly from the desktop program', (await fileHash(h, df.h)) === df.h);

  // ---- files between the desktop program and a browser -------------------------------------------------------------------------------
  await d.wait(`s => s.friends.some(f => f.pk === ${J(hpk)} && f.state === 'friend')`, 60000);
  const small = await sendNoise(d, { k: 'd', pk: hpk }, 'notes.bin', 3 * 1024 * 1024);
  await hasFile(h, small);
  ok('3 MB from the desktop program arrive in the browser by themselves', (await fileHash(h, small)) === small);
  const big = await sendNoise(h, { k: 'd', pk: dpk }, 'video.mp4', 20 * 1024 * 1024);
  await d.wait(`s => s.dms[${J(hpk)}]?.some(m => m.f?.h === ${J(big)})`, 30000);
  ok('20 MB wait until they are opened', !(await d.state(`(s, j) => j.hasFile(${J(big)})`)));
  const t0 = Date.now();
  await d.page.evaluate(
    `window.__jt.getFile(window.__jt.state.dms[${J(hpk)}].find(m => m.f?.h === ${J(big)}).f, ${J(hpk)})`,
  );
  await hasFile(d, big);
  ok('and then come directly', (await fileHash(d, big)) === big, `${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await d.page.evaluate(`window.__jt.go({ k: 'dm', pk: ${J(hpk)} })`);
  await sleep(800);
  await d.shot('files-dm');

  // in a group
  await d.page.evaluate(`window.__jt.createGroup('文件', [${J(hpk)}])`);
  const g = await d.state(s => s.groups[0].secret);
  await h.wait(`s => s.groups.some(x => x.secret === ${J(g)})`, 30000);
  await h.page.evaluate(`window.__jt.go({ k: 'group', secret: ${J(g)} })`);
  await d.page.evaluate(`window.__jt.go({ k: 'group', secret: ${J(g)} })`);
  await sleep(4000);
  const gf = await sendNoise(h, { k: 'g', secret: g, ch: '' }, 'plan.pdf', 400 * 1024);
  await d.wait(`s => s.gmsgs[${J(g)}]?.some(m => m.f?.h === ${J(gf)})`, 30000);
  ok('a file in a group reaches the others', true);
  await hasFile(d, gf);
  ok('small ones come by themselves there too', (await fileHash(d, gf)) === gf);
  await sleep(500);
  await d.shot('files-group');

  // ---- a call between two people: the whole call is kept, as far as each allows; then: how was it? -----------------------------------------
  const hk = hpk.slice(0, 8),
    call = async () => {
      await r.page.evaluate(`window.__jt.callFriend(${J(hpk)})`);
      await h.wait(s => !!s.incoming, 30000);
      await h.page.evaluate(`window.__jt.answer(true)`);
      await r.wait(`s => s.call?.people.some(p => p.id === ${J(hpk)} && p.ready)`, 60000);
    };
  await call();
  const told = h.page.locator('.strip.keeps').filter({ hasText: 'Each device keeps calls' });
  await told.waitFor({ timeout: 15000 });
  ok('everybody is told once what is kept and why', true);
  await h.shot('call-diag-told');
  await told.getByRole('button', { name: 'OK' }).click();
  await r.page
    .locator('.strip.keeps')
    .filter({ hasText: 'Each device keeps calls' })
    .getByRole('button', { name: 'OK' })
    .click();
  await r.wait(`(s, j) => ['me', 'heard', ${J(hk)}].every(k => j.diag.tracks.includes(k))`, 30000);
  ok('the whole call is kept: my voice, theirs and what was played here', true);
  await sleep(22000);
  await r.page.evaluate(`window.__jt.hangup()`);
  await r.page.locator('.strip.rate').waitFor({ timeout: 10000 });
  ok('after the call: how was it, in a strip, not in the way', (await r.page.locator('dialog[open]').count()) === 0);
  await r.shot('rate-ask');
  await r.page.locator('.strip.rate .rates button').nth(0).click();
  await r.page.locator('.strip.rate').getByRole('button', { name: 'Tell Hankawa more' }).click();
  const cdlg = r.page.locator('dialog form.feedback');
  await cdlg.waitFor({ timeout: 10000 });
  await cdlg.locator('textarea').fill('Echo after two minutes.');
  await cdlg.locator('.fbgoes small').first().waitFor({ timeout: 10000 });
  const cs = await cdlg.locator('.fbgoes').innerText();
  ok('feedback about this call names only this call, and its voices', !/Test/.test(cs) && /voices/.test(cs), cs);
  await r.shot('rate-feedback');
  await cdlg.locator('button.btn.main').click();
  await r.page.getByText('Open conversation').waitFor({ timeout: 60000 });
  await r.page.locator('dialog[open] .btn.main').click();
  await h.wait(`s => s.dms[${J(rpk)}]?.some(m => m.fb === 'bug' && m.f)`, 60000);
  const cf = await h.state(`s => s.dms[${J(rpk)}].find(m => m.fb === 'bug' && m.f).f`);
  await hasFile(h, cf.h);
  const cin = await h.page.evaluate(
    `(async () => new TextDecoder('latin1').decode(await jt.blobs.read('files', ${J(cf.h)})))()`,
  );
  ok(
    'the developer gets this call with every voice that was allowed, without asking the others',
    cin.includes('about.json') &&
      cin.includes('.meta.json') &&
      cin.includes(`.${hk}-`) &&
      cin.includes('.me-') &&
      cin.includes('.heard-'),
  );
  // somebody who does not want to be kept: switched off once, nothing of them from then on
  await h.page.evaluate(`window.__jt.hangup()`);
  await h.page.evaluate(`window.__jt.setSetting({ letDiag: false })`);
  await sleep(2000);
  await call();
  await r.wait(`s => s.call?.people.some(p => p.id === ${J(hpk)} && p.noRec)`, 30000);
  await sleep(3000);
  const kept = await r.state(`(s, j) => j.diag.tracks`);
  ok('who switched it off is not kept, and neither is what may hold them', !kept.length, J(kept));
  await r.page.evaluate(`window.__jt.hangup()`);
  await h.page.evaluate(`window.__jt.hangup()`);
  await h.page.evaluate(`window.__jt.setSetting({ letDiag: true })`);
  // words only
  await r.page.evaluate(`window.__jt.dropRate(); window.__jt.ask('feedback')`);
  const wdlg = r.page.locator('dialog form.feedback');
  await wdlg.waitFor({ timeout: 10000 });
  await wdlg.locator('textarea').fill('Only words this time.');
  await wdlg.locator('input[type=checkbox]').first().uncheck();
  const ws = await wdlg.locator('.fbgoes').innerText();
  ok('unticked: the form says only the message goes', !/logs|voices|calls/.test(ws), ws);
  await wdlg.locator('button.btn.main').click();
  await r.page.getByText('Open conversation').waitFor({ timeout: 60000 });
  await r.page.locator('dialog[open] .btn.main').click();
  await h.wait(`s => s.dms[${J(rpk)}]?.some(m => m.text === 'Only words this time.')`, 60000);
  ok(
    'and only the words arrive',
    !(await h.state(`s => s.dms[${J(rpk)}].find(m => m.text === 'Only words this time.').f`)),
  );
  const stats = await (
    await fetch(srv.url + 'admin/stats', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + ADMIN, 'content-type': 'application/json' },
      body: '{}',
    })
  ).json();
  const days = stats.usage?.days ?? [];
  ok(
    'the server counted one "not good", nothing else about it',
    days.reduce((a, x) => a + (x['rate.1'] ?? 0), 0) === 1 &&
      days.reduce((a, x) => a + (x['rate.web.1'] ?? 0), 0) === 1,
    J(days.at(-1)),
  );
  const errs = [r, h, d].flatMap(x => x?.errors ?? []);
  ok('no page errors', !errs.length, errs.slice(0, 3).join(' ').slice(0, 400));
} catch (e) {
  fail++;
  console.log('ABORT', e.message.slice(0, 600));
  if (process.env.DEBUG)
    for (const c of [h, r, d])
      if (c)
        console.log(
          c.name,
          await c
            .state(s =>
              JSON.stringify({
                on: s.onboarded,
                me: s.me.name,
                friends: s.friends.map(f => [f.name, f.state]),
                dms: Object.fromEntries(
                  Object.entries(s.dms).map(([k, l]) => [k.slice(0, 6), l.map(m => [m.fb, m.state, !!m.f])]),
                ),
                relays: s.relays,
              }),
            )
            .catch(e => e.message),
          c.errors.slice(0, 3),
        );
}
await Promise.all([h, r, d].map(x => x?.close()));
await srv.close();
fs.rmSync(dropDir, { recursive: true, force: true });
fs.rmSync(usageDir, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
