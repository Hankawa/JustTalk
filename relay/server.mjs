// Optional self-hosted signalling relay. Speaks the small subset of the Nostr protocol JustTalk needs.
// It forwards end-to-end encrypted envelopes, stores nothing, and never sees audio, text or names.   PORT=7447 node relay/server.mjs
import { WebSocketServer } from 'ws';
import http from 'node:http';
import { verifyEvent } from 'nostr-tools/pure';
export const KIND = 25050;
/** The relay without a web server of its own: hand it connections with `wss.handleUpgrade`. */
export function createRelay({ maxConnections = 2000, perMinute = 600 } = {}) {
  const clients = new Map();
  const stats = { forwarded: 0, rejected: 0 };
  const wss = new WebSocketServer({ noServer: true, maxPayload: 96 * 1024 });
  wss.on('connection', ws => {
    if (clients.size >= maxConnections) return ws.close(1013);
    const c = { subs: new Map(), n: 0, t: Date.now(), alive: true };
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
        ws.send(JSON.stringify(['EOSE', m[1]]));
      } else if (m[0] === 'CLOSE') c.subs.delete(m[1]);
      else if (m[0] === 'EVENT') {
        const e = m[1];
        const no = why => {
          stats.rejected++;
          ws.send(JSON.stringify(['OK', String(e?.id), false, why]));
        };
        if (e?.kind !== KIND || !Array.isArray(e.tags) || typeof e.content !== 'string')
          return no('blocked: only signalling envelopes are accepted');
        if (Math.abs(now / 1000 - e.created_at) > 900) return no('invalid: clock skew');
        if (!verifyEvent(e)) return no('invalid: bad signature');
        ws.send(JSON.stringify(['OK', e.id, true, '']));
        const keys = e.tags.filter(t => t[0] === 'p' || t[0] === 'r').map(t => `${t[0]}:${t[1]}`);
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
    close() {
      clearInterval(beat);
      for (const ws of clients.keys()) ws.terminate();
      wss.close();
    },
  };
}
export function startRelay({ port = 7447, host = '0.0.0.0', ...limits } = {}) {
  const relay = createRelay(limits),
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
