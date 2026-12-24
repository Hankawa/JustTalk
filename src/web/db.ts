// What the browser remembers: the same keys as the desktop program's file, in IndexedDB. The browser may delete it ("clear site data"), so the interface
// keeps reminding people of the identity card until they have saved one.
import { headOf, readRecord, validRecordId, type CallRecord, type RecordHead } from '../shared/records.ts';
const NAME = 'justtalk';
let open: Promise<IDBDatabase> | undefined;
const db = () =>
  (open ??= new Promise((ok, no) => {
    // 2 (0.4.8): transcripts of calls; 3 (0.6.1): files, diagnostics and logs, in pieces
    const r = indexedDB.open(NAME, 3);
    r.onupgradeneeded = e => {
      if (e.oldVersion < 1) {
        r.result.createObjectStore('data');
        r.result.createObjectStore('pictures');
        r.result.createObjectStore('backups', { keyPath: 'at' });
      }
      if (e.oldVersion < 2) r.result.createObjectStore('records', { keyPath: 'id' });
      if (e.oldVersion < 3) r.result.createObjectStore('blobs');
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
type Store = 'data' | 'pictures' | 'backups' | 'records' | 'blobs';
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
/** Kept encrypted with a key the browser keeps and never hands out (non-extractable): somebody who copies the site data does not get
 *  them in plain text. The desktop program uses the system's protection instead (main/store.ts). The key of a cloud service: 0.7.3. */
const SEALED = new Set(['liveKey']);
async function seal(): Promise<CryptoKey> {
  const k = await run<CryptoKey | undefined>('data', 'readonly', o => o.get('__seal'));
  if (k) return k;
  const n = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  await run('data', 'readwrite', o => {
    o.put(n, '__seal');
  });
  return n;
}
async function opened(db: Record<string, any>) {
  const out = { ...db };
  delete out.__seal;
  for (const k of SEALED)
    if (out[k]?.iv) {
      try {
        const b = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: out[k].iv }, await seal(), out[k].ct);
        out[k] = JSON.parse(new TextDecoder().decode(b));
      } catch {
        delete out[k];
      }
    }
  return out;
}
export const data = {
  all: async () => opened(await all('data')),
  async set(k: string, v: unknown) {
    let w = v;
    if (SEALED.has(k) && v !== undefined && v !== null) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      w = {
        iv,
        ct: await crypto.subtle.encrypt(
          { name: 'AES-GCM', iv },
          await seal(),
          new TextEncoder().encode(JSON.stringify(v)),
        ),
      };
    }
    return run('data', 'readwrite', o => {
      if (w === undefined || w === null) o.delete(k);
      else o.put(w, k);
    });
  },
  /** Another identity takes over; the previous data stays available as a backup. */
  async replace(next: Record<string, any>) {
    const was = await all('data'); // as stored: a sealed value stays sealed in the backup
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

// ---- files, diagnostics and logs (engine-client.ts, blobs) -----------------------------------------------------------------------------
// Each thing is a run of pieces under "area/name/00000001", so that appending writes only the new piece. Browsers keep Blobs as files of their own.
type Area = 'files' | 'diag' | 'logs';
const okName = (n: unknown): n is string => typeof n === 'string' && /^[\w.-]{1,100}$/.test(n);
const range = (area: Area, name?: string) =>
  IDBKeyRange.bound(`${area}/${name ? name + '/' : ''}`, `${area}/${name ? name + '/' : ''}\uffff`);
interface Piece {
  d: Blob;
  at: number;
}
async function pieces(area: Area, name: string): Promise<{ keys: string[]; vals: Piece[] }> {
  const keys = (await run('blobs', 'readonly', o => o.getAllKeys(range(area, name)))) as string[],
    vals = (await run('blobs', 'readonly', o => o.getAll(range(area, name)))) as Piece[];
  return { keys, vals };
}
export const blobs = {
  async put(area: Area, name: string, data: string | Uint8Array, append = false) {
    if (!okName(name)) return;
    const d = new Blob([data as BlobPart]);
    const { keys } = append ? await pieces(area, name) : { keys: [] as string[] };
    const last = keys.length ? +keys[keys.length - 1].split('/').pop()! : 0;
    await run('blobs', 'readwrite', o => {
      if (!append) o.delete(range(area, name));
      o.put({ d, at: Date.now() } satisfies Piece, `${area}/${name}/${String(last + 1).padStart(8, '0')}`);
    });
  },
  async whole(area: Area, name: string): Promise<Blob | undefined> {
    if (!okName(name)) return undefined;
    const { vals } = await pieces(area, name);
    return vals.length ? new Blob(vals.map(v => v.d)) : undefined;
  },
  async read(area: Area, name: string, from = 0, to?: number) {
    const b = await blobs.whole(area, name);
    return b && new Uint8Array(await b.slice(from, to ?? b.size).arrayBuffer());
  },
  async list(area: Area) {
    const keys = (await run('blobs', 'readonly', o => o.getAllKeys(range(area)))) as string[],
      vals = (await run('blobs', 'readonly', o => o.getAll(range(area)))) as Piece[],
      out = new Map<string, { name: string; size: number; at: number }>();
    keys.forEach((k, i) => {
      const name = k.split('/')[1],
        x = out.get(name) ?? { name, size: 0, at: 0 };
      x.size += vals[i].d.size;
      x.at = Math.max(x.at, vals[i].at);
      out.set(name, x);
    });
    return [...out.values()];
  },
  async move(area: Area, from: string, to: string) {
    if (!okName(from) || !okName(to)) return;
    const { vals } = await pieces(area, from);
    await run('blobs', 'readwrite', o => {
      o.delete(range(area, to));
      vals.forEach((v, i) => o.put(v, `${area}/${to}/${String(i + 1).padStart(8, '0')}`));
      o.delete(range(area, from));
    });
  },
  drop: (area: Area, names?: string[]) =>
    run<void>('blobs', 'readwrite', o => {
      if (!names) o.delete(range(area));
      else for (const n of names) if (okName(n)) o.delete(range(area, n));
    }),
};
