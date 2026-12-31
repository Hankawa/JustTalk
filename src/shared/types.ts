import type { Stage } from './catalog.ts';
import type { Lang } from './langs.ts';
import type { VoiceProfile } from '../engine/tts.ts';
import type { Gpu } from '../engine/native.ts';
export type { VoiceProfile, Gpu };
export type StageState = 'stopped' | 'starting' | 'ready' | 'failed';
export interface ProbeResult {
  asrMs: number;
  mtMs: number;
  voiceFirstMs: number;
  voiceRtf: number;
  verdict: 'smooth' | 'ok' | 'captions' | 'none';
  at: number;
}
export interface EngineStatus {
  hear: StageState;
  translate: StageState;
  speak: StageState;
  world: StageState;
  /** the voice of simultaneous interpretation (experimental, 0.7.8): runs only while that option is on */ simul?: StageState;
  device: string;
  onGpu: boolean;
  /** stages on the processor although there is a graphics card: too little free graphics memory, or left to a game */ cpuStages?: Stage[];
  gpus: Gpu[];
  gpuIssue?: import('../engine/native.ts').GpuCheck['issue'];
  nvidiaVisible?: boolean;
  errors: string[];
  /** dubbing falls behind at the moment, for example because a game needs the graphics card */ slow?: boolean;
  probe?: ProbeResult;
  pids: number[];
  /** stages the engine moved between the graphics card and the processor while running, the latest last (engine/governor.ts) */
  moves?: { at: number; stage: Stage; to: 'gpu' | 'cpu'; why: string; ms: number; ok: boolean }[];
}
/** What a participant's computer can do for the conversation. */
export interface Caps {
  hear: boolean;
  translate: boolean;
  speak: boolean;
  /** languages it can translate into and speak; versions before 0.2.1 do not say, see plan.ts */
  writes?: Lang[];
  says?: Lang[];
  power: number;
  /** each sentence costs money, because a hosted service does the work */ paid?: boolean;
  /** Understands computer-first assignment; browser cloud is only a fallback. */ localFirst?: boolean;
  fallback?: boolean;
  /** shares the work between several helpers (0.4.0 and later) */ spread?: boolean;
  /** its owner wants other computers to do the work for others first */ busy?: boolean;
  /** 0.4.8 and later: helpers keep their work while others come, and come from the same side of the border first (plan.ts) */ stay?: boolean;
  /** mainland China or elsewhere, from the time zone: which side of its border the computer is on */ zone?: 'cn' | 'x';
  /** when it came into this call, on its own clock: earlier helpers keep their work */ since?: number;
}
export interface Piece {
  stream: string;
  uid: number;
  seq: number;
  text: string;
  lang: Lang;
  startMs: number;
  endMs: number;
  nonverbal?: boolean;
  /** how sure the recogniser was, 0..1 */ conf?: number;
  weak?: string[];
  mood: number;
  asrMs: number;
  /** from the end of the speech to the text: waiting for silence, then recognising */ lagMs?: number;
  /** how high this person usually speaks, in semitones (audio.ts), once a few sentences were heard: chooses a generic voice (research 21) */ f0?: number;
  spk?: string;
  paused?: boolean;
}
/** What the app knows about a conversation. `people`: everybody who may be mentioned, with the language their nickname comes from. */
/** Background people wrote for a group or a friend. Plain words; `at` decides which of two edits is newer. */
export interface Word {
  w: string;
  /** other names for it, or what it means */ aka: string[];
}
export interface Background {
  about: string;
  words: Word[];
  at: number;
}
export interface LoreInput {
  /** `away`: not in this call (a member of the place, a friend); the translator knows the name, the recogniser is not told it */
  people: { name: string; lang: Lang; aka: string[]; away?: boolean }[];
  words: { w: string; aka: string[] }[];
  about: string;
  /** languages heard and spoken here */ langs: Lang[];
}
export interface SpeakRequest {
  id: string;
  text: string;
  lang: Lang;
  voice?: VoiceProfile;
  spk?: string;
  spkSec?: number;
  mood?: number;
  /** for the paid service: permission to use the voice this person stored there, and which of its own voices to use otherwise */
  cloud?: string;
  seed?: number;
}
