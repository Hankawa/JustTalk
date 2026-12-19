// Keeps what is not ours to publish out of the public repository: internal research
// notes (marked JUSTCHAT-INTERNAL), anything under .lab, new model weights or datasets,
// and keys. AGENTS.md, "Openness" explains the rules.
//
//   node scripts/guard.mjs commit   staged files (pre-commit hook)
//   node scripts/guard.mjs push     commits about to be pushed (pre-push hook, refs on stdin)
//   node scripts/guard.mjs all      every tracked file (npm run check, CI)
//   node scripts/guard.mjs install  use .githooks for this clone
//
// A file the owner decided to publish anyway: JT_GUARD_ALLOW=path[,path] for that one command.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const git = (...a) => execFileSync('git', a, { encoding: 'buffer', maxBuffer: 1 << 30 });
const text = (...a) => git(...a).toString('utf8');
const lines = s => s.split('\n').filter(Boolean);

const MARK = /^[\s#/*<!\-;%]*JUSTCHAT-INTERNAL\b/m;
const SECRETS = [
  /\bsk-[A-Za-z0-9_-]{20,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bhf_[A-Za-z0-9]{30,}\b/,
  /\bghp_[A-Za-z0-9]{30,}\b/,
];
// Weights and datasets: new ones are research assets until the owner decides (AGENTS.md).
const WEIGHTS = /\.(gguf|safetensors|pt|pth|ckpt|bin|onnx|npz|jsonl|parquet|arrow)$/i;
const allowed = new Set(
  (process.env.JT_GUARD_ALLOW || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean),
);

const problems = [];
function inspect(path, read, added) {
  if (allowed.has(path)) return;
  if (path === '.lab' || path.startsWith('.lab/')) problems.push(`${path}: .lab is internal`);
  if (added && WEIGHTS.test(path)) problems.push(`${path}: new model weights or dataset`);
  const buf = read();
  if (!buf || buf.includes(0)) return;
  const s = buf.toString('utf8');
  if (MARK.test(s)) problems.push(`${path}: marked JUSTCHAT-INTERNAL`);
  for (const re of SECRETS) if (re.test(s)) problems.push(`${path}: looks like a key (${re.source.slice(0, 12)}…)`);
}

const mode = process.argv[2] || 'all';
if (mode === 'install') {
  try {
    git('config', 'core.hooksPath', '.githooks');
  } catch {
    // not a git checkout (e.g. an unpacked source archive): nothing to install
  }
  process.exit(0);
}

// `--name-status -z` output: status, (old path for renames and copies,) path
function each(out, fn) {
  const parts = out.split('\0').filter(Boolean);
  for (let i = 0; i < parts.length;) {
    const st = parts[i++];
    if (st.startsWith('R') || st.startsWith('C')) i++;
    fn(parts[i++], st[0] !== 'M');
  }
}

if (mode === 'commit') {
  each(text('diff', '--cached', '--name-status', '--diff-filter=ACMR', '-z'), (path, added) =>
    inspect(path, () => git('show', `:${path}`), added),
  );
} else if (mode === 'push') {
  const ZERO = /^0+$/;
  let input = '';
  try {
    input = readFileSync(0, 'utf8');
  } catch {
    // no refs on stdin
  }
  for (const row of lines(input)) {
    const [, local] = row.split(' ');
    if (!local || ZERO.test(local)) continue; // deleting a remote ref publishes nothing
    // every commit, not only the tip: history is published too
    for (const c of lines(text('rev-list', local, '--not', '--remotes'))) {
      each(
        text('diff-tree', '--no-commit-id', '-r', '--root', '--name-status', '--diff-filter=ACMR', '-z', c),
        (path, added) => inspect(path, () => git('show', `${c}:${path}`), added),
      );
    }
  }
} else {
  const read = path => {
    try {
      return readFileSync(path);
    } catch {
      return null; // deleted in the working tree
    }
  };
  for (const path of lines(text('ls-files'))) inspect(path, () => read(path), false);
}

if (problems.length) {
  const uniq = [...new Set(problems)];
  console.error('guard: not for the public repository:\n  ' + uniq.join('\n  '));
  console.error(
    'Internal research belongs in .lab/internal (AGENTS.md, "Openness"). If the owner decided to publish it, ' +
      'repeat the command with JT_GUARD_ALLOW=<path,...> and record the decision in .lab/internal/RELEASES.md.',
  );
  process.exit(1);
}
