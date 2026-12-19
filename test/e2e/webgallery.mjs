// Pictures of the browser version with invented people, on a phone, a tablet and a wide window.
//   node test/e2e/webgallery.mjs [out folder] [ui language] [light|dark] [--built]
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { devices } from 'playwright';
import { LAB, sleep } from './lib.mjs';
import { browse, serve } from './browser.mjs';
import { channels, mine, showing } from './invented.mjs';
const [out = 'web', ui = 'zh', theme = 'light'] = process.argv.slice(2).filter(a => !a.startsWith('--')),
  dir = path.join(LAB, 'shots', out);
fs.mkdirSync(dir, { recursive: true });
const pk = s => createHash('sha256').update(s).digest('hex'),
  now = Date.now(),
  P = [
    { name: '朝音', hue: 300, hears: ['ja'] },
    { name: '민서', hue: 190, hears: ['ko'] },
    { name: 'Mia', hue: 38, hears: ['en'] },
  ].map(p => ({ ...p, pk: pk(p.name), state: 'friend', aka: [], seen: now + 9e6 })),
  G = 'a'.repeat(20);
// only what the page is told about a paid service; nothing is connected
const cloud = {
    public: { by: 'Example Cloud (Singapore)', voices: true, place: 'Singapore' },
    accept: (_q, s) => s.destroy(),
    pool: () => ({ on: true, left: 0.8 }),
    close() {},
  },
  srv = await serve({ cloud });
const sizes = {
  phone: devices['iPhone 15'],
  small: { viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true },
  tablet: devices['iPad Mini'],
  wide: undefined,
};
const bad = [];
for (const [size, device] of Object.entries(sizes)) {
  const c = await browse('gal-' + size, srv.url, { device, locale: ui }),
    p = c.page,
    set = s => p.evaluate(s => window.__jt.up(s), s),
    shot = async n => {
      await sleep(350);
      await p.screenshot({ path: path.join(dir, `${size}-${n}.png`) });
      // nothing may stick out to the side
      const wide = await p.evaluate(() =>
        [...document.querySelectorAll('button,p,b,small,h1,h2,h3,input,select,label')]
          .filter(e => {
            const r = e.getBoundingClientRect();
            return (
              r.width &&
              r.height &&
              (r.right > innerWidth + 1 || r.left < -1) &&
              !e.closest('.settings nav') &&
              getComputedStyle(e).visibility !== 'hidden'
            );
          })
          .map(e => `${e.tagName}.${e.className} ${e.textContent.slice(0, 30)}`),
      );
      if (wide.length) bad.push(`${size} ${n}: ${wide.slice(0, 3).join(' | ')}`);
    };
  await p.evaluate(
    `window.__jt.setSetting({ui:'${ui}',theme:'${theme}',publicRelays:false,relays:['ws://127.0.0.1:9'],learnTold:true})`,
  );
  await shot('1start');
  await p.evaluate(() => (window.__jt.setProfile({ name: '小林', hue: 70 }), window.__jt.finishOnboarding()));
  await shot('2empty');
  await set({
    friends: P,
    groups: [{ secret: G, name: '周末小队', members: P, at: now }],
    live: { [G]: { [P[1].pk]: { seen: now + 9e6, voice: now + 9e6 } } },
    relays: [{ url: 'wss://x', up: true, ms: 80 }],
    dms: {
      [P[0].pk]: [
        { id: '1', mine: true, at: now - 9e5, text: '今晚来吗？', state: 'sent' },
        {
          id: '2',
          mine: false,
          at: now - 8e5,
          text: '行くよ、10時ごろ着く',
          out: ui === 'zh' ? '来，十点左右到' : 'Yes, around ten',
        },
      ],
    },
    unread: { [P[0].pk]: 2 },
  });
  await p.evaluate(
    pk => {
      const a = window.__jt;
      a.able.set(pk[0], 2);
      a.able.set(pk[2], 3);
      a.lookAround = () => {};
    },
    P.map(x => x.pk),
  );
  await shot('3home');
  await p.evaluate(`window.__jt.go({k:'dm',pk:'${P[0].pk}'})`);
  await shot('4talk');
  await p.evaluate(`window.__jt.go({k:'group',secret:'${G}'})`);
  await shot('5group');
  await channels(p, G, ui, { [P[0].pk]: 'chan2' });
  await set({ view: { k: 'group', secret: G, ch: 'chan1' } });
  await shot('5channel');
  for (const [i, t] of ['me', 'id', 'lang', 'voice', 'audio', 'ai', 'priv', 'about'].entries()) {
    await p.evaluate(`window.__jt.go({k:'home'})`);
    await p.locator('.mebar .icon').click();
    await p.locator('.settings nav button').nth([0, 1, 2, 3, 4, 6, 8, 9][i]).click();
    if (t === 'ai')
      await p.evaluate(() => {
        const a = window.__jt;
        a.up({
          set: { ...a.state.set, cloud: true },
          cloud: { up: true, hear: false, translate: false, speak: false, no: 'no-access', left: 0 },
        });
      });
    if (t === 'voice')
      await p.evaluate(() => {
        const a = window.__jt;
        a.up({
          set: { ...a.state.set, cloud: true },
          voice: { id: 'v', n: 23, only: true },
          cloud: { up: true, hear: true, translate: true, speak: true, left: 0.7 },
        });
      });
    await shot('6set-' + t);
    if (t === 'voice') {
      await p.locator('.pane .btn.soft').last().click();
      await p.locator('.pane .note').scrollIntoViewIfNeeded();
      await shot('6set-voice-agree');
    }
    await p.keyboard.press('Escape');
    await p.evaluate(() => window.__jt.up({ set: { ...window.__jt.state.set, cloud: false } }));
  }
  const person = (x, i) => ({
      ...x,
      id: x.pk,
      caps: {},
      muted: i === 1,
      stats: { state: 'direct', rttMs: 34 },
      volume: 1,
      ready: true,
      talking: false,
      friend: true,
      voice: true,
      aka: [],
      ver: '0.2.2',
    }),
    call = {
      secret: 'c'.repeat(20),
      name: '周末小队',
      kind: 'group',
      group: G,
      ch: '',
      since: now - 754e3,
      people: P.map(person),
      lines: [],
      chat: [],
      muted: false,
      huh: {},
      shows: [],
      learn: {},
    };
  await set({ view: { k: 'call' }, call: { ...call, people: call.people.slice(0, 1), lost: true } });
  await shot('7lost');
  await p.locator('.strip.lost .btn').last().click();
  await shot('7lost-cloud');
  await p.keyboard.press('Escape');
  await set({
    call: {
      ...call,
      people: [
        ...call.people,
        { ...person({ name: 'Leo (PC)', hue: 250, hears: [], pk: pk('leo') }, 5), helper: true },
      ],
      lines: [
        {
          key: '1',
          who: P[0].pk,
          uid: 1,
          seq: 0,
          at: now,
          text: 'この前の海、楽しかったね',
          lang: 'ja',
          live: false,
          out: ui === 'zh' ? '上次的海边真开心啊' : 'The beach last time was so much fun',
          outLang: ui,
          state: 'done',
          sec: 2,
        },
        {
          key: '2',
          who: await c.state(s => s.me.pk),
          uid: 2,
          seq: 0,
          at: now,
          text: '对啊，下周再去一次吧',
          lang: 'zh',
          live: false,
          sec: 2,
        },
        {
          key: '3',
          who: P[2].pk,
          uid: 3,
          seq: 0,
          at: now,
          text: "I'm in! Can we leave a bit later this time?",
          lang: 'en',
          live: false,
          out: ui === 'zh' ? '算我一个！这次能晚点出发吗？' : undefined,
          outLang: ui,
          state: 'speaking',
          sec: 2,
        },
      ],
    },
    cloud: { up: true, hear: true, translate: true, speak: true, left: 0.6, busy: true },
  });
  await shot('8call');
  await showing(p, [P[0].pk, P[2].pk]);
  await shot('9watch');
  await mine(p, [P[1].pk]);
  await shot('9show');
  await c.close();
}
console.log(bad.length ? bad.join('\n') : 'nothing sticks out');
await srv.close();
process.exit(0);
