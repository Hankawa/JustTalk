// Pictures of every screen with invented people. node test/e2e/gallery.mjs [out folder] [ui language] [light|dark] [width] [height] [names...]
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { LAB, launch, sleep } from './lib.mjs';
import { channels, choosing, mine, showing } from './invented.mjs';
const [out = 'gallery', ui = 'zh', theme = 'light', w = '1280', h = '820', ...only] = process.argv.slice(2);
const dir = path.join(LAB, 'shots', out);
fs.mkdirSync(dir, { recursive: true });
const pk = s => createHash('sha256').update(s).digest('hex');
const now = Date.now(),
  min = 60e3;
const N = {
  zh: ['小林', '朝音', '민서', 'Mia', 'Rizky', '木木', '周末小队', '日语搭子'],
  en: ['Sam', '朝音', '민서', 'Mia', 'Rizky', 'Leo', 'Weekend crew', 'Language café'],
}[ui === 'zh' ? 'zh' : 'en'];
const P = [
  { name: N[1], hue: 300, hears: ['ja'], bio: '歌と散歩が好きです。中国語を勉強しています。', learning: ['zh'] },
  { name: N[2], hue: 190, hears: ['ko'], bio: '', learning: ['ja', 'en'] },
  { name: N[3], hue: 38, hears: ['en'], from: 'GB', bio: 'Night owl. Usually in VRChat after ten.', learning: [] },
  { name: N[4], hue: 110, hears: ['id'], bio: '', learning: [] },
  { name: N[5], hue: 250, hears: ['zh'], bio: '', learning: ['en'] },
].map(p => ({ ...p, pk: pk(p.name), state: 'friend', aka: [] }));
const me = pk('me'),
  G = 'a'.repeat(40),
  G2 = 'b'.repeat(40);
const say = {
  zh: ['今晚来吗？', '来，十点左右到', '好，我先去占位置', '🎉'],
  en: ['Coming tonight?', 'Yes, around ten', "Great, I'll save you a spot", '🎉'],
}[ui === 'zh' ? 'zh' : 'en'];
const c = await launch('gallery-' + out, {
  models: path.join(LAB, 'nothing'),
  size: [+w, +h],
  db: {
    name: N[0],
    hue: 70,
    hears: [ui],
    onboarded: true,
    settings: {
      ui,
      theme,
      publicRelays: false,
      relays: ['ws://127.0.0.1:9'],
      notify: false,
      sounds: false,
      learnTold: true,
    },
  },
});
const p = c.page;
const set = s => p.evaluate(s => window.__jt.up(s), s);
await set({
  friends: P.map((f, i) => ({ ...f, seen: i < 4 ? now + 9e6 : 0, room: i === 2, dnd: i === 3 })),
  groups: [
    { secret: G, name: N[6], members: P.slice(0, 4), at: now },
    { secret: G2, name: N[7], members: P.slice(0, 2), at: now - 1 },
  ],
  live: { [G]: Object.fromEntries(P.slice(1, 3).map(f => [f.pk, { seen: now + 9e6, voice: now + 9e6 }])) },
  dms: {
    [P[0].pk]: [
      {
        id: '1',
        mine: false,
        at: now - 26 * 60 * min,
        text: 'この前の写真、すごくきれいだった！',
        out: ui === 'zh' ? '上次的照片特别好看！' : 'The photos from last time were gorgeous!',
      },
      {
        id: '2',
        mine: true,
        at: now - 26 * 60 * min + 3 * min,
        text: ui === 'zh' ? '哈哈谢谢，改天带你去拍' : "Haha thanks, I'll take you there sometime",
        state: 'sent',
      },
      { id: '3', mine: true, at: now - 22 * min, text: say[0], state: 'sent' },
      { id: '4', mine: false, at: now - 21 * min, text: '行くよ、10時ごろ着く', out: say[1], x: { r: '3' } },
      { id: '5', mine: false, at: now - 21 * min + 9e3, text: say[3] },
      { id: '6', mine: true, at: now - 20 * min, text: say[2], state: 'sent' },
      // a file (0.6.1): one here, one still with its sender
      {
        id: '7',
        mine: false,
        at: now - 19 * min,
        text: '📎 VRChat-2026-12-18_23-41.mp4',
        f: { h: 'c'.repeat(64), n: 'VRChat-2026-12-18_23-41.mp4', s: 48_300_000, m: 'video/mp4' },
      },
      {
        id: '8',
        mine: true,
        at: now - 18 * min,
        text: ui === 'zh' ? '路线在这里' : 'Here is the route',
        f: {
          h: 'd'.repeat(64),
          n: ui === 'zh' ? '周六路线.pdf' : 'saturday-route.pdf',
          s: 412_000,
          m: 'application/pdf',
        },
        state: 'sent',
      },
    ],
    [P[4].pk]: [{ id: '9', mine: false, at: now - 50 * 60 * min, text: ui === 'zh' ? '明天见' : 'See you tomorrow' }],
  },
  acts: {
    ['d:' + P[0].pk]: [{ id: 'act1aa', who: pk('me'), at: now - 20 * min, to: '4', k: 'r', v: '❤️' }],
    ['g:' + G]: [
      { id: 'act2aa', who: P[2].pk, at: now - 3 * min, to: 'd', k: 'r', v: '👍' },
      { id: 'act3aa', who: P[3].pk, at: now - 3 * min, to: 'd', k: 'r', v: '👍' },
      { id: 'act4aa', who: P[1].pk, at: now - 3 * min, to: 'd', k: 'r', v: '😂' },
      { id: 'act5aa', who: P[2].pk, at: now - 2 * min, to: 'e', k: 'v', v: '1' },
      { id: 'act6aa', who: P[0].pk, at: now - 2 * min, to: 'e', k: 'v', v: '1' },
      { id: 'act7aa', who: P[2].pk, at: now - 2 * min, to: 'b', k: 'p', v: '1' },
    ],
  },
  gmsgs: {
    [G]: [
      {
        id: 'a',
        who: P[1].pk,
        at: now - 70 * min,
        text: '주말에 새 월드 가볼 사람?',
        out: ui === 'zh' ? '周末有人一起去新地图吗？' : 'Anyone up for the new world this weekend?',
      },
      {
        id: 'b',
        who: P[2].pk,
        at: now - 66 * min,
        text: "I'm in. Send me the link: https://example.com/world",
        ...(ui === 'zh' ? { out: '算我一个，发下链接：https://example.com/world' } : {}),
      },
      {
        id: 'c',
        who: me,
        at: now - 60 * min,
        text: ui === 'zh' ? '我也去，周六晚上行吗' : 'Me too. Saturday evening?',
      },
      {
        id: 'd',
        who: P[0].pk,
        at: now - 4 * min,
        text: '土曜の夜、大丈夫です',
        out: ui === 'zh' ? '周六晚上可以' : 'Saturday evening works for me',
        x: { r: 'c' },
      },
      {
        id: 'e',
        who: P[1].pk,
        at: now - 3 * min,
        text: '📊 몇 시?\n1. 8시\n2. 9시',
        x: { q: { t: '몇 시에 모일까?', o: ['8시', '9시', '10시'] } },
      },
      {
        id: 'f',
        who: P[2].pk,
        at: now - 2 * min,
        text: 'On my way, the bus is late',
        out: ui === 'zh' ? '在路上了，公交晚点' : undefined,
        f: { h: 'e'.repeat(64), n: 'voice-20261219.webm', s: 41_000, m: 'audio/webm' },
        x: { v: 7 },
      },
    ],
  },
  unread: { [G]: 2, [P[4].pk]: 1 },
});
// messages written by "me" need my real key
await p.evaluate(m => {
  const a = window.__jt,
    s = a.state;
  a.up({
    gmsgs: Object.fromEntries(
      Object.entries(s.gmsgs).map(([g, l]) => [g, l.map(x => (x.who === m ? { ...x, who: s.me.pk } : x))]),
    ),
  });
}, me);
const shot = async (n, f) => {
  if (only.length && !only.includes(n)) return;
  await f();
  await sleep(450);
  await p.screenshot({ path: path.join(dir, n + '.png') });
};
const go = v => p.evaluate(v => window.__jt.go(v), v);
const L = { zh: ['设置', '创建', '添加好友', '群组资料'], en: ['Settings'] };
void L;
const esc = () => p.keyboard.press('Escape');
await shot('home', () => go({ k: 'home' }));
await shot('rate', () => set({ rate: { since: now - 30 * min, end: now - min, place: N[6] } }));
await shot('rate-done', () => p.locator('.strip.rate .rates button').nth(2).click());
await set({ rate: undefined });
await shot('dm', () => go({ k: 'dm', pk: P[0].pk }));
await shot('group', () => go({ k: 'group', secret: G }));
await shot('msg-menu', () => p.locator('.msg.typed .bub').last().click({ button: 'right' }));
await esc();
await shot('replying', async () => {
  await p.locator('.msg.typed .bub').nth(1).click({ button: 'right' });
  await p.locator('.mfloat > button').first().click();
});
// a pasted picture waits in the composer until it is sent
await shot('held', async () => {
  await p.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 480, height: 300 }),
      g = c.getContext('2d'),
      s = g.createLinearGradient(0, 0, 480, 300);
    s.addColorStop(0, '#4b3a7a');
    s.addColorStop(1, '#e08a6b');
    g.fillStyle = s;
    g.fillRect(0, 0, 480, 300);
    const b = await new Promise(r => c.toBlob(r, 'image/png')),
      d = new DataTransfer();
    d.items.add(new File([b], 'image.png', { type: 'image/png' }));
    const x = document.querySelector('.composer textarea');
    x.focus();
    x.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
  });
  await p.locator('.composer textarea').fill(say[1]);
});
if (await p.locator('.queued').count()) {
  await p.locator('.queued .one .icon').first().click();
  await p.locator('.composer textarea').fill('');
}
await shot('stickers', async () => {
  await p.locator('.composer .anchor .icon').first().click();
  await p.locator('.emojipanel .tabs button').nth(1).click();
});
await esc();
await shot('emoji', async () => {
  await p.locator('.composer .anchor .icon').first().click();
  await p.locator('.emojipanel .tabs button').nth(0).click();
});
await esc();
await shot('search', async () => {
  await p.keyboard.press('Control+f');
  await p.locator('.searchbar input').fill(ui === 'zh' ? '周六' : 'Saturday');
});
await esc();
await shot('list-hover', async () => {
  await go({ k: 'home' });
  await p.locator('.gitem').first().hover();
});
await shot('channels', async () => {
  await channels(p, G, ui, { [P[0].pk]: 'chan2', [P[1].pk]: 'chan2' });
  await go({ k: 'group', secret: G, ch: 'chan0' });
});
await shot('member-menu', async () => {
  if (!(await p.locator('.panel.members').count())) await p.locator('.chat header .icon').last().click();
  await p.locator('.panel.members .prow button').nth(1).click();
});
await esc();
await shot('channel-pick', async () => {
  if (await p.locator('.panel.members').count()) await p.locator('.panel.members header .icon').last().click();
  if (await p.locator('.chswitch .icon').isVisible()) await p.locator('.chswitch .icon').click();
});
await esc();
await shot('group-menu', () => p.locator('.chat header .title').click());
await esc();
await shot('channel-menu', async () => {
  const row = p.locator('.chan', { hasText: ui === 'zh' ? '日语角' : 'Japanese corner' }).first();
  if (await row.isVisible()) await row.click({ button: 'right' });
});
await esc();
await shot('group-settings', async () => {
  await p.locator('.chat header .title').click();
  await p.locator('.mfloat button').nth(1).click();
});
await shot('group-people', () => p.locator('.groupdlg .seg button').nth(1).click());
await esc();
await shot('add', async () => {
  await go({ k: 'home' });
  await p.locator('.tile').nth(2).click();
});
await esc();
await shot('newgroup', () => p.locator('.tile').nth(3).click());
await esc();
const tabs = ['me', 'id', 'lang', 'cc', 'hud', 'voice', 'audio', 'general', 'ai', 'net', 'priv', 'about'];
if (!only.length || only.some(o => o.startsWith('set-'))) {
  await set({
    update: {
      state: 'available',
      version: '0.2.2',
      bytes: 151e6,
      notes: '## 中文\n- 示例更新\n## English\n- An example',
    },
  });
  await p.locator('.mebar .anchor .icon').click();
  for (const [i, k] of tabs.entries()) await shot('set-' + k, () => p.locator('.settings nav button').nth(i).click());
  // low latency (experimental, 0.7.3): switched on, before a key is saved
  await shot('set-lang-live', async () => {
    await p.locator('.settings nav button').nth(2).click();
    await p.evaluate(() => window.__jt.setSetting({ live: true }));
    await p.locator('.settings form.field input[type=password]').scrollIntoViewIfNeeded();
  });
  await p.evaluate(() => window.__jt.setSetting({ live: false }));
  // low latency on this computer (experimental, 0.7.8): off below Gemini's, then switched on (here without a graphics card)
  const simulLabel = JSON.parse(fs.readFileSync(path.join('src/renderer/locales', ui + '.json'), 'utf8')).simul;
  await shot('set-lang-simul', async () => {
    await p.locator('.settings nav button').nth(2).click();
    await p.getByText(simulLabel, { exact: true }).first().scrollIntoViewIfNeeded();
  });
  await shot('set-lang-simul-on', async () => {
    await p.evaluate(() => window.__jt.setSetting({ simul: true }));
    await p.getByText(simulLabel, { exact: true }).first().scrollIntoViewIfNeeded();
  });
  await p.evaluate(() => window.__jt.setSetting({ simul: false }));
  // many languages: all of them a search away, experimental ones apart
  await shot('set-lang-find', async () => {
    await p.locator('.settings nav button').nth(2).click();
    await p.locator('.settings .chip.more').first().click();
  });
  await shot('set-lang-search', () => p.locator('dialog.langs .langsearch').fill('tür'));
  const finder = p.locator('dialog.langs[open] header .icon');
  if (await finder.isVisible()) await finder.click();
  await shot('set-gv', async () => {
    await p.locator('.settings nav button').nth(3).click();
    await p.locator('.gvoices').scrollIntoViewIfNeeded();
  });
  await set({ update: { state: 'idle' } });
  await p.locator('.settings nav button').nth(1).click();
  await sleep(200);
  await shot('handoff', async () => {
    await p.locator('.settings .btn.main').first().click();
    await p.locator('dialog[open] .btn.main').last().click();
    await p.locator('dialog[open] input.holink').waitFor({ timeout: 15000 });
  });
  await esc();
  await sleep(200);
  await shot('card-save', () => p.locator('.settings .acts .btn.soft').first().click());
  await esc();
  await sleep(200);
  await esc();
  await sleep(200);
  const was = await p.evaluate(() => window.__jt.state.set);
  await shot('learn-told', () => set({ set: { ...was, learnTold: false } }));
  await shot('voice-ask', () => set({ set: was, voice: { id: 'x', n: 41, only: true } }));
  await set({ voice: undefined });
  await shot('elsewhere', () => set({ elsewhere: true }));
  await set({ elsewhere: false });
  // feedback (0.6.1): one box, and what goes along said above the button; after a call, how it was
  await p.evaluate(() => {
    const a = window.__jt;
    a.developer = async () => 'e'.repeat(64);
    a.diagSummary = async () => ({
      logs: 186_000,
      calls: 3,
      audioSec: 1460,
      bytes: 4_500_000,
      list: [
        { place: 'Weekend crew · Games', at: Date.now() - 3600e3 },
        { place: '朝音', at: Date.now() - 26 * 3600e3 },
      ],
    });
  });
  await shot('feedback', async () => {
    await p.evaluate(() => window.__jt.ask('feedback'));
    await p.locator('dialog form.feedback').waitFor();
    await p
      .locator('dialog form.feedback textarea')
      .fill(ui === 'zh' ? '通话一分钟后就听不到配音了。' : 'The voice stopped after a minute.');
  });
  await esc();
  await sleep(200);
}
// a call, without a network: the state is all the interface looks at
const person = (f, o = {}) => ({
  id: f.pk,
  name: f.name,
  hue: f.hue,
  ver: '0.2.1',
  hears: f.hears,
  from: f.from,
  aka: [],
  caps: { hear: true, translate: true, speak: true, power: 3 },
  muted: false,
  stats: { state: 'direct', rttMs: 34 },
  volume: 1,
  ready: true,
  talking: false,
  friend: true,
  voice: true,
  ...o,
});
const line = (i, f, text, lang, o = {}) => ({
  key: 'l' + i,
  who: f.pk,
  uid: i,
  seq: 0,
  at: now,
  text,
  lang,
  live: false,
  sec: 2,
  state: 'done',
  ...o,
});
const zh = ui === 'zh';
const call = {
  secret: G,
  name: N[6],
  kind: 'group',
  group: G,
  ch: '',
  since: now - 754e3,
  serving: 3,
  muted: false,
  chat: [],
  shows: [],
  huh: {},
  learn: {},
  people: [person(P[0]), person(P[1], { muted: true }), person(P[2], { ver: '0.2.0' })],
  lines: [
    line(
      1,
      P[2],
      'So are we going to the lantern festival or not?',
      'en',
      zh ? { out: '所以我们到底去不去灯会？', outLang: 'zh' } : {},
    ),
    line(2, P[0], '行きたい！浴衣で行こうよ', 'ja', {
      out: zh ? '想去！穿浴衣去吧' : "I want to go! Let's wear yukata",
      outLang: ui,
    }),
    line(3, { pk: 'ME' }, zh ? '可以啊，不过我没有浴衣' : "Sure, but I don't have one", ui),
    line(4, P[1], '내가 하나 빌려줄게', 'ko', { out: zh ? '我可以借你一件' : 'I can lend you one', outLang: ui }),
    line(5, P[0], zh ? `${N[1]}も手伝うよ、サイズ教えて` : 'サイズ教えて', 'ja', {
      out: zh ? '告诉我尺码就行' : 'Just tell me your size',
      outLang: ui,
      state: 'speaking',
    }),
  ],
};
const start = async x => {
  await p.evaluate(x => {
    const a = window.__jt;
    for (const l of x.lines) if (l.who === 'ME') l.who = a.state.me.pk;
    a.up({ call: x, view: { k: 'call' } });
    const t = performance.now();
    const mouth = { [x.people[0]?.id]: 0.34 };
    a.mixer.level = id => mouth[id] ?? 0;
    a.mixer.micLevel = () => 0;
    a.mesh = undefined;
    void t;
  }, x);
};
await start(call);
await shot('call', () => {});
// how the others read my words (invented translations), with the tool on my line in sight
await shot('mirror', async () => {
  await p.evaluate(() => {
    const a = window.__jt,
      me = a.state.me.pk;
    a.setSetting({ seeMine: true });
    a.up({
      call: {
        ...a.state.call,
        lines: a.state.call.lines.map(l =>
          l.who === me
            ? { ...l, mirror: { ja: 'いいよ、でも浴衣は持ってないんだ', ko: '좋아, 근데 나 유카타 없어' } }
            : l,
        ),
      },
    });
  });
  await sleep(200);
  await p
    .locator('.said.mine .bub')
    .last()
    .hover({ timeout: 3000 })
    .catch(() => {});
});
await p.evaluate(() => window.__jt.setSetting({ seeMine: false }));
await shot('call-lang', () => p.locator('.mylang > .btn').click());
await esc();
// somebody asks to translate my voice with a cloud service for themselves (0.7.3)
await shot('call-live-ask', () => p.evaluate(id => window.__jt.patchCall({ liveAsks: [id] }), P[2].pk));
await p.evaluate(() => window.__jt.patchCall({ liveAsks: [] }));
// somebody records for research, I keep a transcript (0.4.8); and the owner's own button, as the owner would see it
await start({ ...call, rec: true, people: [person(P[0], { researching: true }), ...call.people.slice(1)] });
await shot('call-rec', async () => {
  await p.evaluate(() => {
    Object.defineProperty(window.__jt, 'mayResearch', { get: () => true, configurable: true });
    window.__jt.setSetting({ research: true });
  });
});
await shot('choose', async () => {
  await choosing(p);
  await p.locator('.bar .ctl').nth(2).click();
  await sleep(500);
});
await esc();
await shot('watch', () => showing(p, [P[0].pk, P[2].pk]));
await shot('show', () => mine(p, [P[1].pk]));
await shot('peek', async () => {
  await mine(p, [P[1].pk], true);
  await sleep(200);
  await p
    .locator('.scr.mine')
    .hover({ timeout: 3000 })
    .catch(() => {});
});
await start(call);
await shot('call-chat', async () => {
  await p.evaluate(
    ([a, b, t]) => {
      const j = window.__jt;
      j.up({
        call: {
          ...j.state.call,
          chat: [
            { id: '0', who: a, name: 'x', hue: 1, text: 'joined', at: Date.now(), mine: false, system: true },
            { id: '1', who: b, name: 'y', hue: 1, text: 'lantern-map.png?', at: Date.now(), mine: false },
            { id: '2', who: j.state.me.pk, name: '', hue: 1, text: t, at: Date.now(), mine: true },
          ],
        },
      });
    },
    [P[1].pk, P[2].pk, say[2]],
  );
  await p.locator('.ctl').nth(2).click();
});
await shot('seat', async () => {
  await p.locator('.panel .icon').first().click();
  await p.locator('.seat .bubble').nth(0).click();
});
await esc();
await shot('room8', () =>
  start({
    ...call,
    name: N[7],
    people: [...P, ...P.slice(0, 2).map(f => ({ ...f, pk: pk(f.name + '2'), name: f.name + '2' }))].map(f => person(f)),
  }),
);
await shot('alone', () => start({ ...call, group: undefined, people: [], lines: [], kind: 'room', name: N[0] }));
await shot('ringing', () =>
  start({
    ...call,
    group: undefined,
    people: [],
    lines: [],
    kind: 'friend',
    ringing: P[0].pk,
    with: P[0].pk,
    name: N[1],
  }),
);
await p.evaluate(() => window.__jt.up({ call: undefined, view: { k: 'home' } }));
await shot('incoming', () => set({ incoming: { from: P[1].pk, secret: 'x', name: '', at: now } }));
await set({ incoming: undefined });
await shot('empty', () => set({ friends: [], groups: [], dms: {}, unread: {} }));
for (let i = 0; i < 5; i++)
  await shot('ob' + (i + 1), async () => {
    if (!i) await set({ onboarded: false });
    else await p.locator('.ob section footer .main').click();
  });
console.log(
  out,
  'errors',
  c.errors.filter(e => !/WebSocket/.test(e)),
);
await c.close();
