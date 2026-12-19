// Research recordings: a whole call, every voice on a track of its own and everything that was shown, so that recognition, cutting, mixed
// languages and people talking at once can be studied and replayed afterwards (docs/research/18-steady-calls.md §5).
// * Only for the owner's identity (OWNER is a hash of it), only in the desktop program, off unless switched on in a call.
// * Everybody in the call is told (`ra` in the card) and can keep their own voice out (`nr`); the voices of those are not recorded.
// * Files stay in the data folder, under research/<call>/: never uploaded, not in the identity card, not in backups.
import { jt } from './engine-client.ts';
import { tagHash } from '../net/crypto.ts';

/** tagHash('research-owner:' + public key) of the one identity that may record */
const OWNER = '771b7c64a546e6b91ba265a1c145be072e4850b4';
export const mayResearch = (pk: string) => !jt.web && !!jt.research && tagHash('research-owner:' + pk) === OWNER;
/** The developer, who receives feedback from inside the app (0.6.1). Our server names the key (config.json `feedback`); it is taken only when it is
 *  this one, so that a changed server cannot send people's reports elsewhere. */
export const isDeveloper = (pk: unknown) =>
  typeof pk === 'string' && /^[0-9a-f]{64}$/.test(pk) && tagHash('research-owner:' + pk) === OWNER;

export class Research {
  readonly id: string;
  private recs = new Map<string, MediaRecorder>();
  private n = 0;
  private q: Promise<unknown> = Promise.resolve();
  constructor(meta: Record<string, unknown>) {
    const d = new Date();
    this.id = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`;
    this.put('meta.json', JSON.stringify({ ...meta, began: Date.now(), format: 2 }, null, 1), false);
    this.event({ ev: 'begin' });
  }
  /** Everything is written in the order it happens, one file at a time. */
  private put(file: string, data: string | Uint8Array | Blob, append = true) {
    this.q = this.q
      .then(async () =>
        jt.research!.put(this.id, file, data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data, append),
      )
      .catch(() => {});
  }
  /** One line of events.jsonl. `now`: when it happened, this computer's time in milliseconds (`at` of a line is when it was said). */
  event(e: Record<string, unknown>) {
    const now = Date.now();
    this.put('events.jsonl', JSON.stringify({ at: now, ...e, now }) + '\n');
  }
  private sizes = new Map<string, number>();
  /** Voice this computer made for others, as it went out: raw 16-bit mono at `rate`, appended to one file per language; returns where it starts. */
  pcm(file: string, pcm: Int16Array): number {
    const at = this.sizes.get(file) ?? 0;
    this.sizes.set(file, at + pcm.byteLength);
    this.put(file, new Uint8Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength)));
    return at;
  }
  /** A voice, from now on, into a file of its own (Opus in WebM, 64 kbit/s). A new stream of the same person starts a new file. */
  track(key: string, s: MediaStream | undefined, info: Record<string, unknown>) {
    this.stop(key);
    const a = s?.getAudioTracks().filter(t => t.readyState === 'live') ?? [];
    if (!a.length) return;
    const file = `${String(++this.n).padStart(2, '0')}-${key.replace(/[^\w-]/g, '').slice(0, 24)}.webm`,
      r = new MediaRecorder(new MediaStream(a), { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 64000 });
    r.ondataavailable = e => e.data.size && this.put(file, e.data);
    r.onstart = () => this.event({ ev: 'track', key, file, ...info });
    r.start(2000);
    this.recs.set(key, r);
  }
  stop(key: string) {
    const r = this.recs.get(key);
    if (!r) return;
    this.recs.delete(key);
    if (r.state !== 'inactive') r.stop();
    this.event({ ev: 'track-end', key });
  }
  has(key: string) {
    return this.recs.has(key);
  }
  async close(meta: Record<string, unknown>) {
    for (const k of [...this.recs.keys()]) this.stop(k);
    await new Promise(r => setTimeout(r, 300)); // the last pieces of every file
    this.event({ ev: 'end' });
    this.put('end.json', JSON.stringify({ ...meta, ended: Date.now() }, null, 1), false);
    await this.q;
  }
}
