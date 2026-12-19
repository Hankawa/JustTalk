// What a message says beyond its words, and what is done with it afterwards (net/acts.ts, 0.6.5).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateSecretKey, getPublicKey, verifyEvent } from '../../src/net/crypto.ts';
import { checkMessage, groupProof, signMessage, wire } from '../../src/net/groupchat.ts';
import { actsDigest, fold, mergeActs, readAct, readExtra, signAct, type Act } from '../../src/net/acts.ts';

const S = 'jt1-room-secret-for-tests';

test('extras of a group message are signed apart: an earlier version still accepts the message', () => {
  const sk = generateSecretKey(),
    pk = getPublicKey(sk),
    m = signMessage(S, sk, 'yes, see you there', 1_700_000_000_000, undefined, undefined, undefined, {
      r: 'a'.repeat(64),
      at: [pk, 'all'],
    });
  // what 0.6.4 does: checks the fields it knows, against the body it knows
  const { x: _x, xs: _xs, ...old } = m;
  assert.ok(
    verifyEvent({
      kind: 25051,
      created_at: 1_700_000_000,
      tags: [
        ['g', groupProof(S)],
        ['ms', '0'],
      ],
      content: old.text,
      id: m.id,
      pubkey: pk,
      sig: m.sig,
    }),
  );
  const back = checkMessage(S, wire(m))!;
  assert.deepEqual(back.x, { r: 'a'.repeat(64), at: [pk, 'all'] });
  // somebody passing it on cannot change what it answers
  assert.equal(checkMessage(S, { ...wire(m), x: { r: 'b'.repeat(64) } })!.x, undefined);
  assert.equal(checkMessage(S, { ...wire(m), x: { r: 'b'.repeat(64) } })!.text, 'yes, see you there');
  // nor take extras from another group
  assert.equal(checkMessage('another-secret', wire(m)), undefined);
});

test('extras are checked and put in one order', () => {
  assert.equal(readExtra({ r: '../x' }), undefined);
  assert.deepEqual(readExtra({ fw: 1, s: 1, v: 12.4 }), { s: 1, v: 12, fw: 1 });
  assert.equal(readExtra({ q: { t: 'when?', o: ['now'] } }), undefined, 'a poll has two options or more');
  assert.deepEqual(readExtra({ q: { t: 'when?', o: ['now', ' later ', ''], m: 1 } })!.q, {
    t: 'when?',
    o: ['now', 'later'],
    m: 1,
  });
});

test('acts in a group are signed by whoever acts, for this group only', () => {
  const sk = generateSecretKey(),
    a = signAct(groupProof(S), sk, { at: 1_700_000_000_123, to: 'c'.repeat(64), k: 'r', v: '👍' });
  assert.deepEqual(readAct(a, groupProof(S)), a);
  assert.equal(readAct({ ...a, v: '👎' }, groupProof(S)), undefined);
  assert.equal(readAct(a, groupProof('other')), undefined);
  assert.equal(readAct({ ...a, sig: undefined }, groupProof(S)), undefined);
  // between friends nothing is signed: the letter itself says who it is from
  assert.ok(readAct({ id: 'abcdefgh', who: getPublicKey(sk), at: 5, to: 'abcdefgh', k: 'e', v: 'fixed' }));
});

test('the newest act of each person counts; only the author corrects, the author or a moderator withdraws', () => {
  const [a, b, c] = ['a', 'b', 'c'].map(x => x.repeat(64));
  let n = 0;
  const act = (who: string, k: Act['k'], v: string, to = 'msg1xxxx', at = ++n): Act => ({
    id: 'id' + n + 'xxxx',
    who,
    at,
    to,
    k,
    v,
  });
  const l = mergeActs(
    [],
    [
      act(b, 'r', '👍'),
      act(c, 'r', '😂'),
      act(b, 'r', '❤️'),
      act(c, 'r', ''),
      act(b, 'e', 'not theirs'),
      act(a, 'e', 'fixed'),
      act(b, 'v', '0,1', 'poll1xxx'),
      act(b, 'v', '1', 'poll1xxx'),
      act(b, 'd', '', 'msg2xxxx'),
      act(b, 'p', '1'),
    ],
  );
  const out = fold(l, {
    author: id => ({ msg1xxxx: a, msg2xxxx: a, poll1xxx: a })[id],
    moderates: pk => pk === c,
  });
  assert.deepEqual(out.get('msg1xxxx')!.reacts, { '❤️': [b] });
  assert.equal(out.get('msg1xxxx')!.edit!.text, 'fixed');
  assert.equal(out.get('msg1xxxx')!.pin, undefined, 'only the author or a moderator pins');
  assert.equal(out.get('msg2xxxx')?.gone, undefined, 'b may not withdraw what a wrote');
  assert.deepEqual(out.get('poll1xxx')!.votes, { [b]: [1] });
  const more = mergeActs(l, [act(c, 'd', '', 'msg2xxxx')]);
  assert.equal(fold(more, { author: () => a, moderates: pk => pk === c }).get('msg2xxxx')!.gone, c);
  assert.equal(mergeActs(more, more), more, 'nothing new: the same list');
  assert.notEqual(actsDigest(l), actsDigest(more));
});

test('moving to the desktop program: a short code stands for the key and the password, and the call comes along', async () => {
  const { fromCode, parseLogin, pieces, Pieces, readGo, isMoveCode } = await import('../../src/net/handoff.ts');
  const a = fromCode('abcdefghjkmnpq23');
  assert.deepEqual(fromCode('abcdefghjkmnpq23'), a, 'the same code, the same key');
  assert.notDeepEqual(fromCode('abcdefghjkmnpq24'), a);
  assert.match(a.sk, /^[0-9a-f]{64}$/);
  assert.match(a.pw, /^[a-z2-9]{32}$/);
  assert.deepEqual(parseLogin('justtalk://move/abcdefghjkmnpq23'), a);
  assert.equal(parseLogin('justtalk://move/short'), undefined);
  assert.ok(isMoveCode('abcdefghjkmnpq23') && !isMoveCode('ABCDEFGHJKMNPQ23'));
  const go = { secret: 'room-secret', name: 'Weekend', k: 'group' as const, group: 'g'.repeat(40), ch: 'abcd1234' };
  const p = new Pieces(),
    l = pieces(new Uint8Array(30_000).fill(7), go);
  let card: Uint8Array | undefined;
  for (const x of l.reverse()) card = p.add('x'.repeat(64), x) ?? card;
  assert.equal(card?.length, 30_000);
  assert.deepEqual(p.go, go);
  assert.equal(readGo({ secret: 's', k: 'friend', w: 'nope' })?.w, undefined, 'a friend is a key');
});
