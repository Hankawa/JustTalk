// Fetches the public language knowledge a conversation needs (src/shared/lexicon.ts) from our server, ahead of time, and keeps it in the browser's own
// storage so a call never waits for it. Nobody has to know this exists: what is needed follows from what the place is about, who is in it and what is said.
// Without the server everything works as before, only without this knowledge.
import type { Lang } from '../shared/langs.ts';
import type { LexiconIndex, Shard, Title } from '../shared/lexicon.ts';

const DB = 'jt-lexicon',
  STORE = 'shards',
  INDEX_TTL = 3 * 3600e3;
function open(): Promise<IDBDatabase | undefined> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(undefined);
  return new Promise(ok => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ok(undefined);
  });
}
const tx = <T>(db: IDBDatabase, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) =>
  new Promise<T | undefined>(ok => {
    try {
      const q = f(db.transaction(STORE, mode).objectStore(STORE));
      q.onsuccess = () => ok(q.result);
      q.onerror = () => ok(undefined);
    } catch {
      ok(undefined);
    }
  });
export class Knowledge {
  private base: string;
  private index?: { at: number; v: LexiconIndex };
  private loaded = new Map<string, { hash: string; shard: Shard }>();
  private busy = new Map<string, Promise<Shard | undefined>>();
  private db?: Promise<IDBDatabase | undefined>;
  constructor(base: string) {
    this.base = base.replace(/\/$/, '');
  }
  private async getIndex(): Promise<LexiconIndex | undefined> {
    if (this.index && Date.now() - this.index.at < INDEX_TTL) return this.index.v;
    try {
      const r = await fetch(this.base + '/k/index.json', { cache: 'no-cache', signal: AbortSignal.timeout(15000) });
      if (r.ok) this.index = { at: Date.now(), v: await r.json() };
    } catch {
      // offline or no server: what is stored still works
    }
    return this.index?.v;
  }
  private async one(id: string, hash?: string): Promise<Shard | undefined> {
    const have = this.loaded.get(id);
    if (have && (!hash || have.hash === hash)) return have.shard;
    this.db ??= open();
    const db = await this.db,
      kept = db ? await tx<{ hash: string; shard: Shard }>(db, 'readonly', s => s.get(id)) : undefined;
    if (kept && (!hash || kept.hash === hash)) {
      this.loaded.set(id, kept);
      return kept.shard;
    }
    if (!hash) return kept?.shard;
    try {
      const r = await fetch(`${this.base}/k/${id}.json?h=${hash}`, { signal: AbortSignal.timeout(60000) });
      if (!r.ok) return kept?.shard;
      const shard = (await r.json()) as Shard;
      if (shard?.v !== 1 || shard.id !== id) return kept?.shard;
      const v = { hash, shard };
      this.loaded.set(id, v);
      if (db) await tx(db, 'readwrite', s => s.put(v, id));
      return shard;
    } catch {
      return kept?.shard;
    }
  }
  /** The files with these names that exist, newest available; old copies when the server cannot be reached. */
  async get(ids: string[]): Promise<Shard[]> {
    const ix = await this.getIndex(),
      out: Shard[] = [];
    for (const id of ids) {
      if (ix && !ix.shards[id]) continue;
      const k = `${id}|${ix?.shards[id]?.hash ?? ''}`;
      let p = this.busy.get(k);
      if (!p) {
        p = this.one(id, ix?.shards[id]?.hash);
        this.busy.set(k, p);
        void p.finally(() => this.busy.delete(k));
      }
      const s = await p;
      if (s) out.push(s);
    }
    return out;
  }
}
/** Only what this conversation can use: names in its languages. Keeps what crosses to the engine small. */
export function narrow(shards: Shard[], langs: Lang[]): Shard[] {
  const want = new Set(langs);
  return shards
    .filter(s => !s.lang || want.has(s.lang))
    .map(s =>
      s.titles
        ? {
            ...s,
            titles: s.titles
              .map(
                t =>
                  ({ ...t, n: Object.fromEntries(Object.entries(t.n).filter(([l]) => want.has(l as Lang))) }) as Title,
              )
              .filter(t => Object.keys(t.n).length),
          }
        : s,
    );
}
