import { test } from 'node:test';
import assert from 'node:assert/strict';
import { acceptable, MAX_BYTES, pictureHash, Pictures, toB64 } from '../../src/net/pictures.ts';
import { checkMessage, inventory, KEEP, merge, missing, signMessage } from '../../src/net/groupchat.ts';
import { generateSecretKey, getPublicKey, token } from '../../src/net/crypto.ts';

const webp = (n: number, seed = 1) => {
  const b = new Uint8Array(n).map((_, i) => (i * 31 + seed * 7) & 255);
  b.set(
    [...'RIFF'].map(c => c.charCodeAt(0)),
    0,
  );
  b.set(
    [...'WEBPVP8 '].map(c => c.charCodeAt(0)),
    8,
  );
  return b;
};
/** Two people joined by a wire that can lose or alter messages. */
function pair(o: { trusted?: boolean; alter?: (m: any) => any } = {}) {
  let t = 0;
  const disk: Record<string, Map<string, Uint8Array>> = { a: new Map(), b: new Map() };
  const sent: any[] = [];
  const mk = (me: 'a' | 'b', peer: () => Pictures) =>
    new Pictures(
      {
        send: (_to, m) => {
          const x = o.alter ? o.alter(m) : m;
          sent.push([me, x]);
          if (x) queueMicrotask(() => peer().handle(me, JSON.parse(JSON.stringify(x))));
        },
        has: h => disk[me].has(h),
        load: async h => disk[me].get(h),
        save: (h, b) => void disk[me].set(h, b),
        trusted: () => o.trusted ?? true,
        member: g => g === 'proof',
        offers: () => true,
      },
      () => t,
    );
  const a: Pictures = mk('a', () => b);
  const b: Pictures = mk('b', () => a);
  return { a, b, disk, sent, wait: (ms: number) => (t += ms), settle: () => new Promise(r => setTimeout(r, 20)) };
}
test('a picture is fetched once and arrives intact', async () => {
  const p = pair();
  const pic = webp(15_000);
  const h = pictureHash(pic);
  p.disk.a.set(h, pic);
  p.b.want('a', h);
  p.b.want('a', h);
  await p.settle();
  assert.deepEqual(p.disk.b.get(h), pic);
  assert.equal(p.sent.filter(([, m]) => m.t === 'pic?').length, 1);
  p.b.want('a', h);
  await p.settle();
  assert.equal(p.sent.filter(([, m]) => m.t === 'pic?').length, 1, 'nothing is asked for twice once it is here');
});
test('a tampered picture is refused and can be asked for again later', async () => {
  let bad = true;
  const p = pair({ alter: m => (bad && m.t === 'pic' && m.i === 1 ? { ...m, d: toB64(new Uint8Array(6144)) } : m) });
  const pic = webp(15_000);
  const h = pictureHash(pic);
  p.disk.a.set(h, pic);
  p.b.want('a', h);
  await p.settle();
  assert.equal(p.disk.b.size, 0);
  bad = false;
  p.b.want('a', h);
  await p.settle();
  assert.equal(p.disk.b.size, 0, 'not at once');
  p.wait(60_000);
  p.b.want('a', h);
  await p.settle();
  assert.equal(p.disk.b.size, 1);
});
test('strangers get nothing, and nobody can push pictures we did not ask for', async () => {
  const p = pair({ trusted: false });
  const pic = webp(9_000);
  const h = pictureHash(pic);
  p.disk.a.set(h, pic);
  p.b.want('a', h);
  await p.settle();
  assert.equal(p.disk.b.size, 0);
  const q = pair();
  assert.ok(q.b.handle('a', { t: 'pic', h, i: 0, n: 1, d: toB64(webp(3000)) }));
  assert.equal(q.disk.b.size, 0);
  assert.equal(q.b.handle('a', { t: 'dm' }), false);
});
test('only small still WebP images are acceptable', () => {
  assert.ok(acceptable(webp(5000)));
  assert.ok(!acceptable(webp(MAX_BYTES + 1)));
  const png = webp(5000);
  png[0] = 0x89;
  assert.ok(!acceptable(png));
  const moving = webp(5000);
  moving.set(
    [...'VP8X'].map(c => c.charCodeAt(0)),
    12,
  );
  moving[20] = 2;
  assert.ok(!acceptable(moving));
});
test('group messages are signed for one group and one author', () => {
  const s = token(20);
  const sk = generateSecretKey();
  const m = signMessage(s, sk, 'こんばんは', 1_700_000_000_123);
  assert.equal(checkMessage(s, m)?.who, getPublicKey(sk));
  assert.equal(checkMessage(s, m)?.at, 1_700_000_000_123);
  for (const bad of [
    { ...m, text: 'x' },
    { ...m, at: m.at + 1 },
    { ...m, who: getPublicKey(generateSecretKey()) },
    { ...m, text: '' },
    null,
    5,
  ])
    assert.equal(checkMessage(s, bad), undefined);
  assert.equal(checkMessage(token(20), m), undefined, 'cannot be moved to another group');
  assert.equal(checkMessage(s, signMessage(s, sk, 'later', Date.now() + 3600e3)), undefined, 'not from the future');
});
test('someone who was away gets exactly what they missed', () => {
  const s = token(20);
  const sk = generateSecretKey();
  const all = Array.from({ length: 10 }, (_, i) => signMessage(s, sk, 'm' + i, 1e12 + i * 1000));
  const mine = merge([], [all[2], all[0], all[1]]);
  assert.deepEqual(
    mine.map(m => m.text),
    ['m0', 'm1', 'm2'],
  );
  const got = missing(all, inventory(mine));
  assert.deepEqual(
    got.map(m => m.text),
    ['m3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9'],
  );
  assert.ok(!('out' in got[0]));
  const full = merge(mine, got);
  assert.deepEqual(
    full.map(m => m.text),
    all.map(m => m.text),
  );
  assert.equal(merge(full, got), full, 'nothing new, nothing changes');
  const long = merge(
    [],
    Array.from({ length: KEEP + 20 }, (_, i) => ({ ...all[0], id: String(i), at: i })),
  );
  assert.equal(long.length, KEEP);
  assert.equal(long[0].at, 20);
});
test('a hand-over never exceeds one message', () => {
  const s = token(20);
  const sk = generateSecretKey();
  const big = Array.from({ length: 20 }, (_, i) => signMessage(s, sk, '长'.repeat(3000), 1e12 + i));
  const got = missing(big, []);
  assert.ok(got.length > 3 && JSON.stringify(got).length < 60_000);
  assert.equal(got.at(-1)!.id, big.at(-1)!.id, 'the newest come first when there is too much');
});

test('a member of the same group gets the picture before we have met, others do not', async () => {
  const p = pair({ trusted: false });
  const pic = webp(8_000);
  const h = pictureHash(pic);
  p.disk.a.set(h, pic);
  p.b.want('a', h, 'guess');
  await p.settle();
  assert.ok(!p.disk.b.has(h));
  p.wait(60_000);
  p.b.want('a', h, 'proof');
  await p.settle();
  assert.ok(p.disk.b.has(h));
});
test('a picture in a group message: signed with the message, up to 200 KB, only when asked for as one', async () => {
  const s = token(32),
    sk = generateSecretKey(),
    pic = webp(150_000, 3),
    h = pictureHash(pic);
  const m = signMessage(s, sk, '', 1_700_000_000_000, 'voice', h);
  assert.equal(checkMessage(s, JSON.parse(JSON.stringify(m)))?.p, h, 'a picture alone is a message');
  assert.equal(checkMessage(s, { ...m, p: pictureHash(webp(150_000, 4)) }), undefined, 'nobody can swap the picture');
  assert.equal(checkMessage(s, { ...signMessage(s, sk, 'hi'), p: 'nope' }), undefined);
  assert.equal(checkMessage(s, signMessage(s, sk, 'plain'))?.p, undefined, 'messages without one are as before');
  assert.equal(checkMessage(s, { ...m, text: '', p: undefined }), undefined, 'empty without a picture');
  const p = pair();
  p.disk.a.set(h, pic);
  p.b.want('a', h);
  await p.settle();
  assert.equal(p.disk.b.has(h), false, 'a profile picture is never this large');
  p.wait(60_000);
  p.b.want('a', h, 'proof', true);
  await p.settle();
  assert.deepEqual(p.disk.b.get(h), pic);
  assert.equal(acceptable(webp(210_000), 200 * 1024), false);
  assert.equal(toB64(pic).length > 150_000, true, 'long pictures encode without overflowing');
});
