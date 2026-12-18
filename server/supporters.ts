// Thanks for supporting JustChat on Ko-fi: a small badge beside the name, nothing else. It changes no ability, no share of the community cloud
// and no place in any queue.
//
// How a gift finds its identity, without accounts or e-mail: the program shows a thank-you code that belongs to the identity ("JC-7K2M9Q"); the
// supporter writes it into the Ko-fi message, which may be private. Who forgets can later type the transaction number from Ko-fi's receipt.
// Kept: when, how much and in which currency (for the operator, to decide what goes into the community cloud), a hash of the transaction number,
// and the identity once it is claimed. Never kept: names, e-mail addresses, messages.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { verifyEvent } from 'nostr-tools/pure';
import { log } from './util.ts';

/** what a person asks about their own badge: kind 25057, content {a: 'state'|'claim'|'show', tx?, show?}, signed, at most ten minutes old */
export const SUPPORT = 25057;
const CODE = /\bJC-?([A-HJ-NP-Z2-9]{6})\b/i;
const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const hash = (s: string) =>
  createHash('sha256')
    .update('kofi|' + s.trim().toLowerCase())
    .digest('base64url');

export class Supporters {
  private db: DatabaseSync;
  private token: Buffer;
  private seen = new Map<string, number>();
  private now: () => number;
  constructor(dir: string, kofiToken: string, now: () => number = Date.now) {
    fs.mkdirSync(dir, { recursive: true });
    this.now = now;
    this.token = Buffer.from(kofiToken);
    this.db = new DatabaseSync(path.join(dir, 'supporters.db'));
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS gift (tx TEXT PRIMARY KEY, at INTEGER NOT NULL, amount REAL NOT NULL, currency TEXT NOT NULL, kind TEXT NOT NULL, pk TEXT);
      CREATE TABLE IF NOT EXISTS code (code TEXT PRIMARY KEY, pk TEXT NOT NULL UNIQUE);
      CREATE TABLE IF NOT EXISTS person (pk TEXT PRIMARY KEY, since INTEGER NOT NULL, show INTEGER NOT NULL DEFAULT 1);
    `);
  }
  private get<T = any>(sql: string, ...a: (string | number | null)[]) {
    return this.db.prepare(sql).get(...a) as T | undefined;
  }
  private run(sql: string, ...a: (string | number | null)[]) {
    return Number(this.db.prepare(sql).run(...a).changes);
  }
  private codeOf(pk: string): string {
    const c = this.get<{ code: string }>('SELECT code FROM code WHERE pk = ?', pk)?.code;
    if (c) return c;
    for (;;) {
      const n = Array.from(randomBytes(6), b => A[b % A.length]).join('');
      if (this.run('INSERT OR IGNORE INTO code VALUES (?, ?)', n, pk)) return n;
    }
  }
  private thank(pk: string) {
    this.run('INSERT OR IGNORE INTO person (pk, since) VALUES (?, ?)', pk, this.now());
  }

  /** Ko-fi's webhook: a form with one field, `data`, holding JSON. Answers true when the request was Ko-fi's (it retries otherwise). */
  kofi(form: string): boolean {
    let d: any;
    try {
      d = JSON.parse(new URLSearchParams(form).get('data') ?? '');
    } catch {
      return false;
    }
    const t = Buffer.from(String(d?.verification_token ?? ''));
    if (!this.token.length || t.length !== this.token.length || !timingSafeEqual(t, this.token)) return false;
    const tx = String(d.kofi_transaction_id ?? '');
    if (!tx) return true;
    const code = CODE.exec(String(d.message ?? ''))?.[1]?.toUpperCase(),
      pk = code ? this.get<{ pk: string }>('SELECT pk FROM code WHERE code = ?', code)?.pk : undefined;
    const fresh = this.run(
      'INSERT OR IGNORE INTO gift VALUES (?, ?, ?, ?, ?, ?)',
      hash(tx),
      this.now(),
      Math.max(0, Number(d.amount) || 0),
      String(d.currency ?? '')
        .slice(0, 3)
        .toUpperCase(),
      String(d.type ?? '').slice(0, 20),
      pk ?? null,
    );
    if (fresh && pk) this.thank(pk);
    log('kofi', { kind: String(d.type ?? '').slice(0, 20), claimed: !!pk });
    return true;
  }

  /** A person about their own badge, proven by a signature of their identity. */
  ask(e: any): { ok: boolean; why?: string; code?: string; supporter?: boolean; show?: boolean } {
    if (
      !e ||
      e.kind !== SUPPORT ||
      typeof e.content !== 'string' ||
      Math.abs(this.now() / 1000 - e.created_at) > 600 ||
      !verifyEvent(e)
    )
      return { ok: false, why: 'signature' };
    let m: any;
    try {
      m = JSON.parse(e.content);
    } catch {
      return { ok: false, why: 'bad' };
    }
    // a change is made once per signature; asking how things stand may be repeated
    if (m.a !== 'state') {
      if (this.seen.has(e.id)) return { ok: false, why: 'again' };
      this.seen.set(e.id, this.now());
      for (const [k, at] of this.seen) if (this.now() - at > 700e3) this.seen.delete(k);
    }
    const pk: string = e.pubkey;
    if (m.a === 'claim') {
      const g = this.get<{ pk: string | null }>('SELECT pk FROM gift WHERE tx = ?', hash(String(m.tx ?? '')));
      if (!g || (g.pk && g.pk !== pk)) return { ok: false, why: 'unknown' };
      this.run('UPDATE gift SET pk = ? WHERE tx = ?', pk, hash(String(m.tx)));
      this.thank(pk);
    } else if (m.a === 'show') this.run('UPDATE person SET show = ? WHERE pk = ?', m.show ? 1 : 0, pk);
    const p = this.get<{ show: number }>('SELECT show FROM person WHERE pk = ?', pk);
    return { ok: true, code: 'JC-' + this.codeOf(pk), supporter: !!p, show: !!p?.show };
  }

  /** Who of these wants to be seen as a supporter. */
  badges(pks: string[]): string[] {
    const ok = pks.filter(pk => /^[0-9a-f]{64}$/.test(pk)).slice(0, 100);
    if (!ok.length) return [];
    const rows = this.db
      .prepare(`SELECT pk FROM person WHERE show = 1 AND pk IN (${ok.map(() => '?').join(',')})`)
      .all(...ok) as { pk: string }[];
    return rows.map(r => r.pk);
  }

  /** For the operator page: what came in, never who. */
  report(days = 62) {
    const from = this.now() - days * 864e5;
    return {
      supporters: Number(this.get<{ n: number }>('SELECT COUNT(*) n FROM person')!.n),
      unclaimed: Number(this.get<{ n: number }>('SELECT COUNT(*) n FROM gift WHERE pk IS NULL')!.n),
      months: this.db
        .prepare(
          `SELECT strftime('%Y-%m', at / 1000, 'unixepoch') month, currency, SUM(amount) amount, COUNT(*) gifts FROM gift WHERE at >= ? GROUP BY month, currency ORDER BY month DESC`,
        )
        .all(from),
    };
  }
  close() {
    this.db.close();
  }
}
