// Announcements (server/news.ts): what is published, changed, withdrawn and expires, and what is refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NewsBoard } from '../../server/news.ts';

const board = () => new NewsBoard(fs.mkdtempSync(path.join(os.tmpdir(), 'jt-news-')));

test('published, changed (a change counts as new), withdrawn, kept across restarts', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-news-')),
    b = new NewsBoard(dir);
  const n = b.save({ level: 'note', title: { zh: '谢谢大家', en: '' }, text: { zh: '额度已补充' } }, 1000);
  assert.deepEqual(n.title, { zh: '谢谢大家' }, 'empty languages are left out');
  assert.equal(b.live(2000).length, 1);
  const again = b.save({ id: n.id, level: 'note', title: { zh: '谢谢大家！' }, text: {} }, 5000);
  assert.equal(again.id, n.id);
  assert.equal(again.at, 1000, 'first published stays');
  assert.equal(again.edited, 5000);
  assert.equal(new NewsBoard(dir).live(6000)[0].title.zh, '谢谢大家！', 'kept in the data folder');
  b.withdraw(n.id);
  assert.equal(b.live().length, 0);
});
test('an announcement with an end goes away then; bad ones are refused', () => {
  const b = board();
  b.save({ level: 'alert', title: { en: 'Maintenance tonight' }, text: {}, until: 10_000 }, 1000);
  assert.equal(b.live(5000).length, 1);
  assert.equal(b.live(20_000).length, 0);
  assert.throws(() => b.save({ level: 'note', title: {}, text: { en: 'x' } }));
  assert.throws(() => b.save({ level: 'popup', title: { en: 'x' } }));
  const n = b.save({ level: 'feature', title: { en: 'x' }, link: 'javascript:alert(1)', ver: 'latest', only: 'phone' });
  assert.ok(!n.link && !n.ver && !n.only, 'only https links, versions and the two kinds of program');
});
