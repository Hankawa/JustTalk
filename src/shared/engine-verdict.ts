import type { EngineStatus } from './types.ts';

type VoiceState = Pick<EngineStatus, 'speak' | 'onGpu' | 'probe'>;

// A cached speed test only gates a CPU-only engine. A busy GPU keeps its duties.
export function localDubbing(s: VoiceState) {
  return s.speak === 'ready' && (s.onGpu || s.probe?.verdict !== 'captions');
}

export function engineVerdict(s?: EngineStatus) {
  // The stage rows already show startup, sleep and failures.
  if (!s || s.hear !== 'ready' || s.translate !== 'ready' || s.speak !== 'ready') return;
  if (!localDubbing(s)) return 'captions';
  if (s.slow) return 'slow';
  const v = s.probe?.verdict;
  return v === 'ok' || v === 'smooth' ? v : 'ready';
}
