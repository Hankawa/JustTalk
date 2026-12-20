// Direct first, a relay only when needed (net/ice.ts, net/mesh.ts): a public relay is shared and limited, so connections that can go directly must
// not hold it (2026-12-21: sixteen idle clients filled ours), and those that cannot must get it quickly.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { direct, forgetRelays, hasRelay, markRelay, relayNeeded, REMEMBER_MS, serversFor } from '../../src/net/ice.ts';
import { tagHash } from '../../src/net/crypto.ts';

const STUN = { urls: ['stun:stun.example:3478'] },
  TURN = {
    urls: ['turn:relay.example:3478?transport=udp', 'turns:relay.example:5349'],
    username: 'u',
    credential: 'c',
  },
  ALL = [STUN, TURN];

test('connections start without relays; a pair that needed one starts with it for an hour', () => {
  forgetRelays();
  assert.ok(hasRelay(ALL));
  assert.ok(!hasRelay([STUN]));
  assert.deepEqual(direct(ALL), [STUN]);
  assert.deepEqual(serversFor('x', ALL), [STUN]);
  assert.deepEqual(serversFor('x', ALL, true), ALL, 'forced, after a direct attempt failed');
  markRelay('x', 1000);
  assert.ok(relayNeeded('x', 1000 + REMEMBER_MS - 1));
  assert.ok(!relayNeeded('x', 1000 + REMEMBER_MS + 1));
  assert.ok(!relayNeeded('y', 1000));
});

// ---- the mesh, with a stand-in for the browser's connection ---------------------------------------------------------------------------
class FakePC {
  static all: FakePC[] = [];
  cfg: RTCConfiguration;
  configured: RTCConfiguration[] = [];
  connectionState = 'new';
  iceConnectionState = 'new';
  signalingState = 'stable';
  localDescription?: RTCSessionDescriptionInit;
  remoteDescription?: RTCSessionDescriptionInit;
  restarted = 0;
  onicecandidate: any;
  onconnectionstatechange: any;
  ondatachannel: any;
  ontrack: any;
  constructor(cfg: RTCConfiguration) {
    this.cfg = cfg;
    FakePC.all.push(this);
  }
  addTransceiver() {
    return {};
  }
  getTransceivers() {
    return [];
  }
  createDataChannel(label: string) {
    return { label, readyState: 'connecting', send() {}, close() {} };
  }
  async createOffer() {
    return { type: 'offer', sdp: 'v=0\r\n' };
  }
  async createAnswer() {
    return { type: 'answer', sdp: 'v=0\r\n' };
  }
  async setLocalDescription(d: RTCSessionDescriptionInit) {
    this.localDescription = d;
    this.signalingState = d.type === 'offer' ? 'have-local-offer' : 'stable';
  }
  async setRemoteDescription(d: RTCSessionDescriptionInit) {
    this.remoteDescription = d;
    this.signalingState = d.type === 'offer' ? 'have-remote-offer' : 'stable';
  }
  async addIceCandidate() {}
  restartIce() {
    this.restarted++;
  }
  getConfiguration() {
    return this.cfg;
  }
  setConfiguration(c: RTCConfiguration) {
    this.configured.push(c);
    this.cfg = c;
  }
  async getStats() {
    return new Map();
  }
  close() {}
}
const relays = (c: RTCConfiguration) => hasRelay(c.iceServers ?? []);
const flush = () => new Promise(r => setTimeout(r, 5));

test('a call connection that does not come up directly adds a relay, and asks the other side to add theirs', async () => {
  forgetRelays();
  (globalThis as any).RTCPeerConnection = FakePC;
  const { Mesh } = await import('../../src/net/mesh.ts');
  const secret = 'room-secret',
    rs = tagHash('member:' + secret).slice(0, 24),
    sent: any[] = [],
    signal = (pk: string) =>
      ({ pk, enter() {}, exit() {}, broadcast() {}, send: (to: string, m: any) => sent.push({ to, m }) }) as any,
    ev = { join() {}, leave() {}, track() {}, open() {}, message() {}, bulk() {}, stats() {}, link() {} };
  // a (the starter) meets b
  const a = new Mesh(signal('a'), secret, null, ALL, ev);
  a.handle('b', { t: 'hello', sid: 'SB' }, secret);
  await flush();
  const pa = FakePC.all.at(-1)!;
  assert.ok(!relays(pa.cfg), 'no relay addresses at first');
  const offer1 = sent.find(x => x.m.t === 'sdp' && x.m.k === 'offer');
  assert.ok(offer1 && !offer1.m.r);
  // b answers; the direct way then gets its time, and does not come up
  a.handle('b', { t: 'sdp', k: 'answer', sdp: 'v=0\r\n', g: offer1.m.g, sid: 'SB', to: a.sid, rs });
  await flush();
  const peer = (a as any).peers.get('b');
  assert.ok(peer.iceAt, 'checking has begun');
  await (a as any).tick();
  assert.equal(pa.configured.length, 0, 'not yet: the direct way still has time');
  peer.iceAt -= 3000;
  peer.lastRestart -= 3000;
  await (a as any).tick();
  await flush();
  assert.ok(relays(pa.cfg), 'relay addresses now');
  assert.ok(pa.restarted >= 1, 'and the connection is tried again');
  const offer2 = sent.filter(x => x.m.t === 'sdp' && x.m.k === 'offer').at(-1);
  assert.equal(offer2.m.r, 1, 'the other side is asked to add its relay too');
  assert.ok(relayNeeded('b'), 'next time this pair starts with a relay');

  // b, on its side, adds its relay when asked
  forgetRelays();
  const b = new Mesh(signal('b'), secret, null, ALL, ev);
  b.handle('a', { t: 'hi', sid: 'SA', rs }, undefined);
  await flush();
  const pb = FakePC.all.at(-1)!;
  assert.ok(!relays(pb.cfg));
  b.handle('a', { t: 'sdp', k: 'offer', sdp: 'v=0\r\n', g: 1, r: 1, sid: 'SA', to: b.sid, rs });
  await flush();
  assert.ok(relays(pb.cfg), 'added before answering');
  a.close?.();
  b.close?.();
});

test('without any relay configured nothing changes', async () => {
  forgetRelays();
  (globalThis as any).RTCPeerConnection = FakePC;
  const { Mesh } = await import('../../src/net/mesh.ts');
  const sent: any[] = [],
    m = new Mesh(
      { pk: 'a', enter() {}, exit() {}, broadcast() {}, send: (to: string, x: any) => sent.push(x) } as any,
      's',
      null,
      [STUN],
      { join() {}, leave() {}, track() {}, open() {}, message() {}, bulk() {}, stats() {} },
    );
  m.handle('b', { t: 'hello', sid: 'SB' }, 's');
  await flush();
  const pc = FakePC.all.at(-1)!,
    p = (m as any).peers.get('b');
  p.iceAt = Date.now() - 10_000;
  p.lastRestart -= 10_000;
  await (m as any).tick();
  assert.equal(pc.configured.length, 0);
  assert.ok(!sent.some(x => x.r));
  m.close?.();
});
