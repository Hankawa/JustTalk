// Diagnostics that keep themselves (0.6.1; whole calls 0.6.2; everything a research recording keeps 0.6.3), so that somebody who meets a problem can
// send what led to it without making it happen again and without asking the others in the call to send theirs.
//
// * The same events as a research recording (renderer/research.ts, format 2): every line as it changes, every recognised piece with its time, every
//   translation this computer made for anybody with its time, when each voice began and ended, what reached each listener (`rx`, from those who
//   keep diagnostics too), people, plans, typed messages. app.ts sends each event to both; there is one stream of events, written in two places.
// * Voices: my microphone as it went out, each other person's voice as it arrived, what was played here (Opus 16 kbit/s, WebM), and every voice this
//   computer synthesised, one Ogg Opus file per speaker and language with the offset of each sentence in it (`voice-file`). Every recorder's start
//   is an event, so text and sound line up to the millisecond.
// * Whose: a person's voice only when their program says they allow it (`dk`); nothing of anybody who refuses (`nr`), from then on and back to the
//   start of the call, and while they are there not my microphone or what was played either. Earlier versions say nothing and their voices are
//   not kept. Use for research and training is a separate choice of each person (`st`, app.ts), written down with them; diagnostics only carry it.
// * Only here: diag/ in the data folder or the browser's storage. It leaves only with feedback that has "Attach diagnostics" ticked (feedback.tsx),
//   then whole calls, in parts small enough for the server (bundle()).
// * Not for long: text TEXT_DAYS, sound AUDIO_DAYS, never more than DIAG_CAP together; the oldest go first. No player, list or export.
import { jt, type BlobInfo } from './engine-client.ts';
import { zip, type ZipEntry } from '../shared/zip.ts';
import { oggPage, opusHead } from '../shared/ogg.ts';

export const TEXT_DAYS = 7;
export const AUDIO_DAYS = 3;
export const DIAG_CAP = (jt.web ? 100 : 1024) * 1024 * 1024;
/** one part of a bundle at most: what the server's drop takes (net/files.ts MAX_DROP), with room for its seal */
export const PART_BYTES = 95 * 1024 * 1024;
/** sound of recent calls in a report from Settings at most; a report about one call takes all of it */
const RECENT_AUDIO = 200 * 1024 * 1024;
const LOG_TAIL = 2 * 1024 * 1024;
/** 16 kbit/s: enough for speech and recognition, and a long call with several people stays small */
export const AUDIO_BPS = 2000;
/** synthesised voices, Opus */
const TTS_BITRATE = 24000;
export type DiagKind = 'logs' | 'lines' | 'audio';
/** one call: the name of its files (none when nothing was kept), and when it began and ended */
export interface CallScope {
  id?: string;
  since: number;
  end: number;
}
/** The lines of a log from a minute before a call to a minute after it. */
const during = (log: string, c: CallScope) =>
  log
    .split('\n')
    .filter(l => {
      const t = Date.parse(l.slice(0, 24));
      return t >= c.since - 60e3 && t <= c.end + 60e3;
    })
    .join('\n');
const DAY = 864e5;
const stamp = (d = new Date()) =>
  `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`;
const isAudio = (name: string) => name.endsWith('.webm') || name.endsWith('.ogg');
const safe = (s: string) => s.replace(/[^\w]/g, '').slice(0, 16);

/** The voices this computer synthesises for one speaker in one language, encoded as they come (WebCodecs), framed as Ogg Opus. */
class OpusFile {
  private enc?: AudioEncoder;
  private serial = (Math.random() * 2 ** 32) >>> 0;
  private seq = 2;
  private granule = 0;
  private pend: Uint8Array[] = [];
  private samples = 0;
  private rate = 24000;
  private up = 1;
  private ready: Promise<boolean>;
  private put: (data: Uint8Array) => void;
  constructor(put: (data: Uint8Array) => void) {
    this.put = put;
    this.ready = this.open();
  }
  private async open() {
    if (typeof AudioEncoder === 'undefined') return false;
    const conf = (rate: number) => ({ codec: 'opus', sampleRate: rate, numberOfChannels: 1, bitrate: TTS_BITRATE });
    // 24 kHz where the encoder takes it, else twice the samples at 48 kHz
    const ok24 = await AudioEncoder.isConfigSupported(conf(24000)).then(
      r => !!r.supported,
      () => false,
    );
    if (!ok24) {
      if (
        !(await AudioEncoder.isConfigSupported(conf(48000)).then(
          r => !!r.supported,
          () => false,
        ))
      )
        return false;
      this.up = 2;
    }
    this.enc = new AudioEncoder({
      output: c => {
        const b = new Uint8Array(c.byteLength);
        c.copyTo(b);
        this.pend.push(b);
        this.granule += Math.round(((c.duration ?? 20000) * 48000) / 1e6);
        if (this.pend.length >= 50) this.page();
      },
      error: () => (this.enc = undefined),
    });
    this.enc.configure(conf(this.rate * this.up));
    this.put(opusHead(this.serial, this.rate * this.up));
    return true;
  }
  private page(last = false) {
    if (!this.pend.length && !last) return;
    this.put(oggPage(this.pend.splice(0), { serial: this.serial, seq: this.seq++, granule: this.granule, last }));
  }
  /** Adds a piece of voice (24 kHz); returns where it begins in the file, in seconds. */
  add(pcm: Int16Array): number {
    const at = this.samples / this.rate;
    this.samples += pcm.length;
    const ts = Math.round(at * 1e6);
    void this.ready.then(ok => {
      if (!ok || !this.enc || this.enc.state !== 'configured') return;
      let x = pcm;
      if (this.up === 2) {
        x = new Int16Array(pcm.length * 2);
        for (let i = 0; i < pcm.length; i++) x[2 * i] = x[2 * i + 1] = pcm[i];
      }
      try {
        this.enc.encode(
          new AudioData({
            format: 's16',
            sampleRate: this.rate * this.up,
            numberOfFrames: x.length,
            numberOfChannels: 1,
            timestamp: ts,
            data: x as Int16Array<ArrayBuffer>,
          }),
        );
      } catch {
        /* a broken encoder loses the sound, never the call */
      }
    });
    return at;
  }
  async close() {
    if (!(await this.ready) || !this.enc) return;
    await this.enc.flush().catch(() => {});
    this.page(true);
    this.enc.close();
  }
}

export class Diag {
  /** the setting; off: nothing new is written */
  on = true;
  private id?: string;
  private q: Promise<unknown> = Promise.resolve();
  private buf = '';
  private timer?: any;
  /** people (whole keys) of this call who refused: nothing of them is written */
  private refused = new Set<string>();
  private put(name: string, data: string | Uint8Array, append = true) {
    this.q = this.q.then(() => jt.blobs.put('diag', name, data, append)).catch(() => {});
    return this.q;
  }
  /** A call begins: one set of files for it. */
  begin(meta: Record<string, unknown>) {
    this.end();
    if (!this.on) return;
    this.id = 'c' + stamp();
    this.refused.clear();
    void this.put(`${this.id}.meta.json`, JSON.stringify({ began: Date.now(), format: 3, ...meta }, null, 1), false);
    void this.sweep();
  }
  /** Returns the files' name, for feedback about this call. */
  end(meta?: Record<string, unknown>): string | undefined {
    const id = this.id;
    if (!id) return undefined;
    for (const k of [...this.recs.keys()]) this.track(k, undefined, false);
    for (const f of this.voices.values()) void f.close();
    this.voices.clear();
    this.event({ ev: 'end' });
    this.flush();
    if (meta) void this.put(`${id}.end.json`, JSON.stringify({ ended: Date.now(), ...meta }, null, 1), false);
    this.id = undefined;
    return id;
  }
  get active() {
    return !!this.id;
  }
  /** One event, as a research recording writes it (`at` this computer's time unless the event has its own, `now` always). Nothing that names
   *  somebody who refused. */
  event(e: Record<string, unknown>) {
    if (!this.id) return;
    const now = Date.now(),
      s = JSON.stringify({ at: now, ...e, now });
    for (const pk of this.refused) if (s.includes(pk)) return;
    this.buf += s + '\n';
    this.timer ??= setTimeout(() => this.flush(), 4000);
  }
  private flush() {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.buf || !this.id) return;
    const b = this.buf;
    this.buf = '';
    void this.put(`${this.id}.events.jsonl`, b);
  }
  // ---- synthesised voices -----------------------------------------------------------------------------------------------------------
  private voices = new Map<string, OpusFile>();
  private placed = new Set<string>();
  /** A piece of a voice this computer made (24 kHz), for the sentence `e` (s, u, q, n, lang): kept per speaker and language; the first piece of
   *  each sentence says where it begins. */
  voice(e: { s: string; u: number; q: number; n?: number; lang?: string }, pcm: Int16Array) {
    if (!this.id || !this.on || this.refused.has(e.s)) return;
    const file = `${this.id}.tts-${safe(e.s.slice(0, 8))}-${safe(String(e.lang))}.ogg`;
    let f = this.voices.get(file);
    if (!f) this.voices.set(file, (f = new OpusFile(b => void this.put(file, b))));
    const at = f.add(pcm),
      k = `${e.s}:${e.u}:${e.q}:${e.n}:${e.lang}`;
    if (this.placed.has(k)) return;
    this.placed.add(k);
    if (this.placed.size > 4000) this.placed.delete(this.placed.keys().next().value!);
    this.event({ ev: 'voice-file', s: e.s, u: e.u, q: e.q, n: e.n, lang: e.lang, file, sec: +at.toFixed(3) });
  }
  // ---- voices of the call -------------------------------------------------------------------------------------------------------------
  private recs = new Map<string, { r: MediaRecorder; s: MediaStream; file: string }>();
  /** One voice of the call into files of its own while `allowed`: 'me' (my microphone as it went out), 'heard' (what was played here) or the
   *  first 8 of somebody's key (their voice as it arrived). Not allowed, or no stream: it stops. Its start is an event. */
  track(key: string, s: MediaStream | undefined, allowed: boolean, info: Record<string, unknown> = {}) {
    const want = allowed && this.on && !!this.id && !!s?.getAudioTracks().some(t => t.readyState === 'live'),
      had = this.recs.get(key);
    if (want && had?.s === s) return;
    if (had) {
      this.recs.delete(key);
      if (had.r.state !== 'inactive') had.r.stop();
      this.event({ ev: 'track-end', key, file: had.file });
    }
    if (!want || typeof MediaRecorder === 'undefined') return;
    // every start is a file of its own, so that each is a whole WebM from its first byte
    const file = `${this.id}.${safe(key)}-${stamp().slice(9)}.webm`;
    try {
      const r = new MediaRecorder(new MediaStream(s!.getAudioTracks()), {
        mimeType: MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : undefined,
        audioBitsPerSecond: AUDIO_BPS * 8,
      });
      r.ondataavailable = e => {
        if (e.data.size) void e.data.arrayBuffer().then(b => this.put(file, new Uint8Array(b)));
      };
      r.onstart = () => this.event({ ev: 'track', key, file, ...info });
      r.start(5000);
      this.recs.set(key, { r, s: s!, file });
    } catch {
      /* no recorder here: text and logs still are kept */
    }
  }
  /** The voices that are being kept now, by key. */
  get tracks() {
    return [...this.recs.keys()];
  }
  /** Somebody in the call refused: from now on nothing that names them, and what was kept of them in this call goes: their voice, the voices
   *  made of their words, what was played here (it holds them), and every event that names them. */
  refuse(pk: string) {
    const id = this.id,
      key = pk.slice(0, 8);
    this.refused.add(pk);
    this.track(key, undefined, false);
    this.track('heard', undefined, false);
    for (const [f, o] of this.voices) if (f.includes(`.tts-${key}-`)) void o.close().then(() => this.voices.delete(f));
    if (!id) return;
    this.flush();
    this.q = this.q
      .then(async () => {
        const gone = (await this.all())
          .filter(x => [`${id}.${key}-`, `${id}.heard-`, `${id}.tts-${key}-`].some(p => x.name.startsWith(p)))
          .map(x => x.name);
        if (gone.length) await jt.blobs.drop('diag', gone);
        const b = await jt.blobs.read('diag', `${id}.events.jsonl`);
        if (!b) return;
        const kept = new TextDecoder()
          .decode(b)
          .split('\n')
          .filter(l => !!l && !l.includes(pk));
        await jt.blobs.put('diag', `${id}.events.jsonl`, kept.length ? kept.join('\n') + '\n' : '');
      })
      .catch(() => {});
  }
  private async all(): Promise<BlobInfo[]> {
    return jt.blobs.list('diag').catch(() => []);
  }
  /** Old ones go, and the oldest while all of them are over the cap; the files of the call going on stay. */
  async sweep(now = Date.now()) {
    const all = (await this.all()).sort((a, b) => b.at - a.at),
      gone: string[] = [];
    let sum = 0;
    for (const b of all) {
      const mine = this.id && b.name.startsWith(this.id + '.'),
        days = isAudio(b.name) ? AUDIO_DAYS : TEXT_DAYS;
      if (!mine && (now - b.at > days * DAY || (sum += b.size) > DIAG_CAP)) gone.push(b.name);
    }
    if (gone.length) await jt.blobs.drop('diag', gone).catch(() => {});
  }
  /** Everything, now (the person asked for it, or switched it off). */
  async clear() {
    this.end();
    await this.q;
    await jt.blobs.drop('diag').catch(() => {});
  }
  /** What there is, for the form: bytes of logs, how many calls, seconds of sound, the size of a report. `call`: only of that call. */
  async summary(call?: CallScope): Promise<{
    logs: number;
    calls: number;
    audioSec: number;
    bytes: number;
    list: { place: string; at: number }[];
  }> {
    this.flush();
    await this.q;
    const d = this.pick(await this.all(), call),
      l = await jt.blobs.list('logs').catch(() => []);
    const ids = [...new Set(d.filter(x => !x.name.endsWith('.json')).map(x => x.name.split('.')[0]))],
      list: { place: string; at: number }[] = [];
    for (const id of ids) {
      let m: any = {};
      try {
        m = JSON.parse(new TextDecoder().decode((await jt.blobs.read('diag', id + '.meta.json')) ?? new Uint8Array()));
      } catch {
        /* without its meta: only the time */
      }
      list.push({ place: typeof m.place === 'string' ? m.place.slice(0, 80) : '', at: +m.began || 0 });
    }
    return {
      list: list.sort((a, b) => b.at - a.at),
      logs: l.reduce((s, x) => s + Math.min(LOG_TAIL, x.size), 0),
      calls: ids.length,
      audioSec: Math.round(d.filter(x => x.name.endsWith('.webm')).reduce((s, x) => s + x.size, 0) / AUDIO_BPS),
      bytes: d.reduce((s, x) => s + x.size, 0),
    };
  }
  /** What a report holds: one call whole, or recent calls (text of all, sound of whole calls, newest first, as far as RECENT_AUDIO goes). */
  private pick(all: BlobInfo[], call?: CallScope): BlobInfo[] {
    if (call) return call.id ? all.filter(x => x.name.startsWith(call.id + '.')) : [];
    const text = all.filter(x => !isAudio(x.name)),
      byCall = new Map<string, BlobInfo[]>();
    for (const x of all.filter(x => isAudio(x.name))) {
      const id = x.name.split('.')[0];
      byCall.set(id, [...(byCall.get(id) ?? []), x]);
    }
    const sound: BlobInfo[] = [];
    let room = RECENT_AUDIO;
    for (const id of [...byCall.keys()].sort().reverse()) {
      const l = byCall.get(id)!,
        n = l.reduce((s, x) => s + x.size, 0);
      if (n > room) continue; // a call whole or not at all
      room -= n;
      sound.push(...l);
    }
    return [...text, ...sound];
  }
  /** The report: ZIPs of at most PART_BYTES each. The first holds what the program is (`about`), the logs and all text; the others hold sound.
   *  `call`: that call only, and of logs/call.log only its time. */
  async bundle(about: Record<string, unknown>, call?: CallScope): Promise<Uint8Array[]> {
    this.flush();
    await this.q;
    const enc = new TextEncoder(),
      first: ZipEntry[] = [
        { name: 'about.json', data: enc.encode(JSON.stringify({ made: new Date().toISOString(), ...about }, null, 1)) },
      ];
    for (const l of await jt.blobs.list('logs').catch(() => [])) {
      let b = await jt.blobs.read('logs', l.name, Math.max(0, l.size - LOG_TAIL));
      if (b && call && /^call\.log/.test(l.name)) b = enc.encode(during(new TextDecoder().decode(b), call));
      if (b?.length) first.push({ name: `logs/${l.name}`, data: b, at: l.at });
    }
    const d = this.pick(await this.all(), call).sort((a, b) => a.name.localeCompare(b.name));
    for (const x of d.filter(x => !isAudio(x.name))) {
      const b = await jt.blobs.read('diag', x.name);
      if (b) first.push({ name: `calls/${x.name}`, data: b, at: x.at });
    }
    const parts: ZipEntry[][] = [first];
    let size = first.reduce((s, x) => s + x.data.length, 0);
    for (const x of d.filter(x => isAudio(x.name))) {
      const b = await jt.blobs.read('diag', x.name);
      if (!b) continue;
      if (size + b.length > PART_BYTES && parts.at(-1)!.length) {
        parts.push([]);
        size = 0;
      }
      parts.at(-1)!.push({ name: `calls/${x.name}`, data: b, at: x.at, store: true });
      size += b.length;
    }
    return Promise.all(parts.map(p => zip(p)));
  }
}
