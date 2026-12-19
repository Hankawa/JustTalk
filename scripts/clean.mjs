// A release is built only from a tree that is exactly a tagged commit: nothing changed and not committed, which in a folder shared by several sessions
// may be somebody else's unfinished work. scripts/release-tree.mjs makes such a tree.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

export function mustBeClean(what) {
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim(),
    version = JSON.parse(fs.readFileSync('package.json', 'utf8')).version,
    changed = git('status', '--porcelain', '--untracked-files=no'),
    tags = git('tag', '--points-at', 'HEAD').split('\n');
  if (changed || !tags.includes('v' + version))
    throw new Error(
      `${what} is built only from a clean, tagged tree (v${version} at HEAD, nothing changed): node scripts/release-tree.mjs, then run it there.` +
        (changed ? `\nChanged here:\n${changed}` : `\nHEAD is not tagged v${version}.`),
    );
}
