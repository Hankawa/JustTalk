// A new user's first run, through the interface only, with a real model download that is interrupted once.
//   node test/e2e/firstrun.mjs [path to JustTalk.exe]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { launch, LAB, sleep } from './lib.mjs';
const exe = process.argv[2];
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
const models = path.join(LAB, 'e2e', 'first-models');
fs.rmSync(models, { recursive: true, force: true });
const mic = path.join(LAB, 'reader.wav');
if (!fs.existsSync(mic)) {
  const u = fs
    .readFileSync(path.join(LAB, 'data/fleurs/cmn_hans_cn.tsv'), 'utf8')
    .trim()
    .split('\n')
    .map(l => l.split('\t'))
    .filter(x => x[6].trim() === 'FEMALE' && +x[5] > 16000 * 12 && +x[5] < 16000 * 18)[0];
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-i',
    path.join(LAB, 'data/fleurs/cmn_hans_cn/dev', u[1]),
    '-af',
    'loudnorm=I=-20',
    '-ar',
    '48000',
    '-ac',
    '1',
    mic,
  ]);
}
let c = await launch('first', { wav: mic, models, exe, args: ['--mute-audio'] });
try {
  const p = () => c.page,
    next = () => p().locator('.ob section footer .main').click();
  ok('starts with a welcome, not an error', await p().locator('.ob h1').isVisible());
  // since 0.6.23 a name in the person's language is already there (shared/newcomer.ts); they may keep it or type their own
  ok('a name is already there', await p().locator('.ob section footer .main').isEnabled());
  await p().locator('.ob .field input').fill('小林');
  await next();
  await p().locator('.chips.big [role=radio]', { hasText: '中文' }).click();
  await next();
  await sleep(1200);
  const lv = await p().evaluate('window.__jt.mixer.micLevel()');
  ok('microphone meter reacts', lv > 0, lv.toFixed(2));
  await next();
  await c.wait(s => s.engine, 30000);
  await sleep(500);
  await c.shot('first-pack');
  ok(
    'recommends the full voice pack for this computer',
    (await p().locator('.packs [aria-checked=true]', { hasText: '完整安装' }).count()) === 1,
  );
  const t0 = Date.now();
  await next();
  await c.wait(s => s.models.reduce((n, m) => n + m.have, 0) > 4e8, 300000);
  await c.shot('first-downloading');
  const got = await c.state(s => s.models.reduce((n, m) => n + m.have, 0));
  execFileSync('taskkill', ['/PID', String(c.pid), '/T', '/F'], { stdio: 'ignore' });
  await sleep(2500);
  c = await launch('first', { wav: mic, models, exe, fresh: false, args: ['--mute-audio'] });
  await sleep(1500);
  const kept = await c.state(s => s.models.reduce((n, m) => n + m.have, 0));
  ok('a killed download is kept', kept > got * 0.9, `${(kept / 1e6) | 0} MB of ${(got / 1e6) | 0} MB`);
  ok('name survives', (await c.state(s => s.me.name)) === '小林');
  for (let i = 0; i < 3; i++) {
    await next();
    await sleep(500);
  }
  await next();
  await c.wait(s => ['hear', 'translate', 'speak'].every(g => window.__jt.stageReady(g)), 900000);
  ok('all models downloaded and verified', true, `${((Date.now() - t0) / 1000) | 0} s including the interruption`);
  await c.wait(s => s.engine?.speak === 'ready' && !s.busy, 120000);
  ok('interpreter starts by itself', true, JSON.stringify(await c.state(s => s.engine.probe)));
  await p().getByRole('button', { name: '开始录音' }).click();
  await sleep(12500);
  await c.shot('first-record');
  await p().locator('.body').getByRole('button', { name: /^完成/ }).click();
  await c.wait(s => s.voice, 60000);
  await sleep(500);
  ok('voice learned', true, await c.state(s => s.voice.id.length + ' char id'));
  await c.shot('first-voice');
  await p().locator('.ob section footer .main').click();
  await sleep(800);
  ok('arrives home', await p().locator('.home .tiles').isVisible());
  await sleep(600);
  const db = JSON.parse(fs.readFileSync(path.join(c.data, 'justtalk.json'), 'utf8'));
  ok(
    'identity key and voice are encrypted on disk',
    !!db.sk?.enc && !!db.voice?.enc && !JSON.stringify({ ...db, settings: 0 }).includes('"spk"'),
  );
  ok(
    'no recording is left on disk',
    !fs.readdirSync(c.data, { recursive: true }).some(f => /\.(wav|pcm|webm)$/.test(String(f))),
  );
  ok('no page errors', !c.errors.length, c.errors.join(' ').slice(0, 200));
  const pids = await c.state(s => s.engine.pids);
  await c.close();
  await sleep(2500);
  const alive = pids.filter(p => {
    try {
      process.kill(p, 0);
      return true;
    } catch {
      return false;
    }
  });
  ok('quitting leaves no background processes', !alive.length, alive.join());
} catch (e) {
  fail++;
  console.log('ABORT', e.message.slice(0, 300), c.errors);
  await c.shot('first-fail').catch(() => {});
  await c.close();
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
