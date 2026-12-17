// Names, shared background, corrections, "didn't get that" and original-voice mode, driven through the real interface of three clients.
//   node test/e2e/lore.mjs [--exe=…]
import fs from 'node:fs';
import path from 'node:path';
import { launch, LAB, sleep } from './lib.mjs';
import { startRelay } from '../../relay/server.mjs';
import { startShared } from './shared-engine.mjs';
const exe = process.argv.find(a => a.startsWith('--exe='))?.slice(6),
  J = JSON.stringify;
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
const relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  shared = await startShared(),
  silent = path.join(LAB, 'silence.wav'),
  secret = 'abcdefghjkmnpqrstuvw';
const make = (k, name, lang, hue, o = {}) =>
  launch('lore-' + k, {
    exe,
    wav: silent,
    size: [1100, 760],
    args: ['--mute-audio'],
    env: { JT_ATTACH: shared.file },
    db: {
      onboarded: true,
      name,
      hue,
      hears: [lang],
      groups: [{ secret, name: '周五开黑', members: [], at: 1 }],
      settings: { publicRelays: false, relays: [`ws://127.0.0.1:${relay.port}`], ui: lang, theme: 'light' },
      ...o,
    },
  });
let cs = [];
try {
  cs = await Promise.all([make('a', '团子', 'zh', 12), make('b', 'はると✨', 'ja', 84), make('c', 'Maya', 'en', 300)]);
  const [a, b, c] = cs;
  await Promise.all(
    cs.map(x => x.wait(s => s.engine?.speak === 'ready' && s.engine.hear === 'ready' && !s.busy, 180000)),
  );
  const pk = await Promise.all(cs.map(x => x.state(s => s.me.pk)));
  // background is written before anybody else is there, in the group page
  for (const x of cs) await x.page.evaluate(`localStorage.panel = '1'`);
  await a.page.locator('.item', { hasText: '周五开黑' }).click();
  const about = x => x.page.evaluate(`window.__jt.aboutOf({kind:'group',id:'${secret}'})`),
    until = async (x, text) => {
      for (let i = 0; i < 40 && !(await about(x)).includes(text); i++) await sleep(250);
      if (!(await about(x)).includes(text)) throw new Error('no description: ' + (await about(x)));
    };
  // the settings of the group are behind its name
  await a.page.locator('.chat header .title').click();
  await a.page.locator('.mfloat button').nth(1).click();
  await a.page.locator('dialog textarea').fill('我们常一起玩 VRChat，“模型”指虚拟形象。');
  await a.page.locator('dialog input:not([type=file])').first().click();
  await a.page.locator('dialog .seg button').nth(3).click();
  ok(
    'the description of the group is enough, there is no second field',
    (await a.page.locator('.lore textarea').count()) === 0,
  );
  await a.page.locator('.lore input').fill('开黑 = 一起打游戏');
  await a.page.locator('.lore form button').click();
  await a.page.locator('dialog header .icon').click();
  await a.wait(s => s.groups[0].lore?.words.length === 1, 5000);
  await until(a, 'VRChat');
  ok('background and a word are saved from the group page', true);
  await a.shot('lore-group');
  for (const x of cs) await x.page.evaluate(`window.__jt.join('${secret}','周五开黑','group')`);
  await Promise.all(cs.map(x => x.wait(s => s.call?.people.length === 2 && s.call.people.every(p => p.ready), 45000)));
  await Promise.all([b, c].map(x => x.wait(s => s.groups[0].lore?.words[0]?.w === '开黑', 10000)));
  await Promise.all([b, c].map(x => until(x, 'VRChat')));
  ok('everyone in the group receives it on joining', true);
  ok(
    'the group remembers its members',
    (await a.state(s => s.groups[0].members.map(m => m.name))).sort().join() === 'Maya,はると✨',
  );
  await sleep(2500);
  const clip = {};
  const mk = async (k, text, lang) => {
    clip[k] = await a.page.evaluate(
      `(async()=>{const p=[];await window.__jt.ai.speak({id:'k'+Math.random(),text:${J(text)},lang:'${lang}'},x=>p.push(...x));return p})()`,
    );
  };
  await mk('zh', '哈鲁托，你今天晚上来不来一起玩啊？', 'zh');
  await mk('ja', '今日は仕事が早く終わったよ。', 'ja');
  await mk('zh2', '我觉得那个地图特别好看。', 'zh');
  const say = (x, k) =>
    x.page.evaluate(
      `(()=>{const m=window.__jt.mixer,f=Float32Array.from(${J(clip[k])},v=>v/32768),b=m.ctx.createBuffer(1,f.length,24000);b.copyToChannel(f,0);const s=m.ctx.createBufferSource();s.buffer=b;s.connect(m.mic.gain);s.start()})()`,
    );
  const last = who => `l => l.who === '${who}' && !l.live`;
  for (const x of cs)
    await x.page.evaluate(
      `(()=>{const m=window.__jt.mixer,p=m.play.bind(m);window.__v=[];m.play=(i,c,x)=>{if(x&&window.__v.at(-1)!==i+'|'+c)window.__v.push(i+'|'+c);p(i,c,x)}})()`,
    );
  await say(a, 'zh');
  await c.wait(`s => s.call.lines.some(l => l.who === '${pk[0]}' && l.out && l.state === 'done')`, 30000);
  const own = await a.state(`s => s.call.lines.filter(${last(pk[0])}).map(l => l.text).join('')`),
    en = await c.state(`s => s.call.lines.filter(${last(pk[0])}).map(l => l.out).join(' ')`);
  ok('a Japanese name said in Chinese is recognised as the person', own.includes('はると'), own);
  ok('and stays the person in English', en.includes('はると'), en);
  ok(
    'the person called keeps their own name',
    (await b.state(`s => s.call.lines.filter(${last(pk[0])}).map(l => l.out).join(' ')`)).includes('はると'),
  );
  ok("names carry their owner's colour", (await c.page.locator('.said .name').count()) > 0);
  // "didn't get that"
  await c.page.locator('.said').last().hover();
  await c.page.getByRole('button', { name: "Didn't get that" }).last().click();
  await a.page.getByText('Maya 没听懂这句').waitFor({ timeout: 5000 });
  ok('the speaker learns that a line was not understood', true);
  await a.shot('lore-huh');
  // correction through the interface
  const n0 = await c.page.evaluate('window.__v.length');
  await a.page.locator('.said .ask .btn').first().click();
  const box = a.page.locator('.said form input');
  const before = await box.inputValue();
  const key = await a.state(`s => s.call.lines.filter(${last(pk[0])}).at(-1).key`);
  await box.fill('はると，你明天晚上来不来一起开荒啊？');
  await a.page.keyboard.press('Enter');
  await c.wait(
    `s => { const l = s.call.lines.find(l => l.key === ${J(key)}); return l?.fixed === 1 && l.out && l.state === 'done'; }`,
    20000,
  );
  const fixed = await c.state(`s => s.call.lines.find(l => l.key === ${J(key)}).out`);
  ok(
    'a correction replaces the translation for everyone',
    fixed !== en && /tomorrow/i.test(fixed),
    `${before} => ${fixed}`,
  );
  ok('and is spoken', (await c.page.evaluate('window.__v.length')) > n0);
  ok('the question mark disappears', (await a.page.getByText('没听懂这句').count()) === 0);
  await say(a, 'zh2');
  await a.wait(`s => s.call.lines.filter(${last(pk[0])}).length >= 2`, 20000);
  await sleep(1500);
  const k2 = await a.state(`s => s.call.lines.filter(${last(pk[0])}).at(-1).key`),
    t2 = await a.state(`s => s.call.lines.filter(${last(pk[0])}).at(-1).text`);
  await a.page.locator('.said').last().hover();
  await a.page.locator('.said').last().getByRole('button', { name: '更正' }).click();
  await a.page.locator('.said form input').fill(t2.replace('地图', '幻月岛'));
  await a.page.locator('.said form button').click();
  await a.page.getByText('记住“幻月岛”').click();
  await a.wait(s => s.me.words.includes('幻月岛'), 8000);
  ok('the corrected word is remembered as one of mine', true, k2 ? t2 : '');
  ok(
    'and stays here while my own computer recognises me',
    (await c.state(`s => s.call.people.find(p => p.id === '${pk[0]}').words.length`)) === 0,
  );
  await a.shot('lore-fixed');
  // original voice for somebody I half understand
  await c.page.locator('.seat', { hasText: 'はると' }).locator('.bubble').click();
  await c.page.locator('.mfloat').getByRole('radio', { name: 'Original' }).click();
  await c.shot('lore-plain');
  await c.page.keyboard.press('Escape');
  const n1 = await c.page.evaluate('window.__v.length'),
    na = await a.page.evaluate('window.__v.length');
  await say(b, 'ja');
  await c.wait(`s => s.call.lines.some(l => l.who === '${pk[1]}' && l.out)`, 20000);
  await sleep(3000);
  ok(
    'original mode: captions without a voice on top',
    (await c.page.evaluate('window.__v.length')) === n1 && (await a.page.evaluate('window.__v.length')) > na,
    await c.state(`s => s.call.lines.filter(${last(pk[1])}).map(l => l.out).join(' ')`),
  );
  ok(
    'the original plays at full volume',
    (await c.page.evaluate(`window.__jt.mixer.voice('${pk[1]}').foreign`)) === false,
  );
  // edited by somebody else, during the call
  await b.page.evaluate(`window.__jt.setGroup('${secret}',{about:'VRChatで遊ぶ仲間です。'})`);
  await Promise.all([a, c].map(x => until(x, 'VRChatで')));
  ok('anyone can edit the background during a call, newest wins', true);
  for (const x of cs) await x.page.evaluate('window.__jt.hangup()');
  await sleep(800);
  await b.close();
  cs[1] = await launch('lore-b', {
    exe,
    wav: silent,
    fresh: false,
    args: ['--mute-audio'],
    env: { JT_ATTACH: shared.file },
  });
  ok(
    'background survives a restart',
    (await cs[1].state(s => s.groups[0].lore?.words.length === 1)) && (await about(cs[1])).includes('VRChatで'),
  );
  // notes about a friend are private until shared
  await cs[1].wait(s => s.relays.some(r => r.up), 20000);
  await sleep(1500);
  const code = await cs[1].state(s => s.me.code);
  await a.page.evaluate(`window.__jt.addFriend(${J(code)})`);
  await cs[1].wait(s => s.friends.some(f => f.state === 'in'), 70000);
  await cs[1].page.evaluate(`window.__jt.accept('${pk[0]}')`);
  await a.wait(s => s.friends[0]?.state === 'friend', 60000);
  await a.wait((s, j) => j.online(s.friends[0].pk), 60000);
  await a.page.locator('.item', { hasText: 'はると' }).click();
  await a.page.locator('.panel .lore textarea').fill('大学同学，说话很快。');
  await a.wait(s => s.friends[0].lore?.about.includes('大学'), 5000);
  await a.shot('lore-friend');
  await sleep(1500);
  ok('notes about a friend stay on this computer', await cs[1].state(s => !s.friends[0].got));
  await a.page.locator('.panel .lore .switch input').click();
  await cs[1].wait(s => s.friends[0].got?.about.includes('大学'), 10000);
  ok('sharing them is a deliberate switch', true);
  await a.page.locator('.panel .lore .switch input').click();
  await cs[1].wait(s => !s.friends[0].got, 10000);
  ok('and can be taken back', true);
  const errs = [a, c, cs[1]].flatMap(x => x.errors);
  ok('no page errors', !errs.length, errs.slice(0, 2).join(' ').slice(0, 200));
} catch (e) {
  fail++;
  console.log('ABORT', e.message.slice(0, 400));
  for (const x of cs) {
    await x.shot('fail-' + x.name).catch(() => {});
    console.log(
      x.name,
      x.errors.slice(0, 2),
      J(
        await x
          .state(s => ({
            lines: s.call?.lines.slice(-3),
            g: s.groups[0]?.lore,
            f: s.friends,
            e: s.engine && [s.engine.hear, s.engine.speak, s.engine.errors, s.busy],
          }))
          .catch(() => ''),
      ).slice(0, 900),
    );
  }
}
await Promise.all(cs.map(x => x.close()));
await shared.stop();
await relay.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
