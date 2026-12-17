// Writes one knowledge file and its line in the index. A source that suddenly gives much less is broken today, not smaller: yesterday's file stays.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import type { LexiconIndex, Shard } from '../../src/shared/lexicon.ts';

export function write(dir: string, s: Shard, n: number, index: LexiconIndex) {
  const f = path.join(dir, s.id + '.json.gz'),
    old = index.shards[s.id];
  if (old && n < old.n * 0.6) {
    console.log(new Date().toISOString().slice(11, 19), s.id, 'kept yesterday:', n, 'instead of', old.n);
    return;
  }
  const body = zlib.gzipSync(JSON.stringify(s), { level: 9 });
  fs.writeFileSync(f + '.tmp', body);
  fs.renameSync(f + '.tmp', f);
  index.shards[s.id] = {
    hash: createHash('sha256').update(body).digest('hex').slice(0, 16),
    size: body.length,
    n,
    made: s.made,
  };
}
