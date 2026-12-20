// How the service is used, for the operator's page (admin.ts). The server only passes sealed envelopes on, so it counts what it sees and what
// programs tell it, and nothing else:
// * identities (a keyed hash of the public key, never the key): first and last day, on which of their first 45 days they came, whether on the
//   web, the desktop program or both, the last version, whether they arrived by a link, the first and last day they sent something and the first
//   and last day they were in a call with somebody. One identity on a phone, a browser and a desktop is one, whatever its devices; one person
//   with two identities is two. No addresses, no names, no contacts, no contents.
// * calls and groups (activity.ts): anonymous reports of what each program saw, merged per call and per group.
// * counts of the day: letters, pushes, visits, downloads, ratings, how the machine is.
// Programs under test and pages on one's own computer are not counted (main.ts `counted`, research 31); the developer's own identity is left out
// of the people. Off with USAGE=off. Who translates for whom happens between devices; what this page knows of it, programs said.
import { createHmac, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { DatabaseSync } from 'node:sqlite';
import { Activity, callReport, version } from './activity.ts';

const today = () => new Date().toISOString().slice(0, 10),
  daysAgo = (n: number) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10),
  between = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
/** what a program says about itself when it connects (relay/server.mjs, from the address it connects to) */
export type About = { v?: string; via?: 'link' };
/** columns added to `who` since 0.6.4, for identities first seen from then on */
const COLUMNS = [
  'said TEXT',
  'said1 TEXT',
  'kinds INTEGER',
  'first_kind TEXT',
  'early INTEGER',
  'call1 TEXT',
  'calld TEXT',
  'via TEXT',
  'v TEXT',
];
export class Usage {
  private db: DatabaseSync;
  private key: Buffer;
  private counts = new Map<string, number>();
  /** identity -> which kinds (1 web, 2 desktop) were seen today; what was said and who was in a call today */
  private seenToday = new Map<string, number>();
  private saidToday = new Set<string>();
  private calledToday = new Set<string>();
  private places = new Set<string>();
  private day = today();
  private peak = 0;
  private began = Date.now();
  private timer: ReturnType<typeof setInterval>;
  private cert?: { days: number; at: number };
  private site: string;
  /** the developer's identity, hashed like the others, so that the people counted are the others */
  private own: string;
  readonly activity: Activity;
  constructor(dir: string, site = 'justchat.party', developer?: string) {
    this.site = site;
    fs.mkdirSync(dir, { recursive: true });
    const k = path.join(dir, 'usage.key');
    if (!fs.existsSync(k)) fs.writeFileSync(k, randomBytes(32), { mode: 0o600 });
    this.key = fs.readFileSync(k);
    this.own = developer ? this.hash(developer) : '-';
    this.db = new DatabaseSync(path.join(dir, 'usage.db'));
    this.db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS day (d TEXT NOT NULL, k TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (d, k));
CREATE TABLE IF NOT EXISTS who (h TEXT PRIMARY KEY, first TEXT NOT NULL, last TEXT NOT NULL, days INTEGER NOT NULL, kind TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);`);
    // 0.6.4 counts differently: programs under test are left out, minutes are minutes, and a restart no longer splits the day's people.
    // What came before cannot be told apart and stays as it is; the operator's page marks it, and cohorts start after it.
    this.db.prepare('INSERT OR IGNORE INTO meta (k, v) VALUES (?, ?)').run('rules2', new Date().toISOString());
    const have = new Set((this.db.prepare('PRAGMA table_info(who)').all() as { name: string }[]).map(c => c.name));
    for (const c of COLUMNS) if (!have.has(c.split(' ')[0])) this.db.exec('ALTER TABLE who ADD COLUMN ' + c);
    this.activity = new Activity(this.db, this.key, (k, n) => this.count(k, n));
    this.timer = setInterval(() => this.flush(), 60e3);
    this.timer.unref?.();
  }
  private hash(pk: string) {
    return createHmac('sha256', this.key).update(pk).digest('base64url').slice(0, 22);
  }
  /** something happened once more today */
  count(k: string, n = 1) {
    this.counts.set(k, (this.counts.get(k) ?? 0) + n);
  }
  /** an identity connected; `kind` from where the page came from */
  seen(pk: string, kind: 'web' | 'desktop', about: About = {}) {
    this.roll();
    const h = this.hash(pk),
      bit = kind === 'web' ? 1 : 2,
      had = this.seenToday.get(h) ?? 0;
    if (had & bit) return;
    this.seenToday.set(h, had | bit);
    const d = this.day,
      v = version(about.v) || null,
      row = this.db.prepare('SELECT first, last FROM who WHERE h = ?').get(h) as
        { first: string; last: string } | undefined;
    if (!row)
      this.db
        .prepare(
          'INSERT INTO who (h, first, last, days, kind, kinds, first_kind, early, via, v) VALUES (?, ?, ?, 1, ?, ?, ?, 1, ?, ?)',
        )
        .run(h, d, d, kind, bit, kind, about.via === 'link' ? 'link' : null, v);
    else {
      // on which of its first days it came: one bit a day, enough for coming back after 1, 7 and 30 days
      const i = between(row.first, d);
      this.db
        .prepare(
          `UPDATE who SET last = ?, days = days + (last != ?), kind = ?, kinds = COALESCE(kinds, 0) | ?, v = COALESCE(?, v),
           early = CASE WHEN early IS NULL OR ? > 60 THEN early ELSE early | (1 << ?) END WHERE h = ?`,
        )
        .run(d, d, kind, bit, v, i, i, h);
    }
  }
  /** a counted identity sent something today; identities not seen are not made here */
  said(pk: string) {
    this.roll();
    const h = this.hash(pk);
    if (this.saidToday.has(h) || this.saidToday.size > 100000) return;
    this.saidToday.add(h);
    this.db.prepare('UPDATE who SET said = ?, said1 = COALESCE(said1, ?) WHERE h = ?').run(this.day, this.day, h);
  }
  /** what a counted program says about itself on its connection (relay message JT): in a call with somebody, a model download's end */
  fact(pk: string, f: any) {
    this.roll();
    if (f?.call) {
      const h = this.hash(pk);
      if (this.calledToday.has(h) || this.calledToday.size > 100000) return;
      this.calledToday.add(h);
      this.db.prepare('UPDATE who SET calld = ?, call1 = COALESCE(call1, ?) WHERE h = ?').run(this.day, this.day, h);
    }
    if (['ok', 'fail', 'disk'].includes(f?.dl)) this.count('dl.' + f.dl);
    if (['ok', 'fail'].includes(f?.engine)) this.count('engine.' + f.engine);
  }
  /** an anonymous report (/api/stat): an ended call, a group a member did something in, a new friendship */
  stat(b: any) {
    this.roll();
    if (b?.k === 'group') return this.activity.group(b, this.day);
    if (b?.k === 'friend') return this.count('friend');
    const r = callReport(b);
    if (r) return this.activity.call(r);
    return false;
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
    this.calledToday.clear();
    this.places.clear();
    this.peak = 0;
  }
  flush() {
    const d = this.day,
      X = this.not(),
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
        `SELECT COUNT(*) AS n, COALESCE(SUM(kind = 'web'), 0) AS web, COALESCE(SUM(kind = 'desktop'), 0) AS desktop FROM who WHERE last = ? AND ${X}`,
      )
      .get(d) as { n: number; web: number; desktop: number };
    set.run(d, 'active', a.n);
    set.run(d, 'active.web', a.web);
    set.run(d, 'active.desktop', a.desktop);
    set.run(d, 'active.said', n1(`SELECT COUNT(*) AS n FROM who WHERE said = ? AND ${X}`, d));
    set.run(d, 'active.call', n1(`SELECT COUNT(*) AS n FROM who WHERE calld = ? AND ${X}`, d));
    set.run(d, 'active.took', n1(`SELECT COUNT(*) AS n FROM who WHERE (said = ? OR calld = ?) AND ${X}`, d, d));
    set.run(d, 'groups.active', this.activity.activeGroups(d));
    set.run(d, 'places', this.places.size);
    set.run(d, 'peak', this.peak);
    this.db.prepare('DELETE FROM day WHERE d < ?').run(daysAgo(400));
    this.db.prepare('DELETE FROM who WHERE last < ?').run(daysAgo(400));
    this.activity.prune();
  }
  /** every identity but the developer's */
  private not() {
    return `h != '${this.own.replace(/[^\w-]/g, '')}'`;
  }
  private since() {
    return (this.db.prepare("SELECT v FROM meta WHERE k = 'rules2'").get() as { v: string }).v;
  }
  /** Coming back, for identities first seen after the rules began: after 1 day, on one of days 7-13, on one of days 30-44. Only first days
   *  whose window has passed count; `took`: only identities that sent something or were in a call on their first day. */
  private retention(S: string) {
    const rows = this.db
        .prepare(`SELECT first, early, said1, call1 FROM who WHERE first > ? AND early IS NOT NULL AND ${this.not()}`)
        .all(S) as { first: string; early: number; said1: string | null; call1: string | null }[],
      t = today(),
      on = (e: number, a: number, b: number) => {
        for (let i = a; i <= b; i++) if (Math.floor(e / 2 ** i) % 2) return true;
        return false;
      },
      win = [
        ['d1', 1, 1],
        ['d7', 7, 13],
        ['d30', 30, 44],
      ] as const,
      out: Record<string, { n: number; back: number }> = {};
    for (const [k, a, b] of win)
      for (const took of [false, true]) {
        const ready = rows.filter(
            r => between(r.first, t) > b && (!took || r.said1 === r.first || r.call1 === r.first),
          ),
          key = took ? k + '.took' : k;
        out[key] = { n: ready.length, back: ready.filter(r => on(r.early, a, b)).length };
      }
    return out;
  }
  /** what the operator's page shows */
  report(live: { connections: number; mail: number; push: number; keep?: number; dataDir: string }) {
    this.flush();
    const X = this.not(),
      n = (sql: string, ...a: string[]) => (this.db.prepare(sql).get(...a) as { n: number }).n,
      S = this.since().slice(0, 10),
      rows = this.db.prepare('SELECT d, k, n FROM day WHERE d >= ? ORDER BY d').all(daysAgo(29)) as {
        d: string;
        k: string;
        n: number;
      }[],
      days: Record<string, Record<string, number>> = {};
    for (const r of rows) (days[r.d] ??= {})[r.k] = r.n;
    for (const r of this.db
      .prepare(`SELECT first AS d, COUNT(*) AS n FROM who WHERE first >= ? AND ${X} GROUP BY first`)
      .all(daysAgo(29)) as { d: string; n: number }[]) {
      (days[r.d] ??= {}).new = r.n;
      // days counted before 0.6.4 split their people at every restart: whoever came new that day was there that day at least
      if ((days[r.d].active ?? 0) < r.n) days[r.d].active = r.n;
    }
    const act = this.activity.report(S);
    for (const [d, c] of Object.entries(act.calls.days))
      Object.assign((days[d] ??= {}), { calls: c.calls, 'calls.min': c.min, 'calls.pmin': c.pmin });
    const cohort = (extra: string) => n(`SELECT COUNT(*) AS n FROM who WHERE first > ? AND ${X} AND ${extra}`, S);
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
        ever: n(`SELECT COUNT(*) AS n FROM who WHERE ${X}`),
        today: n(`SELECT COUNT(*) AS n FROM who WHERE last = ? AND ${X}`, this.day),
        week: n(`SELECT COUNT(*) AS n FROM who WHERE last >= ? AND ${X}`, daysAgo(6)),
        month: n(`SELECT COUNT(*) AS n FROM who WHERE last >= ? AND ${X}`, daysAgo(29)),
        // came on at least two days, and was here this week
        back: n(`SELECT COUNT(*) AS n FROM who WHERE days >= 2 AND last >= ? AND ${X}`, daysAgo(6)),
        desktop: n(`SELECT COUNT(*) AS n FROM who WHERE kind = 'desktop' AND last >= ? AND ${X}`, daysAgo(29)),
        web: n(`SELECT COUNT(*) AS n FROM who WHERE kind = 'web' AND last >= ? AND ${X}`, daysAgo(29)),
        // used both the browser and the desktop program (known for identities seen since 0.6.4)
        both: n(`SELECT COUNT(*) AS n FROM who WHERE kinds = 3 AND last >= ? AND ${X}`, daysAgo(29)),
        // sent something (called, wrote, asked to be a friend), or was in a call with somebody, listening only included
        saidWeek: n(`SELECT COUNT(*) AS n FROM who WHERE said >= ? AND ${X}`, daysAgo(6)),
        said: n(`SELECT COUNT(*) AS n FROM who WHERE said >= ? AND ${X}`, daysAgo(29)),
        tookWeek: n(`SELECT COUNT(*) AS n FROM who WHERE (said >= ? OR calld >= ?) AND ${X}`, daysAgo(6), daysAgo(6)),
        took: n(`SELECT COUNT(*) AS n FROM who WHERE (said >= ? OR calld >= ?) AND ${X}`, daysAgo(29), daysAgo(29)),
        calledWeek: n(`SELECT COUNT(*) AS n FROM who WHERE calld >= ? AND ${X}`, daysAgo(6)),
        called: n(`SELECT COUNT(*) AS n FROM who WHERE calld >= ? AND ${X}`, daysAgo(29)),
        // first seen after the day the present rules began: no programs under test among them
        clean: cohort('1'),
        cohort: {
          link: cohort("via = 'link'"),
          linkTook: cohort("via = 'link' AND (said1 IS NOT NULL OR call1 IS NOT NULL)"),
          took: cohort('(said1 IS NOT NULL OR call1 IS NOT NULL)'),
          called: cohort('call1 IS NOT NULL'),
          calledWeek: cohort('call1 IS NOT NULL AND julianday(call1) - julianday(first) <= 7'),
          onlyOpened: cohort('said1 IS NULL AND call1 IS NULL'),
          webFirst: cohort("first_kind = 'web'"),
          webThenDesktop: cohort("first_kind = 'web' AND kinds = 3"),
        },
        retention: this.retention(S),
        versions: Object.fromEntries(
          (
            this.db
              .prepare(`SELECT v, COUNT(*) AS n FROM who WHERE v IS NOT NULL AND last >= ? AND ${X} GROUP BY v`)
              .all(daysAgo(29)) as { v: string; n: number }[]
          ).map(r => [r.v, r.n]),
        ),
      },
      ...act,
      days: Object.entries(days).map(([d, v]) => ({ d, ...v })),
      /** when the present rules began (0.6.4); days before, and the part of that day before it, include programs under test */
      since: this.since(),
      server: {
        up: Math.round((Date.now() - this.began) / 1000),
        connections: live.connections,
        mail: live.mail,
        push: live.push,
        keep: live.keep ?? 0,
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
