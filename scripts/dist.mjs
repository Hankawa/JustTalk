// Builds the Windows installer and the files the updater needs, into release/.
//   node scripts/dist.mjs                          the real one
//   node scripts/dist.mjs --lab [--as 0.2.2]       a separate "JustChat Lab" for trying installation and updates next to a normal JustChat
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import { mustBeClean } from './clean.mjs';
const lab = process.argv.includes('--lab'),
  as = process.argv[process.argv.indexOf('--as') + 1],
  version = lab && process.argv.includes('--as') ? as : JSON.parse(fs.readFileSync('package.json', 'utf8')).version,
  notes = `release-notes/${version}.md`,
  oldest = fs.readFileSync('src/shared/compat.ts', 'utf8').match(/OLDEST = '([\d.]+)'/)[1],
  run = (...a) => execFileSync(process.execPath, a, { stdio: 'inherit' });
if (!lab && !fs.existsSync(notes)) throw new Error(`write ${notes} first: it is shown to everybody who updates`);
if (!lab) mustBeClean('The installer');
if (!fs.existsSync('resources/native/audio/audiocpp_server.exe')) throw new Error('run "npm run native" first');
// electron-builder packs what npm reports as the production tree. Through the release tree's linked node_modules npm once reported
// electron-updater's dependencies missing (its hidden lockfile had gone stale), and 0.7.3 and 0.7.4 shipped without them.
try {
  execSync('npm ls --omit=dev --all', { stdio: 'pipe' });
} catch (e) {
  throw new Error(
    `npm sees a broken production tree here, and the installer would lack what it lists:\n${String(e.stdout).slice(-1500)}\n` +
      'run "npm install" in the main working tree (whose node_modules this one links to), then build again',
  );
}
run('scripts/licenses.mjs');
run('scripts/build.mjs', '--prod');
run(
  'node_modules/electron-builder/cli.js',
  '--win',
  'nsis',
  '--publish',
  'never',
  `-c.releaseInfo.vendor.oldest=${oldest}`,
  ...(fs.existsSync(notes) ? [`-c.releaseInfo.releaseNotesFile=${notes}`] : []),
  ...(lab
    ? [
        '-c.appId=app.justtalk.lab',
        '-c.productName=JustChat Lab',
        `-c.extraMetadata.version=${version}`,
        '-c.extraMetadata.name=justtalk-lab',
        '-c.extraMetadata.productName=JustChat Lab',
        `-c.directories.output=.lab/lab-release/${version}`,
        '-c.nsis.artifactName=JustChat-Lab-${version}.${ext}',
      ]
    : []),
);
// nothing is published that has not been opened and started (0.7.5)
run('scripts/check-package.mjs', lab ? `.lab/lab-release/${version}` : 'release');
