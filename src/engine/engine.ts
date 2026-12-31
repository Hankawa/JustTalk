// The local AI engine: owns the native servers and exposes hear / translate / speak. Runs in its own process; no Electron imports.
import { localDubbing } from '../shared/engine-verdict.ts';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { NativeServer, checkGpus, type GpuCheck, reapStale, type Gpu, type ServerSpec } from './native.ts';
import { GpuWatch, type GpuSample } from './gpumem.ts';
import { Governor, type Move, type StageNow } from './governor.ts';
import { underway } from './http.ts';
import { recogniser, settled, Tongues, unprompted, type Hear } from './asr.ts';
import type { HearOpts } from './speech.ts';
import { FAST, SLOW, Segmenter, type Pace } from './segmenter.ts';
import { Translator, type Tone, type Turn } from './mt.ts';
import { PacedSpeaker, Speaker, blend, validProfile, type PacedFeed, type VoiceProfile, WorldSpeaker } from './tts.ts';
import { ModelStore } from './models.ts';
import { Lore, askName, whereFrom } from './lore.ts';
import { GLOSS } from '../shared/lexicon.ts';
import { detector, SileroNet } from '../shared/vad.ts';
import { RATE, down24to16, prosody, rmsDb } from './audio.ts';
import { isLang, LANG, LANGS, speechUnits, type Lang } from '../shared/langs.ts';
import type { Stage } from '../shared/catalog.ts';
import type { Shard } from '../shared/lexicon.ts';
import type { Caps, EngineStatus, LoreInput, Piece, ProbeResult, SpeakRequest } from '../shared/types.ts';
/** sentences the voice server makes together on a graphics card (bench/ttsbatch.mjs: 12 s of voice per second alone, 21 with three) */
const TTS_BATCH = 3;
/** On a graphics card the weights are read once into graphics memory; mapping the file as well kept it in main memory for nothing, 1.1 to 1.3 GB per
 *  server, about 2.4 GB for recognition and translation together. Not mapping it also starts sooner, at the same speed afterwards (.lab/mem/mt.mjs,
 *  2026-12-19, docs/research/24-small-and-light.md). Without a graphics card the processor reads the weights from the mapped file, so it stays mapped. */
const READ_ONCE = ['--load-mode', 'none'];
export interface EngineOpts {
  nativeDir: string;
  modelsDir: string;
  logDir: string;
  vadModel: string;
  store?: ConstructorParameters<typeof ModelStore>[2];
  /** 'lean': the graphics card, but translation on the processor, to leave graphics memory to a game */ device?:
    'auto' | 'cpu' | 'lean' | number;
  attach?: Record<'ear' | 'mind' | 'mouth', { port: number; token: string }>;
}
/** Validates and normalises an enrolment recording (trim by relative level, gentle gain to -22 dBFS). Throws a user-facing reason code. */
export function prepareVoiceClip(p: Float32Array): Float32Array {
  let clip = 0;
  const hist = new Uint32Array(1001);
  for (const v of p) {
    const m = Math.abs(v);
    if (m > 0.985) clip++;
    hist[Math.min(1000, Math.round(m * 1000))]++;
  }
  let acc = 0,
    peak = 1000;
  while (peak > 0 && (acc += hist[peak]) < p.length * 0.002) peak--;
  const pk = peak / 1000;
  if (pk < 0.012) throw new Error('voice-too-quiet');
  if (clip > p.length * 0.002) throw new Error('voice-clipped');
  const th = Math.max(0.003, pk * 0.06);
  let a = 0,
    b = p.length;
  while (a < b && Math.abs(p[a]) < th) a++;
  while (b > a && Math.abs(p[b - 1]) < th) b--;
  const x = p.slice(Math.max(0, a - RATE / 5), Math.min(p.length, b + RATE / 5));
  if (x.length < RATE * 4) throw new Error('voice-too-short');
  const g = Math.min(8, 10 ** ((-22 - rmsDb(x)) / 20), 0.95 / Math.max(pk, 0.01));
  return x.map(v => Math.max(-1, Math.min(1, v * g)));
}
/** which paced voice: Chinese and English targets (the adapter the owner tested in the lab), or the eight-language one */
export type SimulVariant = 'zhen' | 'ml';
const SIMUL_VOICE: Record<SimulVariant, string> = { zhen: 'simul-voice-zhen', ml: 'simul-voice-ml' };
const median = (x: number[]) => [...x].sort((a, b) => a - b)[x.length >> 1] ?? 0;
const bare = (s: string) => s.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
export class Engine extends EventEmitter {
  readonly models: ModelStore;
  private o: EngineOpts;
  private ear?: NativeServer;
  private mind?: NativeServer;
  private mindId = 'mt';
  private mouth?: NativeServer;
  private hear!: Hear;
  /** names, words and background of the current conversation */ readonly lore = new Lore((n, from, to) =>
    this.mt && this.mind?.state === 'ready'
      ? askName((t, l) => this.mt!.translate(t, l), n, from, to)
      : Promise.resolve(undefined),
  );
  private mt?: Translator;
  private tts?: Speaker;
  private extra?: NativeServer;
  private worldTts?: WorldSpeaker;
  private wantWorld = false;
  /** simultaneous interpretation (experimental, 0.7.8): its voice server, and whether the translator carries the prefix adapter */
  private paced?: NativeServer;
  private pacedTts?: PacedSpeaker;
  private simulWant?: SimulVariant;
  private mindLora = false;
  /** Real sentences tell more than a test at some other moment: which voice is falling behind right now. */
  private slow = { first: false, world: false };
  /** sentences being spoken right now, per voice server */
  private inFlight = { first: 0, world: 0 };
  private paces = { first: [] as number[], world: [] as number[] };
  private again: Partial<Record<'first' | 'world', { timer: any; wait: number }>> = {};
  private lastUid = 0;
  private streams = new Map<
    string,
    { drained: () => Promise<void>; who: Tongues; seg: Segmenter; base: { f0: number; db: number; n: number } }
  >();
  private gpus: Gpu[] = [];
  private gpu?: Gpu;
  private gpuCheck?: GpuCheck;
  private aborts = new Map<string, AbortController>();
  private probeResult?: ProbeResult;
  private stages: Stage[] = [];
  constructor(o: EngineOpts) {
    super();
    this.o = o;
    this.models = new ModelStore(o.modelsDir, s => this.emit('model', s), o.store);
  }
  status(): EngineStatus {
    const st = (s?: NativeServer) => s?.state ?? 'stopped';
    return {
      hear: st(this.ear),
      translate: st(this.mind),
      speak: st(this.mouth),
      world: st(this.extra),
      simul: st(this.paced),
      device: this.gpu ? this.gpu.name : 'CPU',
      onGpu: !!this.gpu,
      cpuStages: this.gpu ? [...this.cpuStages] : [],
      gpus: this.gpus,
      gpuIssue: this.gpuCheck?.issue,
      nvidiaVisible: this.gpuCheck?.nvidiaVisible,
      errors: [this.ear, this.mind, this.mouth, this.extra, this.paced].flatMap(s =>
        s?.state === 'failed' ? [s.lastError] : [],
      ),
      slow: this.slow.first || this.slow.world,
      probe: this.probeResult,
      pids: [this.ear, this.mind, this.mouth, this.extra, this.paced].flatMap(s => (s?.pid ? [s.pid] : [])),
      ...(this.moves.length ? { moves: this.moves.slice(-6) } : {}),
    };
  }
  caps(): Caps {
    const s = this.status();
    return {
      hear: s.hear === 'ready',
      translate: s.translate === 'ready',
      // Whether this computer can dub is decided by what it is (a graphics card, or a test that showed it keeps up), never by how it is doing
      // this minute: a computer that falls behind goes on with its own work and lets captions carry the moment (net/interpreter.ts), instead
      // of handing it to somebody else's and back (docs/research/14-shared-compute.md).
      speak: localDubbing(s),
      writes: LANGS.map(l => l.code),
      says: LANGS.filter(l => !l.world || this.canWorld()).map(l => l.code),
      // what the computer is, not how it is doing
      power: this.gpu && !this.gpu.integrated ? 3 : this.probeResult?.verdict === 'smooth' ? 2 : 1,
    };
  }
  private changed = () => this.emit('status', this.status());
  async detect() {
    this.gpuCheck = await checkGpus(path.join(this.o.nativeDir, 'llama'));
    this.gpus = this.gpuCheck.gpus;
    const d = this.o.device ?? 'auto';
    this.gpu =
      d === 'cpu'
        ? undefined
        : typeof d === 'number'
          ? this.gpus.find(g => g.index === d)
          : [...this.gpus].filter(g => !g.integrated && g.totalMB >= 3500).sort((a, b) => b.totalMB - a.totalMB)[0];
    return this.gpus;
  }
  async rescan() {
    // An explicit test can rediscover a card. Do not change the running servers here.
    const result = await checkGpus(path.join(this.o.nativeDir, 'llama'));
    if (!this.gpus.length) {
      this.gpuCheck = result;
      this.gpus = result.gpus;
      this.changed();
    }
    return result.gpus.some(g => !g.integrated && g.totalMB >= 3500);
  }
  setDevice(d: 'auto' | 'cpu' | 'lean' | number) {
    this.o.device = d;
  }
  /** Starts every stage whose model files are present. Stages start in parallel and are useful independently. */
  async start(want: Stage[] = ['hear', 'translate', 'speak']): Promise<EngineStatus> {
    const at = this.o.attach;
    if (!at) await reapStale(this.o.logDir);
    await this.detect();
    const g = this.gpu;
    const jobs: Promise<unknown>[] = [];
    this.stages = want;
    const threads = this.threads();
    const full = this.models.ready(['asr', 'asr-audio']),
      small = this.models.ready(['asr-lite', 'asr-lite-audio']);
    if (!this.ear && !this.mind && !this.mouth) this.place(!full);
    // a server on the graphics card gets one thread: more only spin, 1.5 s of processor time per sentence instead of 0.15
    const ge = this.cpuStages.has('hear') ? undefined : g,
      gm = this.cpuStages.has('translate') ? undefined : g,
      gs = this.cpuStages.has('speak') ? undefined : g;
    // on the processor the small recogniser: the large one takes 370 ms for 3 s of speech there, 650-800 beside a game (research 37)
    const lite = !full || (!ge && small);
    if (
      want.includes('hear') &&
      !this.ear &&
      this.models.ready(lite ? ['asr-lite', 'asr-lite-audio'] : ['asr', 'asr-audio'])
    ) {
      this.models.retire();
      this.earLite = lite;
      this.ear = new NativeServer(this.earSpec(ge, lite, threads), this.o.logDir, this.changed);
      {
        const at = () => this.ear!.base,
          key = () => this.ear!.token,
          // in the speaker's own language first: framed in another one, short English came out as Chinese (docs/research/20)
          hints = (o: HearOpts) =>
            this.lore.hearing(o.langs?.length ? [...new Set([...o.langs, ...this.heard])] : this.heard);
        this.hear = this.timed(
          unprompted(
            recogniser(at, key, o => hints(o).prompt),
            recogniser(at, key, () => ''),
            hints,
          ),
        );
      }
      jobs.push(
        (at ? this.ear.attach(at.ear) : this.ear.start()).then(() =>
          this.hear(new Float32Array(16000)).catch(() => {}),
        ),
      );
    }
    const mtId = 'mt';
    if (this.mind && this.mindId !== mtId) {
      await this.mind.stop();
      this.mind = this.mt = undefined;
    }
    if (want.includes('translate') && !this.mind && this.models.ready([mtId])) {
      this.mindId = mtId;
      this.mind = new NativeServer(this.mindSpec(gm, threads), this.o.logDir, this.changed);
      this.mt = new Translator(
        () => this.mind!.base,
        () => this.mind!.token,
      );
      jobs.push(
        (at ? this.mind.attach(at.mind) : this.mind.start()).then(() =>
          this.mt!.translate('你好', 'en').catch(() => {}),
        ),
      );
    }
    if (want.includes('speak') && !this.mouth && this.models.ready(['tts', 'tts-codec'])) {
      this.mouth = new NativeServer(this.mouthSpec(gs), this.o.logDir, this.changed);
      this.tts = new Speaker(
        () => this.mouth!.base,
        () => this.mouth!.token,
      );
      jobs.push(
        (at ? this.mouth.attach(at.mouth) : this.mouth.start()).then(() =>
          this.tts!.speakAll({ text: 'Ready.', lang: 'en' }).catch(() => {}),
        ),
      );
    }
    jobs.push(this.startWorld());
    const r = await Promise.allSettled(jobs);
    for (const x of r) if (x.status === 'rejected') this.emit('fault', String(x.reason?.message ?? x.reason));
    this.govern();
    this.changed();
    return this.status();
  }
  private threads() {
    return process.env.JT_THREADS ?? String(Math.max(2, Math.min(8, Math.floor(os.cpus().length / 2))));
  }
  private driverEnv(g?: Gpu): Record<string, string> {
    return g && this.gpuCheck?.driverFile ? { VK_DRIVER_FILES: this.gpuCheck.driverFile } : {};
  }
  private earSpec(g: Gpu | undefined, lite: boolean, threads: string): ServerSpec {
    const [asr, audio] = lite ? ['asr-lite', 'asr-lite-audio'] : ['asr', 'asr-audio'];
    return {
      name: 'ear',
      exe: path.join(this.o.nativeDir, 'llama', 'llama-server.exe'),
      cwd: path.join(this.o.nativeDir, 'llama'),
      // the speech encoder reserved working memory for 30 s of sound (554 MB); 10 s takes 185 MB and it grows by itself for longer passes
      env: { ...this.driverEnv(g), JT_AUDIO_WARMUP_FRAMES: '1000' },
      args: port => [
        '-m',
        this.models.path(asr),
        '--mmproj',
        this.models.path(audio),
        '--host',
        '127.0.0.1',
        '--port',
        String(port),
        '-c',
        '2560',
        '-np',
        '2',
        '--kv-unified',
        '-ctk',
        'q8_0',
        '-ctv',
        'q8_0',
        '-fa',
        'on',
        '-b',
        '1024',
        '-ub',
        '256',
        '-t',
        g ? '1' : threads,
        '--cache-ram',
        '0',
        '--no-webui',
        '--spec-type', // accepts guesses, see native/patch-llama.mjs
        'ngram-simple',
        ...(g
          ? ['-ngl', '99', '--device', `Vulkan${g.index}`, ...READ_ONCE]
          : ['-ngl', '0', '--device', 'none', '--no-mmproj-offload']),
      ],
    };
  }
  private mindSpec(g: Gpu | undefined, threads: string): ServerSpec {
    return {
      name: 'mind',
      env: this.driverEnv(g),
      exe: path.join(this.o.nativeDir, 'llama', 'llama-server.exe'),
      cwd: path.join(this.o.nativeDir, 'llama'),
      args: port => [
        '-m',
        this.models.path(this.mindId),
        '--host',
        '127.0.0.1',
        '--port',
        String(port),
        '-c', // prompts are under 1000 tokens even with background and four lines of context; 4096 reserved 128 MB more for nothing
        '2048',
        '-np',
        '2',
        '--kv-unified',
        '-b',
        '1024',
        '-ub',
        '256',
        '-t',
        g ? '1' : threads,
        '--cache-ram',
        '0',
        '--no-webui',
        '--spec-type', // accepts guesses, see native/patch-llama.mjs
        'ngram-simple',
        // simultaneous interpretation: the prefix adapter at weight 0 unless a request asks for it, so every other translation stays the plain model's
        ...(this.mindLora ? ['--lora', this.models.path('simul-mt'), '--lora-init-without-apply'] : []),
        ...(g ? ['-ngl', '99', '--device', `Vulkan${g.index}`, ...READ_ONCE] : ['-ngl', '0', '--device', 'none']),
      ],
    };
  }
  private mouthSpec(g: Gpu | undefined): ServerSpec {
    return {
      name: 'mouth',
      env: this.driverEnv(g),
      exe: path.join(this.o.nativeDir, 'llama', 'tts-server.exe'),
      cwd: path.join(this.o.nativeDir, 'llama'),
      args: port => [
        '--model',
        this.models.path('tts'),
        '--codec',
        this.models.path('tts-codec'),
        '--port',
        String(port),
        '--device',
        g ? `Vulkan${g.index}` : 'CPU',
        '--max-batch',
        g ? String(TTS_BATCH) : '1',
      ],
    };
  }

  // ---- following the graphics card while running (research 37) -------------------------------------------------------------
  private gov?: Governor;
  private gpuWatch = new GpuWatch(s => this.onGpu(s));
  private watchTimer?: ReturnType<typeof setInterval>;
  /** a move under way: the server being started, so that stop() can end it too */
  private moving?: NativeServer | true;
  private moves: NonNullable<EngineStatus['moves']> = [];
  private earLite = false;
  /** recognition time per second of sound, to tell when it has become slow where it runs */
  private earPace: number[] = [];
  private earBase = 0;
  private timed(h: Hear): Hear {
    return async (pcm, o) => {
      const t = performance.now(),
        r = await h(pcm, o),
        sec = pcm.length / 16000;
      if (sec >= 0.8) {
        const x = (performance.now() - t) / sec;
        this.earPace.push(x);
        if (this.earPace.length > 8) this.earPace.shift();
        if (!this.earBase && this.earPace.length === 8) this.earBase = median(this.earPace);
      }
      return r;
    };
  }
  /** Follows the card while there is one and the person left the choice to the engine. Not for test rigs that attach to running servers. */
  private govern() {
    if (!this.gpu || this.o.attach || process.env.JT_GOVERN === '0') return;
    const fixed = new Set<Stage>((process.env.JT_CPU_STAGES ?? '').split(',').filter(Boolean) as Stage[]);
    if (this.o.device === 'lean') fixed.add('translate');
    // recognition only goes to the processor with the small model, which keeps up there
    const stay = new Set<Stage>(this.models.ready(['asr-lite', 'asr-lite-audio']) ? [] : ['hear']);
    this.gov ??= new Governor({ hear: this.earLite ? 1000 : 1900, speak: 1650, translate: 1450 }, fixed, stay);
    this.watchGpu();
    this.watchTimer ??= setInterval(() => this.watchGpu(), 20e3);
    (this.watchTimer as any).unref?.();
  }
  private watchGpu() {
    const on = [this.ear, this.mind, this.mouth, this.extra].flatMap(s => (s?.pid && s.state === 'ready' ? [s] : []));
    this.gpuWatch.watch(
      on
        .filter(
          s =>
            !(s === this.ear && this.cpuStages.has('hear')) &&
            !(s === this.mind && this.cpuStages.has('translate')) &&
            !(s === this.mouth && this.cpuStages.has('speak')),
        )
        .map(s => s.pid!),
    );
  }
  private server(s: Stage) {
    return s === 'hear' ? this.ear : s === 'translate' ? this.mind : this.mouth;
  }
  private onGpu(x: GpuSample) {
    const g = this.gpu;
    if (!g || !this.gov || this.moving) return;
    const stages: Partial<Record<Stage, StageNow>> = {};
    for (const st of ['hear', 'translate', 'speak'] as Stage[]) {
      const srv = this.server(st);
      if (!srv?.pid || srv.state !== 'ready') continue;
      const on = this.cpuStages.has(st) ? 'cpu' : 'gpu',
        p = x.procs.get(srv.pid);
      stages[st] = {
        on,
        ...(on === 'gpu' && p ? { dedicatedMB: p.dedicatedMB, sharedMB: p.sharedMB } : {}),
        slow:
          st === 'speak'
            ? this.paces.first.length
              ? median(this.paces.first)
              : 0
            : st === 'hear' && this.earBase && this.earPace.length
              ? median(this.earPace) / this.earBase
              : 0,
      };
    }
    const m = this.gov.look({ at: x.at, totalMB: g.totalMB, usedMB: x.usedMB, stages });
    if (m) void this.move(m, x);
  }
  /** Moves one stage to the other device without a gap: the new server starts and answers once beside the old one, takes over, and the old one
   *  ends when the last request it was given has been answered (a sentence being spoken plays to its end). */
  private async move(m: Move, why?: GpuSample) {
    const old = this.server(m.stage);
    if (!old || old.state !== 'ready' || this.moving) return;
    this.moving = true;
    const t0 = performance.now(),
      g = m.to === 'gpu' ? this.gpu : undefined,
      lite = m.stage === 'hear' && (!g || !this.models.ready(['asr', 'asr-audio']));
    let ok = false,
      s: NativeServer | undefined;
    try {
      const spec =
        m.stage === 'hear'
          ? this.earSpec(g, lite, this.threads())
          : m.stage === 'translate'
            ? this.mindSpec(g, this.threads())
            : this.mouthSpec(g);
      s = new NativeServer(spec, this.o.logDir, this.changed);
      this.moving = s;
      await s.start();
      const at = () => s!.base,
        key = () => s!.token;
      if (m.stage === 'hear') await recogniser(at, key, () => '')(new Float32Array(16000));
      else if (m.stage === 'translate') await new Translator(at, key).translate('你好', 'en');
      else await new Speaker(at, key).speakAll({ text: 'Ready.', lang: 'en' });
      if (this.server(m.stage) !== old || old.state !== 'ready') throw new Error('engine changed meanwhile');
      const n = s;
      if (m.stage === 'hear') {
        this.ear = n;
        this.earLite = lite;
        this.gov?.setNeed('hear', lite ? 1000 : 1900);
        this.earPace = [];
        this.earBase = 0;
      } else if (m.stage === 'translate') this.mind = n;
      else {
        this.mouth = n;
        this.tts = new Speaker(
          () => this.mouth!.base,
          () => this.mouth!.token,
        );
        this.paces.first.length = 0;
      }
      if (g) this.cpuStages.delete(m.stage);
      else this.cpuStages.add(m.stage);
      ok = true;
      s = undefined;
      void this.retire(old);
    } catch (e) {
      console.log(`move ${m.stage} to ${m.to} failed: ${(e as Error).message}`);
    } finally {
      await s?.stop();
      this.moving = undefined;
      const at = Date.now(),
        ms = Math.round(performance.now() - t0);
      this.gov?.done(m, ok, at);
      this.moves.push({ at, stage: m.stage, to: m.to, why: m.why, ms, ok });
      if (this.moves.length > 20) this.moves.shift();
      // engine.log goes with diagnostics: what the card looked like when it was decided
      console.log(
        `${new Date(at).toISOString()} ${ok ? 'moved' : 'did not move'} ${m.stage} to ${m.to} (${m.why}) in ${ms} ms;` +
          (why ? ` card ${Math.round(why.usedMB)} of ${this.gpu?.totalMB} MB in use` : ''),
      );
      this.watchGpu();
      this.changed();
    }
  }
  /** The replaced server ends once nothing it was asked is still under way; a minute at the most. */
  private async retire(s: NativeServer) {
    for (let t = Date.now(); underway(s.base) > 0 && Date.now() - t < 60e3;) await new Promise(r => setTimeout(r, 200));
    await s.stop();
  }
  /** Stages that run on the processor although there is a graphics card. Decided once, when nothing is running yet, from the graphics
   *  memory that is free at that moment: recognition first (it gains most), then the voice (the processor cannot dub for several people at
   *  once), then translation (the processor adds about 0.3 s to it). Never changed while servers run (AGENTS.md 6). docs/research/24 */
  private cpuStages = new Set<Stage>();
  private place(lite: boolean) {
    // `lite`: only the small recogniser is installed
    const g = this.gpu,
      chosen = new Set<Stage>((process.env.JT_CPU_STAGES ?? '').split(',').filter(Boolean) as Stage[]);
    if (g && this.o.device === 'lean') chosen.add('translate');
    if (g && g.freeMB > 0) {
      // graphics memory each needs, from llama.cpp's own allocations (docs/research/24-small-and-light.md)
      const need: [Stage, number][] = [
        ['hear', lite ? 1000 : 1900],
        ['speak', 1650],
        ['translate', 1450],
      ];
      let room = g.freeMB - 700; // a game or the window may still want some
      for (const [st, mb] of need) {
        if (chosen.has(st)) continue;
        if (mb <= room) room -= mb;
        else chosen.add(st);
      }
    }
    this.cpuStages = chosen;
  }
  /** Installed and able to run; it is loaded when a conversation needs it. */
  private canWorld() {
    return (
      !!this.gpu &&
      this.gpu.totalMB >= 7000 &&
      this.models.ready(['tts-world']) &&
      this.mouth?.state === 'ready' &&
      this.extra?.state !== 'failed'
    );
  }
  /** Three sentences in a row slower than speech: said in the engine's state, and looked at again later. The work stays here; captions carry
   *  what the voice cannot catch up with (net/interpreter.ts). */
  private pace(k: 'first' | 'world', rtf: number) {
    const l = this.paces[k];
    l.push(rtf);
    if (l.length > 3) l.shift();
    if (l.length === 3 && l.every(x => x > 1.15)) this.fallBehind(k);
  }
  private fallBehind(k: 'first' | 'world') {
    this.paces[k].length = 0;
    if (!this.gpu) return;
    const was = this.slow[k],
      wait = Math.min(600e3, (this.again[k]?.wait ?? 30e3) * 2);
    this.slow[k] = true;
    clearTimeout(this.again[k]?.timer);
    this.again[k] = { wait, timer: setTimeout(() => void this.lookAgain(k), wait) };
    (this.again[k]!.timer as any).unref?.();
    if (!was) this.changed();
  }
  private async lookAgain(k: 'first' | 'world') {
    if (!this.slow[k]) return;
    const t0 = performance.now();
    let n = 0;
    try {
      const o = { text: 'It was great talking with you today, see you tomorrow.', lang: 'en' as Lang };
      for await (const c of k === 'world' ? this.worldTts!.speak({ ...o, lang: 'id' }) : this.tts!.speak(o))
        n += c.length;
    } catch {
      /* not running: nothing to wait for */
    }
    if (n && (performance.now() - t0) / 1000 / (n / RATE) > 0.95) return this.fallBehind(k);
    this.slow[k] = false;
    this.again[k] = undefined;
    this.changed();
  }
  /** Simultaneous interpretation (experimental, 0.7.8), only on a graphics card and only while switched on: a second voice server for text that is
   *  still arriving (about 1 GB), and the translator restarted with the prefix adapter. Off stops the one and restarts the other without it. */
  async setSimul(variant: SimulVariant | undefined) {
    if (variant && (!this.gpu || !this.models.ready(['simul-mt', SIMUL_VOICE[variant], 'tts-codec'])))
      variant = undefined;
    if (this.simulWant === variant && (!variant || this.paced)) return this.paced?.state === 'ready';
    const old = this.paced;
    this.simulWant = variant;
    this.paced = this.pacedTts = undefined;
    await old?.stop();
    if (this.mindLora !== !!variant) {
      this.mindLora = !!variant;
      const m = this.mind;
      if (m) {
        await m.stop();
        if (this.mind === m) await m.start().catch(e => this.emit('fault', String(e?.message ?? e)));
        // a translator that will not start with the adapter: back to the plain one, and no simultaneous interpretation
        if (this.mind === m && m.state !== 'ready' && this.mindLora) {
          this.mindLora = false;
          variant = undefined;
          this.simulWant = undefined;
          await m.stop();
          await m.start().catch(e => this.emit('fault', String(e?.message ?? e)));
        }
      }
    }
    if (variant && this.gpu && this.simulWant === variant) {
      const g = this.gpu,
        p = (this.paced = new NativeServer(
          {
            name: 'paced',
            env: this.driverEnv(g),
            exe: path.join(this.o.nativeDir, 'llama', 'tts-server.exe'),
            cwd: path.join(this.o.nativeDir, 'llama'),
            args: port => [
              '--model',
              this.models.path(SIMUL_VOICE[variant]),
              '--codec',
              this.models.path('tts-codec'),
              '--port',
              String(port),
              '--device',
              `Vulkan${g.index}`,
              '--max-batch',
              '1',
            ],
          },
          this.o.logDir,
          this.changed,
        ));
      this.pacedTts = new PacedSpeaker(
        () => p.base,
        () => p.token,
      );
      await p.start().catch(e => this.emit('fault', String(e?.message ?? e)));
    }
    this.changed();
    return this.paced?.state === 'ready';
  }
  /** A translation of what has been said so far that continues `forced`, with the prefix adapter at weight `lora`. */
  prefix(text: string, to: Lang, forced: string, lora: number) {
    if (!this.mt || this.mind?.state !== 'ready') return Promise.reject(new Error('translate-unavailable'));
    return this.mt.prefix(text, to, forced, this.mindLora ? lora : 0);
  }
  /** Streams the voice of a paced utterance; the rest of its text, its end and how far it may run ahead come through pacedFeed. */
  async pacedSpeak(r: { id: string; text: string; spk?: string }, onAudio: (pcm: Int16Array) => void) {
    if (!this.pacedTts || this.paced?.state !== 'ready') throw new Error('voice-unavailable');
    if (r.spk && !validProfile({ v: 2, id: 'paced', spk: r.spk })) throw new Error('invalid-voice');
    const ac = new AbortController();
    this.aborts.set(r.id, ac);
    let n = 0;
    try {
      for await (const c of this.pacedTts.speak({ ...r, signal: ac.signal })) {
        n += c.length;
        onAudio(c);
      }
    } finally {
      this.aborts.delete(r.id);
    }
    return { seconds: n / RATE };
  }
  pacedFeed(id: string, f: PacedFeed) {
    return this.pacedTts ? this.pacedTts.feed(id, f) : Promise.resolve(undefined);
  }
  /** The extra voice takes 3 GB of graphics memory, so it runs only while somebody here listens in one of its languages. */
  async setWorld(on: boolean) {
    if (this.wantWorld === on) return;
    this.wantWorld = on;
    if (on) await this.startWorld();
    else {
      const x = this.extra;
      this.extra = this.worldTts = undefined;
      await x?.stop();
    }
    this.changed();
  }
  private async startWorld() {
    if (!this.wantWorld || this.extra || !this.gpu || !this.models.ready(['tts-world'])) return;
    const g = this.gpu,
      dir = path.join(this.o.nativeDir, 'audio');
    const x = (this.extra = new NativeServer(
      {
        name: 'extra',
        exe: path.join(dir, 'audiocpp_server.exe'),
        cwd: dir,
        args: port => {
          const cfg = path.join(this.o.logDir, 'extra.json');
          fs.writeFileSync(
            cfg,
            JSON.stringify({
              host: '127.0.0.1',
              port,
              backend: 'vulkan',
              device: g.index,
              threads: 2,
              lazy_load: false,
              models: [
                {
                  id: 'world',
                  family: 'voxcpm2',
                  task: 'clon',
                  mode: 'streaming',
                  path: this.models.path('tts-world'),
                },
              ],
            }),
          );
          return ['--config', cfg, '--no-ui'];
        },
      },
      this.o.logDir,
      this.changed,
    ));
    this.worldTts = new WorldSpeaker(
      () => x.base,
      () => this.tts,
    );
    await x.start();
  }
  async stop() {
    for (const s of this.streams.values()) s.seg.close();
    this.streams.clear();
    clearInterval(this.watchTimer);
    this.watchTimer = undefined;
    this.gpuWatch.stop();
    this.gov = undefined;
    if (this.moving instanceof NativeServer) void this.moving.stop();
    await Promise.all([this.ear, this.mind, this.mouth, this.extra, this.paced].map(s => s?.stop()));
    this.ear = this.mind = this.mouth = this.extra = this.paced = undefined;
    this.pacedTts = undefined;
    this.worldTts = undefined;
    this.mt = undefined;
    this.tts = undefined;
  }
  /** Between calls nobody notices the second it takes. */
  private async renewMouth() {
    const m = this.mouth!;
    await m.stop();
    if (this.mouth !== m) return;
    this.tts = new Speaker(
      () => m.base,
      () => m.token,
    );
    await m.start().catch(() => {});
    this.changed();
  }
  async restart() {
    const s = this.stages;
    await this.stop();
    return this.start(s);
  }

  // ---- hearing -------------------------------------------------------------------------------------------------------
  /** Silero's speech detector in plain TypeScript, the same as in browsers. It replaced sherpa-onnx in 0.4.0 and decided identically on 136 minutes of
   *  real conversation (bench/vadswap.ts). One stream costs about 0.4 ms per 32 ms. */
  private vadFile?: Uint8Array;
  private makeVad() {
    this.vadFile ??= fs.readFileSync(this.o.vadModel);
    return detector(new SileroNet(this.vadFile));
  }
  /** Languages spoken into this computer right now; names are hinted in their spelling. */
  private get heard(): Lang[] {
    return [...new Set([...this.streams.values()].flatMap(s => [s.who.main?.(), ...s.who.list()]))].filter(
      l => l !== undefined,
    );
  }
  setLore(x: LoreInput) {
    return this.lore.set(x);
  }
  /** Public knowledge for the conversation in front of us (src/shared/lexicon.ts). */
  setKnown(shards: Shard[], focus: string[]) {
    this.lore.setKnown(Array.isArray(shards) ? shards : [], Array.isArray(focus) ? focus.map(String) : []);
  }
  /** `expressive`: also extract a per-utterance voice embedding so pitch and mood can follow the speaker. */
  openStream(id: string, o: { expressive: boolean; langs?: Lang[] }) {
    const who = new Tongues(o.langs ?? []);
    if (this.streams.has(id) || this.ear?.state !== 'ready') return false;
    const base = { f0: NaN, db: NaN, n: 0 };
    /** the voice of the current sentence, taken while it was still being decided whether it is over */
    let early: { key: string; spk: Promise<string> } | undefined;
    // Extract voices in parallel, but deliver in ASR order. Receivers reject older sequence numbers.
    let delivery = Promise.resolve();
    const seg: Segmenter = new Segmenter(
      this.makeVad(),
      settled(this.hear, who),
      {
        speech: (uid, active) => {
          this.lastUid = Math.max(this.lastUid, uid);
          this.emit('speech', { stream: id, uid, active });
        },
        partial: (uid, seq, text, lang) =>
          this.emit('partial', { stream: id, uid, seq, text: lang ? this.lore.unify(text, lang) : text, lang }),
        tentative: (uid, seq, text, lang, audio) => {
          this.emit('tentative', { stream: id, uid, seq, text: this.lore.unify(text, lang), lang });
          if (o.expressive && this.tts && this.mouth?.state === 'ready' && audio.length >= RATE * 0.8) {
            early = { key: `${uid}:${seq}`, spk: this.tts.extract(audio.slice(-RATE * 8), true).then(v => v.spk) };
            early.spk.catch(() => {});
          }
        },
        finished: text =>
          this.mt && this.mind?.state === 'ready' ? this.mt.finished(text) : Promise.resolve(undefined),
        end: uid => {
          delivery = delivery.then(() => {
            if (this.streams.get(id)?.seg === seg) this.emit('utteranceEnd', { stream: id, uid });
          });
        },
        dropped: (uid, seq) => this.emit('dropped', { stream: id, uid, seq }),
        error: e => this.emit('fault', e.message),
        piece: p => {
          const dur = p.audio.length / RATE,
            a16 = down24to16(p.audio),
            pr = prosody(a16);
          let mood = 0;
          if (base.n >= 2 && dur > 0.9 && Number.isFinite(pr.f0))
            mood = Math.min(1.5, Math.abs(pr.f0 - base.f0) / 4.5 + Math.max(0, pr.db - base.db - 2) / 8);
          if (Number.isFinite(pr.f0)) {
            const k = base.n < 4 ? 1 / (base.n + 1) : mood > 0.6 ? 0.03 : 0.12;
            base.f0 = base.n ? base.f0 + (pr.f0 - base.f0) * k : pr.f0;
            base.db = base.n ? base.db + (pr.db - base.db) * k : pr.db;
            base.n++;
          }
          const out: Piece = {
            stream: id,
            uid: p.uid,
            seq: p.seq,
            text: this.lore.unify(p.text, p.lang),
            lang: p.lang,
            startMs: p.startMs,
            endMs: p.endMs,
            nonverbal: p.nonverbal,
            conf: p.conf,
            weak: p.weak,
            mood: +mood.toFixed(2),
            asrMs: Math.round(p.asrMs),
            ...(p.lagMs !== undefined ? { lagMs: p.lagMs } : {}),
            ...(base.n >= 1 && Number.isFinite(base.f0) ? { f0: Math.round(base.f0 * 2) / 2 } : {}),
            paused: p.paused,
          };
          const prepared =
            o.expressive && this.tts && this.mouth?.state === 'ready' && !p.nonverbal && dur >= 0.8
              ? (early?.key === `${p.uid}:${p.seq}`
                  ? early.spk
                  : this.tts.extract(p.audio.slice(-RATE * 8), true).then(v => v.spk)
                ).then(
                  spk => ({ ...out, spk }),
                  () => out,
                )
              : out;
          delivery = delivery.then(async () => {
            const piece = await prepared;
            if (this.streams.get(id)?.seg === seg) this.emit('piece', piece);
          });
        },
      },
      this.gpu ? FAST : SLOW,
      Math.max(this.lastUid, Math.floor(Date.now() / 1000) - 1_700_000_000),
      who,
    ); // ids keep rising across restarts, so listeners never mistake new speech for a repeat
    seg.pace = this.speechPace;
    seg.quickParts = this.quickParts;
    this.streams.set(id, { who, seg, base, drained: () => delivery });
    return true;
  }
  private speechPace: Pace = 'auto';
  private quickParts = false;
  /** captions every 0.3 s while somebody listens with simultaneous interpretation */
  setQuickParts(on: boolean) {
    this.quickParts = on;
    for (const s of this.streams.values()) s.seg.quickParts = on;
  }
  setPace(p: unknown) {
    this.speechPace = p === 'quick' || p === 'whole' ? p : 'auto';
    for (const s of this.streams.values()) s.seg.pace = this.speechPace;
  }
  pushAudio(id: string, pcm24k: Float32Array) {
    this.streams.get(id)?.seg.push(pcm24k);
  }
  flushStream(id: string) {
    const stream = this.streams.get(id);
    return stream?.seg.flush().then(stream.drained) ?? Promise.resolve();
  }
  closeStream(id: string) {
    this.streams.get(id)?.seg.close();
    this.streams.delete(id);
    if (!this.streams.size && this.gpu && (this.tts?.used ?? 0) > 300 && this.mouth?.state === 'ready')
      void this.renewMouth();
  }

  // ---- translating & speaking ------------------------------------------------------------------------------------------
  async translate(
    text: string,
    to: Lang,
    o: { context?: Turn[]; tone?: Tone; about?: string; from?: { region: string; lang: Lang }; src?: Lang } = {},
  ) {
    if (!this.mt || this.mind?.state !== 'ready') throw new Error('translator-unavailable');
    const context = this.gpu ? o.context : o.context?.slice(-2),
      where =
        o.from && isLang(o.from.lang) && o.from.lang !== to ? whereFrom(String(o.from.region), o.from.lang) : undefined;
    if (this.lore.empty && !o.about && !where) return this.mt.translate(text, to, { ...o, context });
    const said = isLang(o.src) ? o.src : o.from?.lang,
      hints = this.lore.empty && !o.about ? { terms: [], notes: [] } : this.lore.hints(text, to, o.about, said);
    if (where) hints.notes.unshift(where);
    const rev = `${this.lore.version}|${o.about ?? ''}|${where ? o.from!.region : ''}`;
    let out = await this.mt.translate(text, to, { ...o, context, hints, rev });
    // an English explanation copied into a Chinese answer ("那drunkenness挺酷的"): once more without explanations from the public knowledge
    if (leaked(out, text, hints.notes, to))
      out = await this.mt.translate(text, to, {
        ...o,
        context,
        hints: { terms: hints.terms, notes: hints.notes.filter(n => !n.includes(GLOSS)) },
        rev: rev + '|plain',
      });
    return this.lore.show(out, to);
  }
  /** Streams 24 kHz PCM. Calm or short speech uses the enrolled voice (most recognisable); the further someone departs from their normal voice, the more the current utterance takes over (most expressive). */
  async speak(
    r: SpeakRequest,
    onAudio: (pcm: Int16Array) => void,
  ): Promise<{ firstMs: number; totalMs: number; seconds: number; f0?: number; mute?: boolean }> {
    if (!this.tts || this.mouth?.state !== 'ready') throw new Error('voice-unavailable');
    if (r.voice && !validProfile(r.voice)) throw new Error('invalid-voice');
    const ac = new AbortController();
    this.aborts.set(r.id, ac);
    const t0 = performance.now();
    let first = 0,
      n = 0;
    /** the first seconds of what comes out, to tell how high it sounds (research 21) */
    const heard: Int16Array[] = [];
    let kept = 0;
    const k = Math.min(1, Math.max(0, ((r.spkSec ?? 0) - 0.6) / 1.6) * (0.2 + (r.mood ?? 0) * 0.8)),
      spk = r.voice && r.spk ? blend(r.voice.spk, r.spk, k) : (r.voice?.spk ?? r.spk),
      far = !!LANG[r.lang].world,
      // Only a sentence that did not have to queue says how fast this computer is. Many at once (two people talking, seven languages)
      // only wait their turn; judging by them switched off every voice for half a minute although the server keeps up (docs/research/14).
      crowd = ++this.inFlight[far ? 'world' : 'first'];
    try {
      const voice = far ? this.worldTts! : this.tts;
      if (far && this.extra?.state !== 'ready') throw new Error('voice-unavailable');
      // the extra voice keeps the enrolled character: its reference is made once per person, not per sentence
      for await (const c of voice.speak({
        text: this.lore.say(r.text, r.lang),
        lang: r.lang,
        spk: far ? (r.voice?.spk ?? undefined) : spk,
        signal: ac.signal,
      })) {
        if (!first) first = performance.now() - t0;
        n += c.length;
        if (kept < RATE * 5) {
          heard.push(c);
          kept += c.length;
        }
        onAudio(c);
      }
      const total = performance.now() - t0;
      if (n / RATE > 0.8 && r.id !== 'probe' && crowd <= (far || !this.gpu ? 1 : TTS_BATCH))
        this.pace(far ? 'world' : 'first', total / 1000 / (n / RATE));
      const x = new Float32Array(kept);
      let i = 0;
      for (const c of heard) for (const v of c) x[i++] = v / 32768;
      const pr = kept > RATE ? prosody(down24to16(x)) : undefined,
        f0 = pr && Number.isFinite(pr.f0) ? +pr.f0.toFixed(1) : undefined;
      return {
        firstMs: Math.round(first),
        totalMs: Math.round(total),
        seconds: n / RATE,
        ...(f0 !== undefined ? { f0 } : {}),
        ...(pr && f0 === undefined ? { mute: true } : {}),
      };
    } finally {
      this.inFlight[far ? 'world' : 'first']--;
      this.aborts.delete(r.id);
    }
  }
  cancelSpeak(id: string) {
    this.aborts.get(id)?.abort();
  }

  // ---- voice enrolment -------------------------------------------------------------------------------------------------
  /** Turns one recording the user made on purpose into a shareable voice description. The recording itself is not kept. */
  async enrol(pcm24k: Float32Array, speaks: Lang[]): Promise<{ profile: VoiceProfile; lang: Lang; text: string }> {
    if (!this.tts) throw new Error('voice-unavailable');
    const x = prepareVoiceClip(pcm24k);
    const y = x.length > RATE * 20 ? x.slice(0, RATE * 20) : x;
    const heard = await settled(this.hear, new Tongues(speaks))(down24to16(y));
    const lang = new Tongues(speaks).of(heard.text, heard.lang);
    if (!lang || bare(heard.text).length < 12) throw new Error('voice-unclear');
    return {
      profile: { v: 2, id: 'v' + randomBytes(8).toString('hex'), spk: (await this.tts.extract(y, true)).spk },
      lang,
      text: heard.text,
    };
  }
  /** The words of a voice message (16 kHz), in pieces of 25 s; nothing when this computer cannot recognise speech. */
  async transcribe(pcm16k: Float32Array, speaks: Lang[]): Promise<{ text: string; lang?: Lang }> {
    if (!this.hear || this.status().hear !== 'ready') return { text: '' };
    const step = 16000 * 25,
      hear = settled(this.hear, new Tongues(speaks)),
      parts: string[] = [];
    let lang: Lang | undefined;
    for (let i = 0; i < pcm16k.length; i += step) {
      const x = pcm16k.subarray(i, i + step);
      if (x.length < 16000 * 0.4) break;
      const h = await hear(x);
      if (h.text.trim()) parts.push(h.text.trim());
      lang ??= new Tongues(speaks).of(h.text, h.lang);
    }
    return { text: parts.join(' ').slice(0, 4000), ...(lang ? { lang } : {}) };
  }
  /** With explicit permission, derives a temporary voice from what a participant says during the call. */
  async voiceFromCall(pcm24k: Float32Array): Promise<VoiceProfile | undefined> {
    if (!this.tts || pcm24k.length < RATE * 4) return undefined;
    const e = await this.tts.extract(pcm24k, true);
    return { v: 2, id: 'c' + randomBytes(8).toString('hex'), spk: e.spk };
  }

  // ---- honest self-test ------------------------------------------------------------------------------------------------
  /** Runs a real sentence through every stage and reports what this computer can actually do. */
  async probe(): Promise<ProbeResult> {
    const s = this.status(),
      r: ProbeResult = { asrMs: 0, mtMs: 0, voiceFirstMs: 0, voiceRtf: 0, verdict: 'none', at: Date.now() };
    const med = (x: number[]) => x.sort((a, b) => a - b)[x.length >> 1];
    let sample = new Float32Array(0);
    if (s.speak === 'ready') {
      const f: number[] = [],
        k: number[] = [];
      for (let i = 0; i < 3; i++) {
        const p: Int16Array[] = [];
        const m = await this.speak(
          { id: 'probe', text: 'It was great talking with you today, see you tomorrow.', lang: 'en' },
          c => p.push(c),
        );
        f.push(m.firstMs);
        k.push(m.totalMs / 1000 / Math.max(0.5, m.seconds));
        sample = Float32Array.from(
          p.flatMap(c => [...c]),
          v => v / 32768,
        );
      }
      r.voiceFirstMs = med(f);
      r.voiceRtf = +med(k).toFixed(2);
    }
    if (s.hear === 'ready') {
      const x = sample.length
          ? down24to16(sample)
          : Float32Array.from({ length: 48000 }, (_, i) => Math.sin(i / 9) * 0.1 * Math.sin(i / 3000)),
        t: number[] = [];
      for (let i = 0; i < 3; i++) {
        const a = performance.now();
        await this.hear(x);
        t.push(performance.now() - a);
      }
      r.asrMs = Math.round(med(t));
    }
    if (s.translate === 'ready') {
      const t: number[] = [];
      for (const q of ['今天聊得很开心，我们明天见。', '你晚上有空吗？一起吃饭吧。', '这个周末我想去爬山。']) {
        const a = performance.now();
        await this.translate(q + ' '.repeat(Date.now() % 7), 'en').catch(() => '');
        t.push(performance.now() - a);
      }
      r.mtMs = Math.round(med(t));
    }
    const e2e = r.asrMs + r.mtMs + r.voiceFirstMs;
    r.verdict =
      s.hear !== 'ready' || s.translate !== 'ready'
        ? 'none'
        : s.speak !== 'ready' || r.voiceRtf > 1.05
          ? 'captions'
          : e2e < 700 && r.voiceRtf < 0.6
            ? 'smooth'
            : 'ok';
    this.probeResult = r;
    if (r.verdict === 'captions' && s.speak === 'ready') this.fallBehind('first');
    else if (r.voiceRtf) this.slow.first = false;
    this.changed();
    return r;
  }
  setProbe(p?: ProbeResult) {
    this.probeResult = p;
  }
}
export { LANGS, speechUnits };
/** Words of an English explanation that turn up in an answer in another script, though the sentence never had them. */
export function leaked(out: string, src: string, notes: string[], to: Lang): boolean {
  if (!LANG[to].cjk && !['ru', 'th', 'ar', 'hi'].includes(to)) return false;
  const said = src.toLowerCase(),
    words = notes
      .filter(n => n.includes(GLOSS))
      .flatMap(n => n.slice(n.indexOf(GLOSS) + GLOSS.length).match(/[A-Za-z]{4,}/g) ?? []);
  return words.some(w => out.toLowerCase().includes(w.toLowerCase()) && !said.includes(w.toLowerCase()));
}
