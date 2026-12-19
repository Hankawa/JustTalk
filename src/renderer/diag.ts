// Diagnostics that keep themselves (0.6.1, whole calls since 0.6.2), so that somebody who meets a problem can send what led to it without having to make
// it happen again, and without asking the others in the call to send theirs.
//
// * What: the program's own logs (logs/ on the desktop, a log of the same kind in the browser), what was recognised and translated in calls and when
//   (one line each, with how long the translation and the voice took), and the voices of the call as research recordings keep them: my microphone as
//   it went out, each other person's voice as it arrived, and what was played here (Opus, 16 kbit/s).
// * Whose: a person's voice only when their program says they allow it (`dk`, a setting of theirs, on unless they switch it off; every person is told
//   once). Nothing of anybody who refuses (`nr`), from then on and back to the start of the call; while such a person is in the call, not my
//   microphone or what was played either, which may hold them. Earlier versions say nothing and their voices are not kept.
// * Only here: in the data folder (diag/) or the browser's storage. It leaves only when somebody sends feedback with "Attach diagnostics" (feedback.tsx).
// * Not for long: text TEXT_DAYS, sound AUDIO_DAYS, and never more than DIAG_CAP together; the oldest go first.
// * No player, list or export: it is material for a fault report, not a recording feature.
import { jt, type BlobInfo } from './engine-client.ts';
import { zip, type ZipEntry } from '../shared/zip.ts';
import type { Line } from '../net/interpreter.ts';

export const TEXT_DAYS = 7;
export const AUDIO_DAYS = 3;
export const DIAG_CAP = (jt.web ? 48 : 300) * 1024 * 1024;
/** sound in one bundle at most: it has to fit the server's drop (net/files.ts MAX_DROP) with the rest */
const BUNDLE_AUDIO = 18 * 1024 * 1024;
const LOG_TAIL = 2 * 1024 * 1024;
/** 16 kbit/s: enough for speech and recognition, and several voices of a long call fit into one report */
export const AUDIO_BPS = 2000;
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
const kindOf = (name: string): DiagKind | undefined =>
  name.endsWith('.webm') ? 'audio' : name.endsWith('.jsonl') || name.endsWith('.json') ? 'lines' : undefined;

interface Timing {
  final?: number;
  out?: number;
  voice?: number;
  sig?: string;
}
export class Diag {
  /** the setting; off: nothing new is written */
  on = true;
  private id?: string;
  private q: Promise<unknown> = Promise.resolve();
  private buf = '';
  private timer?: any;
  private seen = new Map<string, Timing>();
  private put(name: string, data: string | Uint8Array, append = true) {
    this.q = this.q.then(() => jt.blobs.put('diag', name, data, append)).catch(() => {});
    return this.q;
  }
  /** A call begins: one set of files for it. */
  begin(meta: Record<string, unknown>) {
    this.end();
    if (!this.on) return;
    this.id = 'c' + stamp();
    this.seen.clear();
    void this.put(`${this.id}.meta.json`, JSON.stringify({ began: Date.now(), ...meta }, null, 1), false);
    void this.sweep();
  }
  /** Returns the files' name, for feedback about this call. */
  end(meta?: Record<string, unknown>): string | undefined {
    const id = this.id;
    if (!id) return undefined;
    for (const k of [...this.recs.keys()]) this.track(k, undefined, false);
    this.flush();
    if (meta) void this.put(`${id}.end.json`, JSON.stringify({ ended: Date.now(), ...meta }, null, 1), false);
    this.id = undefined;
    return id;
  }
  get active() {
    return !!this.id;
  }
  /** A line as it changes: written when it is final, and again when its translation, voice or correction comes. Times are from when it was final. */
  line(l: Line, o: { mine: boolean; name: string }) {
    if (!this.id || l.gone || l.nonverbal) return;
    const now = Date.now();
    let x = this.seen.get(l.key);
    if (!x) this.seen.set(l.key, (x = {}));
    if (l.live && !x.final) return;
    x.final ??= now;
    if (l.out && !x.out) x.out = now;
    if (l.state === 'speaking' && !x.voice) x.voice = now;
    const rec = {
      at: l.at,
      k: l.key,
      who: o.mine ? 'me' : l.who.slice(0, 8),
      name: o.name,
      sec: Math.round(l.sec * 10) / 10,
      lang: l.lang,
      text: l.text,
      ...(l.out ? { out: l.out, outLang: l.outLang } : {}),
      ...(l.state ? { state: l.state } : {}),
      ...(l.unsure ? { unsure: true } : {}),
      ...(l.fixed ? { fixed: l.fixed } : {}),
      ...(x.out ? { tOut: x.out - x.final } : {}),
      ...(x.voice ? { tVoice: x.voice - x.final } : {}),
    };
    const sig = JSON.stringify([rec.text, rec.out, rec.state, rec.fixed, rec.tVoice]);
    if (sig === x.sig) return;
    x.sig = sig;
    if (this.seen.size > 2000) this.seen.delete(this.seen.keys().next().value!);
    this.write({ ...rec, now });
  }
  /** Anything else worth knowing beside the lines: who came and went, typed messages, what this computer could do. */
  event(e: Record<string, unknown>) {
    if (this.id) this.write({ now: Date.now(), ...e });
  }
  private write(o: Record<string, unknown>) {
    this.buf += JSON.stringify(o) + '\n';
    this.timer ??= setTimeout(() => this.flush(), 4000);
  }
  private flush() {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.buf || !this.id) return;
    const b = this.buf;
    this.buf = '';
    void this.put(`${this.id}.lines.jsonl`, b);
  }
  private recs = new Map<string, { r: MediaRecorder; s: MediaStream }>();
  /** One voice of the call into files of its own while `allowed`: 'me' (my microphone as it went out), 'heard' (what was played here) or the
   *  first 8 of somebody's key (their voice as it arrived). Not allowed, or no stream: it stops. */
  track(key: string, s: MediaStream | undefined, allowed: boolean) {
    const want = allowed && this.on && !!this.id && !!s?.getAudioTracks().some(t => t.readyState === 'live'),
      had = this.recs.get(key);
    if (want && had?.s === s) return;
    if (had) {
      this.recs.delete(key);
      if (had.r.state !== 'inactive') had.r.stop();
    }
    if (!want || typeof MediaRecorder === 'undefined') return;
    // every start is a file of its own, so that each is a whole WebM from its first byte
    const file = `${this.id}.${key.replace(/[^\w]/g, '').slice(0, 12)}-${stamp().slice(9)}.webm`;
    try {
      const r = new MediaRecorder(new MediaStream(s!.getAudioTracks()), {
        mimeType: MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : undefined,
        audioBitsPerSecond: AUDIO_BPS * 8,
      });
      r.ondataavailable = e => {
        if (e.data.size) void e.data.arrayBuffer().then(b => this.put(file, new Uint8Array(b)));
      };
      r.start(5000);
      this.recs.set(key, { r, s: s! });
    } catch {
      /* no recorder here: text and logs still are kept */
    }
  }
  /** The voices that are being kept now, by key. */
  get tracks() {
    return [...this.recs.keys()];
  }
  /** Somebody in the call asked not to be kept: their voice stops, and what was kept of them in this call goes, voice and lines. */
  refuse(key: string) {
    const id = this.id;
    this.track(key, undefined, false);
    if (!id) return;
    this.flush();
    this.q = this.q
      .then(async () => {
        const mine = (await this.all()).filter(x => x.name.startsWith(`${id}.${key}-`)).map(x => x.name);
        if (mine.length) await jt.blobs.drop('diag', mine);
        const b = await jt.blobs.read('diag', `${id}.lines.jsonl`);
        if (!b) return;
        const kept = new TextDecoder()
          .decode(b)
          .split('\n')
          .filter(l => {
            try {
              return !!l && JSON.parse(l).who !== key;
            } catch {
              return false;
            }
          });
        await jt.blobs.put('diag', `${id}.lines.jsonl`, kept.length ? kept.join('\n') + '\n' : '');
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
        days = kindOf(b.name) === 'audio' ? AUDIO_DAYS : TEXT_DAYS;
      if (!mine && (now - b.at > days * DAY || (sum += b.size) > DIAG_CAP)) gone.push(b.name);
    }
    if (gone.length) await jt.blobs.drop('diag', gone).catch(() => {});
  }
  /** Everything, now (the person asked for it, or switched it off). */
  async clear() {
    const id = this.id;
    this.end();
    await this.q;
    await jt.blobs.drop('diag').catch(() => {});
    if (id) this.id = undefined;
  }
  /** What there is, for the form: bytes of logs, how many calls have lines, seconds of sound. `call`: only of that call. */
  async summary(
    call?: CallScope,
  ): Promise<{ logs: number; calls: number; audioSec: number; bytes: number; list: { place: string; at: number }[] }> {
    this.flush();
    await this.q;
    const d = (await this.all()).filter(x => !call || (!!call.id && x.name.startsWith(call.id + '.'))),
      l = await jt.blobs.list('logs').catch(() => []);
    // which calls it is about: their names and when they began, from their meta.json
    const ids = new Set(
        d.filter(x => kindOf(x.name) !== undefined && !x.name.endsWith('.json')).map(x => x.name.split('.')[0]),
      ),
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
      calls: new Set(d.filter(x => x.name.endsWith('.lines.jsonl')).map(x => x.name.split('.')[0])).size,
      audioSec: Math.round(d.filter(x => kindOf(x.name) === 'audio').reduce((s, x) => s + x.size, 0) / AUDIO_BPS),
      bytes: d.reduce((s, x) => s + x.size, 0),
    };
  }
  /** One ZIP of what the person chose. `about`: version and settings of the program, always in it. `call`: only what belongs to that call,
   *  and of logs/call.log only its time. */
  async bundle(kinds: Set<DiagKind>, about: Record<string, unknown>, call?: CallScope): Promise<Uint8Array> {
    this.flush();
    await this.q;
    const enc = new TextEncoder(),
      out: ZipEntry[] = [
        { name: 'about.json', data: enc.encode(JSON.stringify({ made: new Date().toISOString(), ...about }, null, 1)) },
      ];
    if (kinds.has('logs'))
      for (const l of await jt.blobs.list('logs').catch(() => [])) {
        let b = await jt.blobs.read('logs', l.name, Math.max(0, l.size - LOG_TAIL));
        if (b && call && /^call\.log/.test(l.name)) b = enc.encode(during(new TextDecoder().decode(b), call));
        if (b?.length) out.push({ name: `logs/${l.name}`, data: b, at: l.at });
      }
    const d = (await this.all())
      .filter(x => !call || (!!call.id && x.name.startsWith(call.id + '.')))
      .sort((a, b) => b.at - a.at);
    if (kinds.has('lines'))
      for (const x of d.filter(x => kindOf(x.name) === 'lines')) {
        const b = await jt.blobs.read('diag', x.name);
        if (b) out.push({ name: `calls/${x.name}`, data: b, at: x.at });
      }
    if (kinds.has('audio')) {
      let room = BUNDLE_AUDIO;
      for (const x of d.filter(x => kindOf(x.name) === 'audio')) {
        if (x.size > room) continue;
        const b = await jt.blobs.read('diag', x.name);
        if (!b) continue;
        room -= b.length;
        out.push({ name: `calls/${x.name}`, data: b, at: x.at, store: true });
      }
    }
    // what each call was (place, versions, abilities), even without its lines: for the sound, and for a report about one call
    if (!kinds.has('lines') && (kinds.has('audio') || call))
      for (const x of d.filter(x => x.name.endsWith('.json'))) {
        const b = await jt.blobs.read('diag', x.name);
        if (b) out.push({ name: `calls/${x.name}`, data: b, at: x.at });
      }
    return zip(out);
  }
}
