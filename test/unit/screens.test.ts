import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FPS, Screens } from '../../src/net/screens.ts';

// The sharer's own look at what they show (ui/screens.tsx): pictures only for it while nobody else watches, fewer of them, and none once it closes.
test('my own look asks for small pictures only while nobody else watches', () => {
  const wants: number[][] = [],
    feed = { w: 2560, h: 1440, want: (w: number, h: number, fps: number) => wants.push([w, h, fps]), close() {} },
    stream = { getTracks: () => [], getVideoTracks: () => [] } as unknown as MediaStream,
    s = new Screens({ send() {}, ice: () => [], relayOnly: () => false, changed() {}, stream() {} });
  s.start({ stream, feed, mode: 'motion', title: '', kind: 'window', audio: false, w: 2560, h: 1440 }, []);
  assert.deepEqual(wants.at(-1), [0, 0, 0], 'nobody looks: no pictures');
  s.peek(470, 260);
  assert.deepEqual(wants.at(-1), [480, 270, FPS.motion / 2], 'my preview: its own size, half the pictures');
  const n = wants.length;
  s.peek(480, 268);
  assert.equal(wants.length, n, 'a small change of size changes nothing');
  s.peek();
  assert.deepEqual(wants.at(-1), [0, 0, 0], 'closed: no pictures again');
  s.peek(800, 450);
  s.stop([]);
  s.start({ stream, feed, mode: 'detail', title: '', kind: 'window', audio: false, w: 2560, h: 1440 }, []);
  assert.deepEqual(wants.at(-1), [0, 0, 0], 'stopping forgets the preview');
});
