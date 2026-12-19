// A clean folder for building and publishing a release: exactly the tagged commit, nothing that another session is still working on. Several sessions
// often work in the main folder at once, and a build takes whatever lies there (0.6.8 once carried another session's unfinished file onto the web).
//   node scripts/release-tree.mjs [tag]     makes or updates ../JustTalk-release at the tag (default: the newest v* tag), then says what to run there
// What git does not hold is linked from this folder, never copied or deleted: node_modules, the native programs (resources/native, native/vcrt) and
// the licence texts of the native sources (.lab/src). The R2 keys file is copied, as deploy.mjs --installer reads it from its own folder.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..'),
  TREE = path.join(path.dirname(ROOT), 'JustTalk-release'),
  git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim(),
  tag = process.argv[2] ?? git('describe', '--tags', '--abbrev=0', '--match', 'v*');
if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw new Error('a tag like v0.6.9, not ' + tag);
if (!fs.existsSync(TREE))
  execFileSync('git', ['worktree', 'add', '--detach', TREE, tag], { cwd: ROOT, stdio: 'inherit' });
else {
  const dirty = execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], {
    cwd: TREE,
    encoding: 'utf8',
  }).trim();
  if (dirty) throw new Error(`${TREE} has changes of its own; it is only for building releases:\n${dirty}`);
  execFileSync('git', ['checkout', '--detach', '--quiet', tag], { cwd: TREE, stdio: 'inherit' });
}
/** A link to a folder of the main tree: a junction on Windows (no rights needed), a symbolic link elsewhere. */
function link(rel) {
  const from = path.join(TREE, rel),
    to = path.join(ROOT, rel);
  if (!fs.existsSync(to) || fs.existsSync(from)) return;
  fs.mkdirSync(path.dirname(from), { recursive: true });
  fs.symlinkSync(to, from, process.platform === 'win32' ? 'junction' : 'dir');
}
for (const rel of ['node_modules', 'resources/native', 'native/vcrt', '.lab/src']) link(rel);
const keys = 'JustChat-R2.env.r2.local';
if (fs.existsSync(path.join(ROOT, keys))) fs.copyFileSync(path.join(ROOT, keys), path.join(TREE, keys));
console.log(`${TREE} is at ${tag}. There:
  npm run dist                                  the installer, into its own release/
  node scripts/deploy.mjs ld                     the browser version and the server
  node scripts/deploy.mjs ld --installer         the installer, only when the owner says so
Never remove it with --force: node_modules is a link, and git would empty the original. Remove the links first (rmdir), then git worktree remove.`);
