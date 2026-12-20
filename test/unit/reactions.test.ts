// Short reactions between two people (shared/reactions.ts): what is only captioned, and what is still spoken.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asks, reaction } from '../../src/shared/reactions.ts';

const now = 100_000;
const said = (who: string, text: string, ago = 2000) => ({ who, text, at: now - ago });
const r = (text: string, history = [said('B', '我昨天去了一家新开的店。')], sec = 0.8) =>
  reaction(text, sec, 'A', 'B', history, now);

test('listening and agreeing, in many languages, is a reaction', () => {
  for (const t of [
    '嗯嗯',
    '对对对',
    '네네.',
    '응',
    'うん、うん',
    'そうですね',
    'yeah',
    'Mm-hmm.',
    'Sí, sí.',
    'ага',
    'ครับ',
    'vâng',
    'iya',
  ])
    assert.equal(r(t), 'ack', t);
});
test('surprise and delight are reactions', () => {
  for (const t of ['哇！', '와…', '헐', 'Wow!', 'へえー', 'Oh!', 'вау']) assert.equal(r(t), 'wow', t);
});
test('what carries information is still spoken', () => {
  assert.equal(r('진짜?'), undefined, 'asking back');
  assert.equal(r('真的吗'), undefined);
  assert.equal(r('不是'), undefined, 'a negation');
  assert.equal(r('아니요'), undefined);
  assert.equal(r('等一下'), undefined, 'a request');
  assert.equal(r('嗯，我也去过'), undefined, 'content after the reaction');
  assert.equal(r('嗯嗯', undefined, 3.2), undefined, 'too long to be a quick reaction');
});
test("a 'yes' right after the other person's question answers it", () => {
  assert.equal(r('네.', [said('B', '你明天来吗？')]), undefined);
  assert.equal(r('はい', [said('B', '明日来る？')]), undefined);
  assert.equal(r('네.', [said('B', '你明天来吗？', 20_000)]), 'ack', 'a question long ago');
  assert.equal(r('네.', [said('B', '你明天来吗？'), said('A', '응, 갈게요.')]), 'ack', 'already answered');
  assert.equal(r('哇', [said('B', '你看到了吗？')]), 'wow', 'an exclamation does not answer');
});
test('questions are recognised with or without a question mark', () => {
  for (const t of ['你去吗', '来る？', '괜찮아요?', '갈 거예요까', 'ไปไหม', 'Are you coming?']) assert.ok(asks(t), t);
  for (const t of ['我去', '行きます。', '괜찮아요.']) assert.ok(!asks(t), t);
});
