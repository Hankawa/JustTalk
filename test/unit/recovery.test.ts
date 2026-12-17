import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getPublicKey, newRecovery, recoverySk } from '../../src/net/crypto.ts';

test('a recovery code gives back its key, however it is typed, and nothing else does', () => {
  const r = newRecovery();
  assert.match(r.code, /^jtr(-[a-z2-7]{4}){8}$/);
  assert.equal(getPublicKey(recoverySk(r.code)!), r.pk);
  const typed = ' ' + r.code.toUpperCase().replaceAll('-', ' ') + ' ';
  assert.equal(getPublicKey(recoverySk(typed)!), r.pk, 'spaces and capitals do not matter');
  assert.equal(recoverySk(r.code.slice(0, -1)), undefined, 'a letter missing');
  const other = r.code.slice(0, -1) + (r.code.endsWith('a') ? 'b' : 'a');
  assert.notEqual(getPublicKey(recoverySk(other)!), r.pk, 'a wrong letter is another key');
  assert.notEqual(newRecovery().pk, r.pk);
});
