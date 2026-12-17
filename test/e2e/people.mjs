// Profiles, pictures, presence, group chat, quiet mode and waiting in the background: four clients over a local relay.
//   node test/e2e/people.mjs [--exe=…] [--old=path to the JustTalk.exe of an earlier version]
import fs from 'node:fs';
import path from 'node:path';
import { launch, LAB, sleep } from './lib.mjs';
import { startRelay } from '../../relay/server.mjs';
import { startShared } from './shared-engine.mjs';
const arg = n => process.argv.find(a => a.startsWith(`--${n}=`))?.slice(n.length + 3),
  exe = arg('exe'),
  old = arg('old'),
  J = JSON.stringify;
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
const relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  shared = await startShared(),
  silent = path.join(LAB, 'silence.wav');
const make = (k, name, lang, o = {}) =>
  launch('people-' + k, {
    exe: o.exe ?? exe,
    fresh: o.fresh ?? true,
    wav: silent,
    size: [1240, 800],
    args: ['--mute-audio', ...(o.args ?? [])],
    env: { JT_ATTACH: shared.file },
    ...(o.fresh === false
      ? {}
      : {
          db: {
            onboarded: true,
            name,
            hears: [lang],
            settings: {
              publicRelays: false,
              relays: [`ws://127.0.0.1:${relay.port}`],
              ui: lang,
              theme: 'light',
              tray: true,
              notify: true,
              sounds: false,
            },
          },
        }),
  });
const ready = c => c.wait(s => s.engine?.translate === 'ready' && !s.busy && s.relays.some(r => r.up), 120000);
const befriend = async (a, b) => {
  const code = await b.state(s => s.me.code),
    pa = await a.state(s => s.me.pk),
    pb = await b.state(s => s.me.pk);
  await a.page.evaluate(`window.__jt.addFriend(${J(code)})`);
  await b.wait(`s => s.friends.some(f => f.pk === '${pa}' && f.state === 'in')`, 60000);
  await b.page.evaluate(`window.__jt.accept('${pa}')`);
  await a.wait(`(s, j) => s.friends.find(f => f.pk === '${pb}')?.state === 'friend' && j.online('${pb}')`, 60000);
  await b.wait(`(s, j) => j.online('${pa}')`, 60000);
};
/** A picture file with a distinctive colour and hidden data, larger than anything that may travel. */
const photo = async (c, file, colour) => {
  const b = await c.page.evaluate(async colour => {
    const x = document.createElement('canvas');
    x.width = 1600;
    x.height = 1100;
    const g = x.getContext('2d');
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = `hsl(${colour + Math.random() * 50} 70% ${30 + Math.random() * 45}%)`;
      g.fillRect(Math.random() * 1600, Math.random() * 1100, 60, 60);
    }
    const u = Uint8Array.from(atob(x.toDataURL('image/jpeg', 0.95).split(',')[1]), c => c.charCodeAt(0));
    let s = '';
    for (const v of u) s += String.fromCharCode(v);
    return btoa(s);
  }, colour);
  fs.writeFileSync(file, Buffer.concat([Buffer.from(b, 'base64'), Buffer.from('GPS 48.2082,16.3738')]));
  return fs.statSync(file).size;
};
let cs = {};
try {
  const [a, b, c] = await Promise.all([make('a', '小林', 'zh'), make('b', '朝音', 'ja'), make('c', 'Mia', 'en')]);
  cs = { a, b, c };
  await Promise.all([a, b, c].map(ready));
  const pk = {};
  for (const k of ['a', 'b', 'c']) pk[k] = await cs[k].state(s => s.me.pk);
  await befriend(a, b);
  await befriend(a, c);
  ok('three people are friends', true);

  // ---- pictures ---------------------------------------------------------------------------------------------------------
  const f1 = path.join(LAB, 'e2e', 'photo1.jpg'),
    big = await photo(a, f1, 10);
  await a.page.locator('.mebar .anchor .icon').click();
  await a.page.locator('.picedit input[type=file]').setInputFiles(f1);
  await a.page.locator('.crop').waitFor();
  await a.page.locator('.crop input[type=range]').fill('0.3');
  await a.shot('people-crop');
  await a.page.locator('dialog .acts.end .main').click();
  const av = await a.wait(s => s.me.av, 5000);
  const url = await a.state(s => s.pics[s.me.av]);
  const bytes = Buffer.from(url.split(',')[1], 'base64');
  ok(
    'a picture is cropped and made small',
    bytes.length < 18432,
    `${(big / 1e6).toFixed(2)} MB -> ${bytes.length} bytes`,
  );
  ok('hidden data of the file does not travel', !bytes.includes('GPS 48.2082'));
  const t = Date.now();
  await Promise.all(
    [b, c].map(x => x.wait(`s => s.friends.find(f => f.pk === '${pk.a}')?.av === '${av}' && s.pics['${av}']`, 30000)),
  );
  ok('friends see it', true, `${Date.now() - t} ms`);
  ok('and it is exactly the same picture', (await b.state(`s => s.pics['${av}']`)) === url);
  await a.page.locator('.field textarea').fill('喜欢摄影和散步');
  await a.page.keyboard.press('Escape');
  await b.wait(`s => s.friends[0].bio === '喜欢摄影和散步'`, 20000);
  ok('the introduction follows', true);
  await b.page.evaluate(`localStorage.panel='1'`);
  await b.page.locator('.list .item').first().click();
  await b.page.locator('.bio small').waitFor({ timeout: 20000 });
  ok('and is translated for the reader', true, await b.page.locator('.bio').innerText());
  await b.page.locator('.panel .field input').first().fill('りんさん');
  await b.page.locator('.panel .field input').first().press('Enter');
  ok(
    'my own name for a friend shows everywhere',
    (await b.page.locator('.side .item', { hasText: 'りんさん' }).count()) === 1,
  );
  ok('but never reaches them', !(await a.state(s => J(s).includes('りんさん')).catch(() => false)));
  await b.shot('people-friend');

  // ---- offline picture, restart -------------------------------------------------------------------------------------------
  await a.close();
  await b.close();
  cs.b = await make('b', '', '', { fresh: false });
  await cs.b.wait(`s => s.friends[0]?.av === '${av}' && s.pics['${av}']`, 10000);
  ok('the picture of somebody who is offline is still there after a restart', true);
  cs.a = await make('a', '', '', { fresh: false });
  ok('my own profile survives a restart', await cs.a.state(s => s.me.av && s.me.bio === '喜欢摄影和散步'));
  await Promise.all([cs.a, cs.b].map(ready));

  // ---- group: name, picture, messages for somebody who was away --------------------------------------------------------------
  const G = await cs.a.page.evaluate(`window.__jt.createGroup('周末小队', ['${pk.b}','${pk.c}']).secret`);
  await Promise.all([cs.b, c].map(x => x.wait(`s => s.groups.some(g => g.secret === '${G}')`, 60000)));
  const f2 = path.join(LAB, 'e2e', 'photo2.jpg');
  await photo(c, f2, 190);
  await c.page.locator('.list .item', { hasText: '周末小队' }).click();
  // the settings of a group are behind its name
  await c.page.locator('.chat header .title').click();
  await c.page.locator('.mfloat button').nth(1).click();
  const name = c.page.locator('dialog input:not([type=file])').first();
  await name.waitFor();
  ok(
    'a member cannot change the group before its founder has allowed it',
    (await name.getAttribute('readonly')) !== null && !(await c.page.locator('dialog input[type=file]').count()),
  );
  await cs.a.page.evaluate(`window.__jt.setCrew('${G}',{admins:['${pk.c}']})`);
  await c.page.locator('dialog input:not([type=file]):not([readonly])').first().waitFor({ timeout: 10000 });
  await c.page.locator('dialog input[type=file]').first().setInputFiles(f2);
  await c.page.locator('dialog').last().locator('.acts.end .main').click();
  await c.wait(() => document.querySelectorAll('dialog[open]').length === 1, 10000);
  await c.page.locator('dialog input:not([type=file])').first().fill('周末探险队');
  await c.page.locator('dialog input:not([type=file])').first().press('Tab');
  await c.page.locator('dialog header .icon').first().click();
  await Promise.all(
    [cs.a, cs.b].map(x =>
      x.wait(
        `s => { const g = s.groups.find(g => g.secret === '${G}'); return g.name === '周末探险队' && g.av && s.pics[g.av]; }`,
        30000,
      ),
    ),
  );
  ok('everybody sees the new name and picture of the group', true);
  await cs.b.close();
  await c.page.locator('.composer textarea').fill('Is anyone free on Saturday?');
  await c.page.keyboard.press('Enter');
  await cs.a.wait(`s => s.gmsgs['${G}']?.some(m => m.out)`, 20000);
  ok('a group message arrives and is translated', true, await cs.a.state(`s => s.gmsgs['${G}'].find(m => m.out).out`));
  ok('it counts as unread', await cs.a.state(`s => s.unread['${G}'] === 1`));
  await cs.a.page.evaluate(`window.__jt.sendGroup('${G}', '我有空，下午两点见？')`);
  await c.wait(`s => s.gmsgs['${G}'].length === 2`, 10000);
  await c.close(); // the author of the first message is gone as well
  cs.b = await make('b', '', '', { fresh: false });
  await ready(cs.b);
  await cs.b.wait(`s => s.gmsgs['${G}']?.length === 2 && s.gmsgs['${G}'].every(m => m.out)`, 60000);
  ok(
    'somebody who was away gets everything from whoever is there',
    true,
    (await cs.b.state(`s => s.gmsgs['${G}'].map(m => m.out)`)).join(' / '),
  );
  ok(
    'in order and from the right people',
    (await cs.b.state(`s => s.gmsgs['${G}'].map(m => m.who)`)).join() === [pk.c, pk.a].join(),
  );
  await cs.b.page.locator('.list .item', { hasText: '周末探险队' }).click();
  await cs.b.shot('people-group');

  // ---- presence -------------------------------------------------------------------------------------------------------------
  await cs.a.page.evaluate(`window.__jt.join('${G}','周末探险队','group')`);
  await cs.b.wait(`(s, j) => j.inVoice('${G}').length === 1`, 20000);
  await cs.b.page.locator('.side .inroom .one').first().waitFor({ timeout: 10000 });
  ok(
    'who is in the voice channel is visible under it, without joining',
    (await cs.b.page.locator('.side .inroom .one').count()) === 1,
  );
  await cs.b.page.locator('.side .cat').nth(1).locator('.chan > button').first().click();
  await cs.a.wait(s => s.call?.people[0]?.ready && s.call.people[0].stats?.state === 'direct', 45000);
  ok('one click joins', true);
  ok(
    'pictures are shown in the call',
    await cs.b.page
      .locator('.seat:not(.me) img')
      .waitFor({ timeout: 8000 })
      .then(
        () => true,
        () => false,
      ),
  );
  await cs.b.shot('people-call');
  await cs.a.page.evaluate('window.__jt.hangup()');
  await cs.b.page.evaluate('window.__jt.hangup()');
  await cs.b.wait(`(s, j) => !j.inVoice('${G}').length`, 20000);
  ok('and it ends when everybody has left', true);

  // ---- do not disturb --------------------------------------------------------------------------------------------------------
  await cs.b.page.evaluate('window.__jt.setProfile({dnd:true})');
  await cs.a.wait(`s => s.friends.find(f => f.pk === '${pk.b}').dnd`, 20000);
  ok('"do not disturb" is visible to friends', true);
  await cs.a.page.evaluate(`window.__jt.callFriend('${pk.b}')`);
  await cs.a.wait(s => s.call && !s.call.ringing, 30000);
  ok('a call does not ring then', !(await cs.b.state(s => s.incoming)));
  await cs.a.page.evaluate('window.__jt.hangup()');

  // ---- other versions ---------------------------------------------------------------------------------------------------------
  if (old) {
    const o = (cs.old = await make('old', 'Alt', 'en', { exe: old }));
    await o.wait(s => s.engine?.translate === 'ready' && !s.busy && s.relays.some(r => r.up), 120000);
    const po = await o.state(s => s.me.pk);
    await befriend(cs.a, o);
    ok('becomes friends with an earlier version', true);
    await o.page.evaluate(`window.__jt.sendDm('${pk.a}', 'Hello from the past')`);
    await cs.a.wait(`s => s.dms['${po}']?.some(m => m.out)`, 20000);
    await cs.a.page.evaluate(`window.__jt.sendDm('${po}', '你好，听得到吗')`);
    await o.wait(`s => s.dms['${pk.a}']?.some(m => m.out)`, 20000);
    ok('messages go both ways', true);
    const S = await o.page.evaluate(`window.__jt.newRoom('mixed').then(() => window.__jt.state.call.secret)`);
    await cs.a.page.evaluate(`window.__jt.join('${S}','mixed','room')`);
    await Promise.all(
      [o, cs.a].map(x => x.wait(s => s.call?.people[0]?.ready && s.call.people[0].stats?.state === 'direct', 45000)),
    );
    ok('a call connects', true);
    const clip = await cs.a.page.evaluate(
      `(async()=>{const p=[];await window.__jt.ai.speak({id:'x',text:'今天下午我们去公园散步吧。',lang:'zh'},x=>p.push(...x));return p})()`,
    );
    const clip2 = await cs.a.page.evaluate(
      `(async()=>{const p=[];await window.__jt.ai.speak({id:'y',text:'That sounds good, I will bring some coffee.',lang:'en'},x=>p.push(...x));return p})()`,
    );
    const say = (x, p) =>
      x.page.evaluate(
        `(()=>{const m=window.__jt.mixer,f=Float32Array.from(${J(p)},v=>v/32768),b=m.ctx.createBuffer(1,f.length,24000);b.copyToChannel(f,0);const s=m.ctx.createBufferSource();s.buffer=b;s.connect(m.mic.gain);s.start()})()`,
      );
    await say(cs.a, clip);
    await o.wait(`s => s.call.lines.some(l => l.who === '${pk.a}' && l.out && l.state === 'done')`, 30000);
    await say(o, clip2);
    await cs.a.wait(`s => s.call.lines.some(l => l.who === '${po}' && l.out && l.state === 'done')`, 30000);
    ok(
      'both hear each other translated',
      true,
      (await o.state(s =>
        s.call.lines
          .map(l => l.out)
          .filter(Boolean)
          .join(' '),
      )) +
        ' | ' +
        (await cs.a.state(s =>
          s.call.lines
            .map(l => l.out)
            .filter(Boolean)
            .join(' '),
        )),
    );
    await cs.a.page.locator('.seat:not(.me) .bubble').click();
    ok('the older version is pointed out', (await cs.a.page.locator('.seat .note').count()) === 1);
    ok('no errors in the earlier version', !o.errors.length, o.errors.slice(0, 2).join(' ').slice(0, 200));
    await cs.a.page.evaluate('window.__jt.hangup()');
  }
  const errs = [cs.a, cs.b].flatMap(x => x.errors);
  ok('no page errors', !errs.length, errs.slice(0, 2).join(' ').slice(0, 300));
} catch (e) {
  fail++;
  console.log('ABORT', e.message.slice(0, 500));
  for (const x of Object.values(cs)) {
    await x.shot('fail-' + x.name).catch(() => {});
    console.log(
      x.name,
      x.errors.slice(0, 2),
      J(
        await x
          .state(s => ({ f: s.friends, g: s.groups.map(g => [g.name, g.av]), m: s.gmsgs, v: s.view, r: s.relays }))
          .catch(() => ''),
      ).slice(0, 1200),
    );
  }
}
await Promise.all(Object.values(cs).map(x => x.close()));
await shared.stop();
await relay.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
