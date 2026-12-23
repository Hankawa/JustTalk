// Moving to another computer with an identity card, two computers with one identity, and what helps when a card was stolen.
//   node test/e2e/identity.mjs [--exe=…]
import fs from 'node:fs';
import path from 'node:path';
import { launch, LAB, sleep } from './lib.mjs';
import { startRelay } from '../../relay/server.mjs';
const exe = process.argv.find(a => a.startsWith('--exe='))?.slice(6),
  J = JSON.stringify,
  none = path.join(LAB, 'nothing');
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
const relay = await startRelay({ port: 0, host: '127.0.0.1' });
const net = { publicRelays: false, relays: [`ws://127.0.0.1:${relay.port}`], ui: 'zh', theme: 'light', sounds: false };
const make = (k, db) =>
  launch('id-' + k, { exe, models: none, size: [1240, 820], args: ['--mute-audio'], db: { settings: net, ...db } });
const user = (name, hears, o = {}) => ({ onboarded: true, name, hears: [hears], ...o });
const voice = {
  v: 2,
  id: 'vold1234',
  spk: JSON.parse(fs.readFileSync(path.join(LAB, '../demo/friends.json'), 'utf8'))[0].voice.spk,
};
const up = c => c.wait(s => s.relays.some(r => r.up), 30000);
/** Drops a file onto the window, as somebody would from the Explorer. */
const drop = (c, bytes) =>
  c.page.evaluate(b => {
    const d = new DataTransfer();
    d.items.add(new File([Uint8Array.from(atob(b), x => x.charCodeAt(0))], 'card.png', { type: 'image/png' }));
    document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true }));
  }, bytes.toString('base64'));
const reloaded = async (c, f) => {
  await c.page.waitForFunction(() => window.__jt?.state.booted, null, { timeout: 30000 });
  await c.wait(f, 30000);
};
const restore = async (c, card, pw) => {
  await drop(c, card);
  await c.page.locator('dialog input[type=password]').fill(pw);
  await c.page.locator('dialog .btn.main').click();
  await c.page.getByRole('button', { name: '在这台电脑上使用' }).waitFor({ timeout: 15000 });
};
const cs = {};
try {
  cs.a = await make('a', user('小林', 'zh', { voice, bio: '喜欢摄影', hue: 70 }));
  cs.b = await make('b', user('朝音', 'ja'));
  const { a, b } = cs;
  await Promise.all([up(a), up(b)]);
  const pa = await a.state(s => s.me.pk),
    pb = await b.state(s => s.me.pk);
  await a.page.evaluate(`window.__jt.addFriend(${J(await b.state(s => s.me.code))})`);
  await b.wait(s => s.friends.some(f => f.state === 'in'), 30000);
  await b.page.evaluate(`window.__jt.accept('${pa}')`);
  await a.wait(s => s.friends[0]?.state === 'friend', 30000);
  await a.page.evaluate(`window.__jt.setNote('${pb}', '隔壁的朝音')`);
  await a.page.evaluate(`window.__jt.createGroup('周末小队', ['${pb}'])`);
  await b.page.evaluate(`window.__jt.setNote('${pa}', '小林同学')`);
  await a.page.evaluate(`window.__jt.sendDm('${pb}', '第一条消息')`);
  await b.wait(`s => s.dms['${pa}']?.length === 1`, 20000);

  // ---- saving ---------------------------------------------------------------------------------------------------------------
  await a.page.locator('.mebar .anchor .icon').click();
  await a.page.locator('.settings nav button').nth(1).click();
  await sleep(700);
  await a.shot('id-settings');
  await a.page.getByRole('button', { name: '保存身份卡' }).click();
  const pw = a.page.locator('dialog dialog input[type=password], dialog:last-of-type input[type=password]');
  await pw.nth(0).fill('short');
  await pw.nth(1).fill('short');
  await a.page.locator('form .btn.main').click();
  ok('a short password is refused', await a.page.getByText('密码至少需要 8 个字符').isVisible());
  await pw.nth(0).fill('樱花 falls 2026');
  await pw.nth(1).fill('樱花 falls 2025');
  await a.page.locator('form .btn.main').click();
  ok('so is a typing mistake', await a.page.getByText('两次输入的密码不一致').isVisible());
  await pw.nth(1).fill('樱花 falls 2026');
  await sleep(400);
  await a.shot('id-save');
  await a.page.locator('form .btn.main').click();
  const file = path.join(a.data, 'identity.png');
  for (let i = 0; i < 50 && !fs.existsSync(file); i++) await sleep(200);
  await sleep(500);
  const card = fs.readFileSync(file),
    raw = card.toString('latin1'),
    sk = await a.page.evaluate(() => window.jt.load().then(d => d.sk));
  ok(
    'the card is a picture',
    card.subarray(1, 4).toString() === 'PNG' && card.length > 20000,
    `${(card.length / 1024) | 0} KB`,
  );
  ok(
    'nothing in it can be read',
    ![
      sk,
      Buffer.from(sk, 'hex').toString('latin1'),
      pa,
      pb,
      voice.spk.slice(0, 60),
      Buffer.from('隔壁').toString('latin1'),
    ].some(x => raw.includes(x)),
  );
  fs.copyFileSync(file, path.join(LAB, 'shots', 'card-identity.png'));
  await a.page.keyboard.press('Escape');
  await a.page.evaluate(`window.__jt.sendDm('${pb}', '保存之后的消息')`);

  // ---- a new computer ---------------------------------------------------------------------------------------------------------
  cs.c = await make('c', {});
  const { c } = cs;
  ok('setting up offers to restore', await c.page.getByRole('button', { name: '从身份卡恢复' }).isVisible());
  const squeezed = await c.page.evaluate(async b => {
    const i = new Image();
    i.src = 'data:image/png;base64,' + b;
    await i.decode();
    const k = document.createElement('canvas');
    k.width = i.width / 2;
    k.height = i.height / 2;
    k.getContext('2d').drawImage(i, 0, 0, k.width, k.height);
    return k.toDataURL('image/png').split(',')[1];
  }, card.toString('base64'));
  await drop(c, Buffer.from(squeezed, 'base64'));
  ok(
    'a picture that a chat app has recompressed is explained',
    await c.page
      .getByText('请使用原始文件')
      .waitFor({ timeout: 5000 })
      .then(
        () => true,
        () => false,
      ),
  );
  await drop(c, card);
  await c.page.locator('dialog input[type=password]').fill('wrong password');
  await c.page.locator('dialog .btn.main').click();
  await c.page.getByText('密码不正确').waitFor({ timeout: 10000 });
  ok('a wrong password opens nothing', await c.state(s => !s.onboarded && !s.friends.length));
  await c.page.keyboard.press('Escape');
  await sleep(300);
  await restore(c, card, '樱花 falls 2026');
  await c.shot('id-restore');
  ok(
    'it shows whose card it is before anything happens',
    (await c.page.locator('dialog').innerText()).includes('小林'),
  );
  await c.page.getByRole('button', { name: '在这台电脑上使用' }).click();
  await reloaded(c, s => s.onboarded);
  ok('the same identity', (await c.state(s => s.me.pk)) === pa);
  ok(
    'with profile, friend, note, group and chat, but not the voice: it moves only with voice sync (0.7.2)',
    await c.state(
      s =>
        s.me.name === '小林' &&
        s.me.bio === '喜欢摄影' &&
        s.friends[0]?.name === '朝音' &&
        s.friends[0].note === '隔壁的朝音' &&
        s.groups[0]?.name === '周末小队' &&
        Object.values(s.dms)[0][0].text === '第一条消息' &&
        !s.voice,
    ),
  );
  ok(
    'the key is encrypted on this computer as well',
    !fs.readFileSync(path.join(c.data, 'justtalk.json'), 'utf8').includes(sk),
  );

  // ---- two computers, one identity, side by side (0.4.1) ---------------------------------------------------------------------------
  await up(c);
  await a.wait(s => Object.keys(s.devices).length === 1, 40000);
  await c.wait(s => Object.keys(s.devices).length === 1, 40000);
  ok(
    'both computers stay in use and know of each other',
    (await a.state(s => !s.elsewhere)) && (await c.state(s => !s.elsewhere)),
  );
  await b.wait(`(s, j) => j.online('${pa}')`, 60000);
  await b.page.evaluate(`window.__jt.sendDm('${pa}', '两台都收得到吗')`);
  await Promise.all([a, c].map(x => x.wait(`s => s.dms['${pb}']?.some(m => m.text === '两台都收得到吗')`, 30000)));
  ok('a message reaches both', true);
  await a.page.evaluate(`window.__jt.sendDm('${pb}', '这句在旧电脑上写')`);
  await c.wait(`s => s.dms['${pb}']?.some(m => m.mine && m.text === '这句在旧电脑上写')`, 30000);
  ok('what I write on one appears on the other', true);
  await c.page.evaluate(`window.__jt.createGroup('新电脑的群', [])`);
  await a.wait(s => s.groups.some(g => g.name === '新电脑的群'), 60000);
  ok('a group made on one appears on the other', true);
  const gs = await a.state(s => s.groups.find(g => g.name === '新电脑的群').secret);
  await a.page.evaluate(`window.__jt.leaveGroup('${gs}')`);
  await c.wait(`s => !s.groups.some(g => g.secret === '${gs}')`, 60000);
  ok('leaving it on one leaves it on both', true);
  await a.page.evaluate(`void window.__jt.newRoom('客厅')`);
  await a.wait(s => !!s.call, 10000);
  const room = await a.state(s => s.call.secret);
  await sleep(1500);
  await c.page.evaluate(`void window.__jt.join('${room}', '客厅', 'room')`);
  await a.wait(s => !s.call, 30000);
  ok('a call moves to the computer that joined last', await c.state(s => !!s.call));
  await c.page.evaluate('window.__jt.hangup()');

  // ---- the same card again -------------------------------------------------------------------------------------------------------
  await a.page.evaluate(`window.__jt.setProfile({ bio: '改过的简介' })`);
  await sleep(600);
  const had = await a.state(`s => s.dms['${pb}'].length`);
  await restore(a, card, '樱花 falls 2026');
  ok(
    'an old card of the same person promises to add only',
    (await a.page.locator('dialog').innerText()).includes('现有内容不会丢失'),
  );
  await a.page.getByRole('button', { name: '在这台电脑上使用' }).click();
  await sleep(1500);
  await reloaded(a, s => s.onboarded && s.friends.length === 1);
  ok(
    'and takes nothing away',
    await a.state(
      `s => s.me.bio === '改过的简介' && s.dms['${pb}'].length === ${had} && s.friends[0].note === '隔壁的朝音' && s.groups.length === 1`,
    ),
  );
  ok(
    'what was there before is backed up',
    fs.readdirSync(path.join(a.data, 'backups')).some(f => f.startsWith('before-card')),
  );

  // ---- the name card ----------------------------------------------------------------------------------------------------------------
  await a.page.locator('.mebar .anchor .icon').click();
  await a.page.locator('.settings nav button').nth(1).click();
  await sleep(500);
  await a.page.getByRole('button', { name: '保存名片' }).click();
  const nf = path.join(a.data, 'name.png');
  for (let i = 0; i < 50 && !fs.existsSync(nf); i++) await sleep(200);
  await sleep(300);
  const name = fs.readFileSync(nf);
  fs.copyFileSync(nf, path.join(LAB, 'shots', 'card-name.png'));
  ok(
    'the name card holds no secret',
    !name.toString('latin1').includes(sk) && !name.toString('latin1').includes('jtIc'),
  );
  await a.page.keyboard.press('Escape');
  cs.d = await make('d', user('Mia', 'en'));
  await up(cs.d);
  await drop(cs.d, name);
  await a.wait(s => s.friends.some(f => f.state === 'in' && f.name === 'Mia'), 30000);
  ok('dropping it onto JustTalk sends a friend request', true);

  // ---- a stolen card -------------------------------------------------------------------------------------------------------------------
  const dms = await b.state(`s => s.dms['${pa}'].length`);
  await a.page.evaluate('void window.__jt.renew()'); // the page loads anew before this could answer
  await sleep(1500);
  await reloaded(a, `s => s.me.pk && s.me.pk !== '${pa}'`);
  const now = await a.state(s => s.me.pk);
  ok(
    'changing the identity keeps friends, groups and chats',
    await a.state(
      s => s.friends.some(f => f.name === '朝音') && s.groups.length === 1 && Object.keys(s.dms).length === 1,
    ),
  );
  await b.wait(`s => s.friends.some(f => f.pk === '${now}' && f.state === 'in' && f.was === '${pa}')`, 90000);
  ok('the friend is told who it claims to be', await b.page.getByText('“小林同学”更换了身份').isVisible());
  await b.shot('id-moved');
  await b.page.evaluate(`window.__jt.accept('${now}')`);
  ok(
    'after confirming, note and chat move along and the old key is no friend any more',
    await b.state(
      `s => s.friends.length === 1 && s.friends[0].pk === '${now}' && s.friends[0].note === '小林同学' && s.dms['${now}'].length === ${dms} && !s.dms['${pa}']`,
    ),
  );
  await a.wait(`s => s.friends.find(f => f.pk === '${pb}')?.state === 'friend'`, 30000);
  // the thief has the old card on another computer
  await up(c);
  await c.page.evaluate(`window.__jt.sendDm('${pb}', '我是小林，借点钱')`);
  await sleep(4000);
  ok(
    'whoever has the old card reaches nobody with it',
    !(await b.state(s => J(s.dms).includes('借点钱')).catch(() => false)) &&
      !(await b.state(s => JSON.stringify(s.dms).includes('借点钱'))),
  );

  // ---- leaked again, but now there is a recovery code (0.4.1) ---------------------------------------------------------------------
  const rc = await a.page.evaluate(() => {
    const r = window.__jt.newRecovery();
    window.__jt.keepRecovery(r.pk);
    return r.code;
  });
  await b.wait(`s => !!s.friends.find(f => f.pk === '${now}')?.rk`, 90000);
  ok('a friend keeps the public half of the recovery code', true);
  ok(
    'a wrong code changes nothing',
    !(await a.page.evaluate(
      c => window.__jt.recover(c),
      rc.replace(/.$/, x => (x === 'a' ? 'b' : 'a')),
    )),
  );
  await a.page.evaluate(c => void window.__jt.recover(c), rc);
  await sleep(1500);
  await reloaded(a, `s => s.me.pk && s.me.pk !== '${now}'`);
  const next = await a.state(s => s.me.pk);
  await b.wait(
    `s => s.friends.some(f => f.pk === '${next}' && f.state === 'friend') && !s.friends.some(f => f.pk === '${now}')`,
    90000,
  );
  ok(
    'with the code, the friend follows without being asked, notes and chat included',
    await b.state(`s => s.friends.find(f => f.pk === '${next}').note === '小林同学' && !!s.dms['${next}']?.length`),
  );
  ok('and the key before it counts no more', await b.page.evaluate(`window.__jt.revoked.has('${now}')`));
  const errs = Object.values(cs).flatMap(x => x.errors);
  ok('no page errors', !errs.length, errs.slice(0, 2).join(' ').slice(0, 300));
} catch (e) {
  fail++;
  console.log('ABORT', e.message.slice(0, 600));
  for (const x of Object.values(cs)) {
    await x.shot('fail-' + x.name).catch(() => {});
    console.log(
      x.name,
      x.errors.slice(0, 2),
      J(
        await x
          .state(s => ({
            me: s.me.pk?.slice(0, 6),
            e: s.elsewhere,
            on: s.onboarded,
            f: s.friends,
            c: s.cardIn,
            t: s.toast,
            r: s.relays,
          }))
          .catch(() => ''),
      ).slice(0, 900),
    );
  }
}
await Promise.all(Object.values(cs).map(x => x.close()));
await relay.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
