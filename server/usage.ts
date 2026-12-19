// How the service is used, for the operator's page (admin.ts). The server only passes sealed envelopes on, so it counts what it sees and nothing
// else: how many identities connect (web or desktop), how many places are lively, letters, pushes, visits, downloads, and how the machine is.
// An identity is kept as a keyed hash (the key never leaves this server) with its first and last day: enough for daily, weekly and monthly
// counts and for who comes back; no addresses, no contents, no contacts. Who translates for whom happens between devices and is not seen here.
// Off with USAGE=off.
import { createHmac, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { DatabaseSync } from 'node:sqlite';

const today = () => new Date().toISOString().slice(0, 10),
  daysAgo = (n: number) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
export class Usage {
  private db: DatabaseSync;
  private key: Buffer;
  private counts = new Map<string, number>();
  private seenToday = new Map<string, 'web' | 'desktop'>();
  private saidToday = new Set<string>();
  private places = new Set<string>();
  private day = today();
  private peak = 0;
  private began = Date.now();
  private timer: ReturnType<typeof setInterval>;
  private cert?: { days: number; at: number };
  private site: string;
  constructor(dir: string, site = 'justchat.party') {
    this.site = site;
    fs.mkdirSync(dir, { recursive: true });
    const k = path.join(dir, 'usage.key');
    if (!fs.existsSync(k)) fs.writeFileSync(k, randomBytes(32), { mode: 0o600 });
    this.key = fs.readFileSync(k);
    this.db = new DatabaseSync(path.join(dir, 'usage.db'));
    this.db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS day (d TEXT NOT NULL, k TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (d, k));
CREATE TABLE IF NOT EXISTS who (h TEXT PRIMARY KEY, first TEXT NOT NULL, last TEXT NOT NULL, days INTEGER NOT NULL, kind TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);`);
    // 0.6.4 counts differently: programs under test are left out, minutes are minutes, and a restart no longer splits the day's people.
    // What came before cannot be told apart and stays as it is; the operator's page marks it.
    this.db.prepare('INSERT OR IGNORE INTO meta (k, v) VALUES (?, ?)').run('rules2', new Date().toISOString());
    // the last day an identity sent something (a call, a message, a friend request); only opening the page sends nothing
    if (!(this.db.prepare('PRAGMA table_info(who)').all() as { name: string }[]).some(c => c.name === 'said'))
      this.db.exec('ALTER TABLE who ADD COLUMN said TEXT');
    this.timer = setInterval(() => this.flush(), 60e3);
    this.timer.unref?.();
  }
  /** something happened once more today */
  count(k: string, n = 1) {
    this.counts.set(k, (this.counts.get(k) ?? 0) + n);
  }
  /** an identity connected; `kind` from where the page came from */
  seen(pk: string, kind: 'web' | 'desktop') {
    this.roll();
    const h = createHmac('sha256', this.key).update(pk).digest('base64url').slice(0, 22);
    if (this.seenToday.get(h) === kind) return;
    const first = !this.seenToday.has(h);
    this.seenToday.set(h, kind);
    if (!first) return;
    const d = this.day,
      row = this.db.prepare('SELECT last FROM who WHERE h = ?').get(h) as { last: string } | undefined;
    if (!row) this.db.prepare('INSERT INTO who (h, first, last, days, kind) VALUES (?, ?, ?, 1, ?)').run(h, d, d, kind);
    else if (row.last !== d)
      this.db.prepare('UPDATE who SET last = ?, days = days + 1, kind = ? WHERE h = ?').run(d, kind, h);
  }
  /** a counted identity sent something today; identities not seen are not made here */
  said(pk: string) {
    this.roll();
    const h = createHmac('sha256', this.key).update(pk).digest('base64url').slice(0, 22);
    if (this.saidToday.has(h) || this.saidToday.size > 100000) return;
    this.saidToday.add(h);
    this.db.prepare('UPDATE who SET said = ? WHERE h = ?').run(this.day, h);
  }
  /** a group or a room in which something was said today */
  place(tag: string) {
    this.roll();
    if (this.places.size < 100000) this.places.add(tag);
  }
  connections(n: number) {
    this.roll();
    this.peak = Math.max(this.peak, n);
  }
  private roll() {
    if (today() === this.day) return;
    this.flush();
    this.day = today();
    this.seenToday.clear();
    this.saidToday.clear();
    this.places.clear();
    this.peak = 0;
  }
  flush() {
    const d = this.day,
      n1 = (sql: string, ...a: string[]) => (this.db.prepare(sql).get(...a) as { n: number }).n,
      put = this.db.prepare(
        'INSERT INTO day (d, k, n) VALUES (?, ?, ?) ON CONFLICT (d, k) DO UPDATE SET n = n + excluded.n',
      ),
      set = this.db.prepare(
        'INSERT INTO day (d, k, n) VALUES (?, ?, ?) ON CONFLICT (d, k) DO UPDATE SET n = MAX(n, excluded.n)',
      );
    for (const [k, n] of this.counts) put.run(d, k, n);
    this.counts.clear();
    // from what is kept, not from memory: the service restarts with every release, and the day's people must not start again at zero
    const a = this.db
      .prepare(
        "SELECT COUNT(*) AS n, COALESCE(SUM(kind = 'web'), 0) AS web, COALESCE(SUM(kind = 'desktop'), 0) AS desktop FROM who WHERE last = ?",
      )
      .get(d) as { n: number; web: number; desktop: number };
    set.run(d, 'active', a.n);
    set.run(d, 'active.web', a.web);
    set.run(d, 'active.desktop', a.desktop);
    set.run(d, 'active.said', n1('SELECT COUNT(*) AS n FROM who WHERE said = ?', d));
    set.run(d, 'places', this.places.size);
    set.run(d, 'peak', this.peak);
    this.db.prepare('DELETE FROM day WHERE d < ?').run(daysAgo(400));
    this.db.prepare('DELETE FROM who WHERE last < ?').run(daysAgo(400));
  }
  private since() {
    return (this.db.prepare("SELECT v FROM meta WHERE k = 'rules2'").get() as { v: string }).v;
  }
  /** what the operator's page shows */
  report(live: { connections: number; mail: number; push: number; dataDir: string }) {
    this.flush();
    const n = (sql: string, ...a: string[]) => (this.db.prepare(sql).get(...a) as { n: number }).n,
      rows = this.db.prepare('SELECT d, k, n FROM day WHERE d >= ? ORDER BY d').all(daysAgo(29)) as {
        d: string;
        k: string;
        n: number;
      }[],
      days: Record<string, Record<string, number>> = {};
    for (const r of rows) (days[r.d] ??= {})[r.k] = r.n;
    // days counted before 0.6.4 split their people at every restart: whoever came new that day was there that day at least
    for (const r of this.db
      .prepare('SELECT first AS d, COUNT(*) AS n FROM who WHERE first >= ? GROUP BY first')
      .all(daysAgo(29)) as { d: string; n: number }[])
      if ((days[r.d]?.active ?? 0) < r.n) (days[r.d] ??= {}).active = r.n;
    for (const r of this.db
      .prepare('SELECT first AS d, COUNT(*) AS n FROM who WHERE first >= ? GROUP BY first')
      .all(daysAgo(29)) as {
      d: string;
      n: number;
    }[])
      (days[r.d] ??= {}).new = r.n;
    let disk: { free: number; total: number } | undefined;
    try {
      const s = fs.statfsSync(live.dataDir);
      disk = { free: s.bavail * s.bsize, total: s.blocks * s.bsize };
    } catch {
      /* not everywhere */
    }
    const backups = path.join(path.dirname(live.dataDir), 'backups');
    let lastBackup: string | undefined;
    try {
      lastBackup = fs.readdirSync(backups).sort().at(-1);
    } catch {
      /* none */
    }
    void this.checkCert();
    return {
      people: {
        ever: n('SELECT COUNT(*) AS n FROM who'),
        today: n('SELECT COUNT(*) AS n FROM who WHERE last = ?', this.day),
        week: n('SELECT COUNT(*) AS n FROM who WHERE last >= ?', daysAgo(6)),
        month: n('SELECT COUNT(*) AS n FROM who WHERE last >= ?', daysAgo(29)),
        // came on at least two days, and was here this week
        back: n('SELECT COUNT(*) AS n FROM who WHERE days >= 2 AND last >= ?', daysAgo(6)),
        desktop: n("SELECT COUNT(*) AS n FROM who WHERE kind = 'desktop' AND last >= ?", daysAgo(29)),
        web: n("SELECT COUNT(*) AS n FROM who WHERE kind = 'web' AND last >= ?", daysAgo(29)),
        // sent something (called, wrote, asked to be a friend), last 7 and 30 days
        saidWeek: n('SELECT COUNT(*) AS n FROM who WHERE said >= ?', daysAgo(6)),
        said: n('SELECT COUNT(*) AS n FROM who WHERE said >= ?', daysAgo(29)),
        // first seen after the day the present rules began: no programs under test among them
        clean: n('SELECT COUNT(*) AS n FROM who WHERE first > ?', this.since().slice(0, 10)),
      },
      days: Object.entries(days).map(([d, v]) => ({ d, ...v })),
      /** when the present rules began (0.6.4); days before, and the part of that day before it, include programs under test */
      since: this.since(),
      server: {
        up: Math.round((Date.now() - this.began) / 1000),
        connections: live.connections,
        mail: live.mail,
        push: live.push,
        rss: process.memoryUsage().rss,
        load: os.loadavg(),
        mem: { free: os.freemem(), total: os.totalmem() },
        disk,
        cert: this.cert?.days,
        backup: lastBackup,
        node: process.version,
      },
    };
  }
  /** days until the certificate ends, as a visitor sees it; once an hour */
  private async checkCert() {
    if (this.cert && Date.now() - this.cert.at < 3600e3) return;
    this.cert = { days: this.cert?.days ?? -1, at: Date.now() };
    await new Promise<void>(ok => {
      const s = tls.connect({ host: this.site, port: 443, servername: this.site, timeout: 5000 }, () => {
        const c = s.getPeerCertificate();
        if (c?.valid_to)
          this.cert = { days: Math.floor((Date.parse(c.valid_to) - Date.now()) / 864e5), at: Date.now() };
        s.end();
        ok();
      });
      s.on('error', () => ok());
      s.on('timeout', () => (s.destroy(), ok()));
    });
  }
  close() {
    clearInterval(this.timer);
    this.flush();
    this.db.close();
  }
}
