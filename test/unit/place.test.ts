import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkRec,
  digest,
  found,
  manages,
  mergeRecs,
  newChannel,
  provenFounder,
  readPlace,
  voiceRoom,
  writeRec,
  type Rec,
} from '../../src/net/place.ts';
import { checkMessage, inventory, KEEP, merge, missing, signMessage } from '../../src/net/groupchat.ts';
import { generateSecretKey, getPublicKey, parseInvite, token } from '../../src/net/crypto.ts';
const person = () => {
  const sk = generateSecretKey();
  return { sk, pk: getPublicKey(sk) };
};
const ch = (name: string, kind = 'text', pos = 0) => ({ kind, name, about: '', pos });

test('the founder of a group can be proved and not be replaced', () => {
  const a = person(),
    b = person(),
    g = found(a.pk);
  assert.ok(parseInvite(g.secret), 'an ordinary secret for every version');
  assert.deepEqual(provenFounder(g.secret, g.founder), g.founder);
  assert.equal(provenFounder(g.secret, { ...g.founder, pk: b.pk }), undefined);
  assert.equal(provenFounder(g.secret, { ...g.founder, n: token(16) }), undefined);
  assert.equal(provenFounder(token(20), g.founder), undefined);
});
test('voice rooms follow from the group, and from nothing less', () => {
  const s = token(20);
  assert.equal(voiceRoom(s, ''), s);
  assert.equal(voiceRoom(s, 'abcdefgh'), voiceRoom(s, 'abcdefgh'));
  assert.notEqual(voiceRoom(s, 'abcdefgh'), voiceRoom(s, 'abcdefgj'));
  assert.ok(parseInvite(voiceRoom(s, 'abcdefgh')));
});
test('records are signed, checked and cannot be moved to another group', () => {
  const a = person(),
    { secret } = found(a.pk),
    r = writeRec(secret, a.sk, newChannel(), ch('games'));
  assert.ok(checkRec(secret, JSON.parse(JSON.stringify(r))));
  assert.equal(checkRec(token(20), r), undefined);
  assert.equal(checkRec(secret, { ...r, v: { ...r.v, name: 'other' } }), undefined);
  assert.equal(checkRec(secret, { ...r, k: 'ch:aaaaaaaa' }), undefined);
  assert.equal(checkRec(secret, { ...r, at: Date.now() + 1e9 }), undefined);
  assert.throws(() => writeRec(secret, a.sk, newChannel(), ch('  ')));
  assert.throws(() => writeRec(secret, a.sk, 'nonsense', {}));
});
test('only the founder and the people they choose change anything, unless it is open to all', () => {
  const a = person(),
    b = person(),
    c = person(),
    { secret, founder } = found(a.pk),
    k = newChannel(),
    R = (p: { sk: Uint8Array }, k: string, v: unknown, at: number) => writeRec(secret, p.sk, k, v, at);
  let recs = mergeRecs([], [R(a, k, ch('games'), 1000), R(b, newChannel(), ch('spam'), 1001)], founder);
  assert.deepEqual(
    readPlace(recs, founder).channels.map(x => x.name),
    ['games'],
  );
  recs = mergeRecs(recs, [R(b, 'crew', { admins: [b.pk], open: true }, 2000)], founder); // not b's to decide
  assert.equal(manages(b.pk, recs, founder), false);
  recs = mergeRecs(recs, [R(a, 'crew', { admins: [b.pk], open: false }, 3000)], founder);
  assert.ok(manages(b.pk, recs, founder) && !manages(c.pk, recs, founder));
  recs = mergeRecs(recs, [R(b, k, ch('games!'), 4000), R(c, k, ch('mine'), 5000)], founder);
  assert.equal(readPlace(recs, founder).channels[0].name, 'games!');
  recs = mergeRecs(recs, [R(a, 'crew', { admins: [], open: true }, 6000)], founder);
  assert.ok(manages(c.pk, recs, founder));
  // a group from an earlier version has no founder
  assert.equal(readPlace(mergeRecs([], [R(c, k, ch('all'), 1)], undefined)).channels.length, 1);
});
test('everybody ends with the same channels, whatever arrives first, and deleted ones stay deleted', () => {
  const a = person(),
    { secret, founder } = found(a.pk),
    [x, y] = [newChannel(), newChannel()],
    all: Rec[] = [
      writeRec(secret, a.sk, x, ch('one', 'text', 2), 1000),
      writeRec(secret, a.sk, x, ch('one again', 'text', 2), 2000),
      writeRec(secret, a.sk, y, ch('two', 'voice', 1), 1500),
      writeRec(secret, a.sk, y, null, 2500),
      writeRec(secret, a.sk, 'meta', { name: 'Crew', av: '', about: 'line 1\nline 2' }, 1700),
    ],
    one = mergeRecs([], all, founder),
    two = [...all].reverse().reduce((h, r) => mergeRecs(h, [r], founder), [] as Rec[]);
  assert.equal(digest(one), digest(two));
  const p = readPlace(one, founder);
  assert.deepEqual(
    p.channels.map(c => c.name),
    ['one again'],
  );
  assert.equal(p.about, 'line 1\nline 2');
  assert.equal(mergeRecs(one, all, founder), one, 'nothing new, nothing changes');
});
test('messages belong to one channel, also when somebody else hands them on', () => {
  const a = person(),
    s = token(20),
    m = signMessage(s, a.sk, 'hello', 5000, 'abcdefgh');
  assert.equal(checkMessage(s, m)?.c, 'abcdefgh');
  assert.equal(checkMessage(s, { ...m, c: undefined }), undefined);
  assert.equal(checkMessage(s, { ...m, c: 'abcdefgj' }), undefined);
  assert.equal(checkMessage(s, signMessage(s, a.sk, 'plain', 5000))?.c, undefined);
});
test('a lively channel pushes nothing out of a quiet one', () => {
  const s = token(20),
    m = (i: number, c?: string) => ({
      id: String(i).padStart(12, '0').padEnd(64, 'f'),
      who: 'x',
      at: i,
      text: 't',
      sig: '',
      c,
    }),
    quiet = Array.from({ length: 5 }, (_, i) => m(i, 'quietone')),
    all = merge(
      quiet,
      Array.from({ length: KEEP + 50 }, (_, i) => m(i + 10)),
    );
  assert.equal(all.length, KEEP + 5);
  assert.equal(missing(all, inventory(all)).length, 0);
  assert.equal(missing(all, inventory(all.slice(5))).length, 5);
  assert.equal(missing(all, inventory(all.slice(5)), true).length, 0, 'an old version cannot read them');
  void s;
});
