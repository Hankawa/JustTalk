// Game names from a real call (.lab/realtalk/en-gb-1.json, not in git), translated through the engine with and without the server's games file.
//   node --experimental-strip-types test/engine/realgames.ts <games.json or games.json.gz>
// expect/avoid were set by the developer: a direction, not a rate.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { LAB, makeEngine } from './harness.ts';
import type { Shard } from '../../src/shared/lexicon.ts';

const f = process.argv[2] ?? path.join(LAB, 'lexicon/games.json.gz');
const raw = fs.readFileSync(f);
const games: Shard = JSON.parse((f.endsWith('.gz') ? zlib.gunzipSync(raw) : raw).toString());
const { lines } = JSON.parse(fs.readFileSync(path.join(LAB, 'realtalk/en-gb-1.json'), 'utf8'));
const e = makeEngine('auto', 'realgames') as any;
await e.start(['translate']);
await e.setLore({ people: [], words: [], about: '', langs: ['zh', 'en'] });
const has = (s: string, w: string) => s.toLowerCase().includes(w.toLowerCase());
const ok = (l: any, s: string) =>
  l.expect.every((any: string[]) => any.some(w => has(s, w))) && !(l.avoid ?? []).some((w: string) => has(s, w));
const score = [0, 0];
for (const l of lines) {
  const out: string[] = [];
  for (const known of [false, true]) {
    e.setKnown(known ? [games] : [], []);
    const s = await e.translate(l.text, l.to, {
      src: l.src,
      context: l.context?.map((text: string) => ({ who: 'E1', text })),
    });
    out.push(s);
    if (ok(l, s)) score[+known]++;
  }
  console.log(`${ok(l, out[0]) ? '+' : '-'}${ok(l, out[1]) ? '+' : '-'} ${l.text}\n     ${out[0]}\n     ${out[1]}`);
}
console.log(`\n${lines.length} lines: without ${score[0]}, with games ${score[1]}`);
await e.stop?.();
process.exit(0);
