// A group as people use it, only through the interface: clicks, right clicks, long presses on a phone, typing. Nothing here calls the program's own
// functions to do something a person would do; only test speech is prepared, and a group from before 0.3.0 is put in place.
//   node test/e2e/groupui.mjs [--exe=<JustTalk.exe>] [--built]
import fs from 'node:fs';
import path from 'node:path';
import { devices } from 'playwright';
import { launch, LAB, ROOT, sleep } from './lib.mjs';
import { browse, say, serve, start } from './browser.mjs';
import { startRelay } from '../../relay/server.mjs';
const arg = n => process.argv.find(a => a.startsWith(`--${n}=`))?.slice(n.length + 3),
  J = JSON.stringify,
  T = l => JSON.parse(fs.readFileSync(path.join(ROOT, `src/renderer/locales/${l}.json`), 'utf8')),
  zh = T('zh'),
  en = T('en'),
  ja = T('ja');
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
const relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  url = `ws://127.0.0.1:${relay.port}`,
  srv = await serve({ relays: [url] }),
  silent = path.join(LAB, 'silence.wav');
let d, a, b;
const item = (x, text) => x.page.locator('.mfloat button', { hasText: text }).first(),
  menuText = x =>
    x.page
      .locator('.mfloat')
      .innerText()
      .catch(() => ''),
  esc = x => x.page.keyboard.press('Escape'),
  row = (x, name) => x.page.locator('.chan', { hasText: name }).first(),
  person = (x, name) => x.page.locator('.panel.members .prow', { hasText: name }).first(),
  members = async (x, label) => {
    if (!(await x.page.locator('.panel.members').count()))
      await x.page.getByRole('button', { name: label, exact: true }).click();
    await x.page.locator('.panel.members').waitFor();
  };
/** a long press with a finger, as a phone sends it */
const press = async (x, loc) => {
  const box = await loc.boundingBox(),
    cdp = await x.ctx.newCDPSession(x.page),
    p = { x: box.x + 30, y: box.y + box.height / 2 };
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] });
  await sleep(750);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(300);
};
try {
  [d, a, b] = await Promise.all([
    launch('gui-d', {
      exe: arg('exe'),
      wav: silent,
      args: ['--mute-audio'],
      size: [1280, 820],
      db: {
        onboarded: true,
        name: '小林',
        hears: ['zh'],
        settings: { publicRelays: false, relays: [url], sounds: false, learnTold: true, ui: 'zh' },
      },
    }),
    browse('gui-a', srv.url, { wav: silent, locale: 'en-US', device: { viewport: { width: 1280, height: 820 } } }),
    browse('gui-b', srv.url, { wav: silent, locale: 'ja-JP', device: devices['iPhone 15'] }),
  ]);
  await start(a, 'Ana');
  await start(b, 'ゆい');
  const [dpk, apk, bpk] = await Promise.all([d, a, b].map(x => x.state(s => s.me.pk)));
  // ---- friends: the code is copied by hand, the request accepted by hand
  for (const [x, label] of [
    [a, en.accept],
    [b, ja.accept],
  ]) {
    await d.page.locator('.sidehead .icon.solid').click();
    await d.page.locator('.pop.menu button').first().click();
    await d.page.locator('dialog input').fill(await x.state(s => s.me.code));
    await d.page.locator('dialog .btn.main').click();
    await esc(d);
    await x.page.getByRole('button', { name: label }).first().click({ timeout: 30000 });
    await d.wait(`s=>s.friends.find(f=>f.pk==='${await x.state(s => s.me.pk)}')?.state==='friend'`, 30000);
  }
  ok('friends are added by code and accepted, also on a phone', true);
  await d.wait(s => s.engine?.speak === 'ready' && !s.busy, 240000);

  // ---- a group, by its owner
  await d.page.locator('.sidehead .icon.solid').click();
  await d.page.locator('.pop.menu button').nth(1).click();
  await d.page.locator('dialog input').first().fill('周末小队');
  for (const l of await d.page.locator('dialog .pick label').all()) await l.click();
  await d.page.locator('dialog .btn.main').click();
  await Promise.all([a, b].map(x => x.wait(s => s.groups.length === 1, 30000)));
  const g = await d.state(s => s.groups[0].secret);
  ok('a new group has a text and a voice channel, in two groups', (await d.page.locator('.side .cat').count()) === 2);
  ok(
    'the owner sees where to add channels, in both groups',
    (await d.page.locator('.side .cathead .icon').count()) === 2,
  );
  await a.page.locator('.side .item', { hasText: '周末小队' }).click();
  ok('a member does not', (await a.page.locator('.side .cathead .icon').count()) === 0);

  // ---- channels through their own buttons and menus
  await d.page.locator('.side .cathead .icon').nth(1).click();
  await d.page.locator('dialog input').fill('VRChat');
  await d.page.locator('dialog textarea').fill('一起玩 VRChat，聊模型和世界');
  await d.page.locator('dialog .btn.main').click();
  ok('a new voice channel opens without switching the microphone on', !(await d.state(s => !!s.call)));
  await d.page.locator('.side .cathead .icon').first().click();
  await d.page.locator('dialog input').fill('日语角');
  await d.page.locator('dialog .btn.main').click();
  await a.wait(s => window.__jt.channels(s.groups[0]).length === 4, 30000);
  const ids = await d.state(s => Object.fromEntries(window.__jt.channels(s.groups[0]).map(c => [c.name, c.id])));
  ok('members see the new channels', true, Object.keys(ids).join(', '));
  // the same kind of channel does the same: a click on either voice channel joins it
  await row(d, 'VRChat').locator('button').first().click();
  await d.wait(`s=>s.call?.ch===${J(ids.VRChat)}`, 20000);
  const v1 = await d.state(s => s.view);
  await row(d, zh['ch.voice']).locator('button').first().click();
  await d.wait(s => s.call?.ch === '', 20000);
  const v2 = await d.state(s => s.view);
  await d.page.locator('section.call').waitFor({ timeout: 10000 });
  ok(
    'the voice channel every group has and a new one behave alike',
    v1.ch === ids.VRChat && v2.ch === 'voice' && (await d.page.locator('section.call').count()) === 1,
    `${J(v1)} ${J(v2)}`,
  );
  await d.page.locator('.dock .icon.hang').click();
  await d.wait(s => !s.call, 10000);
  ok('leaving from the bar of the list', await d.page.locator('.chat').isVisible());
  // changing a channel from its menu
  await row(d, '日语角').click({ button: 'right' });
  await item(d, zh['ch.edit']).click();
  await d.page.locator('dialog textarea').fill('一起练习日语，说错也没关系');
  await d.page.locator('dialog .btn.main').click();
  await row(a, '日语角').locator('button').first().click();
  await a.page.locator('.aboutline', { hasText: '说错也没关系' }).waitFor({ timeout: 20000 });
  ok('a channel is changed from its menu, and members read what it is for', true);
  await row(a, '日语角').click({ button: 'right' });
  const amenu = await menuText(a);
  ok(
    'a member finds the description but nothing to change',
    amenu.includes(en['ch.info']) && !amenu.includes(en['ch.edit']) && !amenu.includes(en['ch.addtext']),
    amenu.replace(/\n/g, ' | '),
  );
  await esc(a);
  // the group behind its name
  await d.page.locator('.chat header .title').click();
  await item(d, zh['g.settings']).click();
  await d.page.locator('dialog textarea').fill('周末一起玩 VRChat 的朋友');
  await d.page.locator('dialog input:not([type=file])').first().click(); // leaving the field saves it
  await d.page.locator('dialog header .icon').click();
  await a.page.locator('.chat header .title').click();
  ok('the name of a group opens its menu', (await menuText(a)).includes(en['g.settings']));
  await item(a, en['g.settings']).click();
  await a.page.locator('dialog .bio.long', { hasText: '周末一起玩' }).waitFor({ timeout: 20000 });
  ok(
    'members read the description of the group but cannot change it',
    !(await a.page.locator('dialog textarea').count()) &&
      (await a.page.locator('dialog input:not([type=file])').first().getAttribute('readonly')) !== null,
  );
  await a.page.locator('dialog header .icon').click();
  await a.shot('gui-a-channel');
  // inviting from the menu of the group
  await d.page.locator('.chat header .title').click();
  await item(d, zh.invite).click();
  ok(
    'inviting is in the menu of the group',
    await d.page.locator('dialog', { hasText: zh['invite.link.d'] }).isVisible(),
  );
  await d.page.locator('dialog header .icon').click();

  // ---- a voice channel: speaking and writing in one place
  const clips = {
    zh: await d.page.evaluate(
      `(async()=>{const p=[];await window.__jt.ai.speak({id:'c',text:'你们的新模型做好了吗？',lang:'zh'},c=>p.push(...c));return p})()`,
    ),
  };
  await d.page.evaluate(`window.__clip=${J(clips)}`);
  for (const x of [d, a]) await row(x, 'VRChat').locator('button').first().click();
  await Promise.all(
    [d, a].map(x =>
      x.wait(
        s => s.call?.people.length === 1 && s.call.people[0].ready && s.call.people[0].stats?.state === 'direct',
        60000,
      ),
    ),
  );
  ok('both are in VRChat with one click each', true);
  await b.page.locator('.side .item', { hasText: '周末小队' }).click();
  await b.page.locator('.chswitch .icon').click();
  await b.page.locator('.mfloat .inroom .one').nth(1).waitFor({ timeout: 30000 });
  ok(
    'who is not there sees who is, without joining',
    (await b.page.locator('.mfloat .inroom .one').count()) === 2,
    await b.page.locator('.mfloat .inroom').innerText(),
  );
  await press(b, b.page.locator('.mfloat .chan', { hasText: 'VRChat' }));
  ok('a long press on a phone opens the menu of a channel', (await b.page.locator('.mfloat').count()) >= 2);
  await b.page.locator('.mfloat button', { hasText: ja['ch.read'] }).last().click();
  ok(
    'it can be read without joining',
    !(await b.state(s => !!s.call)) && (await b.state(s => s.view.ch)) === ids.VRChat,
  );
  await a.page.locator('.call .composer textarea').fill('I am in the subway, I can only write');
  await a.page.keyboard.press('Enter');
  await d.page.locator('.call .msg.typed', { hasText: 'subway' }).waitFor({ timeout: 20000 });
  ok('a written message appears among the voices of those who talk', true);
  await say(d, 'zh');
  await a.page
    .locator('.call .msg.said', { hasText: /model|new/i })
    .first()
    .waitFor({ timeout: 30000 });
  ok(
    'what is said appears in the same place, translated, and marked as said',
    await a.page.locator('.call .msg.said .body > b .i').first().isVisible(),
    await a.page.locator('.call .msg.said').first().innerText(),
  );
  await b.page.locator('.msg.typed', { hasText: 'subway' }).waitFor({ timeout: 20000 });
  ok('who is not in the voice reads what was written, not what was said', !(await b.page.locator('.msg.said').count()));
  // ---- other pages while the voice goes on
  await d.page.locator('.side .item', { hasText: 'Ana' }).click();
  ok(
    'the voice goes on while somebody reads elsewhere',
    (await d.state(s => s.view.k)) === 'dm' && !!(await d.state(s => s.call)),
  );
  await d.page.locator('.dock .dockbar .icon').first().click();
  await d.wait(s => s.call.muted, 5000);
  ok('the microphone can be switched from the bar of the list', true);
  await d.page.locator('.dock .where').click();
  ok(
    'and the bar leads back to the voice channel',
    (await d.page.locator('section.call').count()) === 1 && (await d.state(s => s.view.ch)) === ids.VRChat,
  );
  await d.page.locator('.dock .dockbar .icon').first().click();

  // ---- people: what counts only for me, and what counts for everybody
  await members(d, zh['g.people']);
  await person(d, 'Ana').locator('button').click();
  let m = await menuText(d);
  ok(
    'a click on a member shows what can be done, sorted by whom it concerns',
    m.includes(zh['m.mine']) && m.includes(zh['m.group']) && m.includes(zh['m.kick']) && m.includes(zh['g.out']),
    m.replace(/\n/g, ' | '),
  );
  await item(d, zh['m.mute']).click();
  await d.wait(`s=>s.set.tune['${apk}']?.m===1`, 3000);
  ok('muting somebody only for me', await d.state(`s=>s.call.people.find(p=>p.id==='${apk}').volume===0`));
  await item(d, zh['m.mute']).click();
  await esc(d);
  await members(a, en['g.people']);
  await person(a, '小林').locator('button').click();
  m = await menuText(a);
  ok(
    'a member cannot manage the owner, or anybody',
    !m.includes(en['m.group']) && !m.includes(en['g.out']),
    m.replace(/\n/g, ' | '),
  );
  await esc(a);
  await person(a, 'ゆい').locator('button').click();
  ok('nor other members', !(await menuText(a)).includes(en['m.group']));
  await esc(a);
  // holding back
  await person(d, 'ゆい').locator('button').click();
  await item(d, zh['m.hold']).click();
  await b.page.locator('.held').waitFor({ timeout: 20000 });
  ok('who is held back cannot write any more, and is told so', !(await b.page.locator('.composer').count()));
  await person(d, 'ゆい').locator('button').click();
  await item(d, zh['m.unhold']).click();
  await b.page.locator('.composer').waitFor({ timeout: 20000 });
  ok('and can again afterwards', true);
  // sent out of the voice channel
  await person(d, 'Ana').locator('button').click();
  await item(d, zh['m.kick']).click();
  await a.wait(s => !s.call, 20000);
  await a.page.getByText(en['toast.kicked']).waitFor({ timeout: 5000 });
  ok('a member is removed from the voice channel and told so', true);
  // removed from the group, which moves to a new key
  await person(d, 'ゆい').locator('button').click();
  await item(d, zh['g.out']).click();
  await item(d, zh['g.out.sure']).click();
  await d.wait(`s=>s.groups[0].secret!=='${g}'`, 20000);
  const g2 = await d.state(s => s.groups[0].secret);
  await a.wait(`s=>s.groups.some(x=>x.secret==='${g2}')&&!s.groups.some(x=>x.secret==='${g}')`, 60000);
  ok('the others move along to the new key by themselves', true);
  await d.page.locator('.side .chan', { hasText: zh['ch.main'] }).first().locator('button').first().click();
  await d.page.locator('.chat .composer textarea').fill('ゆい不在了，这条她看不到');
  await d.page.keyboard.press('Enter');
  await a.wait(`s=>(s.gmsgs['${g2}']??[]).some(m=>m.text.includes('看不到'))`, 30000);
  await sleep(5000);
  ok(
    'who was removed no longer receives anything',
    !(await b.state(s =>
      Object.values(s.gmsgs)
        .flat()
        .some(m => m.text.includes('看不到')),
    )) && !(await b.state(`s=>s.groups.some(x=>x.secret==='${g2}')`)),
  );
  await d.shot('gui-d-after');

  // ---- a group from before 0.3.0, which has no owner
  const old = 'oldgroupoldgroupold1';
  for (const x of [d, a])
    await x.page.evaluate(
      `(()=>{const j=window.__jt;j.up({groups:[...j.state.groups,{secret:'${old}',name:'老群',at:Date.now(),members:[{pk:'${dpk}',name:'小林',hue:1},{pk:'${apk}',name:'Ana',hue:2}].filter(m=>m.pk!==j.state.me.pk)}]});j.signal.enter('${old}')})()`,
    );
  await a.page.locator('.side .item', { hasText: '老群' }).click();
  await a.page.locator('.chat header .title').click();
  await item(a, en['g.people']).click();
  await a.page.locator('dialog .note.box').waitFor();
  ok('a group without an owner explains why nobody can remove members', true);
  await a.page.locator('dialog .note.box button').click();
  await a.page.locator('dialog .note.box button').click();
  await a.wait(`s=>!s.groups.some(x=>x.secret==='${old}')`, 15000);
  const g3 = await a.state(s => s.groups.find(x => x.name === '老群')?.secret);
  await d.wait(`s=>s.groups.some(x=>x.secret==='${g3}')&&!s.groups.some(x=>x.secret==='${old}')`, 60000);
  ok(
    'a member becomes its owner and the others follow',
    (await d.state(`s=>window.__jt.place(s.groups.find(x=>x.secret==='${g3}')).founder`)) === apk,
  );
  const errors = [d, a, b].flatMap(x => x.errors.filter(e => !/ERR_UNSAFE_PORT|favicon/.test(e)));
  ok('no page errors', !errors.length, errors.slice(0, 3).join(' | '));
} catch (e) {
  fail++;
  console.log('ABORT', String(e.message ?? e).slice(0, 600));
  for (const x of [d, a, b]) if (x) await x.shot('gui-fail-' + x.name).catch(() => {});
}
await Promise.all([d, a, b].map(x => x?.close()));
await srv.close();
await relay.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
