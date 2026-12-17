import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateSecretKey, getPublicKey } from '../../src/net/crypto.ts';
import { MAIL, Signal, type Envelope } from '../../src/net/signal.ts';
// @ts-ignore plain JavaScript
import { startRelay } from '../../relay/server.mjs';

const sleep = (n: number) => new Promise(r => setTimeout(r, n));
const until = async (f: () => boolean, ms = 5000) => {
  for (const t = Date.now(); !f(); await sleep(20)) if (Date.now() - t > ms) throw new Error('timeout');
};

test('a message for somebody offline waits in the mailbox and arrives once, later', async () => {
  const relay = await startRelay({ port: 0, host: '127.0.0.1' }),
    url = `ws://127.0.0.1:${relay.port}`,
    a = new Signal(generateSecretKey(), [url]),
    bsk = generateSecretKey(),
    bpk = getPublicKey(bsk);
  a.setMailboxes([url]);
  try {
    await until(() => a.online);
    let stored = false;
    a.mail(bpk, { t: 'dm', id: 'x1', text: 'hello' }, () => (stored = true));
    await until(() => stored);
    assert.equal(relay.box.size, 1);
    // what the relay keeps: for whom, yes; from whom, no
    const kept = relay.box.take([bpk])[0];
    assert.equal(kept.kind, MAIL);
    assert.notEqual(kept.pubkey, a.pk, 'the writer is not visible outside');
    assert.ok(!JSON.stringify(kept).includes('hello'));

    const got: Envelope[] = [];
    let b = new Signal(bsk, [url]);
    b.setMailboxes([url]);
    b.onMessage = m => got.push(m);
    let since = 0;
    b.onMailSince = t => (since = t);
    await until(() => got.length === 1);
    assert.equal(got[0].from, a.pk, 'inside, the writer is known and checked');
    assert.deepEqual(got[0].data, { t: 'dm', id: 'x1', text: 'hello' });
    assert.ok(got[0].late, 'marked as coming from the mailbox');
    assert.ok(since > 0);
    b.close();

    // a restart that remembers how far it read gets each letter once only, also while live copies come in
    b = new Signal(bsk, [url]);
    b.mailSince = since;
    b.setMailboxes([url]);
    const again: Envelope[] = [];
    b.onMessage = m => again.push(m);
    await until(() => b.online);
    await sleep(300);
    a.mail(bpk, { t: 'dm', id: 'x2', text: 'still there?' });
    await until(() => again.some(m => m.data.id === 'x2'));
    await sleep(300);
    assert.equal(again.filter(m => m.data.id === 'x2').length, 1, 'live and stored copy are one message');
    // the overlap of ten minutes may repeat x1 to a fresh process: the app drops repeated message ids
    b.close();
  } finally {
    a.close();
    await relay.close();
  }
});

test('a relay without a mailbox refuses mail, and nothing is lost but the waiting', async () => {
  const relay = await startRelay({ port: 0, host: '127.0.0.1', mailbox: false }),
    url = `ws://127.0.0.1:${relay.port}`,
    a = new Signal(generateSecretKey(), [url]);
  a.setMailboxes([url]);
  try {
    await until(() => a.online);
    let stored = false;
    a.mail(getPublicKey(generateSecretKey()), { t: 'dm', id: 'y', text: 'x' }, () => (stored = true));
    await sleep(500);
    assert.equal(stored, false);
    assert.equal(relay.box, undefined);
  } finally {
    a.close();
    await relay.close();
  }
});
