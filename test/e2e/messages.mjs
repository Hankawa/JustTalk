// Messages after they were written (0.6.5), between the desktop program and the browser, through the interface where people use it: an answer to a
// message, a reaction, a correction, withdrawing, a mention in a group, a poll, a sticker, a voice message, passing a message on, searching.
// Needs no models.   npm run build && node test/e2e/messages.mjs [--built]
import fs from 'node:fs';
import path from 'node:path';
import { launch, LAB, sleep } from './lib.mjs';
import { browse, serve, start } from './browser.mjs';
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
  wav = path.join(LAB, 'silence.wav'),
  empty = path.join(LAB, 'nomodels');
fs.mkdirSync(empty, { recursive: true });
const set = { publicRelays: false, relays: [url], sounds: false, learnTold: true };
const until = async (f, ms = 15000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await f().catch(() => false)) return true;
    await sleep(250);
  }
  return false;
};
const seen = (x, sel, text) =>
  until(() =>
    x.page
      .locator(sel, text ? { hasText: text } : {})
      .first()
      .isVisible(),
  );
/** opens the menu of the message holding `text`, and clicks what is named `item` there */
async function menu(x, text, item) {
  await x.page.locator('.msg.typed .bub', { hasText: text }).last().click({ button: 'right' });
  if (item) await x.page.locator('.mfloat button', { hasText: item }).first().click();
}
const type = async (x, s) => {
  await x.page.locator('.composer textarea').fill(s);
  await x.page.locator('.composer textarea').press('Enter');
};
let d, a;
try {
  [d, a] = await Promise.all([
    // no file for the microphone: the endless test tone, for a voice message
    launch('msg-desk', {
      models: empty,
      args: ['--mute-audio'],
      db: { onboarded: true, name: '小林', hears: ['zh'], settings: { ...set, ui: 'zh' } },
    }),
    browse('msg-a', srv.url, { wav, locale: 'en-US' }),
  ]);
  await start(a, 'Ana');
  const apk = await a.state(s => s.me.pk),
    dpk = await d.state(s => s.me.pk);
  await a.page.evaluate(`window.__jt.addFriend('${await d.state(s => s.me.code)}')`);
  await d.wait(`s=>s.friends.some(f=>f.pk==='${apk}')`, 20000);
  await d.page.evaluate(`window.__jt.accept('${apk}')`);
  await a.wait(`s=>s.friends.find(f=>f.pk==='${dpk}')?.state==='friend'`, 20000);
  await d.wait(`s=>window.__jt.online('${apk}')`, 20000);
  await d.page.evaluate(`window.__jt.go({k:'dm',pk:'${apk}'})`);
  await a.page.evaluate(`window.__jt.go({k:'dm',pk:'${dpk}'})`);

  // ---- between friends
  await type(a, 'Are you coming on Saturday?');
  ok('a message arrives', await seen(d, '.msg .bub', 'Saturday'));
  await menu(d, 'Saturday', '回复');
  ok('answering shows what is answered over the composer', await seen(d, '.replybar', 'Saturday'));
  await type(d, '会去的');
  ok('the answer arrives with what it answers', await seen(a, '.bub .quote', 'Saturday'));
  await a.page.locator('.bub .quote').first().click();
  ok('a click on it shows the message answered', await seen(a, '.msg.flash'));
  await menu(a, '会去的');
  await a.page.locator('.mfloat .quick button', { hasText: '👍' }).click();
  ok('a reaction arrives', await seen(d, '.reacts button', '👍'));
  await d.page.locator('.reacts button', { hasText: '👍' }).click();
  ok('the other may add theirs: two', await seen(a, '.reacts button', '2'));
  // the arrow up corrects my last message
  await d.page.locator('.composer textarea').click();
  await d.page.locator('.composer textarea').press('ArrowUp');
  ok(
    'correcting puts the words into the composer',
    (await d.page.locator('.composer textarea').inputValue()) === '会去的',
  );
  await d.page.locator('.composer textarea').fill('会去的，七点见');
  await d.page.locator('.composer textarea').press('Enter');
  ok('the correction arrives', await seen(a, '.msg .bub', '七点见'));
  ok('and says it was corrected', await seen(a, '.msg time', 'edited'));
  await type(a, 'oops wrong chat');
  await seen(d, '.msg .bub', 'oops');
  await menu(a, 'oops', 'Withdraw');
  ok('a withdrawn message goes for both', await seen(d, '.msg.gone .sys', '撤回'));
  ok('and its words with it', !(await d.page.locator('.msg .bub', { hasText: 'oops' }).count()));
  await d.shot('msg-dm');
  await a.shot('msg-dm-web');
  // searching: the words as written
  await d.page.locator('.composer textarea').click();
  await d.page.keyboard.press('Control+f');
  await d.page.locator('.searchbar input').fill('七点');
  ok('search finds a message', (await d.page.locator('.msg.hit').count()) === 1);
  await d.page.locator('.searchbar input').press('Escape');

  // ---- in a group
  await d.page.evaluate(`window.__jt.createGroup('周末',['${apk}'])`);
  await a.wait(s => s.groups.length === 1, 20000);
  const g = await d.state(s => s.groups[0].secret);
  await d.page.evaluate(`window.__jt.go({k:'group',secret:'${g}'})`);
  await a.page.evaluate(`window.__jt.go({k:'group',secret:'${g}'})`);
  await sleep(1500);
  await a.page.locator('.composer textarea').pressSequentially('hi @小', { delay: 30 });
  ok('@ offers the members', await seen(a, '.composer .mentions button', '小林'));
  await a.page.locator('.composer textarea').press('Enter');
  await a.page.locator('.composer textarea').pressSequentially('see you', { delay: 20 });
  await a.page.locator('.composer textarea').press('Enter');
  ok('the mention arrives', await seen(d, '.msg .bub', '@小林'));
  ok(
    'and it is a mention, not only words',
    await d.state(s => {
      const l = s.gmsgs[Object.keys(s.gmsgs)[0]];
      return !!l.at(-1).x?.at?.includes(s.me.pk);
    }),
  );
  await d.page.evaluate(
    `window.__jt.sendTo({k:'g',secret:'${g}',ch:''},'📊 几点？\\n1. 六点\\n2. 七点',{x:{q:{t:'几点？',o:['六点','七点']}}})`,
  );
  ok('a poll arrives as a poll', await seen(a, '.poll .opt', '七点'));
  await a.page.locator('.poll .opt', { hasText: '七点' }).click();
  ok('a vote is counted on the other side', await seen(d, '.poll .opt.on, .poll .opt small', '1'));
  // a sticker: added from a picture, sent from the panel
  await a.page.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 120, height: 120 }),
      x = c.getContext('2d');
    x.fillStyle = '#e86';
    x.beginPath();
    x.arc(60, 60, 50, 0, 7);
    x.fill();
    const b = await new Promise(r => c.toBlob(r, 'image/png'));
    await window.__jt.importStickers([new File([b], 'dot.png', { type: 'image/png' })]);
  });
  await a.page.locator('.composer .anchor .icon').first().click();
  await a.page.locator('.emojipanel .tabs button').nth(1).click();
  await a.page.locator('.emojipanel .stickers button:not(.add)').first().click();
  ok('a sticker arrives as a sticker', await seen(d, '.media.sticker img', undefined), '');
  await d.page.locator('.media.sticker').last().click({ button: 'right' });
  await d.page.locator('.mfloat button', { hasText: '添加到表情包' }).click();
  ok('and the friend can keep it', await until(() => d.state(s => s.stickers.length === 1)));
  // a picture that moves goes as it is, in a group too (0.6.6), and stays moving as a sticker
  const gif = path.resolve('node_modules/electron-winstaller/resources/install-spinner.gif'),
    gifSize = fs.statSync(gif).size;
  await a.page.locator('.composer > .row > input[type=file]').setInputFiles(gif);
  ok(
    'a GIF in a group arrives whole, as a GIF',
    await until(() =>
      d.state(
        `s => (s.gmsgs[Object.keys(s.gmsgs)[0]] ?? []).some(m => m.f?.m === 'image/gif' && m.f.s === ${gifSize})`,
      ),
    ),
  );
  ok('and moves in the line', await seen(d, '.bub .media img'));
  await a.page.locator('.composer .anchor .icon').first().click();
  await a.page.locator('.emojipanel .tabs button').nth(1).click();
  await a.page.locator('.emojipanel input[type=file]').setInputFiles(gif);
  ok(
    'imported as a sticker it stays a GIF',
    await until(() => a.state(`s => s.stickers.some(x => x.m === 'image/gif' && x.s === ${gifSize})`)),
  );
  await a.page.keyboard.press('Escape');
  // a voice message from the desktop's microphone (a test sound)
  await d.page.locator('.composer textarea').fill('');
  await d.page.locator('.composer button[aria-label="录制语音消息"]').click();
  await sleep(2200);
  await d.page.locator('.recbar .icon.solid').click();
  ok('a voice message arrives', await seen(a, '.voicemsg', undefined), '');
  ok(
    'with its length',
    await until(() => a.state(s => (s.gmsgs[Object.keys(s.gmsgs)[0]] ?? []).some(m => (m.x?.v ?? 0) >= 2))),
  );
  // passing a message on to the friend
  await menu(d, '@小林', '转发');
  await d.page.locator('dialog .pick.fwd .item', { hasText: 'Ana' }).click();
  await a.page.evaluate(`window.__jt.go({k:'dm',pk:'${dpk}'})`);
  ok('a passed-on message arrives, marked', await seen(a, '.bub .fwtag', 'Forwarded'));
  await d.shot('msg-group');
  await a.page.evaluate(`window.__jt.go({k:'group',secret:'${g}'})`);
  await sleep(500);
  await a.shot('msg-group-web');
} catch (e) {
  fail++;
  console.log('  FAIL', e.message);
  await d?.shot('msg-fail-desk').catch(() => {});
  await a?.shot('msg-fail-web').catch(() => {});
} finally {
  for (const x of [a, d]) await x?.close().catch(() => {});
  await srv.close?.();
  relay.close?.();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
