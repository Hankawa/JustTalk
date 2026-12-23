import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { RATE } from '../../src/engine/audio.ts';
import { Engine } from '../../src/engine/engine.ts';
import type { Piece } from '../../src/shared/types.ts';

// Exercise the real stream and VAD timing with no native processes or models.
function fixture() {
  const engine = new Engine({ nativeDir: '', modelsDir: '.', logDir: '', vadModel: '', device: 'cpu' });
  const extraction: { resolve: (v: { spk: string }) => void; reject: (e: Error) => void }[] = [];
  let sentence = 0;
  Object.assign(engine, {
    makeVad: () => () => true,
    hear: async () => ({ text: `This is sentence ${++sentence}.`, lang: 'en', conf: 0.95 }),
    ear: { state: 'ready' },
    mouth: { state: 'ready' },
    tts: {
      extract: () => new Promise((resolve, reject) => extraction.push({ resolve, reject })),
    },
  });
  const pieces: Piece[] = [],
    finals: string[] = [],
    started: number[] = [];
  engine.on('piece', (p: Piece) => {
    pieces.push(p);
    finals.push(p.text);
  });
  engine.on('utteranceEnd', () => finals.push('end'));
  engine.on('speech', d => {
    if (d.active) started.push(d.uid);
  });
  const open = () => assert.equal(engine.openStream('self', { expressive: true, langs: ['en'] }), true);
  const speak = () => {
    engine.pushAudio('self', new Float32Array(RATE).fill(0.2));
    return engine.flushStream('self');
  };
  return { engine, extraction, pieces, finals, started, open, speak };
}

test('speaker extraction runs concurrently but cannot reorder final sentences or outrun flush', async () => {
  const { extraction, pieces, finals, open, speak } = fixture();
  open();
  let flushed = false;
  const first = speak().then(() => {
    flushed = true;
  });
  const second = speak();
  await setImmediate();
  assert.equal(extraction.length, 2, 'second extraction can start while first is pending');
  extraction[1].resolve({ spk: 'second voice' });
  await setImmediate();
  assert.deepEqual(
    pieces.map(p => p.text),
    [],
    'second final must not overtake first',
  );
  assert.deepEqual(finals, []);
  assert.equal(flushed, false);
  extraction[0].reject(new Error('voice extraction unavailable'));
  await Promise.all([first, second]);
  assert.deepEqual(finals, ['This is sentence 1.', 'end', 'This is sentence 2.', 'end']);
  assert.deepEqual(
    pieces.map(p => p.spk),
    [undefined, 'second voice'],
  );
});

test('reopening a stream neither waits for nor publishes its old pending extraction', async t => {
  t.mock.method(Date, 'now', () => 1_800_000_000_000);
  const { engine, extraction, pieces, finals, started, open, speak } = fixture();
  open();
  const old = speak();
  await setImmediate();
  assert.equal(extraction.length, 1);
  engine.closeStream('self');
  open();
  const current = speak();
  await setImmediate();
  assert.equal(extraction.length, 2);
  extraction[1].resolve({ spk: 'new voice' });
  await current;
  assert.deepEqual(
    pieces.map(p => p.text),
    ['This is sentence 2.'],
  );
  extraction[0].resolve({ spk: 'old voice' });
  await old;
  assert.deepEqual(finals, ['This is sentence 2.', 'end']);
  assert.ok(started[1] > started[0], 'same-second reconnect must not reuse the old utterance id');
});
