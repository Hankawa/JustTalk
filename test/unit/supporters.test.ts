// Thanks for gifts on Ko-fi: only Ko-fi's webhook counts, a code in the message or the transaction number finds the identity, nothing personal is
// kept, and the badge shows only while the person wants it to.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { finalizeEvent, generateSecretKey, getPublicKey } from '../../src/net/crypto.ts';
import { Supporters, SUPPORT } from '../../server/supporters.ts';

const TOKEN = 'kofi-test-token-1234';
const form = (d: object) => new URLSearchParams({ data: JSON.stringify(d) }).toString();
const gift = (o: object = {}) =>
  form({
    verification_token: TOKEN,
    kofi_transaction_id: 'tx-' + Math.random(),
    type: 'Donation',
    amount: '5.00',
    currency: 'USD',
    from_name: 'Somebody Real',
    email: 'someone@example.com',
    message: 'thanks!',
    is_public: false,
    ...o,
  });
const ask = (s: Supporters, sk: Uint8Array, m: object) =>
  s.ask(
    finalizeEvent(
      { kind: SUPPORT, created_at: Math.floor(Date.now() / 1000), tags: [], content: JSON.stringify(m) },
      sk,
    ),
  );

test('a gift finds its identity by the code in the message, or later by its transaction number', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sup-')),
    s = new Supporters(dir, TOKEN),
    sk = generateSecretKey(),
    pk = getPublicKey(sk),
    other = generateSecretKey();
  assert.equal(s.kofi(gift({ verification_token: 'wrong-token-00000000' })), false);
  assert.equal(s.kofi('nonsense'), false);
  const me = ask(s, sk, { a: 'state' });
  assert.ok(me.ok && /^JC-[A-Z2-9]{6}$/.test(me.code!) && !me.supporter);
  assert.equal(ask(s, sk, { a: 'state' }).code, me.code, 'the same code every time');
  assert.ok(s.kofi(gift({ message: `Love the app ${me.code!.toLowerCase()} keep going` })));
  assert.ok(ask(s, sk, { a: 'state' }).supporter);
  assert.deepEqual(s.badges([pk, getPublicKey(other), 'x']), [pk]);
  assert.ok(ask(s, sk, { a: 'show', show: false }).ok);
  assert.deepEqual(s.badges([pk]), [], 'hidden when the person wants');
  // forgot the code: the transaction number from the receipt, once, and only for one identity
  assert.ok(s.kofi(gift({ kofi_transaction_id: 'ABC-123' })));
  assert.equal(ask(s, other, { a: 'claim', tx: 'nope' }).why, 'unknown');
  assert.ok(ask(s, other, { a: 'claim', tx: ' abc-123 ' }).supporter);
  assert.equal(ask(s, sk, { a: 'claim', tx: 'ABC-123' }).why, 'unknown', 'not twice');
  assert.equal(s.kofi(gift({ kofi_transaction_id: 'ABC-123' })), true); // Ko-fi sends again: nothing changes
  const r = s.report() as any;
  assert.equal(r.supporters, 2);
  assert.equal(r.months[0].amount, 10);
  s.close();
  const raw = fs.readFileSync(path.join(dir, 'supporters.db')).toString('latin1');
  assert.ok(
    !/Somebody Real|someone@example\.com|Love the app|ABC-123/i.test(raw),
    'no names, addresses, messages or numbers kept',
  );
});
test('only fresh signatures of the identity itself', () => {
  const s = new Supporters(fs.mkdtempSync(path.join(os.tmpdir(), 'sup-')), TOKEN),
    sk = generateSecretKey();
  const e = finalizeEvent(
    { kind: SUPPORT, created_at: Math.floor(Date.now() / 1000) - 3600, tags: [], content: '{"a":"state"}' },
    sk,
  );
  assert.equal(s.ask(e).why, 'signature');
  const f = finalizeEvent(
    { kind: SUPPORT, created_at: Math.floor(Date.now() / 1000), tags: [], content: '{"a":"show","show":true}' },
    sk,
  );
  assert.ok(s.ask(f).ok);
  assert.equal(s.ask(f).why, 'again');
  // as it arrives over the network: a changed content no longer matches its signature
  assert.equal(s.ask(JSON.parse(JSON.stringify({ ...f, content: '{"a":"show","show":false}' }))).why, 'signature');
  s.close();
});
