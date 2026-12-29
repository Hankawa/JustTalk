// The in-game overlay's settings and lists, and the caption look (0.7.6).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  accelerator,
  defaultHud,
  normalHud,
  recentChat,
  shownPeople,
  HUD_KEY,
  type HudMsg,
  type HudPerson,
} from '../../src/shared/hud.ts';
import { captionFamily, cleanFont, normalLook, BASE_STACK } from '../../src/shared/captions.ts';

test('a stored overlay setting from nothing, or from nonsense, is the default', () => {
  assert.deepEqual(normalHud(undefined), defaultHud);
  const h = normalHud({
    on: true,
    key: '',
    voice: { x: 500, y: -3, opacity: 9, show: 'x', names: 'y', size: 'z' } as never,
    chat: { w: 5, h: 99999 } as never,
  });
  assert.equal(h.on, true);
  assert.equal(h.key, HUD_KEY);
  assert.deepEqual(
    [h.voice.x, h.voice.y, h.voice.opacity, h.voice.show, h.voice.names, h.voice.size],
    [100, 0, 1, 'always', 'always', 'm'],
  );
  assert.deepEqual([h.chat.w, h.chat.h], [240, 800]);
});

test('a widget switched off stays off, the others keep their defaults', () => {
  const h = normalHud({ voice: { on: false } as never });
  assert.equal(h.voice.on, false);
  assert.equal(h.chat.on, true);
  assert.equal(normalHud({ display: 7 }).display, 7);
  assert.equal('display' in normalHud({}), false);
});

test('the voice widget lists everybody, or only who speaks', () => {
  const p = (id: string, talking: boolean): HudPerson => ({ id, name: id, hue: 0, face: '', talking, muted: false });
  const all = [p('a', true), p('b', false), p('me', false)];
  assert.equal(shownPeople(all, 'always').length, 3);
  assert.deepEqual(
    shownPeople(all, 'speaking').map(x => x.id),
    ['a'],
  );
});

test('the chat widget shows the latest messages, in "new" mode only for a while', () => {
  const now = 1_000_000;
  const m = (k: string, ago: number): HudMsg => ({ key: k, name: k, hue: 0, text: k, at: now - ago });
  const l = [m('old', 60000), m('a', 15000), m('b', 3000)];
  assert.deepEqual(
    recentChat(l, 'new', now).map(x => x.key),
    ['a', 'b'],
  );
  assert.deepEqual(
    recentChat(l, 'always', now).map(x => x.key),
    ['old', 'a', 'b'],
  );
  assert.equal(
    recentChat(
      Array.from({ length: 20 }, (_, i) => m(String(i), 0)),
      'always',
      now,
    ).length,
    6,
  );
});

test('a chosen font goes in front of the default stack, which still covers every script', () => {
  assert.equal(captionFamily(undefined), BASE_STACK);
  assert.equal(captionFamily({ font: 'KaiTi' }), `"KaiTi", ${BASE_STACK}`);
  assert.equal(captionFamily({ font: 'KaiTi' }, 'var(--ui-font)'), '"KaiTi", var(--ui-font)');
  // a CSS-wide keyword inside a font list invalidates the whole value: it is replaced by the stack
  assert.equal(captionFamily({ font: 'KaiTi' }, 'inherit'), `"KaiTi", ${BASE_STACK}`);
});

test('a font name cannot end the CSS it is put into', () => {
  assert.equal(cleanFont('Evil"; } body { display:none'), 'Evil body display:none');
  assert.equal(cleanFont("  Noto   Sans\\'SC  "), 'Noto SansSC');
  assert.ok(!captionFamily({ font: 'a"b;c{d}' }).slice(0, -BASE_STACK.length).match(/[;{}]/));
});

test('the caption size stays between 80 and 200 percent, in steps of 5', () => {
  assert.equal(normalLook({ scale: 5 }).scale, 2);
  assert.equal(normalLook({ scale: 0.1 }).scale, 0.8);
  assert.equal(normalLook({ scale: 1.23 }).scale, 1.25);
  assert.equal(normalLook({ scale: NaN }).scale, 1);
  assert.deepEqual(normalLook(undefined), { font: '', scale: 1, bold: false });
});

test('a key press becomes an Electron accelerator; a plain key would block typing and is refused', () => {
  const k = (code: string, m: Partial<Record<'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey', boolean>> = {}) =>
    accelerator({ code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...m });
  assert.equal(k('Backquote', { shiftKey: true }), 'Shift+`');
  assert.equal(k('KeyO', { ctrlKey: true, shiftKey: true }), 'Control+Shift+O');
  assert.equal(k('F10'), 'F10');
  assert.equal(k('KeyA'), undefined);
  assert.equal(k('ShiftLeft', { shiftKey: true }), undefined);
  assert.equal(k('Digit3', { altKey: true }), 'Alt+3');
});

test('the overlay is on unless the person turned it off, and shows over full-screen programs unless "always" was chosen', () => {
  assert.equal(normalHud(undefined).on, true);
  assert.equal(normalHud({}).on, true);
  assert.equal(normalHud({ on: false }).on, false);
  assert.equal(normalHud(undefined).when, 'game');
  assert.equal(normalHud({ when: 'always' }).when, 'always');
  assert.equal(normalHud({ when: 'sometimes' as never }).when, 'game');
});
