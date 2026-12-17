import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fit, knows, OLDEST, versionCmp } from '../../src/shared/compat.ts';
const now: string = JSON.parse(fs.readFileSync('package.json', 'utf8')).version;
test('versions are compared as numbers', () => {
  assert.ok(versionCmp('0.10.0', '0.9.9') > 0);
  assert.ok(versionCmp('0.2.2', '0.3.0') < 0);
  assert.equal(versionCmp('1.0.0', '1.0.0'), 0);
});
test('both sides come to the same result', () => {
  assert.equal(fit('0.3.1', '0.3.0'), 'older');
  assert.equal(fit('0.3.1', '0.2.2'), 'they-must', 'support for 0.2 ended with 0.3.1');
  assert.equal(fit('0.3.1', undefined), 'they-must', '0.2.0 says nothing about itself');
  assert.equal(fit('0.3.0', '0.4.0', '0.3.0'), 'newer');
  assert.equal(fit('0.3.0', '0.5.0', '0.4.0'), 'i-must');
  assert.equal(fit('0.3.0', '0.1.0'), 'they-must');
  assert.equal(fit('0.3.0', '0.3.0', OLDEST), 'same');
});
test('what a version knows', () => {
  assert.ok(knows('0.3.1', 'channels') && !knows('0.2.2', 'channels') && !knows(undefined, 'profiles'));
});
test('this version supports at least the first of its own minor version', () => {
  const [a, b] = now.split('.').map(Number);
  assert.ok(versionCmp(OLDEST, now) <= 0);
  assert.ok(versionCmp(OLDEST, `${a}.${b}.0`) <= 0, 'see docs/PROTOCOL.md before ending support');
});
test('every message in the code is described in docs/PROTOCOL.md', () => {
  const doc = fs.readFileSync('docs/PROTOCOL.md', 'utf8'),
    code = [
      'renderer/app.ts',
      'renderer/lend.ts',
      'net/screens.ts',
      'net/interpreter.ts',
      'net/pictures.ts',
      'net/mesh.ts',
    ]
      .map(f => fs.readFileSync('src/' + f, 'utf8'))
      .join('\n'),
    sent = new Set([...code.matchAll(/\{\s*t: '([a-z?]+)'/g)].map(m => m[1]));
  // how connections are set up is a matter of net/mesh.ts alone
  for (const t of ['hi', 'sdp', 'ice', 'again', 'ping']) sent.delete(t);
  for (const t of sent) assert.ok(doc.includes('`' + t + '`'), t);
  assert.ok(sent.size > 40, String(sent.size));
});
