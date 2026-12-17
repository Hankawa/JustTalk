// Web push: a browser that is closed still hears of a direct message or a call. The browser gives us an address at its push service (Google,
// Mozilla, Microsoft or Apple) and two keys; we send the letter there exactly as the mailbox keeps it, sealed once more for that browser
// (RFC 8291), signed as ours (VAPID, RFC 8292). The service worker opens it on the device. Neither we nor the push service can read it.
import {
  createECDH,
  createPrivateKey,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
  sign,
  createCipheriv,
} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { verifyEvent } from 'nostr-tools/pure';
import { log } from './util.ts';

const b64u = (b: Buffer) => b.toString('base64url');
/** a browser asks for pushes, or no longer: kind 25056, content the push address, signed by the identity, at most ten minutes old */
export const SUBSCRIBE = 25056;
const HOSTS =
  /^https:\/\/([a-z0-9-]+\.)*(googleapis\.com|mozilla\.com|mozaws\.net|notify\.windows\.com|push\.apple\.com|push\.services\.mozilla\.com)(\/|$)/;

export class Push {
  private db: DatabaseSync;
  private pub: Buffer;
  private key: ReturnType<typeof createPrivateKey>;
  private last = new Map<string, number[]>();
  private site: string;
  count: (k: string) => void = () => {};
  get subscriptions() {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM sub').get() as { n: number }).n;
  }
  constructor(dir: string, site = 'https://justchat.party') {
    this.site = site;
    fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, 'vapid.json');
    if (!fs.existsSync(f)) {
      const k = generateKeyPairSync('ec', { namedCurve: 'P-256' });
      fs.writeFileSync(f, JSON.stringify({ jwk: k.privateKey.export({ format: 'jwk' }) }), { mode: 0o600 });
    }
    const jwk = JSON.parse(fs.readFileSync(f, 'utf8')).jwk;
    this.key = createPrivateKey({ key: jwk, format: 'jwk' });
    this.pub = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]);
    this.db = new DatabaseSync(path.join(dir, 'push.db'));
    this.db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS sub (endpoint TEXT PRIMARY KEY, pk TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS sub_pk ON sub (pk);`);
  }
  /** the public key browsers subscribe with */
  get vapid() {
    return b64u(this.pub);
  }
  /** a browser of `pk` wants pushes (or no longer): checked against a signature of that identity */
  subscribe(body: any): { ok: boolean; why?: string } {
    const e = body?.ev,
      s = body?.sub;
    if (!e || e.kind !== SUBSCRIBE || typeof e.content !== 'string' || !verifyEvent(e))
      return { ok: false, why: 'signature' };
    if (Math.abs(Date.now() / 1000 - e.created_at) > 600) return { ok: false, why: 'old' };
    const endpoint = e.content;
    if (!HOSTS.test(endpoint) || endpoint.length > 1000) return { ok: false, why: 'endpoint' };
    if (body.off) {
      this.db.prepare('DELETE FROM sub WHERE endpoint = ? AND pk = ?').run(endpoint, e.pubkey);
      return { ok: true };
    }
    if (s?.endpoint !== endpoint || typeof s.keys?.p256dh !== 'string' || typeof s.keys?.auth !== 'string')
      return { ok: false, why: 'keys' };
    const p256dh = Buffer.from(s.keys.p256dh, 'base64url'),
      auth = Buffer.from(s.keys.auth, 'base64url');
    if (p256dh.length !== 65 || auth.length !== 16) return { ok: false, why: 'keys' };
    this.db
      .prepare('INSERT OR REPLACE INTO sub (endpoint, pk, p256dh, auth, at) VALUES (?, ?, ?, ?, ?)')
      .run(endpoint, e.pubkey, s.keys.p256dh, s.keys.auth, Date.now());
    // five browsers per identity at most: the oldest goes
    this.db
      .prepare(
        'DELETE FROM sub WHERE pk = ? AND endpoint NOT IN (SELECT endpoint FROM sub WHERE pk = ? ORDER BY at DESC LIMIT 5)',
      )
      .run(e.pubkey, e.pubkey);
    return { ok: true };
  }
  /** A letter for `pk` was kept: its browsers hear of it. Twelve an hour at most, and not twice within five seconds. */
  letter(pk: string, e: unknown, urgent: boolean) {
    const now = Date.now(),
      l = (this.last.get(pk) ?? []).filter(t => now - t < 3600e3);
    if (l.length >= 12 || now - (l.at(-1) ?? 0) < 5000) return;
    l.push(now);
    this.last.set(pk, l);
    const whole = JSON.stringify({ w: e }),
      data = Buffer.from(whole.length <= 3000 ? whole : '{"k":"mail"}');
    const subs = this.db.prepare('SELECT endpoint, p256dh, auth FROM sub WHERE pk = ?').all(pk) as any[];
    for (const s of subs) void this.send(s, data, urgent);
  }
  private async send(s: { endpoint: string; p256dh: string; auth: string }, data: Buffer, urgent: boolean) {
    try {
      const body = seal(data, Buffer.from(s.p256dh, 'base64url'), Buffer.from(s.auth, 'base64url')),
        r = await fetch(s.endpoint, {
          method: 'POST',
          headers: {
            authorization: `vapid t=${this.jwt(new URL(s.endpoint).origin)}, k=${this.vapid}`,
            'content-encoding': 'aes128gcm',
            'content-type': 'application/octet-stream',
            ttl: urgent ? '60' : String(3 * 86400),
            urgency: urgent ? 'high' : 'normal',
          },
          body,
          signal: AbortSignal.timeout(10000),
        });
      // the browser unsubscribed or was reset: forget the address
      if (r.status === 404 || r.status === 410) this.db.prepare('DELETE FROM sub WHERE endpoint = ?').run(s.endpoint);
      log('push', { status: r.status, host: new URL(s.endpoint).host, urgent });
      this.count(r.ok ? 'push.sent' : 'push.failed');
    } catch (e) {
      log('push', { error: String((e as Error).message).slice(0, 80) });
    }
  }
  private jwts = new Map<string, { t: string; until: number }>();
  private jwt(aud: string) {
    const c = this.jwts.get(aud);
    if (c && c.until > Date.now()) return c.t;
    const exp = Math.floor(Date.now() / 1000) + 12 * 3600,
      head = b64u(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))),
      claims = b64u(Buffer.from(JSON.stringify({ aud, exp, sub: this.site }))),
      sig = sign('sha256', Buffer.from(`${head}.${claims}`), { key: this.key, dsaEncoding: 'ieee-p1363' }),
      t = `${head}.${claims}.${b64u(sig)}`;
    this.jwts.set(aud, { t, until: Date.now() + 6 * 3600e3 });
    return t;
  }
  close() {
    this.db.close();
  }
}

/** RFC 8291: one record, aes128gcm, for the browser's key `ua` and secret `auth`. Exported for the test. */
export function seal(data: Buffer, ua: Buffer, auth: Buffer) {
  const as = createECDH('prime256v1'),
    salt = randomBytes(16);
  as.generateKeys();
  const asPub = as.getPublicKey(),
    shared = as.computeSecret(ua),
    ikm = Buffer.from(hkdfSync('sha256', shared, auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua, asPub]), 32)),
    cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16)),
    nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12)),
    c = createCipheriv('aes-128-gcm', cek, nonce),
    body = Buffer.concat([c.update(Buffer.concat([data, Buffer.from([2])])), c.final(), c.getAuthTag()]),
    head = Buffer.alloc(21);
  salt.copy(head, 0);
  head.writeUInt32BE(4096, 16);
  head.writeUInt8(65, 20);
  return Buffer.concat([head, asPub, body]);
}
