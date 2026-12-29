// A long conversation in a call scrolls, and the composer and the control bar stay on screen (0.7.6 regression: in a group voice channel
// the transcript grew with its content, so the newest messages, the composer and the bar fell below the window). One desktop program,
// alone in its group's voice channel, then in a plain room, then the group's text channel, at three window sizes. Messages are typed and
// sent through the real composer. Showing a screen is covered by sharelayout.mjs, which also checks a long transcript.
// --web runs the same in the browser version, headless (it shares this layout), which needs no desktop.
//   node test/e2e/callscroll.mjs [--exe=<JustChat.exe>] [--web]
import path from 'node:path';
import { launch, LAB, sleep } from './lib.mjs';
import { browse, serve, start } from './browser.mjs';
import { startRelay } from '../../relay/server.mjs';
const exe = process.argv.find(a => a.startsWith('--exe='))?.slice(6),
  web = process.argv.includes('--web');
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
const relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  url = `ws://127.0.0.1:${relay.port}`;
let d, b, cur;
/** Where things are, and whether the composer is really reachable: inside the window, above nothing else, the transcript scrollable. */
const look = (where, log) =>
  cur.page.evaluate(
    ([where, log]) => {
      const root = document.querySelector(where),
        talk = root?.querySelector(log),
        box = root?.querySelector('.composer'),
        field = box?.querySelector('textarea'),
        bar = root?.querySelector('.bar');
      const r = e => e?.getBoundingClientRect();
      const f = r(field),
        mid = f && document.elementFromPoint(f.x + f.width / 2, f.y + f.height / 2);
      return {
        vh: innerHeight,
        talk: talk && {
          top: r(talk).top,
          bottom: r(talk).bottom,
          sh: talk.scrollHeight,
          ch: talk.clientHeight,
          st: talk.scrollTop,
        },
        composer: f && {
          top: f.top,
          bottom: f.bottom,
          reachable: !!mid && box.contains(mid),
          hit:
            mid && !box.contains(mid)
              ? (mid.closest('aside,dialog,.pop,[class]')?.className ?? mid.tagName)
              : undefined,
        },
        bar: bar && { top: r(bar).top, bottom: r(bar).bottom },
        last: (() => {
          const all = talk?.querySelectorAll('.bub, .said, .msg');
          const e = all?.[all.length - 1];
          return e ? { top: r(e).top, bottom: r(e).bottom } : null;
        })(),
      };
    },
    [where, log],
  );
const resize = (w, h) =>
  web
    ? cur.page.setViewportSize({ width: w, height: h })
    : d.app.evaluate(
        ({ BrowserWindow }, [w, h]) => {
          const m = BrowserWindow.getAllWindows().find(
            b => !b.getTitle().startsWith('JustChat overlay') && b.getTitle() !== 'JustChat CC',
          );
          m.setContentSize(w, h);
        },
        [w, h],
      );
async function send(where, n, from = 0) {
  const field = cur.page.locator(`${where} .composer textarea`);
  for (let i = from; i < from + n; i++) {
    await field.fill(
      `第 ${i + 1} 条：${i % 3 ? '短消息' : '一条稍微长一点的消息，用来把这一栏撑满，看看最新的一条和输入框是否还在窗口里'}`,
    );
    await field.press('Enter');
  }
  await sleep(400);
}
/** The checks every view must pass: scrollable, at its newest message, composer and bar inside the window, wheel scrolls both ways */
async function check(label, where, log, bar = true) {
  // in a narrow window the members list lies over the page (since before 0.7.6); a person closes it to write
  const shut = cur.page.locator('.panel.members header button').last();
  if (
    (await shut.isVisible().catch(() => false)) &&
    (await cur.page.evaluate(() => getComputedStyle(document.querySelector('.panel.members')).position)) === 'absolute'
  ) {
    await shut.click();
    await sleep(300);
  }
  const v = await look(where, log);
  const t = v.talk,
    c = v.composer;
  ok(
    `${label}: the conversation scrolls instead of growing`,
    !!t && t.sh > t.ch + 40 && t.bottom <= v.vh,
    JSON.stringify(t),
  );
  ok(`${label}: it opens at the newest message`, !!t && t.st + t.ch >= t.sh - 40, t && `${t.st}+${t.ch}/${t.sh}`);
  ok(
    `${label}: the newest message is inside the window`,
    !!v.last && v.last.bottom <= Math.min(v.vh, c?.top ?? v.vh) + 2,
    JSON.stringify(v.last),
  );
  ok(
    `${label}: the composer is inside the window and can be clicked`,
    !!c && c.top >= 0 && c.bottom <= v.vh && c.reachable,
    JSON.stringify(c),
  );
  if (bar)
    ok(
      `${label}: the control bar is inside the window, below the composer`,
      !!v.bar && v.bar.bottom <= v.vh + 1 && (!c || v.bar.top >= c.bottom - 1),
      JSON.stringify(v.bar),
    );
  const area = cur.page.locator(`${where} ${log}`);
  const bb = await area.boundingBox();
  await cur.page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
  await cur.page.mouse.wheel(0, -1500);
  await sleep(400);
  const up = (await look(where, log)).talk;
  await cur.page.mouse.wheel(0, 4000);
  await sleep(400);
  const down = (await look(where, log)).talk;
  ok(
    `${label}: the wheel scrolls back and forth`,
    up.st < t.st - 100 && down.st + down.ch >= down.sh - 40,
    `${t.st} → ${up.st} → ${down.st}`,
  );
}
try {
  if (web) {
    const srv = await serve({ relays: [url] });
    d = await browse('callscroll-web', srv.url, { wav: path.join(LAB, 'silence.wav'), locale: 'zh-CN' });
    await start(d, '小林');
    await d.page.evaluate(() => window.__jt.setSetting({ ui: 'zh', volume: 0 }));
    await d.page.setViewportSize({ width: 1280, height: 820 });
  } else
    d = await launch('callscroll', {
      exe,
      models: path.join(LAB, 'nomodels'),
      args: ['--mute-audio'],
      size: [1280, 820],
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
    });
  cur = d;
  // ---- a group voice channel, alone (the owner's report)
  await d.page.evaluate(`window.__jt.createGroup('周末', [])`);
  const g = await d.state(s => s.groups[0].secret),
    voice = await d.state(s => window.__jt.channels(s.groups[0]).find(c => c.kind === 'voice').id);
  const joined = await d.page.evaluate(
    `Promise.resolve(window.__jt.joinVoice('${g}','${voice}')).then(r => String(r), e => 'error ' + e)`,
  );
  await d
    .wait(s => !!s.call, 20000)
    .catch(async e => {
      console.log(
        'joinVoice',
        joined,
        await d.state(s => JSON.stringify({ view: s.view, call: !!s.call, groups: s.groups.length, toast: s.toast })),
      );
      throw e;
    });
  await d.page.locator('.call .composer textarea').waitFor({ timeout: 10000 });
  await send('.call', 40);
  await d.wait(s => (s.call?.chat?.length ?? 0) >= 40, 10000).catch(() => {});
  await d.shot('callscroll-' + (web ? 'web-' : '') + 'voice-1280');
  await check('voice channel 1280×820', '.call', '.talk');
  for (const [w, h] of [
    [940, 640],
    [720, 560],
  ]) {
    await resize(w, h);
    await sleep(700);
    await send('.call', 1, 100 + w);
    await check(`voice channel ${w}×${h}`, '.call', '.talk');
  }
  await d.shot('callscroll-' + (web ? 'web-' : '') + 'voice-720');
  // a message written now is seen, in the smallest window
  await send('.call', 1, 40);
  const v = await look('.call', '.talk');
  ok(
    'a message sent in the small window appears above the composer',
    !!v.last && v.last.bottom <= v.composer.top + 2,
    JSON.stringify(v.last),
  );
  ok(
    'the composer is empty again and still has the keyboard',
    await d.page.evaluate(() => {
      const f = document.querySelector('.call .composer textarea');
      return f.value === '' && document.activeElement === f;
    }),
  );
  await resize(1280, 820);
  await d.page.locator('.call .bar .ctl.hang').first().click();
  await d.wait(s => !s.call, 10000);
  // ---- a plain room (as a call between friends)
  await d.page.evaluate(`window.__jt.join('callscrollroom01','x','room')`);
  await d.wait(s => !!s.call, 20000);
  await d.page.locator('.call .composer textarea').waitFor({ timeout: 10000 });
  await send('.call', 30);
  await check('room 1280×820', '.call', '.talk');
  await resize(720, 560);
  await sleep(700);
  await send('.call', 1, 200);
  await check('room 720×560', '.call', '.talk');
  await d.page.locator('.call .bar .ctl.hang').first().click();
  await d.wait(s => !s.call, 10000);
  // ---- the group's text channel, which 0.7.6 did not change
  await resize(1280, 820);
  await d.page.evaluate(`window.__jt.go({k:'group',secret:'${g}',ch:''})`);
  await d.page.locator('.composer textarea').first().waitFor({ timeout: 10000 });
  const where = await d.page.evaluate(() => {
    const c = document.querySelector('.composer');
    let e = c.parentElement;
    while (e && !e.querySelector('.msgs')) e = e.parentElement;
    e.setAttribute('data-test-view', '1');
    return '[data-test-view]';
  });
  await send(where, 30);
  await check('text channel 1280×820', where, '.msgs', false);
  await resize(720, 560);
  await sleep(700);
  await send(where, 1, 300);
  await check('text channel 720×560', where, '.msgs', false);
  // ---- somebody shows a screen, and stops (browser version: its fake screen)
  if (web) {
    await resize(1280, 820);
    const srv2 = await serve({ relays: [url] });
    b = await browse('callscroll-web-b', srv2.url, { wav: path.join(LAB, 'silence.wav'), locale: 'en-US' });
    await start(b, 'Ana');
    for (const c of [d, b]) await c.page.evaluate(`window.__jt.join('callscrollshare01','x','room')`);
    await Promise.all([d, b].map(c => c.wait(s => s.call?.people.length === 1, 30000)));
    const err = await b.page.evaluate(() => window.__jt.startShow());
    ok('the second person shows a screen', !err, err);
    await d.wait(s => s.call.shows.length === 1, 20000);
    await d.page.locator('.showcard .btn.main').click();
    await d.page.locator('.call .watch video').waitFor({ timeout: 15000 });
    // the picture takes its size when its first frame arrives; lists stay at their end on new messages, not when their box shrinks
    await d.page.waitForFunction(() => document.querySelector('.call .watch video')?.videoWidth > 0, null, {
      timeout: 15000,
    });
    await sleep(1000);
    await d.page.locator('.call .composer textarea').waitFor({ timeout: 10000 });
    await send('.call', 30, 400);
    await check('watching a screen 1280×820', '.call', '.talk');
    await resize(940, 640);
    await sleep(700);
    await send('.call', 1, 500);
    await check('watching a screen 940×640', '.call', '.talk');
    // the one who shows: the messages arrive there too, beside the own preview
    cur = b;
    await b.page.setViewportSize({ width: 1280, height: 820 });
    await b.wait(s => (s.call?.chat?.length ?? 0) >= 30, 20000).catch(() => {});
    await send('.call', 1, 600);
    await check('showing my screen 1280×820', '.call', '.talk');
    cur = d;
    await b.page.evaluate(() => window.__jt.stopShow());
    await d.wait(s => s.call.shows.length === 0, 20000);
    await sleep(700);
    await send('.call', 1, 700);
    await check('after the screen is gone 940×640', '.call', '.talk');
    // headless Chromium's fake screen comes from its fake camera, which the page's permissions policy refuses; a real screen is no camera
    const own = (b.errors ?? []).filter(e => !/Permissions policy violation: camera/.test(e));
    ok('no page errors for the one showing', !own.length, own.join(' | '));
  }
  ok('no page errors', !d.errors?.length, (d.errors ?? []).join(' | '));
} catch (e) {
  fail++;
  console.log('  FAIL', e.stack ?? e);
  await d?.shot('callscroll-error').catch(() => {});
} finally {
  await b?.close();
  await d?.close();
  relay.close?.();
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
