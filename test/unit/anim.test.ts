// Pictures that move stay moving (shared/anim.ts, 0.6.6).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { animated, pictureType } from '../../src/shared/anim.ts';

const bytes = (...parts: (string | number[])[]) =>
  new Uint8Array(parts.flatMap(p => (typeof p === 'string' ? [...p].map(c => c.charCodeAt(0)) : p)));
const chunk = (type: string, len: number): (string | number[])[] => [[0, 0, 0, len], type, new Array(len + 4).fill(0)];

test('a GIF with two frames moves, one with a single frame does not', () => {
  const head = ['GIF89a', new Array(7).fill(0)] as const,
    frame = [0x21, 0xf9, 0x04, 0, 0, 0, 0, 0, 0x2c];
  assert.equal(animated(bytes(...head, frame, frame)), true);
  assert.equal(animated(bytes(...head, frame)), false);
});
test('animated WebP: by the flag of the extended header, or by its ANIM chunk', () => {
  const vp8x = (flags: number) =>
    bytes('RIFF', [0, 0, 0, 0], 'WEBP', 'VP8X', [10, 0, 0, 0], [flags, 0, 0, 0], new Array(6).fill(0));
  assert.equal(animated(vp8x(0x02)), true);
  assert.equal(animated(vp8x(0x10)), false);
  assert.equal(animated(bytes('RIFF', [0, 0, 0, 0], 'WEBP', 'VP8 ', [4, 0, 0, 0], [0, 0, 0, 0])), false);
});
test('APNG: an acTL chunk before the first IDAT', () => {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  assert.equal(animated(bytes(sig, ...chunk('IHDR', 13), ...chunk('acTL', 8), ...chunk('IDAT', 4))), true);
  assert.equal(animated(bytes(sig, ...chunk('IHDR', 13), ...chunk('IDAT', 4), ...chunk('acTL', 8))), false);
  assert.equal(pictureType(bytes(sig)), 'image/png');
  assert.equal(pictureType(bytes('GIF89a')), 'image/gif');
  assert.equal(pictureType(bytes('GIF89a'), 'image/gif'), 'image/gif');
});
