// Several people who listen in one language ask for the same sentence at nearly the same moment. It is made and paid for once; the others get a copy.
// Kept in memory for a short while only.
import { createHash } from 'node:crypto';

const KEEP_MS = 30e3;
interface Job<R> {
  parts: Buffer[];
  ears: Set<(b: Buffer) => void>;
  /** people waiting; when all have left, the work stops */ users: number;
  ac: AbortController;
  result: Promise<R>;
  over: boolean;
}
export class Shared<R> {
  private jobs = new Map<string, Job<R>>();
  saved = 0;
  get size() {
    return this.jobs.size;
  }
  async get(
    what: unknown,
    signal: AbortSignal,
    pcm: (b: Buffer) => void,
    make: (signal: AbortSignal, pcm: (b: Buffer) => void) => Promise<R>,
  ): Promise<R> {
    const k = createHash('sha256').update(JSON.stringify(what)).digest('base64');
    let j = this.jobs.get(k);
    if (j) {
      this.saved++;
      for (const b of j.parts) pcm(b);
    } else {
      const ac = new AbortController(),
        n: Job<R> = { parts: [], ears: new Set(), users: 0, ac, over: false, result: undefined as any };
      n.result = make(ac.signal, b => {
        n.parts.push(b);
        for (const f of n.ears) f(b);
      });
      const forget = () => {
        if (this.jobs.get(k) === n) this.jobs.delete(k);
      };
      n.result.then(
        () => {
          n.over = true;
          setTimeout(forget, KEEP_MS).unref();
        },
        () => {
          n.over = true;
          forget(); // the next one tries again
        },
      );
      this.jobs.set(k, (j = n));
    }
    const job = j;
    job.users++;
    if (!job.over) job.ears.add(pcm);
    return new Promise<R>((ok, no) => {
      const leave = () => {
        job.ears.delete(pcm);
        signal.removeEventListener('abort', gone);
        if (--job.users <= 0 && !job.over) {
          this.jobs.delete(k);
          job.ac.abort();
        }
      };
      const gone = () => {
        leave();
        no(new Error('aborted'));
      };
      signal.addEventListener('abort', gone, { once: true });
      job.result.then(
        r => {
          leave();
          ok(r);
        },
        e => {
          leave();
          no(e);
        },
      );
    });
  }
}
