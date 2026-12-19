import fs from 'node:fs';
import { makeEngine } from '../engine/harness.ts';
// Writes the model servers' ports and access tokens to the file given by shared-engine.mjs (in .lab, git-ignored).
if (!process.argv[2]) {
  console.error('usage: shared-engine.ts <file for ports and tokens> [device]');
  process.exit(2);
}
const e = makeEngine((process.argv[3] as any) ?? 'auto', 'shared') as any;
await e.start();
const s = (x: any) => ({ port: x.port, token: x.token });
fs.writeFileSync(process.argv[2] + '.t', JSON.stringify({ ear: s(e.ear), mind: s(e.mind), mouth: s(e.mouth) }));
fs.renameSync(process.argv[2] + '.t', process.argv[2]);
process.stdin.resume();
process.stdin.on('end', async () => {
  await e.stop();
  process.exit(0);
});
