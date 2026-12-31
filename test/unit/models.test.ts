import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { ModelStore, type Source } from '../../src/engine/models.ts';
import { CATALOG, type ModelFile } from '../../src/shared/catalog.ts';
import { PIECE, PIECES } from '../../src/shared/pieces.ts';

const data = randomBytes(PIECE * 5 + 12345);
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest();
PIECES.t = Array.from({ length: 6 }, (_, i) =>
  sha(data.subarray(i * PIECE, (i + 1) * PIECE))
    .subarray(0, 16)
    .toString('base64url'),
).join('');
/** A small file server that can be slow, broken, lying or hanging. */
async function serve(o: { bps?: number; bad?: boolean; status?: number; hang?: boolean; cut?: number } = {}) {
  const hits: number[] = [];
  let sent = 0;
  const s = http.createServer(async (q, r) => {
    const [, a, b] = /bytes=(\d+)-(\d+)/.exec(q.headers.range ?? '') ?? [];
    hits.push(+a);
    if (o.status) return void r.writeHead(o.status).end();
    if (o.hang) return;
    r.writeHead(206, { 'content-length': +b - +a + 1 });
    let body = data.subarray(+a, +b + 1);
    if (o.bad) body = Buffer.alloc(body.length, 7);
    for (let i = 0; i < body.length && !r.destroyed; i += 65536) {
      r.write(body.subarray(i, i + 65536));
      sent += 65536;
      if (o.cut && sent > o.cut) return void r.destroy();
      if (o.bps) await new Promise(f => setTimeout(f, (65536 / o.bps!) * 1000));
    }
    r.end();
  });
  await new Promise<void>(f => s.listen(0, '127.0.0.1', f));
  return {
    url: `http://127.0.0.1:${(s.address() as any).port}/x`,
    hits,
    sent: () => sent,
    stop: () => (s.closeAllConnections(), s.close()),
  };
}
const file = (urls: string[]): ModelFile => ({
  id: 't',
  stage: 'hear',
  file: 't.gguf',
  bytes: data.length,
  sha256: sha(data).toString('hex'),
  urls,
  title: '',
  source: '',
  license: '',
});
const store = (urls: string[], dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-m-'))) => ({
  dir,
  s: new ModelStore(dir, () => {}, { catalog: [file(urls)] }),
});
const whole = (dir: string) => assert.ok(fs.readFileSync(path.join(dir, 't.gguf')).equals(data));

test('every model has a hash for each of its pieces and two independent sources', () => {
  for (const m of CATALOG) {
    assert.equal(PIECES[m.id].length, 22 * Math.ceil(m.bytes / PIECE), m.id);
    const hosts = new Set(m.urls.map(u => new URL(u).hostname));
    // JustChat's own weights (simultaneous interpretation) come from our server and from a release of the public repository
    if (m.stage === 'simul') assert.ok(hosts.has('justchat.party') && hosts.has('github.com'), m.id);
    else assert.ok(hosts.has('huggingface.co') && hosts.has('modelscope.cn'), m.id);
  }
});
test('a slow place is left for a fast one', async () => {
  const slow = await serve({ bps: 200e3 }),
    fast = await serve(),
    { dir, s } = store([slow.url, fast.url]),
    t = Date.now();
  await s.download('t');
  whole(dir);
  assert.ok(Date.now() - t < 20e3, 'took ' + (Date.now() - t));
  assert.ok(slow.sent() < data.length / 4);
  assert.ok(!fs.existsSync(path.join(dir, 't.gguf.part.json')));
  slow.stop();
  fast.stop();
});
test('a place that is down or lies does not matter while another works', async () => {
  for (const o of [{ status: 503 }, { bad: true }]) {
    const wrong = await serve(o),
      good = await serve(),
      { dir, s } = store([wrong.url, good.url]);
    await s.download('t');
    whole(dir);
    wrong.stop();
    good.stop();
  }
});
test('broken connections continue where they stopped', async () => {
  const x = await serve({ cut: PIECE * 1.5 }),
    { dir, s } = store([x.url]);
  await assert.rejects(
    Promise.race([s.download('t'), new Promise((_, no) => setTimeout(() => no(new Error('later')), 2500))]),
  );
  s.cancel('t');
  await new Promise(r => setTimeout(r, 1200));
  const had = s.state('t').have;
  assert.ok(had > 0, String(had));
  assert.equal(s.state('t').status, 'partial');
  x.stop();
  const good = await serve(),
    next = store([good.url], dir);
  assert.equal(next.s.state('t').have, had);
  await next.s.download('t');
  whole(dir);
  assert.ok(good.sent() <= data.length - had + 8 * 65536, `${good.sent()} of ${data.length - had}`);
  good.stop();
});
test('what 0.2.0 had downloaded is kept, except pieces that are wrong', async () => {
  const good = await serve(),
    { dir, s } = store([good.url]),
    old = Buffer.from(data.subarray(0, PIECE * 3 + 999));
  old[PIECE + 5] ^= 1;
  fs.writeFileSync(path.join(dir, 't.gguf.part'), old);
  await s.download('t');
  whole(dir);
  assert.deepEqual(
    [...new Set(good.hits)].sort((a, b) => a - b),
    [1, 3, 4, 5].map(i => i * PIECE),
  );
  good.stop();
});
test('a friend helps when the sites are down, and cannot slip in anything else', async () => {
  const down = await serve({ status: 500 }),
    { dir, s } = store([down.url]),
    friend = (bad: boolean): Source => ({
      name: bad ? 'mallory' : 'friend',
      max: 2,
      async *read(_m, from, to) {
        for (let i = from; i < to; i += 60000)
          yield bad ? randomBytes(60000) : data.subarray(i, Math.min(to, i + 60000));
      },
    }),
    id = file([]).sha256;
  s.addFriend('m', [id], friend(true));
  s.addFriend('f', [id, 'unknown'], friend(false));
  await s.download('t');
  whole(dir);
  assert.deepEqual(s.shareable(), [id]);
  assert.ok(Buffer.from((await s.readShared(id, 10, 500))!).equals(data.subarray(10, 500)));
  for (const [h, a, b] of [
    ['../../settings.json', 0, 9],
    [id, -1, 5],
    [id, 0, data.length + 1],
    [id, 0, 2 << 20],
  ] as const)
    assert.equal(await s.readShared(h, a, b), undefined);
  down.stop();
});
