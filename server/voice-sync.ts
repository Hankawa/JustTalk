import { createHash, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

// Unlike account recovery this is disposable. Never include this directory in snapshot restores.
// Keep a non-reversible slot id and a write barrier after erasure, never its ciphertext.
export class VoiceSlots {
  private db: DatabaseSync;
  constructor(dir: string) {
    fs.mkdirSync(dir, { recursive: true });
    this.db = new DatabaseSync(path.join(dir, 'slots.db'));
    this.db.exec(`PRAGMA secure_delete=ON;
 CREATE TABLE IF NOT EXISTS slots(id TEXT PRIMARY KEY,rev TEXT NOT NULL,enabled INTEGER NOT NULL,box TEXT NOT NULL) STRICT`);
  }
  close() {
    this.db.close();
  }
  request(q: unknown) {
    if (!q || typeof q !== 'object') return;
    const { token, op, rev, box } = q as Record<string, unknown>;
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return;
    const id = createHash('sha256').update(token).digest('hex');
    const row = this.db.prepare('SELECT rev,enabled,box FROM slots WHERE id=?').get(id) as
      { rev: string; enabled: number; box: string } | undefined;
    const current = row?.rev ?? '';
    if (op === 'read')
      return { rev: current, on: !!row?.enabled, stored: !!row?.box, box: row?.enabled ? row.box : '' };
    if (rev !== current) return { conflict: true };
    let data = '',
      on = false;
    if (op === 'enable' || op === 'replace') {
      if (op === 'replace' && !row?.enabled) return;
      if (op === 'enable' && row?.enabled) return;
      if (op === 'enable' && row?.box) data = row.box;
      else {
        if (typeof box !== 'string' || box.length < 5000 || box.length > 12000 || !/^[A-Za-z0-9+/]+=*$/.test(box))
          return;
        data = box;
      }
      on = true;
    } else if (op === 'pause' && row?.enabled) data = row.box;
    else if (op !== 'erase' || !row?.box) return;
    if (!row && (this.db.prepare('SELECT count(*) AS n FROM slots').get()!.n as number) >= 50000) return;
    const next = randomBytes(16).toString('hex');
    this.db.prepare('INSERT OR REPLACE INTO slots VALUES(?,?,?,?)').run(id, next, Number(on), data);
    return { rev: next, on, stored: !!data, box: on ? data : '' };
  }
}
