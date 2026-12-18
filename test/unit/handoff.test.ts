import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as nip44 from 'nostr-tools/nip44';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { appLogin, newHandoff, parseLogin, Pieces, pieces, PIECE, webLogin } from '../../src/net/handoff.ts';

test('sign-in links carry a key and a password, in web and app form', () => {
  const h = newHandoff();
  assert.match(h.sk, /^[0-9a-f]{64}$/);
  assert.ok(h.pw.length >= 20);
  assert.deepEqual(parseLogin(webLogin(h, 'https://justchat.party/')), h);
  assert.deepEqual(parseLogin(appLogin(h)), h);
  assert.deepEqual(parseLogin(appLogin(h).replace('justchat:', 'justtalk:')), h, 'the old name of the app link');
  for (const bad of [
    'https://justchat.party/#join/abcdefghjkmnpqrstuvw/x',
    `https://justchat.party/#login/${h.sk.slice(1)}/${h.pw}`,
    `https://justchat.party/#login/${h.sk}/short`,
    '',
  ])
    assert.equal(parseLogin(bad), undefined, bad);
});
test('a card goes in pieces small enough for a mailbox and comes back whole, in any order', () => {
  const card = Uint8Array.from({ length: PIECE * 3 + 123 }, (_, i) => (i * 7) % 251);
  const p = pieces(card);
  assert.equal(p.length, 4);
  // sealed for the key in the link, put in an event, sealed again for the mailbox: below its 64 KB and below what nip44 takes at all
  const k = nip44.getConversationKey(generateSecretKey(), getPublicKey(generateSecretKey()));
  for (const x of p) {
    const ev = JSON.stringify({
      id: 'x'.repeat(64),
      pubkey: 'x'.repeat(64),
      sig: 'x'.repeat(128),
      kind: 1,
      created_at: 1,
      tags: [['p', 'x'.repeat(64)]],
      content: nip44.encrypt(JSON.stringify(x), k),
    });
    assert.ok(nip44.encrypt(ev, k).length < 60_000);
  }
  const r = new Pieces();
  let out: Uint8Array | undefined;
  for (const x of [p[2], p[0], p[3], p[1]]) out = r.add('a', x) ?? out;
  assert.deepEqual(out, card);
});
test('pieces from somebody else or out of shape do not mix in', () => {
  const card = Uint8Array.from({ length: PIECE + 10 }, (_, i) => i % 256);
  const p = pieces(card),
    r = new Pieces();
  assert.equal(r.add('a', p[0]), undefined);
  assert.equal(r.add('b', p[1]), undefined, 'another sender starts again');
  assert.equal(r.add('a', { ...p[0], i: 5 }), undefined);
  assert.equal(r.add('a', { t: 'x' }), undefined);
  assert.deepEqual(r.add('b', p[0]), card);
});
