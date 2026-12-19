import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeT, TEXTS, UI_LANGS } from '../../src/renderer/i18n.ts';
const ui = 'src/renderer/ui/',
  src = [
    ...fs.readdirSync(ui).map(f => ui + f),
    'src/renderer/ui.tsx',
    'src/renderer/app.ts',
    'src/web/main.tsx',
    'src/web/sw.ts',
  ]
    .map(f => fs.readFileSync(f, 'utf8'))
    .join('\n');
const slots = (s: string) =>
  [...s.matchAll(/\{\w\}/g)]
    .map(m => m[0])
    .sort()
    .join();
test('every language has every text, with the same placeholders', () => {
  assert.deepEqual(UI_LANGS.map(l => l[0]).sort(), Object.keys(TEXTS).sort());
  for (const [l, t] of Object.entries(TEXTS)) {
    assert.deepEqual(Object.keys(t).sort(), Object.keys(TEXTS.en).sort(), l);
    for (const [k, v] of Object.entries(t)) {
      assert.ok(v.trim(), `${l} ${k}`);
      assert.equal(slots(v), slots((TEXTS.en as any)[k]), `${l} ${k}`);
    }
  }
});
test('every text the interface asks for exists, and none is left over', () => {
  const used = new Set([...src.matchAll(/'([\w.-]+)'/g)].map(m => m[1])),
    asked = [...src.matchAll(/\bt\(\s*'([\w.-]+)'[,)]/g), ...src.matchAll(/toast\('([\w.-]+)'/g)].map(m => m[1]),
    built = [
      'add',
      'card',
      'cloud.no',
      'gv',
      'ai',
      'bg.scope',
      'call',
      'link',
      'pack',
      'priv',
      'scr',
      'set',
      'nc',
      'st',
      'up.error',
      'ver',
      'verdict',
      'voice',
      'voice-',
      'fb',
      'rate',
    ],
    en = TEXTS.en as Record<string, string>;
  for (const k of asked) if (!/[.-]$/.test(k)) assert.ok(en[k], 'missing ' + k);
  assert.ok(asked.length > 200);
  for (const k of Object.keys(en))
    assert.ok(
      used.has(k) ||
        (k.endsWith('@web') && k.slice(0, -4) in en) ||
        built.some(b => k.startsWith(b.endsWith('-') ? b : b + '.')),
      'unused ' + k,
    );
});
test('numbers and names are filled in', () => {
  assert.equal(makeT('en')('invited.d', { a: 'Team' }), 'Join "Team"?');
  assert.equal(makeT('vi')('nothing here'), 'nothing here');
});
