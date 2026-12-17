import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDecipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto';
import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure';
import { Push, seal, SUBSCRIBE } from '../../server/push.ts';

/** what the browser does with a push (RFC 8291), written out independently */
function open(body: Buffer, ua: ReturnType<typeof createECDH>, auth: Buffer) {
  const salt = body.subarray(0, 16),
    idlen = body[20],
    asPub = body.subarray(21, 21 + idlen),
    shared = ua.computeSecret(asPub),
    ikm = Buffer.from(
      hkdfSync('sha256', shared, auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), asPub]), 32),
    ),
    cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16)),
    nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12)),
    c = body.subarray(21 + idlen),
    d = createDecipheriv('aes-128-gcm', cek, nonce);
  d.setAuthTag(c.subarray(c.length - 16));
  const plain = Buffer.concat([d.update(c.subarray(0, c.length - 16)), d.final()]);
  assert.equal(plain.at(-1), 2, 'the last record ends with 2');
  return plain.subarray(0, plain.length - 1);
}

test('a push is sealed for exactly one browser', () => {
  const ua = createECDH('prime256v1');
  ua.generateKeys();
  const auth = randomBytes(16),
    msg = Buffer.from(JSON.stringify({ w: { kind: 1059, content: 'sealed letter' } })),
    body = seal(msg, ua.getPublicKey(), auth);
  assert.ok(open(body, ua, auth).equals(msg));
  assert.equal(body.readUInt32BE(16), 4096);
  const other = createECDH('prime256v1');
  other.generateKeys();
  assert.throws(() => open(body, other, auth), 'another browser cannot open it');
  assert.throws(() => open(body, ua, randomBytes(16)), 'nor with another secret');
});

test('only the identity itself subscribes its browsers, at known push services', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-push-')),
    p = new Push(dir);
  try {
    assert.equal(Buffer.from(p.vapid, 'base64url').length, 65);
    const sk = generateSecretKey(),
      ua = createECDH('prime256v1');
    ua.generateKeys();
    const endpoint = 'https://fcm.googleapis.com/fcm/send/abc123',
      sub = {
        endpoint,
        keys: { p256dh: ua.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') },
      },
      ev = (content: string, at = Math.floor(Date.now() / 1000)) =>
        finalizeEvent({ kind: SUBSCRIBE, created_at: at, tags: [], content }, sk);
    assert.deepEqual(p.subscribe({ ev: ev(endpoint), sub }), { ok: true });
    assert.equal(
      p.subscribe({ ev: { ...ev(endpoint), content: 'https://fcm.googleapis.com/other' }, sub }).ok,
      false,
      'tampered',
    );
    assert.equal(
      p.subscribe({ ev: ev(endpoint, Math.floor(Date.now() / 1000) - 3600), sub }).ok,
      false,
      'an old proof',
    );
    const evil = 'https://attacker.example/collect';
    assert.equal(p.subscribe({ ev: ev(evil), sub: { ...sub, endpoint: evil } }).ok, false, 'only real push services');
    assert.deepEqual(p.subscribe({ ev: ev(endpoint), off: true }), { ok: true });
    // the keys stay the same across restarts: browsers subscribed with them
    const again = new Push(dir);
    assert.equal(again.vapid, p.vapid);
    again.close();
  } finally {
    p.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
