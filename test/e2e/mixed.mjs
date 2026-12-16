// Computers that differ: who speaks Indonesian for whom, what happens when the helper disappears, and model files passed between friends.
//   node test/e2e/mixed.mjs [--exe=…]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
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
  silent = path.join(LAB, 'silence.wav');
const folder = (n, keep) => {
  const d = path.join(LAB, 'e2e', n);
  fs.rmSync(d, { recursive: true, force: true });
  fs.mkdirSync(d, { recursive: true });
  for (const f of fs.readdirSync(path.join(LAB, 'appmodels')))
    if (keep(f)) fs.linkSync(path.join(LAB, 'appmodels', f), path.join(d, f));
  return d;
};
const base = folder('mixed-base', f => !/voxcpm/.test(f)),
  none = folder('mixed-none', () => false);
const make = (k, name, lang, o = {}) =>
  launch('mixed-' + k, {
    exe,
    wav: silent,
    models: o.models,
    args: ['--mute-audio', ...(o.args ?? [])],
    env: o.own ? {} : { JT_ATTACH: shared.file },
    db: {
      onboarded: true,
      name,
      hears: [lang],
      settings: {
        publicRelays: false,
        relays: [`ws://127.0.0.1:${relay.port}`],
        ui: 'en',
        theme: 'light',
        sounds: false,
      },
    },
  });
const world = c => c.state(s => s.engine.world);
let cs = [];
const only = process.argv.includes('--share');
try {
  if (!only) {
    const a = await make('a', 'Strong', 'zh'), // everything installed
      b = await make('b', 'Budi', 'id', { models: none, own: true }), // nothing installed, listens in Indonesian
      c = await make('c', 'Linh', 'vi', { models: base }), // the usual models, listens in Vietnamese
      d = await make('d', 'Sara', 'en', { models: base }); // the usual models, English
    cs = [a, b, c, d];
    await Promise.all([a, c, d].map(x => x.wait(s => s.engine?.speak === 'ready' && !s.busy, 120000)));
    await Promise.all(cs.map(x => x.wait(s => s.relays.some(r => r.up), 20000)));
    const pk = await Promise.all(cs.map(x => x.state(s => s.me.pk)));
    ok('the extra voice is not loaded while nobody needs it', (await world(a)) === 'stopped');
    const clip = {};
    for (const [k, text, lang] of [
      ['en', 'Good evening everyone, shall we start the game now?', 'en'],
      ['zh', '我觉得这个周末可以一起去看电影。', 'zh'],
    ])
      clip[k] = await a.page.evaluate(
        `(async()=>{const p=[];await window.__jt.ai.speak({id:'k'+Math.random(),text:${J(text)},lang:'${lang}'},x=>p.push(...x));return p})()`,
      );
    const say = (x, k) =>
      x.page.evaluate(
        `(()=>{const m=window.__jt.mixer,f=Float32Array.from(${J(clip[k])},v=>v/32768),b=m.ctx.createBuffer(1,f.length,24000);b.copyToChannel(f,0);const s=m.ctx.createBufferSource();s.buffer=b;s.connect(m.mic.gain);s.start()})()`,
      );
    for (const x of cs)
      await x.page.evaluate(
        `(()=>{const m=window.__jt.mixer,p=m.play.bind(m);window.__n={};m.play=(i,c,x)=>{if(x)window.__n[i]=(window.__n[i]??0)+x.length/24000;p(i,c,x)}})()`,
      );
    const heard = (x, w) => x.page.evaluate(`window.__n['${w}'] ?? 0`);
    const S = 'mixedroommixedroom12';
    for (const x of cs) await x.page.evaluate(`window.__jt.join('${S}','mixed','room')`);
    await Promise.all(
      cs.map(x =>
        x.wait(
          s => s.call?.people.length === 3 && s.call.people.every(p => p.ready && p.stats?.state === 'direct'),
          60000,
        ),
      ),
    );
    await a.wait(s => s.engine.world === 'ready', 90000);
    ok('it is loaded where it is installed, once somebody listens in such a language', true);
    ok('and only there', (await world(c)) === 'stopped' && (await world(d)) === 'stopped');
    await sleep(1500);
    const said = async (x, k, w, to) => {
      const n = await Promise.all(to.map(t => heard(t, w))),
        at = Date.now();
      await say(x, k);
      const out = await Promise.all(
        to.map(t =>
          t.wait(
            `s => s.call.lines.filter(l => l.who === '${w}' && l.at > ${at - 50} && !l.live && l.out).map(l => l.out).join(' ')`,
            40000,
          ),
        ),
      );
      await sleep(6000);
      const sec = await Promise.all(to.map(async (t, i) => (await heard(t, w)) - n[i]));
      return { out, sec };
    };
    let r = await said(d, 'en', pk[3], [b, c, a]);
    ok(
      'without any model: Indonesian captions and voice, made by the strong computer',
      r.out[0] && r.sec[0] > 1,
      `${r.out[0]} (${r.sec[0].toFixed(1)} s)`,
    );
    ok(
      'with the usual models: Vietnamese voice comes from whoever has it',
      r.out[1] && r.sec[1] > 1,
      `${r.out[1]} (${r.sec[1].toFixed(1)} s)`,
    );
    ok(
      'Chinese at the same time, from the usual voice',
      r.out[2] && r.sec[2] > 1,
      `${r.out[2]} (${r.sec[2].toFixed(1)} s)`,
    );
    r = await said(a, 'zh', pk[0], [b, c, d]);
    ok(
      'three languages at once',
      r.sec.every(s => s > 1),
      r.out.join(' | '),
    );
    await b.shot('mixed-b');

    // the only computer with the extra voice is gone in the middle of a sentence
    await say(d, 'en');
    await sleep(900);
    const at = Date.now() - 1000;
    execFileSync('taskkill', ['/PID', String(a.pid), '/T', '/F'], { stdio: 'ignore' });
    const late = await Promise.all(
      [b, c].map(x =>
        x
          .wait(
            `s => s.call.lines.filter(l => l.who === '${pk[3]}' && l.at > ${at} && !l.live && l.out).map(l => l.out).join(' ')`,
            60000,
          )
          .catch(() => ''),
      ),
    );
    ok(
      'the helper is killed: both still get their captions',
      late.every(Boolean),
      `${late.join(' | ')} after ${Date.now() - at} ms`,
    );
    await b.wait(s => s.call.people.length === 2, 120000);
    r = await said(d, 'en', pk[3], [b, c]);
    ok(
      'from then on captions, made by the others',
      r.out.every(Boolean) && r.sec.every(s => s < 0.5),
      r.out.join(' | '),
    );
    ok(
      'and the original voice at full volume instead of half-silence',
      (await b.page.evaluate(`window.__jt.mixer.voice('${pk[3]}').foreign`)) === false,
    );
    ok('nothing is left waiting', await b.state(s => !s.call.lines.some(l => l.state === 'translating')));
    for (const x of [b, c, d]) await x.page.evaluate('window.__jt.hangup()');
    await Promise.all([c, d].map(x => x.close()));
    cs = [b];
    await b.close();
  }
  // ---- model files from a friend --------------------------------------------------------------------------------------------
  const g = await make('give', 'Giver', 'zh'),
    n = await make('new', 'Newcomer', 'en', {
      models: folder('mixed-none', () => false),
      own: true,
      args: ['--no-sites=1'],
    });
  cs = [g, n];
  await Promise.all(cs.map(x => x.wait(s => s.relays.some(r => r.up) && s.models.length, 60000)));
  const code = await g.state(s => s.me.code),
    pn = await n.state(s => s.me.pk),
    pg = await g.state(s => s.me.pk);
  await n.page.evaluate(`window.__jt.addFriend(${J(code)})`);
  await g.wait(s => s.friends.some(f => f.state === 'in'), 60000);
  await g.page.evaluate(`window.__jt.accept('${pn}')`);
  await n.wait(`(s, j) => j.online('${pg}')`, 60000);
  await n.page.evaluate(`void window.__jt.download(['hear']).catch(e => (window.__err = String(e)))`);
  await g.wait(s => s.wantsModels, 60000);
  ok('the friend is asked first', (await n.state(s => s.models.reduce((x, m) => x + m.have, 0))) === 0);
  await g.shot('mixed-ask');
  await g.page.locator('.strip', { hasText: 'Newcomer' }).getByRole('button', { name: 'Allow', exact: true }).click();
  const bytes = () => n.state(s => s.models.reduce((x, m) => x + m.have, 0));
  await n.wait(s => s.models.reduce((x, m) => x + m.have, 0) > 5e7, 60000);
  const t = Date.now(),
    b0 = await bytes();
  await sleep(6000);
  const speed = ((await bytes()) - b0) / 1e6 / ((Date.now() - t) / 1000);
  await n.shot('mixed-get');
  ok(
    'models arrive from the friend with every public site unreachable',
    speed > 5,
    `${speed.toFixed(1)} MB/s on one computer`,
  );
  ok('the interface says where from', (await n.page.locator('.strip', { hasText: 'Giver' }).count()) === 1);
  // the friend starts a call: it pauses, and what arrived stays
  await g.page.evaluate(`window.__jt.newRoom('busy')`);
  await sleep(3500);
  const b1 = await bytes();
  await sleep(3000);
  ok('a call of the giver pauses it', (await bytes()) === b1, `${(b1 / 1e6).toFixed(0)} MB kept`);
  await g.page.evaluate('window.__jt.hangup()');
  await n.wait(`(s, j) => j.stageReady('hear')`, 240000);
  ok('afterwards it continues to the end and is verified', true);
  await n.wait(s => s.engine?.hear === 'ready', 90000);
  ok('and works', true);
  const errs = cs.flatMap(x => x.errors);
  ok('no page errors', !errs.length, errs.slice(0, 2).join(' ').slice(0, 300));
} catch (e) {
  fail++;
  console.log('ABORT', e.message.slice(0, 500));
  for (const x of cs) {
    await x.shot('fail-' + x.name).catch(() => {});
    console.log(
      x.name,
      x.errors.slice(0, 2),
      J(
        await x
          .state(s => ({
            e: s.engine && [
              s.engine.hear,
              s.engine.translate,
              s.engine.speak,
              s.engine.world,
              s.engine.slow,
              s.engine.errors,
            ],
            p: s.call?.people.map(p => [p.name, p.caps, p.stats?.state]),
            l: s.call?.lines.slice(-3),
            m: s.models.map(m => [m.id, m.status, m.have, m.error]),
          }))
          .catch(() => ''),
      ).slice(0, 1500),
    );
  }
}
await Promise.all(cs.map(x => x.close()));
await shared.stop();
await relay.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
