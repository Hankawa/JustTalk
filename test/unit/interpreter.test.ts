import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Interpreter, type Ai, type Io, type Line, type WirePiece } from '../../src/net/interpreter.ts';
import { assignee, duties, type Member } from '../../src/net/plan.ts';
import type { Lang } from '../../src/shared/langs.ts';
import { generic, NEUTRAL } from '../../src/shared/voices.ts';
const C = (o = {}) => ({ hear: true, translate: true, speak: true, power: 3, ...o }),
  none = { hear: false, translate: false, speak: false, power: 0 };
const M = (id: string, hears: Lang[], o: Partial<Member> = {}): Member => ({
  id,
  name: id,
  hears,
  caps: C(),
  voiceShare: 'all',
  connected: true,
  ...o,
});
const sleep = (n: number) => new Promise(r => setTimeout(r, n));
const rig = (
  me: string,
  members: Member[],
  o: { slow?: number; fail?: boolean; backlog?: number; came?: { seconds: number; f0?: number; mute?: boolean } } = {},
) => {
  const log: any = { speak: [], tr: [], play: [], sent: [], audio: [], orig: [], lines: new Map<string, Line>() };
  const cache = new Map<string, Promise<string>>();
  const ai: Ai = {
    translate: (t, to) => {
      const k = to + t;
      let p = cache.get(k);
      if (!p) {
        log.tr.push([t, to]);
        p = o.fail ? Promise.reject(new Error('x')) : sleep(5).then(() => `${to}(${t})`);
        p.catch(() => {});
        cache.set(k, p);
      }
      return p;
    },
    speak: async (r, on) => {
      log.speak.push(r);
      await sleep(o.slow ?? 5);
      on(new Int16Array(240));
      on(new Int16Array(240));
      return o.came ?? { seconds: 0.02 };
    },
    cancelSpeak: id => log.speak.push('cancel ' + id),
  };
  const io: Io = {
    lines: l => log.lines.set(l.key, l),
    play: (w, c, p) => log.play.push([w, c, p?.length ?? 'end']),
    backlog: () => o.backlog ?? 0,
    original: (w, s) => log.orig.push([w, s]),
    send: (to, m) => log.sent.push([to, m]),
    sendAudio: (to, h, p) => log.audio.push([to, h.s, p?.length ?? 'end']),
  };
  const x = new Interpreter(me, ai, io);
  for (const m of members) x.members.set(m.id, m);
  return { x, log };
};
const P = (uid: number, text: string, lang: Lang, o = {}): WirePiece => ({
  uid,
  seq: 0,
  text,
  lang,
  sec: 2,
  mood: 0,
  ...o,
});
const four = () => [M('A', ['zh']), M('B', ['ja']), M('C', ['ko']), M('D', ['en'])];
test('four people, four languages: every listener gets exactly their own language', async () => {
  const out: Record<string, string[]> = {};
  for (const me of ['B', 'C', 'D']) {
    const { x, log } = rig(me, four());
    x.piece('A', P(1, '你好', 'zh'));
    await sleep(40);
    out[me] = log.speak.map((s: any) => s.text);
    assert.equal(log.sent.length, 0, 'capable listeners need no help');
  }
  assert.deepEqual(out, { B: ['ja(你好)'], C: ['ko(你好)'], D: ['en(你好)'] });
});
test('a language the listener knows is never translated', async () => {
  const { x, log } = rig('A', [M('A', ['zh', 'en']), M('D', ['en'])]);
  x.piece('D', P(1, 'hello', 'en'));
  await sleep(20);
  assert.equal(log.tr.length, 0);
  assert.equal(log.lines.get('D:1:0').state, undefined);
  x.piece('D', P(2, 'おはよう', 'ja'));
  await sleep(30);
  assert.deepEqual(log.tr, [['おはよう', 'zh']], 'mid-call language switch');
});
test("weak listener is served by the speaker, in the speaker's own process", async () => {
  const ms = [M('A', ['zh']), M('B', ['ja'], { caps: none })];
  assert.deepEqual(assignee(ms[0], ms[1], ms), { id: 'A', audio: true });
  const { x, log } = rig('A', ms);
  x.piece('A', P(1, '你好', 'zh'));
  await sleep(40);
  assert.equal(log.sent[0][0], 'B');
  assert.equal(log.sent[0][1].text, 'ja(你好)');
  assert.deepEqual(
    log.audio.map((a: any) => a[2]),
    [240, 240, 'end'],
  );
  assert.equal(log.play.length, 0);
});
test('a relayed clip is not cut in the middle when the listener flickers, and always gets its end (0.7.2)', async () => {
  const ms = [M('A', ['zh']), M('B', ['ja'], { caps: none })];
  const { x, log } = rig('A', ms);
  const ai = (x as any).ai;
  ai.speak = async (_r: any, on: (p: Int16Array) => void) => {
    on(new Int16Array(240));
    // the listener's state flickers between two chunks (0.6.39–0.7.1 stopped sending here and never sent the end)
    ms[1].connected = false;
    await sleep(5);
    on(new Int16Array(240));
    ms[1].connected = true;
    return { seconds: 0.02 };
  };
  x.piece('A', P(1, '你好', 'zh'));
  await sleep(60);
  assert.deepEqual(
    log.audio.map((a: any) => a[2]),
    [240, 240, 'end'],
  );
});
test('a listener who leaves and comes back gets no tail and no end of a clip from before', async () => {
  const ms = [M('A', ['zh']), M('B', ['ja'], { caps: none })];
  const { x, log } = rig('A', ms);
  const ai = (x as any).ai;
  ai.speak = async (_r: any, on: (p: Int16Array) => void) => {
    on(new Int16Array(240));
    x.leave('B');
    x.members.set('B', ms[1]);
    await sleep(5);
    on(new Int16Array(240));
    return { seconds: 0.02 };
  };
  x.piece('A', P(1, '你好', 'zh'));
  await sleep(60);
  assert.deepEqual(
    log.audio.map((a: any) => a[2]),
    [240],
  );
});
test('two weak friends are helped by the strongest third member, deterministically', () => {
  const ms = [
    M('A', ['zh'], { caps: none }),
    M('B', ['ja'], { caps: none }),
    M('C', ['ko'], { caps: C({ power: 2 }) }),
    M('D', ['en']),
  ];
  assert.equal(assignee(ms[0], ms[1], ms)!.id, 'D');
  assert.equal(assignee(ms[0], ms[1], [...ms].reverse())!.id, 'D');
  assert.deepEqual(
    duties('D', ms[0], ms).map(d => [d.lang, d.to]),
    [
      ['ja', ['B']],
      ['en', ['D']],
    ],
  );
  assert.deepEqual(
    duties('C', ms[0], ms).map(d => d.to),
    [['C']],
  );
});
test('"my voice stays here" keeps synthesis on the speaker\'s computer', () => {
  const ms = [M('A', ['zh'], { voiceShare: 'self' }), M('B', ['ja'])];
  assert.equal(assignee(ms[0], ms[1], ms)!.id, 'A');
});
test('without consent, neither profile nor live embedding is used', async () => {
  const { x, log } = rig('B', [
    M('A', ['zh'], { voiceShare: 'none', voice: { v: 2, id: 'vvvv', spk: 'x' } }),
    M('B', ['ja']),
  ]);
  x.piece('A', P(1, '你好', 'zh', { spk: 'live', f0: 14 }));
  await sleep(30);
  assert.equal(
    log.speak[0].voice.spk,
    generic(NEUTRAL)!.spk,
    'a generic voice in the middle, not one chosen by how they sound',
  );
  assert.equal(log.speak[0].spk, undefined);
});
test('a generic voice somebody chose is used, whatever was heard or recorded', async () => {
  const { x, log } = rig('B', [M('A', ['zh'], { gv: 'g2', voice: { v: 2, id: 'vvvv', spk: 'x' } }), M('B', ['ja'])]);
  x.piece('A', P(1, '你好', 'zh', { spk: 'live', f0: 14 }));
  await sleep(30);
  assert.equal(log.speak[0].voice.spk, generic('g2')!.spk);
  assert.equal(log.speak[0].spk, undefined);
});
test('before anything of their voice is known, a generic voice about as high as they speak stands in, and stays', async () => {
  const { x, log } = rig('B', [M('A', ['zh']), M('B', ['ja'])]);
  x.piece('A', P(1, '我到了', 'zh', { sec: 0.5, f0: 14 }));
  x.piece('A', P(2, '走吧', 'zh', { sec: 0.5, f0: 3 }));
  await sleep(60);
  const [a, b] = log.speak.filter((r: any) => typeof r === 'object');
  assert.match(a.voice.id, /^gen-g[56]$/, 'high: one of the two high ones');
  assert.equal(b.voice.id, a.voice.id, 'chosen once: no change in the middle of a call');
});
test('a learned voice that comes out an octave away twice in a row gives way to a generic one; once is not enough', async () => {
  const { pack } = await import('../../src/shared/voicebank.ts');
  const v = pack(Float32Array.from({ length: 1024 }, (_, i) => Math.sin(i) + 0.1));
  const { x, log } = rig('B', [M('A', ['zh']), M('B', ['ja'])], { came: { seconds: 2, f0: 16 } });
  for (const [i, t] of ['今天我们随便聊聊吧', '最近过得怎么样', '我也挺好的'].entries()) {
    x.piece('A', P(i + 1, t, 'zh', { spk: v, sec: 3, f0: 3 }));
    await sleep(40);
  }
  const [a, b, c] = log.speak.filter((r: any) => typeof r === 'object');
  assert.equal(a.voice.id, 'heard');
  assert.equal(b.voice.id, 'heard', 'one sentence far off is no proof');
  assert.match(c.voice.id, /^gen-g[12]$/, 'two in a row are: a low generic voice for a low speaker');
  assert.equal(c.spk, undefined);
});
test('nothing voiced coming out at all is enough at once', async () => {
  const { pack } = await import('../../src/shared/voicebank.ts');
  const v = pack(Float32Array.from({ length: 1024 }, (_, i) => Math.sin(i) + 0.1));
  const { x, log } = rig('B', [M('A', ['zh']), M('B', ['ja'])], { came: { seconds: 2, mute: true } });
  x.piece('A', P(1, '今天我们随便聊聊吧', 'zh', { spk: v, sec: 3, f0: 14 }));
  await sleep(40);
  x.piece('A', P(2, '最近过得怎么样', 'zh', { spk: v, sec: 3, f0: 14 }));
  await sleep(40);
  const [a, b] = log.speak.filter((r: any) => typeof r === 'object');
  assert.equal(a.voice.id, 'heard');
  assert.match(b.voice.id, /^gen-g[56]$/);
});
test('captions-only computers still translate text', () => {
  const ms = [M('A', ['zh'], { caps: C({ speak: false }) }), M('B', ['ja'], { caps: C({ speak: false, power: 1 }) })];
  assert.deepEqual(assignee(ms[0], ms[1], ms), { id: 'B', audio: false });
});
test('one slow speaker does not block another', async () => {
  const { x, log } = rig('D', four(), { slow: 60 });
  x.piece('A', P(1, 'a1', 'zh'));
  x.piece('A', P(2, 'a2', 'zh'));
  x.piece('B', P(1, 'b1', 'ja'));
  await sleep(40);
  assert.deepEqual(
    log.speak.map((s: any) => s.text).sort(),
    ['en(a1)', 'en(b1)'],
    'A and B run in parallel; a2 waits for a1',
  );
  await sleep(140);
  assert.deepEqual(
    [...new Set(log.play.filter((p: any) => p[0] === 'A').map((p: any) => p[1]))],
    ['A:1:0', 'A:2:0'],
    'order within a speaker is kept',
  );
});
test('far behind: old speech becomes captions, the newest is still spoken', async () => {
  const { x, log } = rig('D', four(), { backlog: 30 });
  for (let i = 1; i <= 3; i++) x.piece('A', P(i, 't' + i, 'zh'));
  await sleep(90);
  assert.deepEqual(
    [1, 2, 3].map(i => log.lines.get(`A:${i}:0`).state),
    ['skipped', 'skipped', 'done'],
  );
  assert.ok(log.lines.get('A:1:0').out);
});
test('laughter is played as the original sound', async () => {
  const { x, log } = rig('D', four());
  x.piece('A', P(1, '哈哈哈', 'zh', { nonverbal: true }));
  await sleep(20);
  assert.deepEqual(log.orig, [['A', 2]]);
  assert.equal(log.tr.length, 0);
});
test('between two people a short reaction keeps its original voice and is only captioned; an answer is spoken', async () => {
  const two = () => [M('A', ['ko']), M('B', ['zh'])];
  // B listens to A, on B's own computer
  const { x, log } = rig('B', two());
  x.piece('B', P(1, '我今天去了海边。', 'zh'));
  x.piece('A', P(2, '네네.', 'ko', { sec: 0.6 }));
  await sleep(30);
  assert.deepEqual(log.orig, [['A', 0.6]], 'the original is played if a translation covered it');
  assert.equal(log.lines.get('A:2:0').out, 'zh(네네.)', 'still captioned');
  assert.equal(log.lines.get('A:2:0').state, 'done');
  assert.equal(log.speak.length, 0, 'never spoken again');
  // a "yes" right after B's question answers it
  x.piece('B', P(3, '你明天来吗？', 'zh'));
  x.piece('A', P(4, '네.', 'ko', { sec: 0.5 }));
  // asking back is spoken too
  x.piece('A', P(5, '진짜?', 'ko', { sec: 0.5 }));
  await sleep(40);
  assert.equal(log.speak.length, 2);
  assert.equal(log.orig.length, 1);
  // with three people a reaction is spoken as before
  const r = rig('B', [...two(), M('C', ['en'])]);
  r.x.piece('A', P(1, '네네.', 'ko', { sec: 0.6 }));
  await sleep(30);
  assert.equal(r.log.speak.length, 1);
});
test('a reaction I make is sent to the other person as a caption, without a voice', async () => {
  // A has no models; B translates and speaks for both
  const { x, log } = rig('B', [M('A', ['ko'], { caps: none }), M('B', ['zh'])]);
  x.piece('B', P(1, '嗯嗯', 'zh', { sec: 0.5 }));
  await sleep(30);
  const tr = log.sent.find(([, m]: any) => m.t === 'tr');
  assert.equal(tr[1].audio, 0);
  assert.equal(log.audio.length, 0);
});
test('duplicates are ignored, speculation is reused, failures surface', async () => {
  const { x, log } = rig('D', four());
  x.tentative('A', { text: '好', lang: 'zh' });
  x.piece('A', P(1, '好', 'zh'));
  x.piece('A', P(1, '好', 'zh'));
  await sleep(30);
  assert.equal(log.tr.length, 1);
  assert.equal(log.speak.length, 1);
  const f = rig('D', four(), { fail: true });
  f.x.piece('A', P(1, '好', 'zh'));
  await sleep(20);
  assert.equal(f.log.lines.get('A:1:0').state, 'failed');
});
test('a corrected sentence replaces caption and voice everywhere', async () => {
  const { x, log } = rig('D', four());
  x.piece('A', P(1, '那个分明', 'zh', { unsure: true }));
  await sleep(40);
  assert.equal(log.lines.get('A:1:0').out, 'en(那个分明)');
  x.amend('A', { uid: 1, seq: 0, text: '那个风评', lang: 'zh' });
  await sleep(40);
  const l = log.lines.get('A:1:0');
  assert.equal(l.out, 'en(那个风评)');
  assert.equal(l.fixed, 1);
  assert.equal(l.unsure, false);
  assert.equal(log.speak.at(-1).text, 'en(那个风评)');
  assert.equal(log.play.at(-1)[1], 'A:1:100', 'its own clip');
  x.amend('A', { uid: 9, seq: 0, text: 'x', lang: 'zh' });
  assert.equal(log.lines.size, 1, 'unknown lines are ignored');
});
test('a correction overtakes a translation still being made', async () => {
  const { x, log } = rig('D', four());
  x.piece('A', P(1, '错的', 'zh'));
  x.amend('A', { uid: 1, seq: 0, text: '对的', lang: 'zh' });
  await sleep(60);
  assert.equal(log.lines.get('A:1:0').out, 'en(对的)');
  assert.deepEqual(
    log.speak.map((s: any) => s.text),
    ['en(对的)'],
  );
});
test('people I half understand are captioned but not voiced over', async () => {
  const { x, log } = rig('D', four());
  x.plain.add('A');
  x.piece('A', P(1, '你好', 'zh'));
  x.piece('B', P(1, 'やあ', 'ja'));
  await sleep(40);
  assert.deepEqual(
    log.speak.map((s: any) => s.text),
    ['en(やあ)'],
  );
  assert.equal(log.lines.get('A:1:0').out, 'en(你好)');
  assert.equal(log.lines.get('A:1:0').state, 'done');
});

// ---- computers that differ: languages, versions, models ------------------------------------------------------------------------
const NINE: Lang[] = ['zh', 'en', 'ja', 'ko', 'de', 'fr', 'es', 'it', 'pt'];
const ALL = [...NINE, 'ru', 'id', 'th', 'vi'] as Lang[];
const base = C({ writes: ALL, says: [...NINE, 'ru'] }),
  world = C({ writes: ALL, says: ALL }),
  old = C(); // 0.2.0 and earlier say nothing about languages
test('a strong computer without the voice for a language is not asked to speak it', () => {
  const s = M('s', ['zh'], { caps: base }),
    l = M('l', ['id'], { caps: none }),
    w = M('w', ['en'], { caps: { ...world, power: 2 } });
  assert.deepEqual(assignee(s, l, [s, l, w]), { id: 'w', audio: true });
  assert.deepEqual(assignee(s, l, [s, l]), { id: 's', audio: false }); // captions rather than nothing
  assert.deepEqual(assignee(s, M('l', ['id'], { caps: base }), [s]), { id: 'l', audio: false });
});
test('earlier versions are not asked for languages they do not know', () => {
  const s = M('s', ['zh'], { caps: none }),
    l = M('l', ['ru'], { caps: none }),
    o = M('o', ['en'], { caps: old }),
    n = M('n', ['en'], { caps: { ...base, power: 2 } });
  assert.equal(assignee(s, l, [s, l, o]), undefined);
  assert.deepEqual(assignee(s, l, [s, l, o, n]), { id: 'n', audio: true });
  assert.deepEqual(assignee(s, M('e', ['en'], { caps: none }), [s, l, o]), { id: 'o', audio: true });
});
test('a room with several languages spreads the work, and every listener is served once', () => {
  const all = [
    M('a', ['zh'], { caps: base }),
    M('b', ['id'], { caps: none }),
    M('c', ['vi'], { caps: world }),
    M('d', ['ja'], { caps: old }),
    M('e', ['th'], { caps: none }),
  ];
  for (const s of all) {
    const served = all.flatMap(m => duties(m.id, s, all).flatMap(d => d.to.map(t => [t, d.lang, d.audio] as const)));
    assert.deepEqual(
      served.map(x => x[0]).sort(),
      all.filter(m => m !== s).map(m => m.id),
    );
    for (const [t, lang, audio] of served) {
      assert.equal(lang, all.find(m => m.id === t)!.hears[0]);
      assert.equal(audio, true, `${s.id}>${t}`);
    }
  }
});
test('a helper that leaves in the middle of a sentence is replaced', async () => {
  const members = [
    M('l', ['en'], { caps: none }),
    M('s', ['zh'], { caps: none }),
    M('h', ['ja']),
    M('k', ['ko'], { caps: C({ power: 2 }) }),
  ];
  const { x, log } = rig('l', members);
  x.piece('s', P(1, '你好', 'zh'));
  assert.equal([...log.lines.values()][0].state, 'translating');
  x.leave('h');
  const [to, m] = log.sent.at(-1);
  assert.equal(to, 'k');
  assert.equal(m.t, 'redo');
  // the one who is asked does it for that listener only
  const k = rig(
    'k',
    members.filter(m => m.id !== 'h'),
  );
  k.x.redo('l', { ...P(1, m.text, m.lang), who: 's' });
  await sleep(30);
  assert.deepEqual([k.log.sent[0][0], k.log.sent[0][1].t], ['l', 'tr']);
  assert.ok(k.log.audio.length);
  x.remote({ s: 's', u: 1, q: 0, lang: 'en', text: 'hello', src: '你好', sl: 'zh' });
  assert.equal([...log.lines.values()][0].out, 'hello');
  x.leave('k');
  assert.equal([...log.lines.values()][0].state, 'done'); // finished lines are left alone
});
test('when nobody is left who can translate, the line says so', () => {
  const { x, log } = rig('l', [M('l', ['en'], { caps: none }), M('s', ['zh'], { caps: none }), M('h', ['ja'])]);
  x.piece('s', P(1, '你好', 'zh'));
  x.update(M('h', ['ja'], { caps: none }));
  assert.equal([...log.lines.values()][0].state, 'failed');
});
test('several helpers share the speakers, and each speaker is recognised once', () => {
  const sp = { spread: true },
    weak = { caps: { ...none, ...sp } },
    langs: Lang[] = ['ja', 'ko', 'en', 'es', 'de', 'fr', 'it', 'pt'],
    people = langs.map((l, i) => M('p' + i, [l], weak)),
    helpers = ['h1', 'h2', 'h3'].map(h => M(h, ['zh'], { caps: C(sp) })),
    all = [...people, ...helpers],
    by = new Map<string, number>();
  for (const s of people) {
    const who = new Set(people.filter(l => l !== s).map(l => assignee(s, l, all)!.id));
    assert.equal(who.size, 1, 'one helper for all listeners of one speaker');
    const h = [...who][0];
    by.set(h, (by.get(h) ?? 0) + 1);
    // every computer agrees, whatever order it lists the members in
    assert.equal(
      assignee(
        s,
        people.find(l => l !== s)!,
        [...all].reverse(),
      )!.id,
      h,
    );
  }
  assert.ok(by.size >= 2, 'more than one helper works: ' + JSON.stringify([...by]));
});
test('while an earlier version is here, everybody keeps the old rule', () => {
  const weak = { caps: { ...none, spread: true } },
    a = M('a', ['ja'], weak),
    b = M('b', ['ko'], weak),
    h = ['h1', 'h2', 'h3'].map(x => M(x, ['zh'], { caps: C({ spread: true }) })),
    old = M('h0', ['zh'], { caps: C() }); // 0.3.x: no `spread`, lowest name
  for (const s of [a, b]) assert.equal(assignee(s, s === a ? b : a, [a, b, ...h, old])!.id, 'h0');
});
test('a computer that holds back is used only when no other can', () => {
  const sp = { spread: true },
    a = M('a', ['ja'], { caps: { ...none, ...sp } }),
    b = M('b', ['ko'], { caps: { ...none, ...sp } }),
    busy = M('g', ['zh'], { caps: C({ ...sp, busy: true }) }),
    free = M('f', ['zh'], { caps: C({ ...sp, power: 2 }) });
  assert.equal(assignee(a, b, [a, b, busy, free])!.id, 'f', 'a weaker free one before a strong busy one');
  assert.equal(assignee(a, b, [a, b, busy])!.id, 'g', 'still helps when nobody else can');
  // a speaker who holds back: a free helper speaks for him; his own listening for himself stays
  const s = M('s', ['zh'], { caps: C({ ...sp, busy: true }) });
  assert.equal(assignee(s, b, [s, b, free])!.id, 'f');
  assert.equal(assignee(s, b, [s, b])!.id, 's');
  assert.equal(assignee(b, s, [s, b, free])!.id, 's');
});
test('a helper that falls behind still gives captions', () => {
  const sp = { spread: true },
    a = M('a', ['ja'], { caps: { ...none, ...sp } }),
    b = M('b', ['ko'], { caps: { ...none, ...sp } }),
    slow = M('h', ['zh'], { caps: C({ ...sp, speak: false, busy: true }) });
  assert.deepEqual(assignee(a, b, [a, b, slow]), { id: 'h', audio: false });
});
test('"didn\'t get that" translates the line again together with the half it was cut from, and speaks it again', async () => {
  const { x, log } = rig('B', [M('A', ['es']), M('B', ['zh']), M('C', ['es'])]);
  x.piece('A', P(1, 'inteligencia', 'es'));
  x.piece('A', P(2, 'artificial', 'es'));
  await sleep(40);
  const spoken = log.speak.length;
  assert.equal(x.again('A:2:0'), true);
  await sleep(40);
  assert.deepEqual(log.tr.at(-1), ['inteligencia artificial', 'zh']);
  assert.equal(log.lines.get('A:1:0').gone, true, 'the first half joins the line');
  const l = log.lines.get('A:2:0');
  assert.equal(l.text, 'inteligencia artificial');
  assert.equal(l.out, 'zh(inteligencia artificial)');
  assert.deepEqual(
    l.parts,
    [
      { uid: 1, seq: 0 },
      { uid: 2, seq: 0 },
    ],
    'replay plays both halves',
  );
  assert.equal(log.speak.length, spoken + 1);
  // a line on its own has nothing to add
  x.piece('C', P(9, 'hola', 'es'));
  await sleep(20);
  assert.equal(x.again('C:9:0'), false);
});
test('a listener without models asks its helper, through the request earlier versions answer', async () => {
  const { x, log } = rig('B', [M('A', ['es']), M('B', ['zh'], { caps: none })]);
  x.piece('A', P(1, 'tengo ganas de practicar también el', 'es'));
  x.piece('A', P(2, 'idioma', 'es'));
  for (const [u, src, text] of [
    [1, 'tengo ganas de practicar también el', '我也想练习那个'],
    [2, 'idioma', '语言'],
  ] as const)
    x.remote({ s: 'A', u, q: 0, lang: 'zh', text, src, sl: 'es' });
  assert.equal(x.again('A:1:0'), true);
  const r = log.sent.find((s: any) => s[1].t === 'redo')!;
  assert.equal(r[0], 'A');
  assert.equal(r[1].text, 'tengo ganas de practicar también el idioma');
  x.remote({ s: 'A', u: 1, q: 0, lang: 'zh', text: '我也想练语言', src: r[1].text, sl: 'es' });
  assert.equal(log.lines.get('A:2:0').gone, true);
  assert.equal(log.lines.get('A:1:0').out, '我也想练语言');
  x.stop();
});
test('a correction overtakes a joined translation still under way', async () => {
  const { x, log } = rig('B', [M('A', ['es']), M('B', ['zh'], { caps: none })]);
  x.piece('A', P(1, 'inteligencia', 'es'));
  x.piece('A', P(2, 'artificial', 'es'));
  x.remote({ s: 'A', u: 2, q: 0, lang: 'zh', text: '假的', src: 'artificial', sl: 'es' });
  assert.equal(x.again('A:2:0'), true);
  x.amend('A', { uid: 2, seq: 0, text: 'la inteligencia artificial, güey', lang: 'es' });
  x.remote({ s: 'A', u: 2, q: 0, lang: 'zh', text: '人工智能（旧）', src: 'inteligencia artificial', sl: 'es' });
  assert.notEqual(log.lines.get('A:2:0').out, '人工智能（旧）');
  x.stop();
});
test('a speaker without a voice profile keeps one voice: short lines and repeats use what was heard before', async () => {
  const { pack } = await import('../../src/shared/voicebank.ts');
  const v = (seed: number) => pack(Float32Array.from({ length: 1024 }, (_, i) => Math.sin(i * seed) + 0.1));
  const { x, log } = rig('B', [M('A', ['es']), M('B', ['zh'])]);
  x.piece('A', P(1, 'usualmente yo puedo conectarme a las tres', 'es', { spk: v(1), sec: 3 }));
  x.piece('A', P(2, 'mañana', 'es', { sec: 0.4 }));
  x.piece('A', P(3, 'ya me voy', 'es', { spk: v(7), sec: 1 }));
  await sleep(80);
  const [a, b, c] = log.speak.filter((r: any) => typeof r === 'object');
  assert.equal(a.voice.spk, v(1));
  assert.equal(b.voice?.spk, v(1), 'a line without its own description keeps the voice');
  assert.equal(c.voice.spk, v(1));
  assert.equal(c.spk, undefined, 'a description far from it colours nothing');
});
test('0.4.8: a helper keeps its work when a stronger one comes later, and the same side of the border comes first', () => {
  const st = (o: object = {}) => ({ spread: true, stay: true, ...o }),
    web = (id: string, l: Lang, zone: 'cn' | 'x') => M(id, [l], { caps: { ...none, ...st({ zone }) } }),
    a = web('a', 'zh', 'cn'),
    b = web('b', 'en', 'x'),
    first = M('h1', ['zh'], { caps: C(st({ power: 2, zone: 'x', since: 100 })) }),
    strong = M('h2', ['ja'], { caps: C(st({ power: 3, zone: 'x', since: 200 })) });
  assert.equal(assignee(a, b, [a, b, first])!.id, 'h1');
  assert.equal(assignee(a, b, [a, b, first, strong])!.id, 'h1', 'the stronger one that came later takes nothing away');
  assert.equal(assignee(a, b, [strong, b, a, first])!.id, 'h1', 'whatever the order');
  // two listeners in mainland China, one helper there and one outside: the speech stays on one side
  const c = web('c', 'ko', 'cn'),
    home = M('h3', ['zh'], { caps: C(st({ power: 2, zone: 'cn', since: 300 })) });
  assert.equal(assignee(a, c, [a, c, first, home])!.id, 'h3', 'no crossing when a helper on the same side is here');
  assert.equal(assignee(b, a, [a, b, first, home])!.id, 'h3', 'one crossing either way: the listener’s side');
  assert.equal(assignee(a, c, [a, c, first])!.id, 'h1', 'the other side when there is nobody on this one');
  // while a 0.4.7 is here, the 0.4.7 rule
  const old = M('h0', ['zh'], { caps: C({ spread: true, power: 3 }) });
  assert.notEqual(assignee(a, b, [a, b, first, old])!.id, undefined);
  assert.equal(
    assignee(a, b, [a, b, first, strong, old])!.id,
    assignee(a, b, [
      a,
      b,
      { ...first, caps: { ...first.caps, stay: undefined } },
      { ...strong, caps: { ...strong.caps, stay: undefined } },
      old,
    ])!.id,
  );
});
// Item: "how was my sentence said in Korean?" (`mt`/`mtr`, PROTOCOL.md)
test('a speaker who asked sees how each language read their words; nobody else is sent anything', async () => {
  const members = () => [
    M('A', ['zh']),
    M('C', ['ko']),
    M('D', ['en'], { caps: C({ translate: false, speak: false }) }),
  ];
  // C translates for itself, and D cannot: somebody translates for D
  const c = rig('C', members());
  c.x.piece('A', P(1, '你好', 'zh'));
  await sleep(40);
  assert.equal(c.log.sent.filter(([, m]: any) => m.t === 'mtr').length, 0, 'A did not ask: nothing goes back');
  const c2 = rig('C', members());
  c2.x.echo.add('A');
  c2.x.piece('A', P(1, '你好', 'zh'));
  await sleep(40);
  assert.deepEqual(
    c2.log.sent.filter(([, m]: any) => m.t === 'mtr'),
    [['A', { t: 'mtr', u: 1, q: 0, n: 0, lang: 'ko', text: 'ko(你好)' }]],
  );
  // A, the speaker: translates for D itself (kept here), hears from C, shows both
  const a = rig('A', members());
  a.x.seeMine = true;
  a.x.piece('A', P(1, '你好', 'zh'));
  await sleep(40);
  a.x.mirrored({ u: 1, q: 0, n: 0, lang: 'ko', text: '안녕' });
  a.x.mirrored({ u: 1, q: 0, n: 3, lang: 'ja', text: 'stale' });
  assert.deepEqual(a.log.lines.get('A:1:0').mirror, { en: 'en(你好)', ko: '안녕' });
  assert.deepEqual(a.x.mirrorLangs('zh').sort(), ['en', 'ko']);
});
test('a language nobody tells me about is translated here once, only where this computer can', async () => {
  const members = (o = {}) => [M('A', ['zh'], o), M('C', ['ko'])];
  const a = rig('A', members());
  a.x.seeMine = true;
  a.x.piece('A', P(1, '你好', 'zh'));
  a.x.mirrorNow('A:1:0');
  await sleep(40);
  assert.deepEqual(a.log.lines.get('A:1:0').mirror, { ko: 'ko(你好)' });
  const w = rig('A', members({ caps: C({ translate: false, speak: false }) }));
  w.x.seeMine = true;
  w.x.piece('A', P(1, '你好', 'zh'));
  w.x.mirrorNow('A:1:0');
  await sleep(40);
  assert.equal(w.log.lines.get('A:1:0').mirror, undefined, 'nothing to translate with');
  assert.equal(w.log.tr.length, 0);
});

test('same language: no speculative or final job, stale echoes do not invent a target', async () => {
  const { x, log } = rig('B', [M('A', ['zh']), M('B', ['zh'])]);
  x.seeMine = true;
  x.tentative('B', { uid: 1, lang: 'zh', text: '月亮升起来了。' });
  x.piece('B', P(1, '月亮升起来了。', 'zh'));
  x.mirrorNow('B:1:0');
  x.mirrored({ u: 1, q: 0, n: 0, lang: 'en', text: 'stale' });
  x.remote({ s: 'A', u: 7, q: 0, sl: 'zh', lang: 'en', text: 'wrong', src: '测试' }, 'A');
  await sleep(20);
  assert.equal(log.tr.length, 0);
  assert.equal(log.lines.get('B:1:0').mirror, undefined);
  assert.ok(!log.lines.has('A:7:0'));
  x.update(M('A', ['ja']));
  x.piece('B', P(2, '又亮了一点。', 'zh'));
  x.mirrorNow('B:2:0');
  await sleep(25);
  assert.equal(log.tr[0][1], 'ja');
  x.stop();
});
test('old jobs cannot cross a target switch or a rejoin; only delivered text is activity', async () => {
  for (const action of ['switch', 'rejoin', 'send', 'failure']) {
    const { x, log } = rig('A', [M('A', ['zh']), M('B', ['en'], { caps: none })], { fail: action === 'failure' });
    const done: string[] = [];
    (x as any).io.send = () => true;
    (x as any).io.delivered = (id: string) => done.push(id);
    x.piece('A', P(1, '树上有只鸟。', 'zh'));
    if (action === 'switch') x.update(M('B', ['zh'], { caps: none }));
    if (action === 'rejoin') {
      x.leave('B');
      x.update(M('B', ['en'], { caps: none }));
    }
    await sleep(35);
    assert.deepEqual(done, action === 'send' ? ['B'] : [], action);
    assert.equal(log.speak.length, action === 'send' ? 1 : 0);
    x.stop();
  }
});
test('a voice learned meanwhile takes over at a new utterance after a pause, never between two lines of one sentence', async () => {
  const { pack } = await import('../../src/shared/voicebank.ts');
  const v = pack(Float32Array.from({ length: 1024 }, (_, i) => Math.sin(i) + 0.1));
  const { x, log } = rig('B', [M('A', ['zh']), M('B', ['ja'])]);
  // the first line before anything of the voice is known: a generic stand-in
  x.piece('A', { ...P(1, '今天我们随便聊聊吧', 'zh'), f0: 3 });
  await sleep(40);
  // its voice becomes known while the same utterance goes on (the recogniser settled a clause early): the second half keeps the stand-in
  x.members.set('A', { ...x.members.get('A')!, voice: { v: 2, id: 'vvvv', spk: v } });
  x.piece('A', { ...P(1, '不过时间不多', 'zh', { seq: 1 }), f0: 3 });
  await sleep(40);
  const [a, b] = log.speak.filter((r: any) => typeof r === 'object');
  assert.match(a.voice.id, /^gen-/);
  assert.equal(b.voice.id, a.voice.id, 'one sentence, one voice');
  // after a pause, the next utterance is in their own voice
  await sleep(1600);
  x.piece('A', P(2, '我们下次再说', 'zh'));
  await sleep(40);
  const c = log.speak.filter((r: any) => typeof r === 'object')[2];
  assert.equal(c.voice.spk, v);
});
