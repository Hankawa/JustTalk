// Three replaceable parts. Adding a provider means writing one of these and a price.
import type { Ask } from './chat.ts';

export interface EarOpts {
  /** languages the person is likely to speak, most likely first */ langs: string[];
  /** nicknames and words of the conversation */ words: string[];
  /** what was said just before */ before: string;
}
export interface EarEvents {
  /** everything understood since `begin`; each call replaces the one before */
  text(text: string, final: boolean, lang?: string): void;
  error(e: Error): void;
  /** once, at the end */
  usage(usd: number, sec: number): void;
}
/** One utterance: 16 kHz mono PCM goes in as it is spoken. The browser decides where it ends. */
export interface EarTask {
  push(pcm: Buffer): void;
  commit(): void;
  abort(): void;
}
export interface Ear {
  readonly model: string;
  /** somebody is about to speak: connect now */ warm(): void;
  /** the most an utterance of this length may cost, for a provider that is not priced per token (prices.ts) */ estimate?(
    sec: number,
  ): number;
  begin(o: EarOpts, on: EarEvents): EarTask;
  close(): void;
}
export interface Mind {
  readonly model: string;
  estimate(system: string, user: string): number;
  /** a translator that writes its own instruction from the parts (our engine) instead of taking a finished prompt */
  ask?(a: Ask, signal: AbortSignal): Promise<{ text: string; usd: number; tokens: number }>;
  write(system: string, user: string, signal: AbortSignal): Promise<{ text: string; usd: number; tokens: number }>;
}
export interface SpeakOpts {
  text: string;
  lang: string;
  /** a voice created before; otherwise one of the provider's own, the same for the same seed */ voice?: string;
  seed: number;
  signal: AbortSignal;
}
export interface Mouth {
  readonly model: string;
  readonly provider: string;
  /** where recordings for voices are stored, shown to people before they agree */ readonly place: string;
  estimate(text: string): number;
  /** 24 kHz mono PCM */
  speak(o: SpeakOpts, pcm: (b: Buffer) => void): Promise<{ usd: number; sec: number }>;
  createVoice(wav: Buffer, lang: string): Promise<{ id: string; usd: number }>;
  deleteVoice(id: string): Promise<void>;
  close(): void;
}
