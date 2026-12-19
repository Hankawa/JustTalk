// Who may use the paid service, and how much it may cost. Every call has to be allowed here before a cent is spent, and nothing is allowed by default.
//
// Money is counted in micro-dollars (integers). What is stored: public keys, invitation codes and sums per day. No texts, no voices, no addresses.
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export interface Limits {
  /** dollars per day and per month for everybody together */ day: number;
  month: number;
  /** dollars per day for one person */ personDay: number;
}
/** The community pool: everybody may use the service without a code, as long as the month's money lasts. `free` is what the provider gives
 *  every month (Modal's credits), `extra` what the operator adds, from donations for example. 0 and 0 = no pool, codes as before. */
export interface Pool {
  free: number;
  extra: number;
  /** everybody, or only people with a code (for trying it among friends before it is open to the public) */ open?: boolean;
}
export type Refusal = 'off' | 'no-access' | 'person-limit' | 'person-day' | 'day-limit' | 'month-limit';
export type Stage = 'hear' | 'translate' | 'speak' | 'voice';
const micro = (usd: number) => Math.ceil(usd * 1e6);
const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);

export class Purse {
  private db: DatabaseSync;
  private now: () => number;
  private defaults: Limits & Partial<Pool>;
  /** what the provider's own bill says was spent this month (micro-dollars); it also counts a card that waited for the next sentence */
  private outside = 0;
  outsideAt = 0;
  /** promised to calls that are still running */
  private held = new Map<string, number>();
  private heldAll = 0;
  onChange: () => void = () => {};
  constructor(file: string, defaults: Limits & Partial<Pool>, now: () => number = Date.now) {
    this.now = now;
    this.defaults = defaults;
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      CREATE TABLE IF NOT EXISTS setting (k TEXT PRIMARY KEY, v TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS code (code TEXT PRIMARY KEY, label TEXT NOT NULL, usd INTEGER NOT NULL, left INTEGER NOT NULL, until INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS person (pk TEXT PRIMARY KEY, label TEXT NOT NULL, usd INTEGER NOT NULL, spent INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL, blocked INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS spend (day TEXT NOT NULL, pk TEXT NOT NULL, stage TEXT NOT NULL, model TEXT NOT NULL, usd INTEGER NOT NULL, units REAL NOT NULL, calls INTEGER NOT NULL, PRIMARY KEY (day, pk, stage, model));
      CREATE TABLE IF NOT EXISTS voice (pk TEXT PRIMARY KEY, provider TEXT NOT NULL, id TEXT NOT NULL, grant_ TEXT NOT NULL UNIQUE, at INTEGER NOT NULL, used INTEGER NOT NULL);
    `);
  }
  private get<T = any>(sql: string, ...a: (string | number)[]): T | undefined {
    return this.db.prepare(sql).get(...a) as T | undefined;
  }
  private all<T = any>(sql: string, ...a: (string | number)[]): T[] {
    return this.db.prepare(sql).all(...a) as T[];
  }
  private run(sql: string, ...a: (string | number)[]) {
    return Number(this.db.prepare(sql).run(...a).changes);
  }

  // ---- settings the operator changes while it runs ------------------------------------------------------------------------------
  setting(k: string): string | undefined {
    return this.get<{ v: string }>('SELECT v FROM setting WHERE k = ?', k)?.v;
  }
  set(k: string, v: string) {
    this.run('INSERT INTO setting VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v', k, v);
    this.onChange();
  }
  get on() {
    return this.setting('on') !== '0';
  }
  get limits(): Limits {
    const n = (k: keyof Limits) => {
      const v = Number(this.setting('limit.' + k) ?? NaN);
      return Number.isFinite(v) && v >= 0 ? v : this.defaults[k];
    };
    const p = this.pool;
    return { day: n('day'), month: p ? p.free + p.extra : n('month'), personDay: n('personDay') };
  }
  get pool(): Pool | undefined {
    const n = (k: keyof Pool) => {
      const v = Number(this.setting('pool.' + k) ?? this.defaults[k] ?? 0);
      return Number.isFinite(v) && v >= 0 ? v : 0;
    };
    const p = { free: n('free'), extra: n('extra') };
    return p.free + p.extra > 0 ? p : undefined;
  }
  /** With a pool open to everybody, nobody needs a code. Closed, the pool is only the month's money and codes decide who may use it. */
  get open() {
    return !!this.pool && (this.setting('pool.open') ?? (this.defaults.open ? '1' : '0')) === '1';
  }
  /** From the provider's bill (pool.ts). Only ever raises what counts as spent: our own sums may be ahead of a bill that lags. */
  setOutside(usd: number) {
    const n = micro(usd);
    this.outsideAt = this.now();
    if (n === this.outside) return;
    this.outside = n;
    this.onChange();
  }
  private monthSpent() {
    return Math.max(this.spentMonth(), this.outside);
  }
  /** Rigid for the month, flexible for the day: what is left is spread over the days left, and a quiet day leaves more for the next. */
  dayLimit(): number {
    const l = this.limits;
    if (!this.pool) return l.day;
    const d = new Date(this.now()),
      last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(),
      left = Math.max(0, micro(l.month) - this.monthSpent()) / 1e6,
      today = this.spentOn(dayOf(this.now())) / 1e6;
    return Math.min(today + left, today + Math.max(l.day, (2 * left) / (last - d.getUTCDate() + 1)));
  }

  // ---- people --------------------------------------------------------------------------------------------------------------------
  /** A code lets `uses` people spend up to `usd` each. */
  makeCode(label: string, usd: number, uses = 1, days = 30): string {
    const A = 'abcdefghjkmnpqrstuvwxyz23456789',
      code = Array.from(randomBytes(12), b => A[b % A.length]).join('');
    this.run('INSERT INTO code VALUES (?, ?, ?, ?, ?)', code, label, micro(usd), uses, this.now() + days * 864e5);
    return code;
  }
  /** Binds a code to an identity. The same person with another code gets more, not a second account. */
  redeem(pk: string, code: string): boolean {
    const c = this.get(
      'SELECT * FROM code WHERE code = ? AND left > 0 AND until > ?',
      code.trim().toLowerCase(),
      this.now(),
    );
    if (!c || this.person(pk)?.blocked) return false;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      if (!this.run('UPDATE code SET left = left - 1 WHERE code = ? AND left > 0', c.code)) throw new Error('used');
      this.run(
        'INSERT INTO person (pk, label, usd, at) VALUES (?, ?, ?, ?) ON CONFLICT (pk) DO UPDATE SET usd = usd + excluded.usd',
        pk,
        c.label,
        c.usd,
        this.now(),
      );
      this.db.exec('COMMIT');
    } catch {
      this.db.exec('ROLLBACK');
      return false;
    }
    return true;
  }
  person(pk: string) {
    return this.get<{ pk: string; label: string; usd: number; spent: number; at: number; blocked: number }>(
      'SELECT * FROM person WHERE pk = ?',
      pk,
    );
  }
  block(pk: string, yes: boolean) {
    this.run('UPDATE person SET blocked = ? WHERE pk = ?', yes ? 1 : 0, pk);
    this.onChange();
  }

  // ---- money ---------------------------------------------------------------------------------------------------------------------
  private spentOn(day: string, pk?: string): number {
    return Number(
      (pk
        ? this.get('SELECT COALESCE(SUM(usd), 0) n FROM spend WHERE day = ? AND pk = ?', day, pk)
        : this.get('SELECT COALESCE(SUM(usd), 0) n FROM spend WHERE day = ?', day))!.n,
    );
  }
  private spentMonth(): number {
    return Number(
      this.get("SELECT COALESCE(SUM(usd), 0) n FROM spend WHERE day LIKE ? || '%'", dayOf(this.now()).slice(0, 7))!.n,
    );
  }
  /** May this person spend this much now? Calls that are still running count with what they may cost at most. */
  /** somebody was refused, once a day per person and reason (for the operator's counts, server/usage.ts) */
  onRefuse?: (why: Refusal) => void;
  private refused = new Set<string>();
  refuse(pk: string, usd = 0): Refusal | undefined {
    const no = this.why(pk, usd);
    if (no && this.onRefuse) {
      const k = `${dayOf(this.now())}:${no}:${pk}`;
      if (!this.refused.has(k)) {
        if (this.refused.size > 50000) this.refused.clear();
        this.refused.add(k);
        this.onRefuse(no);
      }
    }
    return no;
  }
  private why(pk: string, usd: number): Refusal | undefined {
    if (!this.on) return 'off';
    const p = this.person(pk),
      n = micro(usd),
      day = dayOf(this.now()),
      l = this.limits,
      mine = this.held.get(pk) ?? 0;
    if (p?.blocked || (!p && !this.open)) return 'no-access';
    if (p && !this.open && (p.spent + mine + n > p.usd || p.spent >= p.usd)) return 'person-limit';
    if (this.spentOn(day, pk) + mine + n > micro(l.personDay)) return 'person-day';
    if (this.spentOn(day) + this.heldAll + n > micro(this.dayLimit())) return 'day-limit';
    if (this.monthSpent() + this.heldAll + n > micro(l.month)) return 'month-limit';
    return undefined;
  }
  /** Sets `usd` aside for one call; `settle` replaces it with the real cost. Throws when it is not allowed. */
  hold(pk: string, usd: number) {
    const no = this.refuse(pk, usd);
    if (no) throw new Error(no);
    const n = micro(usd);
    this.held.set(pk, (this.held.get(pk) ?? 0) + n);
    this.heldAll += n;
    let open = true;
    return {
      settle: (stage: Stage, model: string, real: number, units: number) => {
        if (!open) return;
        open = false;
        const left = (this.held.get(pk) ?? 0) - n;
        if (left > 0) this.held.set(pk, left);
        else this.held.delete(pk);
        this.heldAll -= n;
        if (real > 0 || units > 0) this.spend(pk, stage, model, real, units);
      },
    };
  }
  spend(pk: string, stage: Stage, model: string, usd: number, units: number) {
    if (!this.db.isOpen) return; // a late answer after the end
    const n = micro(usd);
    this.run(
      `INSERT INTO spend VALUES (?, ?, ?, ?, ?, ?, 1)
       ON CONFLICT (day, pk, stage, model) DO UPDATE SET usd = usd + excluded.usd, units = units + excluded.units, calls = calls + 1`,
      dayOf(this.now()),
      pk,
      stage,
      model,
      n,
      units,
    );
    this.run('UPDATE person SET spent = spent + ? WHERE pk = ?', n, pk);
  }
  /** What is left for one person, as a share of everything they were given. */
  left(pk: string): { usd: number; share: number } {
    if (this.open) {
      const d = micro(this.limits.personDay),
        usd = Math.max(0, d - this.spentOn(dayOf(this.now()), pk));
      return { usd: usd / 1e6, share: d ? usd / d : 0 };
    }
    const p = this.person(pk);
    if (!p || !p.usd) return { usd: 0, share: 0 };
    const usd = Math.max(0, p.usd - p.spent);
    return { usd: usd / 1e6, share: usd / p.usd };
  }
  /** What is left of the community's month, 0 to 1, for everybody to see. */
  poolLeft(): number {
    const m = micro(this.limits.month);
    return m ? Math.max(0, m - this.monthSpent() - this.heldAll) / m : 0;
  }
  /** For the operator. */
  report(days = 31) {
    const from = dayOf(this.now() - days * 864e5),
      usd = (rows: any[]) => rows.map(r => ({ ...r, usd: r.usd / 1e6 }));
    return {
      on: this.on,
      limits: this.limits,
      today: this.spentOn(dayOf(this.now())) / 1e6,
      month: this.spentMonth() / 1e6,
      pool: this.pool
        ? {
            ...this.pool,
            open: this.open,
            billed: this.outside / 1e6,
            billedAt: this.outsideAt,
            left: this.poolLeft(),
            dayLimit: this.dayLimit(),
          }
        : null,
      days: usd(
        this.all(
          'SELECT day, SUM(usd) usd, SUM(calls) calls FROM spend WHERE day >= ? GROUP BY day ORDER BY day',
          from,
        ),
      ),
      models: usd(
        this.all(
          'SELECT stage, model, SUM(usd) usd, SUM(units) units, SUM(calls) calls FROM spend WHERE day >= ? GROUP BY stage, model ORDER BY usd DESC',
          from,
        ),
      ),
      people: this.all('SELECT pk, label, usd, spent, at, blocked FROM person ORDER BY spent DESC LIMIT 200').map(
        p => ({
          ...p,
          usd: p.usd / 1e6,
          spent: p.spent / 1e6,
        }),
      ),
      codes: this.all('SELECT code, label, usd, left, until FROM code WHERE left > 0 AND until > ?', this.now()).map(
        c => ({ ...c, usd: c.usd / 1e6 }),
      ),
      voices: Number(this.get('SELECT COUNT(*) n FROM voice')!.n),
    };
  }

  // ---- voices stored with a provider ---------------------------------------------------------------------------------------------
  voice(pk: string) {
    return this.get<{ pk: string; provider: string; id: string; grant_: string; used: number }>(
      'SELECT * FROM voice WHERE pk = ?',
      pk,
    );
  }
  /** Returns the secret that lets others in a call be spoken to in this voice, without learning what it is. */
  keepVoice(pk: string, provider: string, id: string): string {
    const g = randomBytes(18).toString('base64url');
    this.run(
      `INSERT INTO voice VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (pk) DO UPDATE SET provider = excluded.provider, id = excluded.id, grant_ = excluded.grant_, at = excluded.at, used = excluded.used`,
      pk,
      provider,
      id,
      g,
      this.now(),
      this.now(),
    );
    return g;
  }
  granted(g: string) {
    const v = this.get<{ pk: string; provider: string; id: string; used: number }>(
      'SELECT * FROM voice WHERE grant_ = ?',
      g,
    );
    if (v && this.now() - v.used > 3600e3) this.run('UPDATE voice SET used = ? WHERE pk = ?', this.now(), v.pk);
    return v;
  }
  forgetVoice(pk: string) {
    this.run('DELETE FROM voice WHERE pk = ?', pk);
  }
  /** Nobody has used them for a long time: they should not lie around at a provider. */
  staleVoices(days = 60) {
    return this.all<{ pk: string; provider: string; id: string }>(
      'SELECT pk, provider, id FROM voice WHERE used < ?',
      this.now() - days * 864e5,
    );
  }
  /** Sums older than this are no longer needed. */
  tidy(days = 400) {
    this.run('DELETE FROM spend WHERE day < ?', dayOf(this.now() - days * 864e5));
    this.run('DELETE FROM code WHERE left <= 0 OR until < ?', this.now());
  }
  close() {
    this.db.close();
  }
}
