// What others show next to the conversation (0.7.6): the picture no longer squeezes the transcript and the composer. Stacked or at the side
// (by window width, or chosen), the divider moves and is kept, the picture folds into one line and comes back, a draft survives somebody
// starting to share, and picture-in-picture where the browser offers it. One desktop program shows a window, a browser watches.
//   node test/e2e/sharelayout.mjs [--exe=<JustTalk.exe>]
import path from 'node:path';
import { spawn } from 'node:child_process';
import { launch, LAB, mute, ROOT, sleep } from './lib.mjs';
import { browse, joined, serve, start } from './browser.mjs';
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
  srv = await serve({ relays: [url] }),
  silent = path.join(LAB, 'silence.wav');
const scene = spawn(
  path.join(ROOT, 'node_modules/electron/dist/electron.exe'),
  ['bench/scene.cjs', '2', '60', '1280', '720'],
  {
    cwd: ROOT,
  },
);
let d, a;
const box = (c, sel) =>
  c.page.evaluate(s => {
    const e = document.querySelector(s);
    if (!e) return null;
    const r = e.getBoundingClientRect();
    return {
      x: Math.round(r.x),
      y: Math.round(r.y),
      w: Math.round(r.width),
      h: Math.round(r.height),
      b: Math.round(r.bottom),
    };
  }, sel);
try {
  [d, a] = await Promise.all([
    launch('lay-desk', {
      exe,
      real: true,
      models: path.join(LAB, 'nomodels'),
      args: [],
      db: {
        onboarded: true,
        name: '小林',
        hears: ['zh'],
        settings: {
          publicRelays: false,
          relays: [url],
          sounds: false,
          learnTold: true,
          diagTold: true,
          ui: 'zh',
          volume: 0,
        },
      },
    }),
    browse('lay-a', srv.url, { wav: silent, locale: 'en-US' }),
  ]);
  await mute(d);
  await start(a, 'Ana');
  for (const c of [d, a]) await c.page.evaluate(`window.__jt.join('layoutlayoutlayout01','x','room')`);
  await Promise.all([d, a].map(c => joined(c, 1)));
  // a draft in the composer, before anything is shown
  await a.page
    .locator('.composer textarea, .composer [contenteditable], .composer input')
    .first()
    .fill('half a sentence');
  await d.page.locator('.bar .ctl', { hasText: '共享' }).click();
  const tile = d.page.locator('.sources button', { hasText: 'JustTalk test scene' });
  await tile.waitFor({ timeout: 20000 });
  await tile.click();
  await a.wait(s => s.call.shows.length === 1, 15000);
  await a.page.locator('.showcard .btn.main').click();
  await a.wait(s => s.call.shows[0].live, 20000);
  await sleep(2500);
  const draft = await a.page.evaluate(() => {
    const e = document.querySelector('.composer textarea, .composer [contenteditable], .composer input');
    return e ? (e.value ?? e.textContent) : null;
  });
  ok('a draft survives somebody starting to share', draft === 'half a sentence', String(draft));
  // ---- stacked (the window is not wide enough for the side)
  let w = await box(a, '.work .watch'),
    talk = await box(a, '.work .convo .talk'),
    comp = await box(a, '.composer'),
    bar = await box(a, '.bar');
  ok('stacked: the picture above the conversation', w && talk && w.b <= talk.y, JSON.stringify({ w, talk }));
  ok('the transcript keeps room', talk && talk.h >= 90, `${talk?.h} px`);
  ok('the composer stays above the call buttons', comp && bar && comp.b <= bar.y + 1, JSON.stringify({ comp, bar }));
  await a.shot('lay-stacked');
  // ---- the divider: keys move it, and it is kept
  const before = w.h;
  await a.page.locator('.divider').focus();
  for (let i = 0; i < 3; i++) await a.page.keyboard.press('ArrowUp');
  await sleep(400);
  w = await box(a, '.work .watch');
  const kept = await a.state(s => s.set.share?.split);
  ok('the divider makes the picture smaller', w.h < before - 20, `${before} -> ${w.h} px`);
  ok('and the size is kept', typeof kept === 'number' && kept < 0.5, String(kept));
  // ---- wider: the conversation goes to the side by itself
  await a.page.setViewportSize({ width: 1700, height: 860 });
  await sleep(600);
  w = await box(a, '.work .watch');
  talk = await box(a, '.work .convo .talk');
  ok(
    'a wide window puts the conversation at the side',
    !!(await a.page.$('.work.side')) && w.x + w.w <= talk.x,
    JSON.stringify({ w, talk }),
  );
  await a.shot('lay-side');
  // ---- chosen: stacked again although the window is wide
  await a.page.locator('.scr').first().hover();
  await a.page.locator('.tools2 button[aria-label="Conversation below"]').click();
  await sleep(400);
  ok(
    'stacked by choice in a wide window',
    !(await a.page.$('.work.side')) && (await a.state(s => s.set.share?.mode)) === 'stack',
  );
  // ---- folded into one line: the picture is not drawn and nothing large is asked for
  await a.page.locator('.scr').first().hover();
  await a.page.locator('.tools2 button[aria-label="Collapse"]').click();
  await sleep(1500);
  const bar1 = await box(a, '.watchbar');
  talk = await box(a, '.work .convo .talk');
  ok(
    'folded: one line instead of the picture',
    bar1 && bar1.h < 70 && !(await box(a, '.watch:not(.hidden)')),
    JSON.stringify(bar1),
  );
  ok('the transcript gets the room back', talk && talk.h > 300, `${talk?.h} px`);
  await a.shot('lay-folded');
  await a.page.locator('.watchbar .btn').click();
  await sleep(500);
  ok(
    'and the picture comes back',
    !!(await box(a, '.watch:not(.hidden)')) && !(await a.state(s => s.set.share?.collapsed)),
  );
  // ---- picture-in-picture, where the browser has it
  const pip = await a.page.evaluate(() => document.pictureInPictureEnabled);
  if (pip) {
    await a.page.locator('.scr').first().hover();
    await a.page.locator('.tools2 button[aria-label="Picture in picture"]').click();
    await sleep(1200);
    const inPip = await a.page.evaluate(() => !!document.pictureInPictureElement);
    ok('picture-in-picture opens', inPip);
    if (inPip) {
      ok('the tile says where the picture went', !!(await box(a, '.pipped')));
      await a.page.locator('.pipped .btn').click();
      await sleep(600);
      ok('and it comes back', await a.page.evaluate(() => !document.pictureInPictureElement));
    }
  } else console.log('  (no picture-in-picture in this browser)');
  // ---- the one who shares, looking at their own picture (owner's 0.7.6 test: small, no picture-in-picture, the divider did nothing)
  await d.page.locator('.strip.showing .btn', { hasText: '预览' }).click();
  await d.page.waitForSelector('.work .watch .scr.mine', { timeout: 10000 });
  await sleep(1500);
  let mw = await box(d, '.work .watch');
  const dw = await box(d, '.work');
  ok('my own preview gets a real share of the room', mw && dw && mw.h >= dw.h * 0.3, JSON.stringify({ mw, dw }));
  await d.shot('lay-mine');
  await d.page.locator('.scr.mine').hover();
  const tools = await d.page
    .locator('.scr.mine .tools2 button')
    .evaluateAll(b => b.map(x => x.getAttribute('aria-label')));
  ok(
    'my own preview has picture-in-picture, layout and fold',
    ['画中画', '收起画面'].every(x => tools.includes(x)),
    tools.join(', '),
  );
  const dv = await box(d, '.divider');
  const before2 = mw.h;
  await d.page.mouse.move(dv.x + dv.w / 2, dv.y + dv.h / 2);
  await d.page.mouse.down();
  await d.page.mouse.move(dv.x + dv.w / 2, dv.y + dv.h / 2 + 160, { steps: 10 });
  await d.page.mouse.up();
  await sleep(500);
  mw = await box(d, '.work .watch');
  ok('dragging the divider down makes my preview larger', mw.h > before2 + 40, `${before2} -> ${mw.h} px`);
  const comp2 = await box(d, '.composer'),
    bar2 = await box(d, '.bar');
  ok(
    'and the composer still stands above the call buttons',
    comp2 && bar2 && comp2.b <= bar2.y + 1,
    JSON.stringify({ comp2, bar2 }),
  );
  await d.shot('lay-mine-dragged');
  ok('no page errors', !a.errors?.length, (a.errors ?? []).join(' | '));
} catch (e) {
  fail++;
  console.log('  FAIL', e.message);
  for (const c of [d, a]) await c?.shot('fail-lay-' + (c === d ? 'd' : 'a')).catch(() => {});
} finally {
  for (const c of [d, a]) await c?.close().catch(() => {});
  scene.kill();
  srv.close?.();
  relay.close?.();
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
