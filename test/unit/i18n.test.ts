import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { keys, makeT, table, UI_LANGS } from '../../src/renderer/i18n.ts';
test('every string exists in all four languages with the same placeholders', () => {
  for (const k of keys) {
    const v = table[k];
    assert.equal(v.length, 4, k);
    const ph = (s: string) =>
      [...s.matchAll(/\{\w\}/g)]
        .map(m => m[0])
        .sort()
        .join();
    for (const s of v) {
      assert.ok(s.trim(), k);
      assert.equal(ph(s), ph(v[0]), k);
    }
  }
});
test('every literal key used by the interface is defined', () => {
  const src = fs.readFileSync('src/renderer/ui.tsx', 'utf8') + fs.readFileSync('src/renderer/app.ts', 'utf8');
  const used = new Set(
    [...src.matchAll(/\bt\('([\w.-]+)'[,)]/g), ...src.matchAll(/toast\('([\w.-]+)'/g)].map(m => m[1]),
  );
  const t = makeT('en');
  for (const k of used) assert.notEqual(t(k), k, 'missing ' + k);
  assert.ok(used.size > 80);
  assert.equal(UI_LANGS.length, 4);
});
