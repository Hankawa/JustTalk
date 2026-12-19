// Calls and groups, for the operator's page (usage.ts, admin.ts). 0.6.4.
//
// Calls are seen by nobody here: they run between the people's own devices. When a call ends, each program that uses our server says what it saw
// of it (/api/stat, renderer/app.ts reportCall): a one-way tag of the room, when it was there with others, and counts. Reports of the same room whose
// times overlap are one call, so a call of three is one call with three reports, its length is from the first to the last, and the minutes of
// each report add up to participant-minutes. The tag is keyed again here; neither it nor anything else names a person, a group or a word.
//
// Groups say even less: a keyed tag, how many members, whether the developer is one of them, and whether it was just made. Sent by a member's
// program at most once a day per group, when that member does something in it. Who is in a group is never sent.
import { createHmac } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

const DAY = 864e5,
  dayOf = (t: number) => new Date(t).toISOString().slice(0, 10),
  daysAgo = (n: number) => dayOf(Date.now() - n * DAY);
/** reports of the same room that are this far apart are still one call: somebody reconnecting, a report a minute late */
const SLACK = 3 * 60e3;
/** first sound after the words were there, on the computer that made the voice: upper bounds of the buckets, in ms */
export const LAT = [500, 1000, 1500, 2500, 4000];
export const LANG_CODES = new Set([
  ...['zh', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'it', 'pt', 'ru', 'id', 'th', 'vi'],
  ...['nl', 'tr', 'hi', 'ms', 'ar', 'pl', 'sv', 'yue'],
]);
/** counts a report may carry, each clamped; minutes are minutes of this participant */
const NUMS: Record<string, number> = {
  min: 600, // with others in the call
  helped: 600, // translated for me by another person's computer
  cloud: 600, // by the community cloud
  local: 600, // by this computer
  none: 600, // nobody could translate for me
  gpu: 600, // this computer's models ran on a graphics card
  weak: 600, // another computer translated because this one was too slow
  nomodel: 600, // another computer translated because this one had no models (yet)
  served: 12000, // person-minutes this computer translated for others
  lines: 5000, // lines that reached me in another language
  failed: 5000, // of them: no translation or no voice
  skipped: 5000, // of them: voice skipped because it fell too far behind (captions only)
  huh: 500, // "didn't get that"
  fixes: 500, // a recognised line corrected by its speaker
  text: 500, // typed messages sent
  pics: 200,
  files: 200,
  scrOk: 20, // started showing the screen
  scrFail: 20, // tried and could not
  lost: 50, // a link to somebody broke and did not come back
  never: 50, // a link to somebody never came up
};
export interface CallReport {
  call: string;
  from: number;
  to: number;
  people: number;
  own: boolean;
  web: boolean;
  v: string;
  langs: string[];
  pairs: Record<string, number>;
  lat: number[];
  n: Record<string, number>;
}
const num = (x: unknown, hi: number) =>
  typeof x === 'number' && Number.isFinite(x) ? Math.max(0, Math.min(hi, Math.round(x))) : 0;
export const version = (v: unknown) => (typeof v === 'string' && /^\d+\.\d+\.\d+$/.test(v) ? v : '');
/** What one program says about a call it was in, checked and clamped; undefined when it is not a report of 0.6.4 or later. */
export function callReport(b: any, now = Date.now()): CallReport | undefined {
  if (typeof b?.call !== 'string' || !/^[0-9a-f]{16,40}$/.test(b.call)) return undefined;
  const to = Math.min(now, num(b.to, now)),
    from = Math.max(to - 12 * 3600e3, Math.min(to, num(b.from, to)));
  const n: Record<string, number> = {};
  for (const [k, hi] of Object.entries(NUMS)) n[k] = num(b[k], hi);
  if (!n.min) return undefined;
  const langs = Array.isArray(b.langs)
    ? [...new Set<string>(b.langs.filter((l: unknown) => typeof l === 'string' && LANG_CODES.has(l)))].slice(0, 8)
    : [];
  const pairs: Record<string, number> = {};
  if (b.pairs && typeof b.pairs === 'object')
    for (const [k, v] of Object.entries(b.pairs).slice(0, 20)) {
      const [a, z] = k.split('>');
      if (LANG_CODES.has(a) && LANG_CODES.has(z) && a !== z) pairs[k] = num(v, 5000);
    }
  return {
    call: b.call,
    from,
    to: Math.max(from, to),
    people: Math.max(2, num(b.people, 50)),
    own: !!b.own,
    web: !!b.web,
    v: version(b.v),
    langs,
    pairs,
    lat: LAT.concat(Infinity).map((_, i) => num(Array.isArray(b.lat) ? b.lat[i] : 0, 5000)),
    n,
  };
}
type Sum = {
  n: Record<string, number>;
  langs: string[];
  pairs: Record<string, number>;
  lat: number[];
  /** reports by where they came from */ web: number;
  desk: number;
};
const merge = (a: Sum, r: CallReport): Sum => {
  const n = { ...a.n };
  for (const [k, v] of Object.entries(r.n)) n[k] = (n[k] ?? 0) + v;
  const pairs = { ...a.pairs };
  for (const [k, v] of Object.entries(r.pairs)) pairs[k] = (pairs[k] ?? 0) + v;
  return {
    n,
    langs: [...new Set([...a.langs, ...r.langs])],
    pairs,
    lat: r.lat.map((x, i) => x + (a.lat[i] ?? 0)),
    web: a.web + (r.web ? 1 : 0),
    desk: a.desk + (r.web ? 0 : 1),
  };
};
const EMPTY: Sum = { n: {}, langs: [], pairs: {}, lat: [], web: 0, desk: 0 };
export interface CallRow {
  d: string;
  start: number;
  end: number;
  people: number;
  parts: number;
  own: number;
  sum: Sum;
}
export class Activity {
  private db: DatabaseSync;
  private key: Buffer;
  private count: (k: string, n?: number) => void;
  constructor(db: DatabaseSync, key: Buffer, count: (k: string, n?: number) => void) {
    this.db = db;
    this.key = key;
    this.count = count;
    db.exec(`CREATE TABLE IF NOT EXISTS calls (id INTEGER PRIMARY KEY, room TEXT NOT NULL, d TEXT NOT NULL, start INTEGER NOT NULL, stop INTEGER NOT NULL,
  people INTEGER NOT NULL, parts INTEGER NOT NULL, own INTEGER NOT NULL, sum TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS calls_room ON calls (room, stop);
CREATE INDEX IF NOT EXISTS calls_d ON calls (d);
CREATE TABLE IF NOT EXISTS groupseen (h TEXT PRIMARY KEY, first TEXT NOT NULL, last TEXT NOT NULL, made TEXT, members INTEGER NOT NULL,
  own INTEGER NOT NULL, days INTEGER NOT NULL);`);
  }
  private tag(s: string) {
    return createHmac('sha256', this.key).update(s).digest('base64url').slice(0, 16);
  }
  /** One program's report of an ended call: a new call, or one more participant of a call others reported. */
  call(r: CallReport) {
    const room = this.tag('call:' + r.call),
      row = this.db
        .prepare(
          'SELECT id, start, stop AS end, people, parts, own, sum FROM calls WHERE room = ? AND stop >= ? AND start <= ? ORDER BY stop DESC',
        )
        .get(room, r.from - SLACK, r.to + SLACK) as
        { id: number; start: number; end: number; people: number; parts: number; own: number; sum: string } | undefined;
    if (row)
      this.db
        .prepare('UPDATE calls SET start = ?, stop = ?, people = ?, parts = ?, own = ?, sum = ? WHERE id = ?')
        .run(
          Math.min(row.start, r.from),
          Math.max(row.end, r.to),
          Math.max(row.people, r.people),
          row.parts + 1,
          row.own || (r.own ? 1 : 0),
          JSON.stringify(merge(JSON.parse(row.sum), r)),
          row.id,
        );
    else
      this.db
        .prepare('INSERT INTO calls (room, d, start, stop, people, parts, own, sum) VALUES (?, ?, ?, ?, ?, 1, ?, ?)')
        .run(room, dayOf(r.from), r.from, r.to, r.people, r.own ? 1 : 0, JSON.stringify(merge(EMPTY, r)));
    // what differs between versions: latency and how much went wrong, by the version of the program that saw it
    if (r.v) {
      r.lat.forEach((x, i) => x && this.count(`v.${r.v}.lat.${i}`, x));
      for (const k of ['min', 'lines', 'failed', 'skipped', 'lost', 'huh'])
        if (r.n[k]) this.count(`v.${r.v}.${k}`, r.n[k]);
    }
  }
  /** A member did something in a group today. */
  group(b: any, d: string) {
    if (typeof b?.g !== 'string' || !/^[0-9a-f]{16,40}$/.test(b.g)) return;
    const h = this.tag('group:' + b.g),
      members = num(b.n, 500),
      own = b.own ? 1 : 0,
      row = this.db.prepare('SELECT last FROM groupseen WHERE h = ?').get(h) as { last: string } | undefined;
    if (!row)
      this.db
        .prepare('INSERT INTO groupseen (h, first, last, made, members, own, days) VALUES (?, ?, ?, ?, ?, ?, 1)')
        .run(h, d, d, b.made ? d : null, members, own);
    else
      this.db
        .prepare(
          // members see the group differently; the most anybody saw that day
          'UPDATE groupseen SET members = CASE WHEN last = ? THEN MAX(members, ?) ELSE ? END, days = days + (last != ?), last = ?, own = MAX(own, ?), made = COALESCE(made, ?) WHERE h = ?',
        )
        .run(d, members, members, d, d, own, b.made ? d : null, h);
  }
  activeGroups(d: string) {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM groupseen WHERE last = ?').get(d) as { n: number }).n;
  }
  calls(since: string): CallRow[] {
    return (
      this.db
        .prepare('SELECT d, start, stop AS end, people, parts, own, sum FROM calls WHERE d >= ? ORDER BY start')
        .all(since) as any[]
    ).map(r => ({ ...r, sum: JSON.parse(r.sum) }));
  }
  /** Everything the page shows about calls and groups, from `since` (the first day counted by the present rules). */
  report(since: string) {
    const from = since > daysAgo(29) ? since : daysAgo(29),
      calls = this.calls(from),
      g = (sql: string, ...a: (string | number)[]) => (this.db.prepare(sql).get(...a) as { n: number }).n;
    const byDay: Record<
      string,
      { calls: number; min: number; pmin: number; parts: number; own: number; mixed: number }
    > = {};
    let peak = { people: 0, calls: 0, at: 0 };
    // how many were in calls at the same time: a sweep over the calls' times
    const ev = calls.flatMap(c => [
      { t: c.start, p: c.people, n: 1 },
      { t: c.end, p: -c.people, n: -1 },
    ]);
    ev.sort((a, b) => a.t - b.t || a.n - b.n);
    let p = 0,
      n = 0;
    for (const e of ev) {
      p += e.p;
      n += e.n;
      if (p > peak.people) peak = { people: p, calls: n, at: e.t };
    }
    const all = { ...EMPTY, n: {} as Record<string, number> } as Sum,
      people = { 2: 0, 3: 0, '4-5': 0, '6+': 0 } as Record<string, number>,
      length = { '<2': 0, '2-5': 0, '5-15': 0, '15-30': 0, '30-60': 0, '60+': 0 } as Record<string, number>,
      langs: Record<string, number> = {},
      features = { text: 0, pics: 0, files: 0, screen: 0 };
    let mixed = 0,
      independent = 0,
      independentMixed = 0,
      minutes = 0,
      webOnly = 0;
    for (const c of calls) {
      const m = Math.max(1, Math.round((c.end - c.start) / 60e3)),
        b = (byDay[c.d] ??= { calls: 0, min: 0, pmin: 0, parts: 0, own: 0, mixed: 0 }),
        mix = c.sum.langs.length > 1;
      b.calls++;
      b.min += m;
      b.pmin += c.sum.n.min ?? 0;
      b.parts += c.parts;
      if (c.own) b.own++;
      if (mix) b.mixed++;
      minutes += m;
      if (mix) mixed++;
      if (!c.own) {
        independent++;
        if (mix) independentMixed++;
      }
      if (!c.sum.desk) webOnly++;
      people[c.people >= 6 ? '6+' : c.people >= 4 ? '4-5' : String(c.people)]++;
      length[m < 2 ? '<2' : m < 5 ? '2-5' : m < 15 ? '5-15' : m < 30 ? '15-30' : m < 60 ? '30-60' : '60+']++;
      for (const l of c.sum.langs) langs[l] = (langs[l] ?? 0) + 1;
      if (c.sum.n.text) features.text++;
      if (c.sum.n.pics) features.pics++;
      if (c.sum.n.files) features.files++;
      if (c.sum.n.scrOk || c.sum.n.scrFail) features.screen++;
      for (const [k, v] of Object.entries(c.sum.n)) all.n[k] = (all.n[k] ?? 0) + v;
      for (const [k, v] of Object.entries(c.sum.pairs)) all.pairs[k] = (all.pairs[k] ?? 0) + v;
      all.lat = c.sum.lat.map((x, i) => x + (all.lat[i] ?? 0));
      all.web += c.sum.web;
      all.desk += c.sum.desk;
    }
    return {
      calls: {
        n: calls.length,
        minutes,
        reports: calls.reduce((a, c) => a + c.parts, 0),
        mixed,
        independent,
        independentMixed,
        webOnly,
        people,
        length,
        langs,
        features,
        sum: all,
        peak,
        days: byDay,
      },
      groups: {
        seen: g('SELECT COUNT(*) AS n FROM groupseen'),
        made: g('SELECT COUNT(*) AS n FROM groupseen WHERE made IS NOT NULL'),
        today: g('SELECT COUNT(*) AS n FROM groupseen WHERE last = ?', dayOf(Date.now())),
        week: g('SELECT COUNT(*) AS n FROM groupseen WHERE last >= ?', daysAgo(6)),
        month: g('SELECT COUNT(*) AS n FROM groupseen WHERE last >= ?', daysAgo(29)),
        independent: g('SELECT COUNT(*) AS n FROM groupseen WHERE own = 0 AND last >= ?', daysAgo(29)),
        independentBack: g(
          'SELECT COUNT(*) AS n FROM groupseen WHERE own = 0 AND days >= 2 AND last >= ?',
          daysAgo(29),
        ),
        size: Object.fromEntries(
          (
            this.db
              .prepare(
                `SELECT CASE WHEN members <= 2 THEN '2' WHEN members <= 5 THEN '3-5' WHEN members <= 10 THEN '6-10' WHEN members <= 30 THEN '11-30' ELSE '31+' END AS k,
                 COUNT(*) AS n FROM groupseen WHERE last >= ? GROUP BY k`,
              )
              .all(daysAgo(29)) as { k: string; n: number }[]
          ).map(r => [r.k, r.n]),
        ),
      },
    };
  }
  prune() {
    this.db.prepare('DELETE FROM calls WHERE d < ?').run(daysAgo(400));
    this.db.prepare('DELETE FROM groupseen WHERE last < ?').run(daysAgo(400));
  }
}
