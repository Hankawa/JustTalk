// Builds the Windows installer and the files the updater needs, into release/.
//   node scripts/dist.mjs                          the real one
//   node scripts/dist.mjs --lab [--as 0.2.2]       a separate "JustChat Lab" for trying installation and updates next to a normal JustChat
import { execFileSync } from 'node:child_process';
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
