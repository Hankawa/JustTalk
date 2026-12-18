// What the browser remembers: the same keys as the desktop program's file, in IndexedDB. The browser may delete it ("clear site data"), so the interface
// keeps reminding people of the identity card until they have saved one.
import { headOf, readRecord, validRecordId, type CallRecord, type RecordHead } from '../shared/records.ts';
const NAME = 'justtalk';
let open: Promise<IDBDatabase> | undefined;
const db = () =>
  (open ??= new Promise((ok, no) => {
    // 2 (0.4.8): transcripts of calls
    const r = indexedDB.open(NAME, 2);
    r.onupgradeneeded = e => {
      if (e.oldVersion < 1) {
        r.result.createObjectStore('data');
        r.result.createObjectStore('pictures');
        r.result.createObjectStore('backups', { keyPath: 'at' });
      }
      if (e.oldVersion < 2) r.result.createObjectStore('records', { keyPath: 'id' });
    };
    r.onsuccess = () => {
      // another tab with a newer version wants to upgrade: let it, this one opens again when it needs to
      r.result.onversionchange = () => {
        r.result.close();
        open = undefined;
      };
      ok(r.result);
    };
    r.onerror = () => no(r.error);
  }));
type Store = 'data' | 'pictures' | 'backups' | 'records';
async function run<T>(s: Store, mode: IDBTransactionMode, f: (o: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const t = (await db()).transaction(s, mode),
    r = f(t.objectStore(s));
  return new Promise((ok, no) => {
    t.oncomplete = () => ok((r ? r.result : undefined) as T);
    t.onerror = t.onabort = () => no(t.error);
  });
}
async function all(s: Store): Promise<Record<string, any>> {
  const keys = await run(s, 'readonly', o => o.getAllKeys()),
    vals = await run(s, 'readonly', o => o.getAll());
  return Object.fromEntries(keys.map((k, i) => [String(k), vals[i]]));
}
export const data = {
  all: () => all('data'),
  set: (k: string, v: unknown) =>
    run('data', 'readwrite', o => {
      if (v === undefined || v === null) o.delete(k);
      else o.put(v, k);
    }),
  /** Another identity takes over; the previous data stays available as a backup. */
  async replace(next: Record<string, any>) {
    const was = await all('data');
    if (was.sk) {
      await run('backups', 'readwrite', o => o.put({ at: Date.now(), data: was }));
      const old = (await run('backups', 'readonly', o => o.getAllKeys())).map(Number).sort((a, b) => b - a);
      for (const k of old.slice(3)) await run('backups', 'readwrite', o => o.delete(k));
    }
    await run('data', 'readwrite', o => {
      o.clear();
      for (const [k, v] of Object.entries(next)) if (v !== undefined && v !== null) o.put(v, k);
    });
  },
};
const valid = (h: unknown): h is string => typeof h === 'string' && /^[0-9a-f]{32}$/.test(h);
export const pictures = {
  all: () => all('pictures') as Promise<Record<string, string>>,
  async save(h: string, b64: string) {
    if (valid(h) && typeof b64 === 'string' && b64.length <= 280_000)
      // a chat picture is up to 200 KB (net/pictures.ts)
      await run('pictures', 'readwrite', o => o.put(b64, h));
  },
  async keep(hashes: string[]) {
    const used = new Set(hashes);
    for (const h of Object.keys(await all('pictures')))
      if (!used.has(h)) await run('pictures', 'readwrite', o => o.delete(h));
  },
};

/** Transcripts somebody chose to keep (shared/records.ts). Like everything here, gone when the browser's site data is cleared. */
export const records = {
  async list(): Promise<RecordHead[]> {
    const all = (await run('records', 'readonly', o => o.getAll())) as unknown[];
    return all
      .map(readRecord)
      .filter((r): r is CallRecord => !!r)
      .map(headOf)
      .sort((a, b) => b.at - a.at);
  },
  get: async (id: string) =>
    validRecordId(id) ? readRecord(await run('records', 'readonly', o => o.get(id))) : undefined,
  async put(r: CallRecord) {
    const x = readRecord(r);
    if (x) await run('records', 'readwrite', o => o.put(x));
  },
  drop: (id?: string): Promise<void> =>
    run<void>('records', 'readwrite', o => {
      if (id === undefined) o.clear();
      else if (validRecordId(id)) o.delete(id);
    }),
};
