// Everything the app remembers on this computer: one JSON file, plus a folder of pictures, plus transcripts somebody chose to keep.
import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { headOf, readRecord, validRecordId, type CallRecord, type RecordHead } from '../shared/records.ts';

/** Encrypted with the Windows account (DPAPI): identity key, voice profile and what it was learned from. */
const SECRET = new Set(['sk', 'voice', 'learned', 'liveKey']);
const KEEP_BACKUPS = 3;

export class Store {
  db: Record<string, any> = {};
  private timer?: NodeJS.Timeout;
  private get file() {
    return path.join(app.getPath('userData'), 'justtalk.json');
  }
  private get pictureDir() {
    return path.join(app.getPath('userData'), 'pictures');
  }
  load() {
    for (const f of [this.file, this.file + '.bak'])
      try {
        this.db = JSON.parse(fs.readFileSync(f, 'utf8'));
        break;
      } catch {
        /* first run, or damaged: try the previous copy */
      }
    this.backupBeforeUpgrade();
  }
  /** A new version sees the data for the first time: keep a copy the old version could still read. */
  private backupBeforeUpgrade() {
    const now = app.getVersion(),
      was: string = this.db.appVersion ?? (this.db.sk ? '0.2.0' : now);
    if (was !== now && fs.existsSync(this.file))
      try {
        const dir = path.join(app.getPath('userData'), 'backups');
        fs.mkdirSync(dir, { recursive: true });
        fs.copyFileSync(this.file, path.join(dir, `justtalk-${was.replace(/[^\w.-]/g, '')}.json`));
        const old = fs
          .readdirSync(dir)
          .map(f => ({ f: path.join(dir, f), t: fs.statSync(path.join(dir, f)).mtimeMs }))
          .sort((a, b) => b.t - a.t);
        for (const o of old.slice(KEEP_BACKUPS)) fs.rmSync(o.f, { force: true });
      } catch (e) {
        console.warn('backup failed', e);
      }
    if (this.db.appVersion !== now) {
      this.db.appVersion = now;
      if (this.db.sk) this.save();
    }
  }
  flush() {
    clearTimeout(this.timer);
    this.timer = undefined;
    const tmp = this.file + '.tmp';
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(this.db));
    if (fs.existsSync(this.file)) fs.copyFileSync(this.file, this.file + '.bak');
    fs.renameSync(tmp, this.file);
  }
  save() {
    this.timer ??= setTimeout(() => this.flush(), 250);
  }
  flushIfPending() {
    if (this.timer) this.flush();
  }
  all() {
    const open = (v: any) => {
      if (!v?.enc) return v;
      try {
        return JSON.parse(safeStorage.decryptString(Buffer.from(v.enc, 'base64')));
      } catch {
        return undefined;
      }
    };
    return Object.fromEntries(Object.entries(this.db).map(([k, v]) => [k, SECRET.has(k) ? open(v) : v]));
  }
  set(k: unknown, v: unknown) {
    if (typeof k !== 'string' || k === '__proto__') return;
    if (v === undefined || v === null) delete this.db[k];
    else if (SECRET.has(k) && safeStorage.isEncryptionAvailable())
      this.db[k] = { enc: safeStorage.encryptString(JSON.stringify(v)).toString('base64') };
    else this.db[k] = v;
    this.save();
  }

  /** Takes over the data of an identity card; what was here before stays in backups/. */
  replace(all: Record<string, any>) {
    this.flushIfPending();
    if (fs.existsSync(this.file)) {
      const dir = path.join(app.getPath('userData'), 'backups');
      fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(this.file, path.join(dir, `before-card-${new Date().toISOString().replace(/[:.]/g, '-')}.json`));
    }
    const raw = this.db;
    this.db = {};
    for (const [k, v] of Object.entries(all)) this.set(k, v);
    for (const k of ['appVersion', 'bounds', 'modelsDir']) if (raw[k] !== undefined) this.db[k] = raw[k];
    this.flush();
  }

  // ---- pictures: one small file each, named by the hash of its contents ----
  private static valid = (h: unknown): h is string => typeof h === 'string' && /^[0-9a-f]{32}$/.test(h);
  pictures(): Record<string, string> {
    const out: Record<string, string> = {};
    try {
      for (const f of fs.readdirSync(this.pictureDir)) {
        const h = f.replace(/\.webp$/, '');
        if (Store.valid(h)) out[h] = fs.readFileSync(path.join(this.pictureDir, f)).toString('base64');
      }
    } catch {
      /* none yet */
    }
    return out;
  }
  savePicture(h: unknown, b64: unknown) {
    if (!Store.valid(h) || typeof b64 !== 'string' || b64.length > 280_000) return; // a chat picture is up to 200 KB (net/pictures.ts)
    fs.mkdirSync(this.pictureDir, { recursive: true });
    fs.writeFileSync(path.join(this.pictureDir, h + '.webp'), Buffer.from(b64, 'base64'));
  }
  // ---- transcripts of calls, one file each (shared/records.ts) ----
  private get recordDir() {
    return path.join(app.getPath('userData'), 'records');
  }
  records(): RecordHead[] {
    const out: RecordHead[] = [];
    try {
      for (const f of fs.readdirSync(this.recordDir)) {
        const r = f.endsWith('.json') ? this.record(f.slice(0, -5)) : undefined;
        if (r) out.push(headOf(r));
      }
    } catch {
      /* none yet */
    }
    return out.sort((a, b) => b.at - a.at);
  }
  record(id: unknown): CallRecord | undefined {
    if (!validRecordId(id)) return undefined;
    try {
      return readRecord(JSON.parse(fs.readFileSync(path.join(this.recordDir, id + '.json'), 'utf8')));
    } catch {
      return undefined;
    }
  }
  saveRecord(r: unknown) {
    const x = readRecord(r);
    if (!x) return;
    fs.mkdirSync(this.recordDir, { recursive: true });
    const f = path.join(this.recordDir, x.id + '.json');
    fs.writeFileSync(f + '.tmp', JSON.stringify(x));
    fs.renameSync(f + '.tmp', f);
  }
  /** One, or with no id all of them. */
  dropRecord(id?: unknown) {
    if (id === undefined || id === null) return fs.rmSync(this.recordDir, { recursive: true, force: true });
    if (validRecordId(id)) fs.rmSync(path.join(this.recordDir, id + '.json'), { force: true });
  }
  /** Forgets pictures nobody uses any more. */
  keepPictures(hashes: unknown) {
    if (!Array.isArray(hashes)) return;
    const keep = new Set(hashes);
    for (const h of Object.keys(this.pictures()))
      if (!keep.has(h)) fs.rmSync(path.join(this.pictureDir, h + '.webp'), { force: true });
  }
}
