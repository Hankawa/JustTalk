// One identity, two kinds of program: from the desktop to a browser and back, with the same card file. Also two tabs, a wrong password, and a browser that
// forgets everything.
//   node test/e2e/move.mjs [--exe=<JustTalk.exe>] [--built]
import fs from 'node:fs';
import path from 'node:path';
import { launch, LAB, sleep } from './lib.mjs';
import { browse, serve, start } from './browser.mjs';
import { startRelay } from '../../relay/server.mjs';
const exe = process.argv.find(a => a.startsWith('--exe='))?.slice(6),
  J = JSON.stringify,
  PW = 'a long password';
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
const relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  url = `ws://127.0.0.1:${relay.port}`,
  srv = await serve({ relays: [url] }),
  empty = path.join(LAB, 'nomodels');
fs.mkdirSync(empty, { recursive: true });
const set = { publicRelays: false, relays: [url], sounds: false, learnTold: true, ui: 'en' };
let d, f, w;
const sk = c => c.page.evaluate(() => window.jt.load().then(x => x.sk));
try {
  [d, f, w] = await Promise.all([
    launch('move-desk', {
      exe,
      models: empty,
      args: ['--mute-audio'],
      db: { onboarded: true, name: 'Lin', hears: ['zh'], hue: 12, settings: set },
    }),
    launch('move-friend', {
      exe,
      models: empty,
      args: ['--mute-audio'],
      db: { onboarded: true, name: 'Maya', hears: ['en'], settings: set },
    }),
    browse('mover', srv.url),
  ]);
  await Promise.all([d, f].map(c => c.wait(s => s.relays.some(r => r.up), 20000)));
  const pk = await d.state(s => s.me.pk),
    fpk = await f.state(s => s.me.pk);
  await d.page.evaluate(`window.__jt.addFriend('${await f.state(s => s.me.code)}')`);
  await f.wait(s => s.friends.length, 20000);
  await f.page.evaluate(`window.__jt.accept('${pk}')`);
  await d.wait(s => s.friends[0]?.state === 'friend', 20000);
  await d.page.evaluate(`window.__jt.setNote('${fpk}','Maya from Lyon')`);
  await d.page.evaluate(`window.__jt.sendDm('${fpk}','before the move')`);
  await d.page.evaluate(`window.__jt.createGroup('Weekend',['${fpk}'])`);
  await d.page.evaluate(`window.jt.save('voice',{v:2,id:'vtest1234',spk:btoa('x'.repeat(4096))})`);
  await sleep(1500);
  // ---- a card written by the desktop program
  const png = await d.page.evaluate(
    () =>
      new Promise(r =>
        Object.assign(document.createElement('canvas'), { width: 20, height: 20 }).toBlob(b =>
          b.arrayBuffer().then(a => r([...new Uint8Array(a)])),
        ),
      ),
  );
  const saved = await d.page.evaluate(
    `window.jt.cardSave({png:Uint8Array.from(${J(png)}),kind:'identity',password:${J(PW)},talks:true,code:'x',name:'Lin'})`,
  );
  ok('the desktop writes an identity card', fs.existsSync(saved.path));
  // ---- opened in a browser, through the interface
  const restore = async (c, file, pw) => {
    // on the start page it is behind "Used JustChat before?" (0.6.23)
    if (await c.page.locator('.start .before').count()) await c.page.locator('.start .before').click();
    const pick = c.page.waitForEvent('filechooser');
    await c.page
      .getByRole('button', { name: /identity card/i })
      .first()
      .click();
    await (await pick).setFiles(file);
    await c.page.locator('dialog input[type=password]').fill(pw);
    await c.page.locator('dialog .btn.main').click();
  };
  await restore(w, saved.path, 'wrong password');
  await w.page.locator('dialog .warn').waitFor({ timeout: 20000 });
  ok('a wrong password opens nothing', /password/i.test(await w.page.locator('dialog .warn').innerText()));
  let t = Date.now();
  await w.page.locator('dialog input[type=password]').fill(PW);
  await w.page.locator('dialog .btn.main').click();
  await w.page.getByText('Lin', { exact: true }).waitFor({ timeout: 30000 });
  ok('the right one shows whose card it is', true, `${Date.now() - t} ms`);
  await w.shot('move-card');
  await Promise.all([w.page.waitForNavigation(), w.page.locator('dialog .btn.main').click()]);
  await w.wait(s => s.booted && s.onboarded && s.me.name === 'Lin', 30000);
  const got = await w.state(s => ({
    pk: s.me.pk,
    note: s.friends[0]?.note,
    dm: Object.values(s.dms)[0]?.[0]?.text,
    g: s.groups[0]?.name,
    v: s.voice?.id,
  }));
  ok(
    'friends, notes, messages and groups are there, the voice is not (it moves only with voice sync, 0.7.2)',
    got.pk === pk &&
      got.note === 'Maya from Lyon' &&
      got.dm === 'before the move' &&
      got.g === 'Weekend' &&
      got.v === undefined,
    J(got).slice(0, 160),
  );
  // since 0.4.1 both stay in use: they know of each other
  // a desktop program before 0.4.1 steps aside instead: it has no list of devices
  await d.wait(s => s.elsewhere || Object.keys(s.devices ?? {}).length === 1, 40000);
  const side = await d.state(s => !s.elsewhere);
  ok(side ? 'the desktop stays in use beside the browser' : 'the desktop (before 0.4.1) steps aside', true);
  await w.wait(`s=>window.__jt.online('${fpk}')`, 30000);
  await f.page.evaluate(`window.__jt.sendDm('${pk}','hello in the browser')`);
  await w.wait(s => Object.values(s.dms)[0]?.some(m => m.text === 'hello in the browser'), 20000);
  ok('the friend reaches the same person in the browser', (await f.state(s => s.friends.length)) === 1);
  if (side) {
    await d.wait(s => Object.values(s.dms)[0]?.some(m => m.text === 'hello in the browser'), 20000);
    ok('and on the desktop at the same time', true);
  }
  // ---- and back, with a card written by the browser
  await w.page.evaluate(() => window.__jt.setProfile({ bio: 'now on the web' }));
  await w.page.evaluate(`window.__jt.sendDm('${fpk}','written in the browser')`);
  await sleep(800);
  const down = w.page.waitForEvent('download');
  w.page.evaluate(
    `window.jt.cardSave({png:Uint8Array.from(${J(png)}),kind:'identity',password:${J(PW)},talks:true,code:'x',name:'Lin'})`,
  );
  const file = path.join(LAB, 'e2e', 'from-web.png');
  await (await down).saveAs(file);
  const info = await d.page.evaluate(`window.jt.cardLoad(Uint8Array.from(${J([...fs.readFileSync(file)])}))`),
    open = await d.page.evaluate(`window.jt.cardOpen(${J(PW)})`);
  ok(
    'the desktop reads a card written by the browser',
    info.kind === 'identity' && open.name === 'Lin' && open.same === true,
    J(open).slice(0, 120),
  );
  await d.page.evaluate(() => void window.jt.cardApply());
  await sleep(1500);
  await d.wait(s => s.booted && !s.elsewhere && s.me.bio === 'now on the web', 30000);
  const all = await d.state(s => Object.values(s.dms)[0].map(m => m.text));
  ok(
    'what was said in the browser is there too',
    all.includes('before the move') && all.includes('written in the browser'),
    J(all),
  );
  ok('and the browser stays in use too', await w.state(s => s.booted && !s.elsewhere));
  // ---- two tabs
  const tab = await w.ctx.newPage();
  await tab.goto(srv.url);
  await tab.getByText('already open').waitFor({ timeout: 15000 });
  ok('a second tab does not get in the way', await w.state(s => s.booted && !s.elsewhere));
  await tab.getByRole('button').click();
  await tab.waitForFunction(() => window.__jt?.state.onboarded, null, { timeout: 20000 });
  await w.page.getByText('already open').waitFor({ timeout: 15000 });
  ok('unless one wants it to', true);
  // ---- clearing the browser
  const reminder = await browse('forgetful', srv.url);
  await start(reminder, 'Kim');
  await reminder.page.evaluate(`window.__jt.addFriend('${await f.state(s => s.me.code)}')`);
  await f.wait(s => s.friends.some(x => x.name === 'Kim'), 20000);
  await f.page.evaluate(() => window.__jt.accept(window.__jt.state.friends.find(x => x.name === 'Kim').pk));
  await reminder.wait(s => s.friends[0]?.state === 'friend', 20000);
  ok(
    'once there is something to lose, people are asked to save a card',
    await reminder.page.locator('.strip.inpage').isVisible(),
  );
  const k1 = await sk(reminder);
  await reminder.page.evaluate(
    () =>
      new Promise(r => {
        const q = indexedDB.deleteDatabase('justtalk');
        q.onsuccess = q.onblocked = r;
      }),
  );
  await reminder.page.reload();
  await reminder.page.waitForFunction(() => window.__jt?.state.booted, null, { timeout: 20000 });
  ok(
    'after clearing the data it is a new person, not a broken one',
    !(await reminder.state(s => s.onboarded)) && (await sk(reminder)) !== k1,
  );
  const errors = [d, f, w, reminder].flatMap(c => c.errors);
  await reminder.close();
  ok('no page errors', !errors.length, errors.slice(0, 3).join(' | '));
} catch (e) {
  fail++;
  console.log('ABORT', e.message.slice(0, 500));
  for (const c of [d, f, w])
    if (c) {
      await c.shot('fail-' + c.name).catch(() => {});
      console.log(
        c.name,
        c.errors.slice(0, 4),
        J(
          await c
            .state(s => ({ me: s.me.name, r: s.relays, e: s.elsewhere, f: s.friends.map(x => [x.name, x.state]) }))
            .catch(() => ''),
        ),
      );
    }
}
await Promise.all([d, f, w].map(c => c?.close()));
await srv.close();
await relay.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
