// A voice that is learned while talking: real conversation goes into the microphone of a real call.
//   node test/e2e/voice.mjs [--exe=…]
import fs from 'node:fs';
import path from 'node:path';
import { launch, LAB, sleep } from './lib.mjs';
import { startRelay } from '../../relay/server.mjs';
import { startShared } from './shared-engine.mjs';
import { likeness } from '../../src/shared/voicebank.ts';
const exe = process.argv.find(a => a.startsWith('--exe='))?.slice(6),
  J = JSON.stringify,
  RATE = 16000;
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
/** Sentences of one person from a real dialogue. */
const talk = (name, who, skip, n) => {
  const f = path.join(LAB, 'data/conv/mdzh', name),
    b = fs.readFileSync(f + '.wav'),
    out = [];
  for (const l of fs.readFileSync(f + '.txt', 'utf8').split('\n')) {
    const m = l.match(/^\[([\d.]+),([\d.]+)\]\s+(\S+)\s+\S+\s*(.*)/);
    if (!m || m[3] !== who || m[2] - m[1] < 2.2 || m[2] - m[1] > 9 || /\[/.test(m[4])) continue;
    out.push(b.subarray(44 + Math.round(m[1] * RATE) * 2, 44 + Math.round(m[2] * RATE) * 2).toString('base64'));
  }
  return out.slice(skip, skip + n);
};
const relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  shared = await startShared();
const make = (k, name, lang) =>
  launch('voice-' + k, {
    exe,
    wav: path.join(LAB, 'silence.wav'),
    args: ['--mute-audio'],
    env: { JT_ATTACH: shared.file },
    db: {
      onboarded: true,
      name,
      hears: [lang],
      settings: {
        publicRelays: false,
        relays: [`ws://127.0.0.1:${relay.port}`],
        ui: 'zh',
        theme: 'light',
        sounds: false,
      },
    },
  });
const cs = [];
try {
  cs.push(await make('a', '小林', 'zh'), await make('b', 'Sam', 'en'));
  const [a, b] = cs;
  await Promise.all(
    cs.map(c => c.wait(s => s.engine?.speak === 'ready' && !s.busy && s.relays.some(r => r.up), 120000)),
  );
  const pa = await a.state(s => s.me.pk);
  const join = async () => {
    for (const c of cs) await c.page.evaluate(`window.__jt.join('voiceroomvoiceroom12','voice','room')`);
    await Promise.all(
      cs.map(c =>
        c.wait(
          s => s.call?.people.length === 1 && s.call.people[0].ready && s.call.people[0].stats?.state === 'direct',
          60000,
        ),
      ),
    );
    await b.page.evaluate(() => {
      const t = window.__jt.talk,
        f = t.piece.bind(t);
      window.__spk = 0;
      window.__pieces = 0;
      t.piece = (w, p) => {
        window.__pieces++;
        if (p.spk) window.__spk++;
        f(w, p);
      };
    });
    await sleep(1200);
  };
  const leave = async () => {
    for (const c of cs) await c.page.evaluate(() => window.__jt.hangup());
    await Promise.all(cs.map(c => c.wait(s => !s.call, 10000)));
  };
  const say = async (x, list) => {
    for (const s of list) {
      const sec = await x.page.evaluate(
        ([s, rate]) => {
          const u = Uint8Array.from(atob(s), c => c.charCodeAt(0)),
            f = Float32Array.from(new Int16Array(u.buffer), v => v / 32768),
            m = window.__jt.mixer,
            b = m.ctx.createBuffer(1, f.length, rate),
            n = m.ctx.createBufferSource();
          b.copyToChannel(f, 0);
          n.buffer = b;
          n.connect(m.mic.gain);
          n.start();
          return b.duration;
        },
        [s, RATE],
      );
      await sleep(sec * 1000 + 1500);
    }
  };
  const voice = c => c.page.evaluate(() => window.jt.load().then(d => d.voice ?? null));
  const atB = () => b.page.evaluate(`window.__jt.talk.members.get('${pa}')?.voice?.spk`);

  await a.wait(s => !s.set.learnTold);
  ok('somebody who updates is told that the voice is learned', await a.page.getByText('逐步学习你的声音').isVisible());
  await a.page.getByRole('button', { name: '知道了' }).click();
  await join();
  await say(a, talk('A1012_S0004_0_G0020', 'G0020', 0, 12));
  const v1 = await a.state(s => s.voice);
  ok('a voice comes from talking alone', v1?.only && v1.n >= 5, J(v1));
  ok(
    'nobody receives it without being allowed to',
    !(await atB()) && (await b.page.evaluate('window.__spk')) === 0,
    `pieces ${await b.page.evaluate('window.__pieces')}`,
  );
  await leave();
  await sleep(4500);
  ok('after the call it asks', await a.page.getByText('谁可以使用它').isVisible());
  await a.shot('voice-ask');
  await a.page.locator('.strip').getByRole('button', { name: '通话中的人' }).click();
  ok('once', !(await a.page.getByText('谁可以使用它').isVisible()));

  // who does it sound like?
  const print = (c, list) =>
    c.page.evaluate(
      async ([list, rate]) => {
        const all = list.flatMap(s => [...new Int16Array(Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer)]);
        const o = new OfflineAudioContext(1, Math.round((all.length / rate) * 24000), 24000),
          k = o.createBuffer(1, all.length, rate),
          n = o.createBufferSource();
        k.copyToChannel(
          Float32Array.from(all, v => v / 32768),
          0,
        );
        n.buffer = k;
        n.connect(o.destination);
        n.start();
        return (await window.__jt.ai.voiceFromCall((await o.startRendering()).getChannelData(0))).spk;
      },
      [list, RATE],
    );
  const own = await print(a, talk('A1012_S0004_0_G0020', 'G0020', 22, 4)),
    other = await print(a, talk('A1012_S0004_0_G0019', 'G0019', 0, 4));
  let saved = await voice(a);
  ok(
    'it is the voice of the person who talked',
    likeness(saved.spk, own) > 0.75 && likeness(saved.spk, other) < 0.75,
    `${likeness(saved.spk, own).toFixed(2)}, the partner in the same talk ${likeness(saved.spk, other).toFixed(2)}`,
  );

  await join();
  await b.wait(`(s, j) => !!j.talk.members.get('${pa}')?.voice`, 15000);
  ok('now the other side has it', (await atB()) === saved.spk);
  await say(a, talk('A1012_S0004_0_G0020', 'G0020', 12, 3));
  ok('and every sentence carries its mood', (await b.page.evaluate('window.__spk')) >= 2);
  const n = await a.state(s => s.voice.n);
  await say(a, talk('A1012_S0004_0_G0019', 'G0019', 10, 6));
  const n2 = await a.state(s => s.voice.n);
  await sleep(4500);
  saved = await voice(a);
  ok(
    'somebody else at the same microphone is left out',
    n2 - n <= 1 && likeness(saved.spk, own) > 0.75,
    `${n2 - n} of 6 taken in, still ${likeness(saved.spk, own).toFixed(2)}`,
  );
  await a.page.evaluate(() => window.__jt.setSetting({ learnVoice: false }));
  await say(a, talk('A1012_S0004_0_G0020', 'G0020', 15, 3));
  ok('switched off, nothing is learned', (await a.state(s => s.voice.n)) === n2);
  await a.page.evaluate(() => window.__jt.deleteVoice());
  await b.wait(`(s, j) => !j.talk.members.get('${pa}')?.voice`, 10000);
  ok('deleting takes it back from the other side too', !(await voice(a)) && !(await a.state(s => s.set.voiceAsked)));
  const spk = await b.page.evaluate('window.__spk');
  await say(a, talk('A1012_S0004_0_G0020', 'G0020', 18, 2));
  ok('and no sentence carries traits any more', (await b.page.evaluate('window.__spk')) === spk);
  await leave();
  const sound = [];
  const walk = d => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }))
      e.isDirectory()
        ? walk(path.join(d, e.name))
        : /\.(wav|pcm|ogg|opus|webm|mp3)$/i.test(e.name) && sound.push(e.name);
  };
  walk(a.data);
  ok('no recording is left in the data folder', !sound.length, sound.join(' '));
  const errs = cs.flatMap(c => c.errors);
  ok('no page errors', !errs.length, errs.slice(0, 2).join(' ').slice(0, 300));
} catch (e) {
  fail++;
  console.log('ABORT', e.message.slice(0, 600));
  for (const c of cs) await c.shot('fail-' + c.name).catch(() => {});
}
await Promise.all(cs.map(c => c.close()));
await shared.stop();
await relay.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
