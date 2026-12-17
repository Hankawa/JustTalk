import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appInvite, parseInvite, roomInvite } from '../../src/net/crypto.ts';

const S = 'abcdefghjkmnpqrstuvw';
test('channel invitations travel as web and program links, and older links still work', () => {
  for (const ch of [
    undefined,
    { kind: 'voice' as const, id: 'voice' },
    { kind: 'text' as const, id: '' },
    { kind: 'voice' as const, id: 'ch:abcdefgh' },
    { kind: 'text' as const, id: 'ch:k2m3n4p5' },
  ]) {
    const web = roomInvite(S, '周末小队 & co', 'https://justchat.party/', ch),
      app = appInvite(S, '周末小队 & co', ch);
    for (const l of [web, app])
      assert.deepEqual(parseInvite(l), { secret: S, name: '周末小队 & co', ...(ch ? { ch } : {}) }, l);
  }
  assert.equal(
    roomInvite(S, 'x', 'https://justchat.party/', { kind: 'voice', id: 'voice' }),
    `https://justchat.party/#join/${S}/x/v`,
  );
  // links from 0.4.1 and before
  assert.deepEqual(parseInvite(`https://justchat.party/#join/${S}/Room`), { secret: S, name: 'Room' });
  assert.deepEqual(parseInvite(`justtalk://join/${S}#Room`), { secret: S, name: 'Room' });
  assert.deepEqual(parseInvite(S), { secret: S, name: '' });
  assert.equal(parseInvite(`https://justchat.party/#join/${S}/x/q`), undefined, 'an unknown kind');
});
