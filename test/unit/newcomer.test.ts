// Somebody new gets a language and a name without being asked (shared/newcomer.ts, docs/research/33-first-join.md). Examples invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultName, guessLang, isDefaultName, spokenOther } from '../../src/shared/newcomer.ts';
import { LANGS } from '../../src/shared/langs.ts';

test('the first language a device lists that we know, not only the first one', () => {
  assert.equal(guessLang(['zh-CN', 'en']), 'zh');
  assert.equal(guessLang(['nb-NO', 'sv-SE', 'en']), 'sv'); // Norwegian is not ours, Swedish is
  assert.equal(guessLang(['pt-BR']), 'pt');
  assert.equal(guessLang(['zh-Hant-HK']), 'zh');
  assert.equal(guessLang(['zh-yue-HK']), 'yue');
  assert.equal(guessLang(['yue']), 'yue');
  assert.equal(guessLang(['in-ID']), 'id'); // what old Android says
  assert.equal(guessLang(['en_GB']), 'en');
  assert.equal(guessLang(['fil-PH', 'xx'], 'ja'), 'ja');
  assert.equal(guessLang([]), 'en');
});

test('every language has a given name, the same for one identity and usually different for two', () => {
  const a = 'a1b2c3d4' + '0'.repeat(56),
    b = 'a1b2c3d5' + '0'.repeat(56);
  for (const l of LANGS.map(x => x.code)) {
    const n = defaultName(l, a);
    assert.ok(n && n.length <= 24, l);
    assert.equal(defaultName(l, a), n);
    assert.ok(isDefaultName(n), l);
  }
  assert.notEqual(defaultName('en', a), defaultName('en', b));
  assert.equal(defaultName('zh', 'zz'), defaultName('zh', '00000000')); // not hex: still a name
  assert.ok(!isDefaultName('Mia'));
  assert.ok(isDefaultName(' Panda '));
});

test('what somebody says shows that their language was guessed wrong; one sentence or a short word does not', () => {
  const me = { pk: 'me', hears: ['en' as const], learning: [] },
    line = (lang: 'ja' | 'en' | 'ko', text = 'これは少し長めの文です', who = 'me') => ({
      who,
      live: false,
      lang,
      text,
    });
  assert.equal(spokenOther([line('ja'), line('ja')], me), undefined);
  assert.equal(spokenOther([line('ja'), line('ja'), line('ja')], me), 'ja');
  assert.equal(spokenOther([line('ja'), line('ko'), line('ja')], me), undefined);
  assert.equal(spokenOther([line('ja'), line('ja'), line('ja', 'うん')], me), undefined); // too short to count, so only two
  assert.equal(
    spokenOther([line('ja', undefined, 'x'), line('ja', undefined, 'x'), line('ja', undefined, 'x')], me),
    undefined,
  );
  assert.equal(spokenOther([line('ja'), line('ja'), line('ja')], { ...me, learning: ['ja'] }), undefined);
  assert.equal(spokenOther([line('ja'), line('ja'), line('ja')], { ...me, hears: ['ja'] }), undefined);
});
