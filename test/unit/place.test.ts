import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkRec,
  digest,
  found,
  manages,
  mergeRecs,
  newChannel,
  kickOf,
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
/** the channels somebody made, without the two every group has */
const made = (recs: Rec[], f?: Parameters<typeof readPlace>[1]) => readPlace(recs, f).channels.slice(2);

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
    made(recs, founder).map(x => x.name),
    ['games'],
  );
  recs = mergeRecs(recs, [R(b, 'crew', { admins: [b.pk], open: true }, 2000)], founder); // not b's to decide
  assert.equal(manages(b.pk, recs, founder), false);
  recs = mergeRecs(recs, [R(a, 'crew', { admins: [b.pk], open: false }, 3000)], founder);
  assert.ok(manages(b.pk, recs, founder) && !manages(c.pk, recs, founder));
  recs = mergeRecs(recs, [R(b, k, ch('games!'), 4000), R(c, k, ch('mine'), 5000)], founder);
  assert.equal(made(recs, founder)[0].name, 'games!');
  recs = mergeRecs(recs, [R(a, 'crew', { admins: [], open: true }, 6000)], founder);
  assert.ok(manages(c.pk, recs, founder));
  // a group from an earlier version has no founder
  assert.equal(made(mergeRecs([], [R(c, k, ch('all'), 1)], undefined)).length, 1);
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
    made(one, founder).map(c => c.name),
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

test('every group has a text and a voice channel that come first and can be named', () => {
  const a = person(),
    { secret, founder } = found(a.pk);
  let p = readPlace([], founder);
  assert.deepEqual(
    p.channels.map(c => [c.id, c.kind, c.name]),
    [
      ['', 'text', ''],
      ['voice', 'voice', ''],
    ],
  );
  const recs = mergeRecs(
    [],
    [
      writeRec(secret, a.sk, newChannel(), ch('games', 'voice', -5), 1),
      writeRec(secret, a.sk, 'meta', { name: 'G', av: '', about: '', voice: { name: 'Lobby', about: 'come in' } }, 2),
    ],
    founder,
  );
  p = readPlace(recs, founder);
  assert.deepEqual(
    p.channels.map(c => c.name),
    ['', 'Lobby', 'games'],
    'a position below zero does not push a channel before the two that are always there',
  );
  assert.equal(p.channels[1].about, 'come in');
});
test('who is held back is decided by those who manage, and never the founder or an admin', () => {
  const a = person(),
    b = person(),
    c = person(),
    { secret, founder } = found(a.pk),
    R = (p: { sk: Uint8Array }, k: string, v: unknown, at: number) => writeRec(secret, p.sk, k, v, at);
  let recs = mergeRecs([], [R(a, 'crew', { admins: [b.pk], open: false }, 1)], founder);
  recs = mergeRecs(recs, [R(c, 'hush', { pks: [b.pk] }, 2)], founder);
  assert.deepEqual(readPlace(recs, founder).hush, [], 'not c to decide');
  recs = mergeRecs(recs, [R(b, 'hush', { pks: [c.pk, a.pk, b.pk] }, 3)], founder);
  assert.deepEqual(readPlace(recs, founder).hush, [c.pk]);
  assert.equal(readPlace(recs, founder).hushAt, 3);
});
test('a request to leave a voice room counts only from those who manage, only for a minute, and is never kept', () => {
  const a = person(),
    c = person(),
    { secret, founder } = found(a.pk),
    room = voiceRoom(secret, ''),
    k = writeRec(secret, a.sk, 'kick', { pk: c.pk, room });
  assert.deepEqual(kickOf(secret, k, [], founder), { pk: c.pk, room });
  assert.equal(kickOf(secret, writeRec(secret, c.sk, 'kick', { pk: a.pk, room }), [], founder), undefined);
  assert.equal(
    kickOf(secret, writeRec(secret, a.sk, 'kick', { pk: c.pk, room }, Date.now() - 120_000), [], founder),
    undefined,
  );
  assert.equal(kickOf(secret, { ...k, v: { pk: a.pk, room } }, [], founder), undefined, 'changed after signing');
  assert.deepEqual(mergeRecs([], [k], founder), []);
});
test('messages of the voice room every group has are kept apart from its conversation', () => {
  const a = person(),
    s = token(20),
    m = signMessage(s, a.sk, 'hi', Date.now(), 'voice');
  assert.equal(checkMessage(s, m)?.c, 'voice');
  assert.equal(checkMessage(s, { ...m, c: 'voices' }), undefined);
});
