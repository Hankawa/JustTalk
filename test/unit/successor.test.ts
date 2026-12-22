import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activeGroups, successor, withHistory } from '../../src/net/successor.ts';
test('a rotation is not a second group; a same-name group is independent', () => {
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(secret => ({ secret, name: 'example' }));
  const moves = [
    { secret: 'a', next: 'b' },
    { secret: 'b', next: 'c' },
  ];
  assert.equal(successor('a', [a, c], moves), 'c');
  assert.equal(successor('a', [a, d], moves), 'a');
  assert.deepEqual(activeGroups([a, b, c, d], moves), [c, d]);
  assert.deepEqual(activeGroups([a, c], moves.concat({ secret: 'c', next: 'a' })), [a, c]);
  const first = { id: '1', at: 1 },
    second = { id: '2', at: 2 },
    current = [second];
  assert.deepEqual(withHistory(current, [first, second]), [first, second]);
  assert.deepEqual(current, [second]);
});
