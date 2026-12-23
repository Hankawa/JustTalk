import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { start } from '../../server/main.ts';
import { Keep } from '../../server/keep.ts';
import { pack, withoutVoice } from '../../src/shared/card.ts';
import { pack as encode } from '../../src/shared/voicebank.ts';
import { cleanVoice, storedAfter, voiceRequest } from '../../src/net/voice-sync.ts';
import { generateSecretKey } from '../../src/net/crypto.ts';

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'jt-test-voice-'));
const fake = { v: 2 as const, id: 'test-profile', spk: encode(new Float32Array(1024).fill(0.25)) };
test('a second device reads only a consented profile. A stale device cannot resume, recreate or overwrite it', async () => {
  const dir = temp(),
    voiceDir = path.join(dir, 'voice'),
    root = path.join(dir, 'web');
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'index.html'), 'test');
  const serve = (port = 0) => start({ root, host: '127.0.0.1', port, voiceDir });
  let server = await serve();
  try {
    const url = () => 'http://127.0.0.1:' + server.port + '/';
    const sk = generateSecretKey(),
      second = sk.slice();
    const empty = (await voiceRequest(url(), sk, 'read')).state;
    assert.equal(empty.stored, false);
    const { state: active } = await voiceRequest(url(), sk, 'enable', empty, fake);
    assert.equal(active.on, true);
    const read = await voiceRequest(url(), second, 'read');
    assert.deepEqual(read.profile, fake);
    // when it was stored travels inside the box, so that a device where the voice was deleted can tell old from new
    assert.ok(typeof read.at === 'number' && Math.abs(read.at - Date.now()) < 60000);
    assert.equal((await voiceRequest(url(), generateSecretKey(), 'read')).profile, undefined);
    const disk = fs.readFileSync(path.join(voiceDir, 'slots.db'));
    assert.ok(!disk.includes(fake.spk) && !disk.includes(fake.id) && !disk.includes(sk));
    const updated = (await voiceRequest(url(), sk, 'replace', active, { ...fake, id: 'other' })).state;
    await assert.rejects(voiceRequest(url(), second, 'replace', active, fake));
    const paused = (await voiceRequest(url(), sk, 'pause', updated)).state;
    assert.ok(!paused.on && paused.stored);
    assert.equal((await voiceRequest(url(), second, 'read')).profile, undefined);
    await assert.rejects(voiceRequest(url(), second, 'replace', paused, fake));
    const resumed = await voiceRequest(url(), sk, 'enable', paused);
    assert.equal(resumed.profile?.id, 'other');
    const gone = (await voiceRequest(url(), sk, 'erase', resumed.state)).state;
    assert.ok(!gone.on && !gone.stored);
    await server.close();
    server = await serve(server.port);
    for (const old of [empty, paused, active]) await assert.rejects(voiceRequest(url(), second, 'enable', old, fake));
    await assert.rejects(voiceRequest(url(), second, 'replace', resumed.state, fake));
    await assert.rejects(voiceRequest(url(), second, 'replace', gone, fake));
    assert.deepEqual((await voiceRequest(url(), sk, 'read')).state, gone);
  } finally {
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test('cards, links and recovery omit learned candidates and voice, legacy snapshots are stripped', () => {
  const db = { voice: fake, learned: { hold: [fake] }, sk: 'test', settings: {} };
  assert.deepEqual(pack(db, false), { sk: 'test', settings: {} });
  assert.deepEqual(withoutVoice(pack(db, false)), { sk: 'test', settings: {} });
  assert.equal(db.voice, fake);
  assert.throws(() => cleanVoice({ ...fake, spk: encode(new Float32Array(1024).fill(NaN)) }));
  assert.throws(() => cleanVoice({ ...fake, spk: 'bad' }));
  const dir = temp(),
    keep = new Keep(dir);
  try {
    const made = keep.create('local');
    assert.ok('id' in made);
    const { id, w } = made;
    assert.deepEqual(keep.begin(id, w, 1, 'local', true), { n: 1 });
    assert.equal(keep.put(id, w, 0, Buffer.from('a')), 'piece');
    assert.equal(keep.put(id, w, 0, Buffer.from('a'), true), 'done');
    assert.deepEqual(keep.begin(id, w, 1, 'local'), { error: 'update' });
  } finally {
    keep.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test('after a voice was deleted, only a copy stored later comes back', () => {
  assert.equal(storedAfter(0, undefined), true); // never deleted: as before
  assert.equal(storedAfter(0, 5), true);
  assert.equal(storedAfter(100, undefined), false); // stored before 0.7.2: age unknown
  assert.equal(storedAfter(100, 99), false);
  assert.equal(storedAfter(100, 100), false);
  assert.equal(storedAfter(100, 101), true);
});
