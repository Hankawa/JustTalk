// Everything that has to work before a release: the packaged program, browsers, and real programs of earlier versions with each other (docs/PROTOCOL.md).
//   node scripts/verify.mjs [--only=web,channels] [--exe=<JustChat.exe>]
// Needs .lab/lab-release/<version> from `node scripts/dist.mjs --lab` for this version, and for the earlier ones named in OLD, built from their tags.
// Takes about an hour with one graphics card, which nothing else should be using.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const arg = n => process.argv.find(a => a.startsWith(`--${n}=`))?.slice(n.length + 3),
  version = JSON.parse(fs.readFileSync('package.json', 'utf8')).version,
  lab = v => `.lab/lab-release/${v}/win-unpacked/${v >= '0.4.0' ? 'JustChat' : 'JustTalk'} Lab.exe`,
  exe = arg('exe') ?? lab(version),
  only = arg('only')?.split(','),
  /** the last of every minor version that is still supported, and its first */ OLD = ['0.7.2', '0.6.40'],
  out = '.lab/verify',
  TS = ['--experimental-strip-types', '--no-warnings'];
if (!fs.existsSync(exe)) throw new Error(`${exe} is missing: node scripts/dist.mjs --lab`);
if (fs.existsSync('.lab/ff/firefox.exe')) process.env.FIREFOX ??= path.resolve('.lab/ff/firefox.exe');
fs.mkdirSync(out, { recursive: true });
const gpu = () => {
  try {
    return +execFileSync('nvidia-smi', ['--query-gpu=utilization.gpu', '--format=csv,noheader,nounits']).toString();
  } catch {
    return 0;
  }
};
if (gpu() > 40) console.log('The graphics card is busy. Failures about speed will not mean much.');

const T = (name, file, ...args) => ({ name, file, args }),
  X = `--exe=${exe}`,
  tests = [
    T('must', 'must.mjs', X),
    T('web', 'web.mjs', X),
    ...OLD.map(v => T('web with ' + v, 'web.mjs', `--exe=${lab(v)}`)),
    T('web in Firefox', 'web.mjs', '--engine=firefox', X),
    T('lend', 'lend.mjs', X),
    T('offline', 'offline.mjs', X),
    T('invite', 'invite.mjs', X),
    T('move', 'move.mjs', X),
    T('move with ' + OLD[0], 'move.mjs', `--exe=${lab(OLD[0])}`),
    T('channels', 'channels.mjs', X),
    T('groups through the interface', 'groupui.mjs', X),
    T('screen', 'screen.mjs', X),
    T('cloud', 'cloud.mjs'),
    T('cloud, other protocol', 'cloud.mjs', '--soniox'),
    T('run', 'run.mjs'),
    T('social', 'social.mjs', X),
    T('lore', 'lore.mjs', X),
    T('mixed', 'mixed.mjs', X),
    T('voice', 'voice.mjs', X),
    T('identity', 'identity.mjs', X),
    ...OLD.map(v => T('people with ' + v, 'people.mjs', X, `--old=${lab(v)}`)),
    T('firstrun', 'firstrun.mjs', path.resolve(exe)),
    T('install', 'install.mjs', '--versions=0.3.1,0.4.0,0.4.1'),
  ].filter(t => !only || only.some(o => t.name.startsWith(o)));
execFileSync(process.execPath, ['scripts/build-web.mjs'], { stdio: 'inherit' });
let bad = 0;
for (const t of tests) {
  const a = Date.now(),
    r = spawnSync(process.execPath, [...TS, 'test/e2e/' + t.file, ...t.args, '--built'], {
      encoding: 'utf8',
      timeout: 15 * 60e3,
      maxBuffer: 1 << 28,
    }),
    text = r.stdout + r.stderr,
    sum = text.match(/(\d+) passed, (\d+) failed/);
  fs.writeFileSync(path.join(out, t.name.replace(/\W+/g, '-') + '.txt'), text);
  const ok = sum && sum[2] === '0';
  if (!ok) bad++;
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${t.name.padEnd(24)} ${(sum?.[0] ?? 'no result').padEnd(22)} ${Math.round((Date.now() - a) / 1000)} s`,
  );
  if (!ok)
    for (const l of text
      .split('\n')
      .filter(l => /^\s*FAIL|^ABORT/.test(l))
      .slice(0, 5))
      console.log('       ' + l.slice(0, 200));
}
console.log(bad ? `${bad} of ${tests.length} failed, details in ${out}` : `all ${tests.length} passed`);
process.exit(bad ? 1 : 0);
