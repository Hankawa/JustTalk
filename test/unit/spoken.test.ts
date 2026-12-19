// Spoken versions and decimals become digits before translation; times and other uses of 点 stay (shared/spoken.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forTranslation } from '../../src/shared/spoken.ts';

test('versions spoken in Chinese become digits', () => {
  assert.equal(forTranslation('现在还是零点五点一。'), '现在还是0.5.1。');
  assert.equal(forTranslation('我这个还是二点三点零呢'), '我这个还是2.3.0呢');
  assert.equal(forTranslation('升到五点一点二了'), '升到5.1.2了');
  assert.equal(forTranslation('一点四点三，修了一堆bug'), '1.4.3，修了一堆bug');
  assert.equal(forTranslation('十点二点十五'), '10.2.15');
  assert.equal(forTranslation('0点6点3'), '0.6.3');
});

test('two parts are a decimal when no time follows', () => {
  assert.equal(forTranslation('他还不是一点零。'), '他还不是1.0。');
  assert.equal(forTranslation('我用的七点五，挺稳的'), '我用的7.5，挺稳的');
  assert.equal(forTranslation('大概三点五公里'), '大概3.5公里');
});

test('times, "a little" and ordinals stay as they were', () => {
  for (const t of [
    '我们七点半见',
    '两点五十到',
    '三点一刻吧',
    '五点五分出发',
    '十二点零五分',
    '有一点点累',
    '差一点就赢了',
    '第一点很重要',
    '一点也不',
    '我三点到',
  ])
    assert.equal(forTranslation(t), t);
});

test('text without 点 is returned as it is', () => {
  const t = 'version 0.5.1 is out';
  assert.equal(forTranslation(t), t);
});
