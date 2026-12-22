import type { App } from './app.ts';
import type { Piece } from '../shared/types.ts';
import type { Lang } from '../shared/langs.ts';
import { GENERIC } from '../shared/voices.ts';

export const pairLanguages: Lang[] = ['zh', 'en', 'ja', 'ko'];
type Ear = 0 | 1;
export type Caption = { source: string; ear?: Ear; translation?: string; warning?: boolean };

export function readyForPair({ state: s, ai }: App) {
  return (
    !s.call &&
    !s.incoming &&
    !s.set.cloudSelf &&
    !ai.onCloud &&
    s.engine?.hear === 'ready' &&
    s.engine.translate === 'ready' &&
    s.engine.speak === 'ready'
  );
}

// This output bypasses the call mix, spatial panning and recording destinations.
export class EarOutput {
  private next = 0;
  private nodes = new Set<AudioBufferSourceNode>();
  private drained?: () => void;
  // One consumer waits for the last scheduled chunk, including on cancellation.
  idle() {
    if (this.nodes.size)
      return new Promise<void>(resolve => {
        this.drained = resolve;
      });
  }
  private settle() {
    if (this.nodes.size) return;
    this.drained?.();
    this.drained = undefined;
  }
  play(ctx: AudioContext, ear: Ear, pcm: Int16Array, level: number, ended?: () => void) {
    if (!pcm.length) return;
    const buffer = ctx.createBuffer(2, pcm.length, 24000);
    const channel = buffer.getChannelData(ear);
    for (let i = 0; i < pcm.length; i++) channel[i] = (pcm[i] / 32768) * level;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    this.nodes.add(source);
    source.onended = () => {
      source.disconnect();
      this.nodes.delete(source);
      this.settle();
      ended?.();
    };
    const start = Math.max(ctx.currentTime, this.next);
    source.start(start);
    this.next = start + buffer.duration;
  }
  stop() {
    for (const node of this.nodes) {
      node.onended = null;
      node.stop();
      node.disconnect();
    }
    this.nodes.clear();
    this.settle();
    this.next = 0;
  }
}

export async function listenTogether(
  app: App,
  languages: [Lang, Lang],
  consent: boolean,
  signal: AbortSignal,
  show: (line: Caption) => void,
  failed: () => void,
) {
  if (
    !consent ||
    signal.aborted ||
    !readyForPair(app) ||
    languages[0] === languages[1] ||
    languages.some(l => !pairLanguages.includes(l))
  )
    throw new Error('pair-unavailable');
  const { ctx, ready } = app.mixer,
    settings = app.state.set;
  const output = new EarOutput();
  // Keep one follow-up even while the previous voice is still playing.
  let busy = false,
    waiting: Piece | undefined,
    overflow: string | undefined;
  const session = app.ai.localPair(
    hear,
    source => {
      if (!signal.aborted && !busy) show({ source });
    },
    failed,
  );
  const unsubscribe = app.subscribe(() => {
    if (!readyForPair(app)) failed();
  });
  signal.addEventListener(
    'abort',
    () => {
      waiting = undefined;
      overflow = undefined;
      output.stop();
      unsubscribe();
      session.close();
    },
    { once: true },
  );

  function hear(p: Piece) {
    if (signal.aborted || p.nonverbal || !p.text) return;
    if (p.weak?.length || !languages.includes(p.lang) || waiting) {
      if (busy) overflow = p.text;
      show({ source: p.text, warning: true });
    } else if (busy) waiting = p;
    else void render(p);
  }

  async function render(p: Piece) {
    busy = true;
    const source = p.text,
      ear = p.lang === languages[0] ? 1 : 0,
      lang = languages[ear];
    let translation: string | undefined;
    show({ source, ear });
    try {
      translation = await session.translate(source, p.lang, lang);
      if (signal.aborted) return;
      if (!translation) throw new Error('empty');
      show({ source, ear, translation, warning: !!overflow });
      await session.say(translation, lang, GENERIC[ear].spk, pcm => {
        if (signal.aborted) return;
        try {
          output.play(ctx, ear, pcm, settings.volume * settings.dub);
        } catch {
          failed();
        }
      });
    } catch {
      if (!signal.aborted) show({ source, ear, translation, warning: true });
    } finally {
      await output.idle();
      busy = false;
      const next = waiting;
      waiting = undefined;
      if (!signal.aborted && next) void render(next);
      else if (!signal.aborted && overflow) {
        show({ source: overflow, warning: true });
        overflow = undefined;
      }
    }
  }

  await Promise.all([ready, ctx.resume()]);
  if (signal.aborted) return;
  if (ctx.destination.channelCount < 2 || !(await session.open(languages))) throw new Error('unavailable');
  if (signal.aborted) return;
  // Same worklet as Mixer.openMic. Use a separate track so a late permission
  // response cannot replace a call microphone or feed its replay buffer.
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      deviceId: settings.mic && settings.mic !== 'default' ? { exact: settings.mic } : undefined,
      noiseSuppression: settings.noise,
      echoCancellation: settings.echo,
      autoGainControl: true,
      channelCount: 1,
      sampleRate: 48000,
    },
  });
  const release = () => stream.getTracks().forEach(t => t.stop());
  if (signal.aborted) return release();
  signal.addEventListener('abort', release, { once: true });
  const track = stream.getAudioTracks()[0];
  if (!track || track.readyState !== 'live') throw new Error('mic');
  track.addEventListener('ended', failed, { signal });
  const input = ctx.createMediaStreamSource(stream),
    gain = ctx.createGain(),
    tap = new AudioWorkletNode(ctx, 'tap', { numberOfOutputs: 0 });
  signal.addEventListener(
    'abort',
    () => {
      tap.port.onmessage = null;
      tap.port.close();
      input.disconnect();
      gain.disconnect();
      tap.disconnect();
    },
    { once: true },
  );
  tap.addEventListener?.('processorerror', failed, { signal });
  gain.gain.value = settings.micGain;
  tap.port.onmessage = e => {
    if (!signal.aborted) session.push(e.data);
  };
  input.connect(gain).connect(tap);
}
