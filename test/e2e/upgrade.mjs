// Somebody who has been using 0.1.0: their data and models are already there, only the recogniser is new.
//   node test/e2e/upgrade.mjs [--exe=…]       (downloads 1.6 GB)
import fs from 'node:fs';
import path from 'node:path';
import { launch, LAB } from './lib.mjs';
const exe = process.argv.find(a => a.startsWith('--exe='))?.slice(6);
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
const models = path.join(LAB, 'e2e', 'old-models');
fs.rmSync(models, { recursive: true, force: true });
fs.mkdirSync(models, { recursive: true });
const OLD = ['sensevoice-small-q8.gguf', 'cohere-transcribe-2.0-nano-q8_0.gguf'];
for (const f of fs.readdirSync(path.join(LAB, 'v010/models')))
  fs.linkSync(path.join(LAB, 'v010/models', f), path.join(models, f));
const voice = {
  v: 2,
  id: 'vold1234',
  spk: JSON.parse(fs.readFileSync(path.join(LAB, '../demo/friends.json'), 'utf8'))[0].voice.spk,
};
const c = await launch('upgrade', {
  exe,
  models,
  wav: path.join(LAB, 'silence.wav'),
  args: ['--mute-audio'],
  db: {
    onboarded: true,
    name: '老用户',
    hears: ['zh'],
    voice,
    friends: [{ pk: 'a'.repeat(64), name: '旧友', hue: 10, hears: ['ja'], state: 'friend' }],
    groups: [{ secret: 'abcdefghjkmnpqrstuvw', name: '老群', members: [], at: 1 }],
    settings: { ui: 'zh', theme: 'light' },
  },
});
try {
  await c.wait(s => s.engine?.translate === 'ready' && !s.busy, 120000);
  ok(
    'friends, groups and voice are kept',
    await c.state(s => s.friends[0].name === '旧友' && s.groups[0].name === '老群' && !!s.voice),
  );
  await c.page.getByText('听懂语音的部分换成了更准的模型').waitFor({ timeout: 8000 });
  ok('says plainly that one download is needed', true);
  await c.shot('upgrade');
  const t = Date.now();
  await c.page.locator('.strip .btn.main').click();
  await c.wait((s, j) => j.stageReady('hear') && s.engine?.hear === 'ready' && !s.busy, 600000);
  ok(
    'recognition works after one click',
    true,
    `${((Date.now() - t) / 1000).toFixed(0)} s, ${((await c.state(s => s.models.filter(m => m.status === 'ready' && m.id.startsWith('asr')).reduce((n, m) => n + m.bytes, 0))) / 1e9).toFixed(2)} GB`,
  );
  ok(
    'the replaced models are removed',
    OLD.every(f => !fs.existsSync(path.join(models, f))),
  );
  ok(
    'only the size that fits this computer is fetched',
    await c.state(s => s.models.filter(m => m.id.startsWith('asr-lite')).every(m => m.status === 'missing')),
  );
  ok('the notice is gone', (await c.page.getByText('听懂语音的部分换成了更准的模型').count()) === 0);
  ok('no page errors', !c.errors.length, c.errors.slice(0, 2).join(' ').slice(0, 200));
} catch (e) {
  fail++;
  console.log('ABORT', e.message.slice(0, 300));
  await c.shot('fail-upgrade').catch(() => {});
}
await c.close();
fs.rmSync(models, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
