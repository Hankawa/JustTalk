// The GitHub release of a version: the same installer, blockmap and latest.yml that deploy.mjs --installer put on justchat.party, with the release
// notes as its text. Programs before 0.4.0 still look for updates there, and its releases page is where many people find the history.
//   node scripts/github-release.mjs             creates the release of the version in package.json, or completes it (missing files, "Latest")
//   node scripts/github-release.mjs --dry-run   checks everything and prints what it would run, changes nothing
// Run it in the release tree (scripts/release-tree.mjs) after deploy.mjs --installer, which ends with it. Publishing it is releasing: only when the
// owner says so, as for the installer. It never overwrites or deletes anything on GitHub: a file there that differs from the one here stops it.
// It does not read the feed on justchat.party: every request for latest.yml there counts as an update check (server/downloads.ts).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mustBeClean } from './clean.mjs';

const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(),
  git = (...a) => run('git', a),
  shown = args => ['gh', ...args].map(a => (/[\s"]/.test(a) ? `"${a.replaceAll('"', '\\"')}"` : a)).join(' '),
  semver = v => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v)?.slice(1).map(Number),
  newer = (a, b) => {
    for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
    return false;
  };

/** The files of a version, as they lie in the release tree. */
export const filesOf = version => {
  const exe = `JustChat-Setup-${version}.exe`;
  return [exe, exe + '.blockmap', 'latest.yml'].map(f => path.join('release', f).replaceAll('\\', '/'));
};

/** What to run by hand when this script cannot. */
export const manual = version =>
  `node scripts/github-release.mjs --dry-run   (then without --dry-run), or, if there is no release v${version} yet:\n  ` +
  shown(createArgs(version, null, true));

const createArgs = (version, repo, latest) => [
  'release',
  'create',
  'v' + version,
  ...(repo ? ['--repo', repo] : []),
  '--verify-tag',
  '--title',
  `JustChat ${version}`,
  '--notes-file',
  `release-notes/${version}.md`,
  latest ? '--latest' : '--latest=false',
  ...filesOf(version),
];

/** Everything that can be checked without GitHub's API: a clean tree at the tag, the same tag on origin, the notes, and latest.yml describing
 *  exactly this installer. Throws with every problem at once. */
export function checkLocal() {
  const version = JSON.parse(fs.readFileSync('package.json', 'utf8')).version,
    tag = 'v' + version,
    problems = [];
  mustBeClean('The GitHub release');
  const head = git('rev-parse', 'HEAD'),
    remote = git('ls-remote', '--tags', 'origin', `refs/tags/${tag}`, `refs/tags/${tag}^{}`)
      .split('\n')
      .filter(Boolean)
      .map(l => l.split(/\s+/)),
    // an annotated tag is listed twice; the ^{} line is the commit it points at
    onOrigin = (remote.find(([, r]) => r.endsWith('^{}')) ?? remote[0])?.[0];
  if (!onOrigin) problems.push(`${tag} is not on origin: git push origin ${tag}`);
  else if (onOrigin !== head)
    problems.push(`${tag} on origin is ${onOrigin.slice(0, 7)}, this tree is ${head.slice(0, 7)}`);
  const notes = `release-notes/${version}.md`;
  if (!fs.existsSync(notes)) problems.push(`${notes} is missing`);
  else if (!fs.readFileSync(notes, 'utf8').trim()) problems.push(`${notes} is empty`);
  const files = filesOf(version),
    missing = files.filter(f => !fs.existsSync(f));
  if (missing.length) problems.push(`missing: ${missing.join(', ')} (npm run dist)`);
  const sums = {};
  if (!missing.length) {
    for (const f of files) {
      const b = fs.readFileSync(f);
      sums[f] = {
        size: b.length,
        sha256: createHash('sha256').update(b).digest('hex'),
        sha512: f.endsWith('.exe') ? createHash('sha512').update(b).digest('base64') : undefined,
      };
    }
    const exe = path.basename(files[0]),
      yml = fs.readFileSync(files[2], 'utf8'),
      top = key => yml.match(new RegExp(`^${key}:\\s*'?([^'\\s]+)'?\\s*$`, 'm'))?.[1],
      urls = [...yml.matchAll(/^\s*-\s*url:\s*(\S+)\s*$/gm)].map(m => m[1]),
      shas = [...yml.matchAll(/^\s*sha512:\s*(\S+)\s*$/gm)].map(m => m[1]),
      sizes = [...yml.matchAll(/^\s+size:\s*(\d+)\s*$/gm)].map(m => +m[1]),
      { size, sha512 } = sums[files[0]];
    if (top('version') !== version) problems.push(`latest.yml is for ${top('version')}, not ${version}`);
    if (top('path') !== exe || urls.length !== 1 || urls[0] !== exe)
      problems.push(
        `latest.yml names ${[top('path'), ...urls].join(', ')}, not only ${exe} (a feed rewritten for R2?)`,
      );
    if (!shas.length || shas.some(s => s !== sha512)) problems.push(`latest.yml has another sha512 than ${exe}`);
    if (sizes.length !== 1 || sizes[0] !== size)
      problems.push(`latest.yml gives the size ${sizes.join(', ')}, ${exe} has ${size}`);
  }
  let repo;
  try {
    repo = /github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/.exec(git('remote', 'get-url', 'origin'))?.[1];
  } catch {
    /* no origin: said below */
  }
  if (!repo) problems.push('origin is not a GitHub repository');
  if (problems.length) throw new Error('the release is not consistent:\n  - ' + problems.join('\n  - '));
  return { version, tag, repo, notes, files, sums };
}

/** What GitHub has, and what is to be done so that it has the release of this version complete. Changes nothing. */
export function plan(local, gh = args => run('gh', args)) {
  const { version, tag, repo, notes, files, sums } = local;
  let release = null;
  try {
    release = JSON.parse(
      gh(['release', 'view', tag, '--repo', repo, '--json', 'tagName,name,isDraft,isPrerelease,assets,body,url']),
    );
  } catch (e) {
    if (!/release not found/i.test(String(e.stderr)))
      throw new Error(`gh could not look at ${tag}: ${String(e.stderr || e.message).trim()}`);
  }
  const list = JSON.parse(
      gh(['release', 'list', '--repo', repo, '--limit', '200', '--json', 'tagName,isLatest,isDraft,isPrerelease']),
    ),
    latest = list.find(r => r.isLatest)?.tagName,
    higher = list
      .filter(r => !r.isDraft && !r.isPrerelease && semver(r.tagName) && newer(semver(r.tagName), semver(version)))
      .map(r => r.tagName),
    highest = !higher.length,
    actions = [],
    notices = [],
    problems = [], // files that differ: nothing is changed
    byHand = []; // what this script leaves to a person
  // a draft is not always found by its tag; creating beside it would make a second release of the same version
  const unseen = list.filter(r => r.tagName === tag);
  if (!release && unseen.length) {
    byHand.push(
      `the list has ${unseen.length} release(s) of ${tag} (draft: ${unseen.map(r => r.isDraft)}) that gh could not open: look on GitHub`,
    );
    return { release, latest, actions, notices, problems, byHand, done: false };
  }
  if (!release) {
    actions.push({ why: `create ${tag} with its three files`, args: createArgs(version, repo, highest) });
    if (!highest) notices.push(`${higher.join(', ')} is newer: ${tag} will not be marked Latest`);
    return { release, latest, actions, notices, problems, byHand, done: false };
  }
  const missing = [];
  for (const f of files) {
    const name = path.basename(f),
      a = release.assets.find(x => x.name === name),
      mine = sums[f];
    if (!a) missing.push(f);
    else if (a.state !== 'uploaded')
      problems.push(`${name} on GitHub is "${a.state}", not uploaded: remove it there by hand, then run this again`);
    else if (a.size !== mine.size) problems.push(`${name} on GitHub has ${a.size} bytes, here ${mine.size}`);
    else if (a.digest && a.digest !== 'sha256:' + mine.sha256)
      problems.push(`${name} on GitHub is another file (${a.digest}, here sha256:${mine.sha256})`);
  }
  const extra = release.assets.map(a => a.name).filter(n => !files.some(f => path.basename(f) === n));
  if (extra.length) notices.push(`also on the release, left as they are: ${extra.join(', ')}`);
  if (release.name !== `JustChat ${version}`) notices.push(`its title is "${release.name}", left as it is`);
  if (release.body.trim() !== fs.readFileSync(notes, 'utf8').trim())
    notices.push(`its text differs from ${notes}, left as it is`);
  if (missing.length)
    actions.push({
      why: `upload what is missing: ${missing.map(f => path.basename(f)).join(', ')}`,
      args: ['release', 'upload', tag, '--repo', repo, ...missing],
    });
  const hidden = release.isDraft ? 'a draft' : release.isPrerelease ? 'a pre-release' : null;
  if (hidden)
    byHand.push(
      `${tag} is ${hidden}; this script does not publish it. When it should be: gh release edit ${tag} --repo ${repo} --draft=false --prerelease=false${highest ? ' --latest' : ''}`,
    );
  else if (latest !== tag) {
    if (highest)
      actions.push({
        why: `mark ${tag} Latest (now ${latest ?? 'none'})`,
        args: ['release', 'edit', tag, '--repo', repo, '--latest'],
      });
    else notices.push(`${higher.join(', ')} is newer (Latest: ${latest ?? 'none'}): ${tag} is not marked Latest`);
  }
  return {
    release,
    latest,
    actions,
    notices,
    problems,
    byHand,
    done: !actions.length && !problems.length && !byHand.length,
  };
}

/** Checks, then creates or completes the GitHub release, then looks again. Throws when something is wrong or remains to be done by hand. */
export function githubRelease({ dryRun = false, log = console.log } = {}) {
  const local = checkLocal(),
    p = plan(local);
  log(
    `GitHub ${local.repo} ${local.tag}: ${p.release ? `release exists (${p.release.url})` : 'no release yet'}; Latest is ${p.latest ?? 'none'}`,
  );
  for (const n of p.notices) log('  note: ' + n);
  // a file that differs is never replaced: which of the two is right is for a person to find out
  if (p.problems.length) throw new Error(`the GitHub release was not changed:\n  - ${p.problems.join('\n  - ')}`);
  if (p.done) {
    log('  assets complete, nothing to do');
    return p;
  }
  for (const a of p.actions) {
    log(`  ${dryRun ? 'would run' : 'running'}: ${shown(a.args)}\n    (${a.why})`);
    if (!dryRun) execFileSync('gh', a.args, { stdio: 'inherit' });
  }
  if (dryRun) {
    if (p.byHand.length) log('  and then by hand:\n  - ' + p.byHand.join('\n  - '));
    return p;
  }
  const after = plan(local);
  if (!after.done)
    throw new Error(
      `the GitHub release is still not complete:\n  - ${[...after.problems, ...after.byHand, ...after.actions.map(a => 'to do: ' + shown(a.args))].join('\n  - ')}`,
    );
  log(`  done: ${after.release.url}`);
  return after;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const flags = process.argv.slice(2);
  if (flags.some(f => f !== '--dry-run')) {
    console.log('usage: node scripts/github-release.mjs [--dry-run]   (in the release tree)');
    process.exit(2);
  }
  try {
    // a dry run that finds something left to a person says so in its exit code too
    if (githubRelease({ dryRun: flags.includes('--dry-run') }).byHand.length) process.exit(1);
  } catch (e) {
    const version = fs.existsSync('package.json')
      ? JSON.parse(fs.readFileSync('package.json', 'utf8')).version
      : '<version>';
    console.error(`\n${e.message}\n\nBy hand, when that is solved:\n  ${manual(version)}`);
    process.exit(1);
  }
}
