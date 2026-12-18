// A browser listens to the desktop program and presses "didn't get that", and corrects its own words, several times in a row:
// does everything said afterwards still arrive, recognised and translated as before? (A friend on the web said it got worse after that.)
//   node test/e2e/huh.mjs
import path from 'node:path';
import { launch, LAB, sleep } from './lib.mjs';
import { browse, serve, start, say, joined } from './browser.mjs';
import { startRelay } from '../../relay/server.mjs';
const J = JSON.stringify;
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
let d, b;
const ZH = [
    '我觉得这个软件真的很有意思。',
    '现在最大的延迟是在句子切换。',
    '如果没有切好，翻译结果可能就会变差。',
    '我昨天跟澳大利亚的朋友聊天了。',
    '以后你可以直接创一个自己的频道。',
    '这个是用本地部署的小模型做的。',
    '你那边现在听得清楚吗？',
    '我们下次再一起玩游戏吧。',
  ],
  KO = [
    '와 진짜 신기하다. 번역이 되게 빠르네.',
    '게임할 때 이런 게 있으면 정말 좋을 것 같아.',
    '혹시 어떤 모델을 썼는지 물어봐도 돼?',
    '노트북으로 하면 조금 느릴 수도 있겠다.',
    '오늘 같이 얘기해서 너무 재밌었어.',
    '다음에 친구들도 데려올게.',
  ];
try {
  [d, b] = await Promise.all([
    launch('huh-desk', {
      wav: silent,
      args: ['--mute-audio'],
      db: {
        onboarded: true,
        name: 'Hankawa',
        hears: ['zh'],
        settings: { publicRelays: false, relays: [url], sounds: false, learnTold: true, ui: 'zh' },
      },
    }),
    browse('huh-web', srv.url, { wav: silent, locale: 'ko-KR' }),
  ]);
  await start(b, '이세');
  await d.wait(s => s.engine?.speak === 'ready' && !s.busy, 180000);
  const clips = {};
  for (const [k, x, l] of [...ZH.map((x, i) => ['zh' + i, x, 'zh']), ...KO.map((x, i) => ['ko' + i, x, 'ko'])])
    clips[k] = await d.page.evaluate(
      `(async()=>{const p=[];await window.__jt.ai.speak({id:'c',text:${J(x)},lang:'${l}'},c=>p.push(...c));return p})()`,
    );
  for (const c of [d, b]) await c.page.evaluate(`window.__clip=${J(clips)}`);
  const secret = await d.page.evaluate(() => window.__jt.newRoom('Lang').then(() => window.__jt.state.call.secret));
  await b.page.evaluate(`window.__jt.join('${secret}','Lang','room')`);
  await Promise.all([joined(d, 1), joined(b, 1)]);
  await sleep(1500);
  // which voice the desktop gives each person (0.4.12: generic voices, research 21)
  await d.page.evaluate(() => {
    const ai = window.__jt.ai,
      speak = ai.speak.bind(ai);
    window.__voices = [];
    ai.speak = (r, f) => {
      if (r.id === 'c') return speak(r, f);
      const x = { v: r.voice?.id ?? 'none', live: !!r.spk, lang: r.lang, t: r.text.slice(0, 12) };
      window.__voices.push(x);
      return speak(r, f).then(o => ((x.f0 = o?.f0), (x.mute = o?.mute), (x.sec = o?.seconds?.toFixed(1)), o));
    };
  });
  const dpk = await d.state(s => s.me.pk),
    bpk = await b.state(s => s.me.pk);
  /** One sentence into somebody's microphone; waits until the other side has its translation. */
  const speak = async (c, k, other, who) => {
    const n0 = await other.state(`s=>s.call.lines.filter(l=>l.who==='${who}'&&l.out&&!l.gone).length`);
    const ms = await say(c, k);
    await sleep(ms);
    const t0 = Date.now();
    await other.wait(`s=>s.call.lines.filter(l=>l.who==='${who}'&&l.out&&!l.gone).length>${n0}`, 20000).catch(() => {});
    await sleep(1200);
    return Date.now() - t0;
  };
  const seen = (c, who) =>
    c.state(
      `s=>s.call.lines.filter(l=>l.who==='${who}'&&!l.gone).map(l=>({k:l.key,t:l.text,o:l.out,st:l.state,u:l.unsure,f:l.fixed}))`,
    );
  const before = [];
  for (let i = 0; i < 2; i++) before.push(await speak(d, 'zh' + i, b, dpk));
  for (let i = 0; i < 2; i++) await speak(b, 'ko' + i, d, bpk);
  // ---- "didn't get that", three times, on lines of the desktop
  for (let r = 0; r < 3; r++) {
    const l = (await seen(b, dpk)).at(-1);
    await b.page.evaluate(`window.__jt.huh(window.__jt.state.call.lines.find(l=>l.key==='${l.k}'))`);
    await sleep(4000);
    await speak(d, 'zh' + (2 + r), b, dpk);
  }
  // ---- the browser corrects its own words twice
  for (let r = 0; r < 2; r++) {
    const own = (await seen(b, bpk)).at(-1);
    await b.page.evaluate(`window.__jt.fixLine('${own.k}',${J(KO[2 + r] + ' 정정')})`);
    await sleep(3000);
    await speak(b, 'ko' + (2 + r), d, bpk);
  }
  const after = [];
  for (let i = 5; i < 8; i++) after.push(await speak(d, 'zh' + i, b, dpk));
  for (let i = 4; i < 6; i++) await speak(b, 'ko' + i, d, bpk);
  await sleep(3000);
  const onWeb = await seen(b, dpk),
    onDesk = await seen(d, bpk),
    ownWeb = await seen(b, bpk);
  console.log('desktop lines as the browser sees them:');
  for (const l of onWeb) console.log('   ', l.st ?? '-', l.t, '=>', l.o);
  console.log('browser lines as the desktop sees them:');
  for (const l of onDesk) console.log('   ', l.st ?? '-', l.u ? '[unsure]' : '', l.t, '=>', l.o);
  console.log('browser lines on the browser:');
  for (const l of ownWeb) console.log('   ', l.st ?? '-', l.f ? '[fixed]' : '', l.t);
  const last = ZH.slice(5);
  ok(
    'after three "didn\'t get that" the browser still gets every new line',
    last.every(x =>
      onWeb.some(l => l.o && l.t.replace(/[，。？\s]/g, '').includes(x.replace(/[，。？\s]/g, '').slice(0, 6))),
    ),
  );
  ok('nothing on the browser is left half done', !onWeb.some(l => l.st === 'translating' || l.st === 'failed'));
  ok(
    'the desktop still hears the browser after its corrections',
    KO.slice(4).every(x => onDesk.some(l => l.o && l.t.replace(/\s/g, '').includes(x.replace(/\s/g, '').slice(0, 5)))),
  );
  ok('the browser still sees its own words', ownWeb.length >= KO.length);
  const used = await d.page.evaluate(() => window.__voices),
    toZh = used.filter(x => x.lang === 'zh').map(x => x.v);
  console.log('     voices the desktop used for the browser user:', toZh.join(' '));
  for (const x of used.filter(x => x.lang === 'zh')) console.log('      ', JSON.stringify(x));
  ok(
    'the browser user keeps one voice through the call (at most one change)',
    toZh.length > 0 && toZh.filter((v, i) => i && v !== toZh[i - 1]).length <= 1,
    `${toZh.length} sentences`,
  );
  ok(
    'translations do not get slower',
    Math.max(...after) < Math.max(...before) + 3000,
    `before ${before} after ${after} ms`,
  );
  await b.shot('huh-web');
  ok(
    'no page errors',
    ![d, b].some(c => c.errors.length),
    [d, b]
      .flatMap(c => c.errors)
      .slice(0, 3)
      .join(' | '),
  );
} catch (e) {
  fail++;
  console.log('ABORT', e.message.slice(0, 400));
  for (const c of [d, b]) if (c) await c.shot('fail-' + c.name).catch(() => {});
}
await Promise.all([d, b].map(c => c?.close()));
await srv.close();
await relay.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
