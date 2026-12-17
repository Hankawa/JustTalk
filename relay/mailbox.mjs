// Mail for people who are offline (kind 1059, see src/net/signal.ts). Sealed: the relay sees whom a letter is for, a key used once, and a time;
// nothing of who wrote it or what it says. Letters go when they expire (21 days at most), and each person's box holds the newest 500.
import { DatabaseSync } from 'node:sqlite';
export const MAIL = 1059;
const DAYS = 21,
  PER_BOX = 500,
  ALL = 300_000;
export function createMailbox(file = ':memory:') {
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS mail (id TEXT PRIMARY KEY, p TEXT NOT NULL, at INTEGER NOT NULL, until INTEGER NOT NULL, e TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS mail_p ON mail (p, at);
CREATE INDEX IF NOT EXISTS mail_until ON mail (until);`);
  const put = db.prepare('INSERT OR IGNORE INTO mail (id, p, at, until, e) VALUES (?, ?, ?, ?, ?)'),
    trim = db.prepare(
      'DELETE FROM mail WHERE p = ? AND id NOT IN (SELECT id FROM mail WHERE p = ? ORDER BY at DESC LIMIT ?)',
    ),
    count = db.prepare('SELECT COUNT(*) AS n FROM mail'),
    gone = db.prepare('DELETE FROM mail WHERE until < ?'),
    oldest = db.prepare('DELETE FROM mail WHERE id IN (SELECT id FROM mail ORDER BY at LIMIT ?)');
  const sweep = () => gone.run(Math.floor(Date.now() / 1000));
  sweep();
  const timer = setInterval(sweep, 3600e3);
  timer.unref?.();
  return {
    /** why a letter is refused, or '' when it was kept */
    keep(e) {
      const now = Math.floor(Date.now() / 1000),
        p = e.tags.filter(t => t[0] === 'p');
      if (p.length !== 1 || !/^[0-9a-f]{64}$/.test(p[0][1])) return 'invalid: one recipient';
      if (e.content.length > 64 * 1024) return 'invalid: too large';
      if (Math.abs(now - e.created_at) > 900) return 'invalid: clock skew';
      const exp = +(e.tags.find(t => t[0] === 'expiration')?.[1] ?? 0),
        until = Math.min(exp > now ? exp : now + DAYS * 86400, now + DAYS * 86400);
      put.run(e.id, p[0][1], e.created_at, until, JSON.stringify(e));
      trim.run(p[0][1], p[0][1], PER_BOX);
      const n = count.get().n;
      if (n > ALL) oldest.run(n - ALL);
      return '';
    },
    /** letters for these people, from `since` on, oldest first */
    take(ps, since = 0, limit = PER_BOX) {
      const keys = ps.filter(p => /^[0-9a-f]{64}$/.test(p)).slice(0, 4);
      if (!keys.length) return [];
      const q = db.prepare(
        `SELECT e FROM mail WHERE p IN (${keys.map(() => '?').join(',')}) AND at >= ? AND until >= ? ORDER BY at LIMIT ?`,
      );
      return q
        .all(
          ...keys,
          Math.max(0, Math.floor(+since) || 0),
          Math.floor(Date.now() / 1000),
          Math.min(PER_BOX, Math.max(1, +limit || PER_BOX)),
        )
        .map(r => JSON.parse(r.e));
    },
    get size() {
      return count.get().n;
    },
    close() {
      clearInterval(timer);
      db.close();
    },
  };
}
