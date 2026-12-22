import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineVerdict, localDubbing } from '../../src/shared/engine-verdict.ts';
import type { EngineStatus } from '../../src/shared/types.ts';

const e: EngineStatus = {
  hear: 'ready',
  translate: 'ready',
  speak: 'ready',
  world: 'stopped',
  device: 'GPU',
  onGpu: true,
  gpus: [],
  errors: [],
  pids: [],
  probe: { asrMs: 100, mtMs: 100, voiceFirstMs: 200, voiceRtf: 1.2, verdict: 'captions', at: 1 },
};

test('a historical slow test cannot disable GPU dubbing or outlive recovery in settings', () => {
  assert.equal(localDubbing(e), true);
  assert.equal(engineVerdict({ ...e, slow: true }), 'slow');
  assert.equal(engineVerdict({ ...e, slow: false }), 'ready');
  assert.equal(engineVerdict({ ...e, probe: undefined }), 'ready');
  const ok = { ...e, probe: { ...e.probe!, verdict: 'ok' as const } };
  assert.equal(engineVerdict(ok), 'ok');
  assert.equal(engineVerdict({ ...ok, slow: true }), 'slow');
});
test('CPU fallback and unavailable stages remain distinct', () => {
  const cpu = { ...e, onGpu: false, device: 'CPU' };
  assert.equal(localDubbing(cpu), false);
  assert.equal(engineVerdict(cpu), 'captions');
  assert.equal(localDubbing({ ...cpu, probe: undefined }), true);
  assert.equal(localDubbing({ ...e, speak: 'failed' }), false);
  assert.equal(engineVerdict({ ...e, speak: 'failed' }), undefined);
  assert.equal(engineVerdict({ ...e, hear: 'starting' }), undefined);
});
