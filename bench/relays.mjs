// Which public relays forward ephemeral events between two throwaway keys, and how fast? Payload is random bytes only.
import WebSocket from 'ws';
import { generateSecretKey, getPublicKey, finalizeEvent } from 'nostr-tools/pure';
import { randomBytes } from 'node:crypto';
const L = [
  'wss://relay.damus.io',
  'wss://nos.lol',
  'wss://relay.primal.net',
  'wss://relay.nostr.band',
  'wss://nostr.mom',
  'wss://relay.snort.social',
  'wss://offchain.pub',
  'wss://nostr.oxtr.dev',
  'wss://relay.mostr.pub',
  'wss://nostr-pub.wellorder.net',
  'wss://relay.nostr.net',
  'wss://nostr.bitcoiner.social',
  'wss://nostr.data.haus',
  'wss://relay.0xchat.com',
  'wss://relay.fountain.fm',
  'wss://eden.nostr.land',
  'wss://nostr.einundzwanzig.space',
  'wss://relay.ditto.pub',
];
const test = url =>
  new Promise(res => {
    const a = generateSecretKey(),
      b = generateSecretKey(),
      pb = getPublicKey(b);
    const t0 = Date.now();
    let sent, conn;
    const rx = new WebSocket(url, { handshakeTimeout: 6000 }),
      done = r => {
        try {
          rx.terminate();
          tx?.terminate();
        } catch {}
        res(`${url.padEnd(36)} ${r}`);
      };
    let tx;
    const n = [];
    setTimeout(
      () =>
        done(n.length ? `partial ${n.length}/8` : conn ? 'connected, NOT forwarded ' + (note || '') : 'no connection'),
      9000,
    );
    let note = '';
    rx.on('error', e => done('error ' + e.message.slice(0, 50)));
    rx.on('open', () => {
      conn = Date.now() - t0;
      rx.send(JSON.stringify(['REQ', 's', { kinds: [25050], '#p': [pb], since: Math.floor(Date.now() / 1000) - 5 }]));
      tx = new WebSocket(url);
      tx.on('error', () => {});
      tx.on('message', m => {
        const j = JSON.parse(m);
        if (j[0] === 'OK' && !j[2]) note = j[3];
        if (j[0] === 'NOTICE') note = j[1];
        if (j[0] === 'AUTH') note = 'AUTH ' + note;
      });
      tx.on('open', () =>
        setTimeout(() => {
          sent = {};
          for (let i = 0; i < 8; i++)
            setTimeout(() => {
              const e = finalizeEvent(
                {
                  kind: 25050,
                  created_at: Math.floor(Date.now() / 1000),
                  tags: [['p', pb]],
                  content: randomBytes(1200).toString('base64'),
                },
                a,
              );
              sent[e.id] = Date.now();
              tx.send(JSON.stringify(['EVENT', e]));
            }, i * 120);
        }, 700),
      );
    });
    rx.on('message', m => {
      const j = JSON.parse(m);
      if (j[0] === 'EVENT') {
        n.push(Date.now() - sent[j[2].id]);
        if (n.length === 8) done(`OK connect ${conn}ms, forward median ${n.sort((x, y) => x - y)[4]}ms`);
      }
      if (j[0] === 'CLOSED') note = j[2];
    });
  });
console.log((await Promise.all(L.map(test))).join('\n'));
process.exit();
