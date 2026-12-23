import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8, open, seal } from './crypto.ts';
import type { VoiceProfile } from '../shared/types.ts';
import { unpack, pack } from '../shared/voicebank.ts';

export interface Slot {
  rev: string;
  on: boolean;
  stored: boolean;
}
export type VoiceOp = 'read' | 'enable' | 'replace' | 'pause' | 'erase';
export function cleanVoice(p: VoiceProfile): VoiceProfile {
  if (
    p?.v !== 2 ||
    typeof p.id !== 'string' ||
    !/^[\w-]{4,64}$/.test(p.id) ||
    typeof p.spk !== 'string' ||
    p.spk.length !== 5464
  )
    throw Error('voice');
  const x = unpack(p.spk);
  if (x.length !== 1024 || !x.every(Number.isFinite) || !x.some(v => v !== 0) || pack(x) !== p.spk)
    throw Error('voice');
  return { v: 2, id: p.id, spk: p.spk };
}
/** After the person deleted their voice, only a copy stored later is theirs to restore; one of unknown age (before 0.7.2) is not. */
export const storedAfter = (gone: number, at?: number) => !gone || (at ?? 0) > gone;
// A different capability for every site. Only the account holder has the decryption key.
export async function voiceRequest(base: string, sk: Uint8Array, op: VoiceOp, slot?: Slot, voice?: VoiceProfile) {
  const site = new URL(base);
  if (site.protocol !== 'https:' && !['127.0.0.1', 'localhost', '[::1]'].includes(site.hostname))
    throw Error('secure transport required');
  const derive = (use: string) => hkdf(sha256, sk, utf8('JustChat voice v1'), utf8(use + ' ' + site.origin), 32);
  const key = derive('seal');
  // `at` (0.7.2): when it was stored, so that a device where the person deleted their voice can tell an older copy from a new one
  const box =
    op === 'replace' || (op === 'enable' && !slot?.stored)
      ? seal(key, { ...cleanVoice(voice!), at: Date.now() })
      : undefined;
  const r = await fetch(new URL('api/voice-sync', site), {
    method: 'POST',
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
    body: JSON.stringify({ token: bytesToHex(derive('access')), rev: slot?.rev, op, box }),
  });
  if (!r.ok) throw Error('voice sync failed');
  const v = await r.json();
  if (
    typeof v.rev !== 'string' ||
    !/^(?:[a-f0-9]{32})?$/.test(v.rev) ||
    typeof v.on !== 'boolean' ||
    typeof v.stored !== 'boolean' ||
    (v.on && !v.stored) ||
    (v.stored && !v.rev) ||
    (op === 'erase' && v.stored) ||
    (op === 'pause' && v.on) ||
    ((op === 'enable' || op === 'replace') && !v.on)
  )
    throw Error('voice sync conflict');
  const state: Slot = { rev: v.rev, on: v.on, stored: v.stored };
  // A damaged ciphertext must not prevent pausing or erasing it.
  let profile: VoiceProfile | undefined, at: number | undefined;
  if (v.on)
    try {
      const raw = open(key, v.box);
      profile = cleanVoice(raw);
      at = Number.isFinite(raw.at) && raw.at > 0 ? raw.at : undefined; // stored before 0.7.2: unknown, so as old as can be
    } catch {}
  return { state, profile, at };
}
