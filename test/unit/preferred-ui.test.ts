import { test } from 'node:test';
import assert from 'node:assert/strict';
import { preferredUi, UI_LANGS } from '../../src/renderer/i18n.ts';

test('UI language uses supported preferences before platform fallback', () => {
  for (const [code] of UI_LANGS) {
    assert.equal(preferredUi(['de', code.toUpperCase() + '-XX', 'en-US'], 'en'), code);
    assert.equal(preferredUi(undefined, code + '_XX'), code);
  }
  assert.equal(preferredUi(['en-GB', 'zh-Hans'], 'zh'), 'en');
  assert.equal(preferredUi(['zho', 'fr'], 'fr'), 'en');
});
