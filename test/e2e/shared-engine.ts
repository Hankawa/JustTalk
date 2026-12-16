import fs from 'node:fs';
import { makeEngine } from '../engine/harness.ts';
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
