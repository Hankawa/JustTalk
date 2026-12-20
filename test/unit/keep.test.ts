// "Keep my account" (net/keep.ts, server/keep.ts, docs/research/33-first-join.md): only ciphertext on the server, only its maker writes it, the key
// stays with the person; a card restored from it goes on writing the same box. Examples invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Keep, keepRoutes, PIECE, DAYS } from '../../server/keep.ts';
import {
  boxOf,
  download,
  keepLink,
  newKey,
  openBox,
  parseKeep,
  readKept,
  remove,
  TINY_PNG,
  unwrapKey,
  upload,
  wrapKey,
} from '../../src/net/keep.ts';
import { makeIdentityCard, merge, openIdentityCard, pack } from '../../src/shared/card.ts';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'jt-keep-'));

test('the server keeps what its maker wrote, nothing about who, and lets only the maker replace or delete it', () => {
  const dir = tmp(),
    k = new Keep(dir);
  const made = k.create('1.2.3.4');
  assert.ok(!('error' in made));
  const { id, w } = made as { id: string; w: string };
  assert.match(id, /^[0-9A-Za-z_-]{24}$/);
  assert.deepEqual(k.begin(id, 'not the token', 10, 'x'), { error: 'unknown' });
  assert.deepEqual(k.begin(id, w, 3 * 1024 * 1024, 'x'), { error: 'size' });
  const b = Buffer.alloc(PIECE + 100, 7);
  assert.deepEqual(k.begin(id, w, b.length, 'x'), { n: 2 });
  assert.equal(k.put(id, w, 1, b.subarray(PIECE)), 'ok');
  assert.equal(k.put(id, w, 0, b.subarray(0, 10)), 'piece');
  assert.equal(k.put(id, w, 0, b.subarray(0, PIECE)), 'done');
  assert.deepEqual(fs.readFileSync(path.join(dir, id)), b);
  const meta = JSON.parse(fs.readFileSync(path.join(dir, id + '.json'), 'utf8'));
  assert.deepEqual(Object.keys(meta).sort(), ['at', 's', 'w']); // a size, a time, the hash of the token: nothing else
  assert.notEqual(meta.w, w);
  // a new version replaces the old one only once it is complete
  assert.deepEqual(k.begin(id, w, 5, 'x'), { n: 1 });
  assert.deepEqual(fs.readFileSync(path.join(dir, id)), b);
  assert.equal(k.put(id, w, 0, Buffer.from('hello')), 'done');
  assert.equal(fs.readFileSync(path.join(dir, id), 'utf8'), 'hello');
  assert.equal(k.drop(id, 'nope'), false);
  assert.equal(k.drop(id, w), true);
  assert.equal(fs.readdirSync(dir).length, 0);
  k.close();
});

test('a copy nobody wrote for 400 days goes; a place never written goes after an hour; new ones are refused when full', () => {
  const dir = tmp(),
    k = new Keep(dir, 10);
  const a = k.create('a') as { id: string; w: string };
  k.begin(a.id, a.w, 20, 'a');
  k.put(a.id, a.w, 0, Buffer.alloc(20));
  assert.deepEqual(k.create('a'), { error: 'full' }); // nobody's copy is removed to make room
  const b = new Keep(tmp());
  const e = b.create('b') as { id: string };
  b.sweep(Date.now() + 2 * 3600e3);
  assert.equal(b.size, 0, 'never written');
  k.sweep(Date.now() + (DAYS - 1) * 864e5);
  assert.equal(k.size, 1);
  k.sweep(Date.now() + (DAYS + 1) * 864e5);
  assert.equal(k.size, 0);
  assert.ok(e.id);
  for (let i = 0; i < 10; i++) b.create('c');
  assert.deepEqual(b.create('c'), { error: 'slow-down' });
  k.close();
  b.close();
});

test('the box, the sealed key and the link', async () => {
  const card = new Uint8Array([1, 2, 3, 10, 4]),
    prf = crypto.getRandomValues(new Uint8Array(32)),
    k = newKey();
  assert.match(k, /^[a-hj-km-np-z2-9]{32}$/);
  const p = await wrapKey(prf, k);
  const box = openBox(boxOf(card, { p }))!;
  assert.deepEqual([...box.card], [...card]);
  assert.equal(await unwrapKey(prf, box.p!), k);
  assert.equal(await unwrapKey(crypto.getRandomValues(new Uint8Array(32)), box.p!), undefined);
  assert.equal(openBox(boxOf(card, {}))!.p, undefined);
  assert.equal(openBox(new Uint8Array([1, 2, 3])), undefined);
  const kept = { id: 'A'.repeat(24), w: 'w', k };
  const link = keepLink('https://justchat.party/', kept);
  assert.ok(link.includes('#keep/'), 'the key is after the #, which no server sees');
  assert.deepEqual(parseKeep(link), { id: kept.id, k });
  assert.equal(parseKeep('https://justchat.party/keep/' + kept.id + '/' + k), undefined);
  assert.equal(readKept({ id: 'short', w: 'w', k }), undefined);
  assert.deepEqual(readKept({ ...kept, at: 5, x: 1 }), { ...kept, at: 5 });
});

test('through the routes: made, written in pieces, read, deleted; counted without any id', async () => {
  const dir = tmp(),
    k = new Keep(dir),
    counts: string[] = [];
  const srv = http.createServer(async (q, r) => {
    const p = new URL(q.url ?? '/', 'http://x').pathname;
    if (!(await keepRoutes(k, q, r, p, '127.0.0.1', c => counts.push(c)))) r.end();
  });
  await new Promise<void>(ok => srv.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${(srv.address() as any).port}/`;
  const made = await upload(base, undefined, new Uint8Array(0));
  assert.equal(typeof made, 'object');
  const b = Uint8Array.from({ length: 3 * PIECE + 5 }, (_, i) => (i * 7919) % 251);
  assert.deepEqual(await upload(base, made as any, b), made);
  assert.deepEqual(await download(base, (made as any).id), b);
  assert.equal(await upload(base, { id: (made as any).id, w: 'wrong' }, b), 'gone');
  assert.equal(await remove(base, made as any), true);
  assert.equal(await download(base, (made as any).id), 'gone');
  assert.deepEqual(counts, ['keep.made', 'keep.write', 'keep.read', 'keep.gone']);
  srv.close();
  k.close();
});

test('a card made for keeping carries `keep`, so that the restored device goes on writing; merging keeps the one already here', async () => {
  const sk = 'ab'.repeat(32),
    keep = { id: 'B'.repeat(24), w: 'w', k: newKey() },
    db = { sk, name: 'Ana', keep, friends: [], groups: [{ secret: 'g1', name: 'Weekend', members: [] }] };
  const card = await makeIdentityCard(TINY_PNG, { db: pack(db, false) }, keep.k);
  const j = await openIdentityCard(card, keep.k);
  assert.deepEqual(j.db.keep, keep);
  assert.deepEqual(merge({ sk: 'cd'.repeat(32), name: 'Panda', onboarded: true }, j.db, false).keep, keep);
  const other = { ...keep, id: 'C'.repeat(24) };
  assert.deepEqual(merge({ ...db, keep: other }, j.db, true).keep, other);
  assert.deepEqual(merge({ sk, name: 'Ana' }, j.db, true).keep, keep);
});
