// Test only: one set of inference servers shared by several clients on this machine, so four clients fit into one GPU.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)),
  ROOT = path.resolve(HERE, '../..');
export async function startShared(device = 'auto') {
  const file = path.join(ROOT, '.lab', 'attach.json');
  fs.rmSync(file, { force: true });
  const p = spawn(
    process.execPath,
    ['--experimental-strip-types', '--no-warnings', path.join(HERE, 'shared-engine.ts'), file, device],
    { stdio: ['pipe', 'inherit', 'inherit'] },
  );
  const t = Date.now();
  while (!fs.existsSync(file)) {
    if (p.exitCode !== null || Date.now() - t > 120000) throw new Error('shared engine failed');
    await new Promise(r => setTimeout(r, 200));
  }
  return {
    file,
    stop: () =>
      new Promise(r => {
        p.once('exit', r);
        p.stdin.end();
      }),
  };
}
