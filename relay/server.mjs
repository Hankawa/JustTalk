// Optional self-hosted signalling relay. Speaks the small subset of the Nostr protocol JustTalk needs.
// It forwards end-to-end encrypted envelopes and never sees audio, text or names. With a mailbox it also keeps sealed mail for people who are
// offline (relay/mailbox.mjs).   PORT=7447 node relay/server.mjs
import { WebSocketServer } from 'ws';
import http from 'node:http';
import { verifyEvent } from 'nostr-tools/pure';
import { createMailbox, MAIL } from './mailbox.mjs';
export const KIND = 25050;
/** The relay without a web server of its own: hand it connections with `wss.handleUpgrade`. */
/** `mailbox`: a file (or ':memory:') to keep mail in; without it mail is refused like everything else that is not signalling. */
/** `onMail(pk, event, urgent)`: a kept letter that asks for a push (tag `push`: `msg` or `call`). */
/** `watch`: counts for the operator (server/usage.ts): seen(pk, 'web' | 'desktop'), place(tag), count(key, n), connections(n), said(pk), fact(pk, what a program
 * says about itself), about(request) and kind(request): 'web', 'desktop', or nothing for a connection that is not counted as a person (a test). */
export function createRelay({
  maxConnections = 2000,
  perMinute = 600,
  mailbox,
  mailPerHour = 300,
  onMail,
  watch,
} = {}) {
  const clients = new Map(),
    box = mailbox ? createMailbox(mailbox) : undefined;
  const stats = { forwarded: 0, rejected: 0 };
  const wss = new WebSocketServer({ noServer: true, maxPayload: 96 * 1024 });
  wss.on('connection', (ws, req) => {
    if (clients.size >= maxConnections) return ws.close(1013);
    const c = {
      subs: new Map(),
      n: 0,
      t: Date.now(),
      alive: true,
      mail: 0,
      mt: Date.now(),
      // a page in a browser sends its address; the desktop program does not
      kind: watch?.kind ? watch.kind(req) : /^https?:/.test(req?.headers?.origin ?? '') ? 'web' : 'desktop',
      about: watch?.about?.(req),
      /** the identity this program listens as, once it said so */ me: undefined,
    };
    watch?.connections(clients.size + 1);
    if (watch && !c.kind) watch.count('uncounted');
    clients.set(ws, c);
    ws.on('pong', () => {
      c.alive = true;
    });
    ws.on('close', () => clients.delete(ws));
    ws.on('error', () => {});
    ws.on('message', raw => {
      const now = Date.now();
      if (now - c.t > 60000) {
        c.t = now;
        c.n = 0;
      }
      if (++c.n > perMinute) {
        stats.rejected++;
        return c.n === perMinute + 1 ? ws.send('["NOTICE","rate-limited"]') : undefined;
      }
      let m;
      try {
        m = JSON.parse(raw);
      } catch {
        return;
      }
      if (!Array.isArray(m)) return;
      if (m[0] === 'REQ' && typeof m[1] === 'string' && m[1].length <= 64) {
        if (c.subs.size >= 20 && !c.subs.has(m[1]))
          return ws.send(JSON.stringify(['CLOSED', m[1], 'error: too many subscriptions']));
        const tags = m
          .slice(2)
          .flatMap(f => [
            ['p', f?.['#p']],
            ['r', f?.['#r']],
          ])
          .filter(([, v]) => Array.isArray(v))
          .flatMap(([k, v]) => v.slice(0, 200).map(x => `${k}:${x}`));
        c.subs.set(m[1], new Set(tags));
        // everybody listens for letters to themselves: one key per program
        const me = m.slice(2).find(f => Array.isArray(f?.['#p']) && f['#p'].length === 1)?.['#p'][0];
        if (watch && c.kind && typeof me === 'string' && /^[0-9a-f]{64}$/.test(me)) {
          c.me = me;
          watch.seen(me, c.kind, c.about);
        }
        // stored mail first, then the end of what is stored, as Nostr clients expect
        if (box)
          for (const f of m.slice(2))
            if (Array.isArray(f?.kinds) && f.kinds.includes(MAIL) && Array.isArray(f['#p']))
              for (const e of box.take(f['#p'], f.since, f.limit)) {
                ws.send(JSON.stringify(['EVENT', m[1], e]));
                watch?.count('mail.taken');
              }
        ws.send(JSON.stringify(['EOSE', m[1]]));
      } else if (m[0] === 'CLOSE') c.subs.delete(m[1]);
      // what a program of ours says about itself, for the operator's counts (0.6.4); other relays never get it, older servers ignore it
      else if (m[0] === 'JT') {
        if (watch?.fact && c.kind && c.me && m[1] && typeof m[1] === 'object') watch.fact(c.me, m[1]);
      } else if (m[0] === 'EVENT') {
        const e = m[1];
        const no = why => {
          stats.rejected++;
          ws.send(JSON.stringify(['OK', String(e?.id), false, why]));
        };
        if (
          box &&
          e?.kind === MAIL &&
          Array.isArray(e.tags) &&
          typeof e.content === 'string' &&
          typeof e.id === 'string'
        ) {
          if (now - c.mt > 3600e3) {
            c.mt = now;
            c.mail = 0;
          }
          if (++c.mail > mailPerHour) return no('rate-limited: too much mail');
          if (!verifyEvent(e)) return no('invalid: bad signature');
          const why = box.keep(e);
          if (why) return no(why);
          ws.send(JSON.stringify(['OK', e.id, true, '']));
          watch?.count('mail.kept');
          const push = e.tags.find(t => t[0] === 'push')?.[1];
          if (onMail && (push === 'msg' || push === 'call'))
            onMail(e.tags.find(t => t[0] === 'p')[1], e, push === 'call');
          return;
        }
        if (e?.kind !== KIND || !Array.isArray(e.tags) || typeof e.content !== 'string')
          return no('blocked: only signalling envelopes are accepted');
        if (Math.abs(now / 1000 - e.created_at) > 900) return no('invalid: clock skew');
        if (!verifyEvent(e)) return no('invalid: bad signature');
        ws.send(JSON.stringify(['OK', e.id, true, '']));
        const keys = e.tags.filter(t => t[0] === 'p' || t[0] === 'r').map(t => `${t[0]}:${t[1]}`);
        if (watch) {
          watch.count('events');
          const r = e.tags.find(t => t[0] === 'r')?.[1];
          if (r && c.kind) watch.place(r);
          if (c.kind) watch.said?.(e.pubkey);
        }
        for (const [o, s] of clients)
          if (o.readyState === 1 && o.bufferedAmount < 4e6)
            for (const [id, set] of s.subs)
              if (keys.some(k => set.has(k))) {
                o.send(JSON.stringify(['EVENT', id, e]));
                stats.forwarded++;
              }
      }
    });
  });
  const beat = setInterval(() => {
    for (const [ws, c] of clients) {
      if (!c.alive) {
        ws.terminate();
        continue;
      }
      c.alive = false;
      ws.ping();
    }
  }, 30000);
  return {
    wss,
    stats,
    clients,
    box,
    close() {
      clearInterval(beat);
      box?.close();
      for (const ws of clients.keys()) ws.terminate();
      wss.close();
    },
  };
}
export function startRelay({ port = 7447, host = '0.0.0.0', mailbox = ':memory:', ...limits } = {}) {
  const relay = createRelay({ mailbox, ...limits }),
    server = http.createServer((q, r) => {
      r.setHeader('content-type', 'application/json');
      r.end(JSON.stringify({ name: 'justtalk-relay', clients: relay.clients.size, ...relay.stats }));
    });
  server.on('upgrade', (q, socket, head) =>
    relay.wss.handleUpgrade(q, socket, head, ws => relay.wss.emit('connection', ws, q)),
  );
  return new Promise((res, rej) => {
    server.once('error', rej);
    server.listen(port, host, () =>
      res({
        port: server.address().port,
        stats: relay.stats,
        box: relay.box,
        clients: relay.clients,
        close: () =>
          new Promise(r => {
            relay.close();
            server.close(() => r());
          }),
      }),
    );
  });
}
if (process.argv[1]?.replaceAll('\\', '/').endsWith('relay/server.mjs') || process.env.JT_RELAY) {
  const r = await startRelay({ port: +(process.env.PORT ?? 7447), host: process.env.HOST ?? '0.0.0.0' });
  console.log('JustTalk relay listening on port', r.port);
}
