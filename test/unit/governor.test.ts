import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Governor, RULES, type Look, type Move } from '../../src/engine/governor.ts';
import { parse, column } from '../../src/engine/gpumem.ts';
const NEED = { hear: 1900, speak: 1650, translate: 1450 };
/** a 12 GB card; our three servers hold 5 GB on it */
const look = (
  at: number,
  usedMB: number,
  o: {
    shared?: number;
    ded?: number;
    on?: Partial<Record<'hear' | 'speak' | 'translate', 'gpu' | 'cpu'>>;
    voice?: number;
  } = {},
): Look => {
  const st = (k: 'hear' | 'speak' | 'translate', mb: number) =>
    (o.on?.[k] ?? 'gpu') === 'gpu'
      ? {
          on: 'gpu' as const,
          dedicatedMB: o.ded ?? mb,
          sharedMB: o.shared ?? 200,
          slow: k === 'speak' ? (o.voice ?? 0.2) : 1,
        }
      : { on: 'cpu' as const, slow: k === 'speak' ? (o.voice ?? 0.6) : 1 };
  return {
    at,
    totalMB: 12227,
    usedMB,
    stages: { hear: st('hear', 1900), speak: st('speak', 1650), translate: st('translate', 1450) },
  };
};
/** runs samples two seconds apart until something moves */
const until = (g: Governor, from: number, n: number, f: (at: number) => Look) => {
  for (let i = 0; i < n; i++) {
    const at = from + i * 2000,
      m = g.look(f(at));
    if (m) return { m, at };
  }
  return undefined;
};
test('a quiet card moves nothing', () => {
  const g = new Governor({ ...NEED });
  assert.equal(
    until(g, 0, 300, at => look(at, 6000)),
    undefined,
  );
});
test('memory moved out to main memory sends translation to the processor, and only translation while the voice keeps up', () => {
  const g = new Governor({ ...NEED });
  until(g, 0, 5, at => look(at, 11000)); // settle the baselines
  const r = until(g, 30e3, 20, at => look(at, 12100, { shared: 900 }))!;
  assert.deepEqual(r.m, { stage: 'translate', to: 'cpu', why: 'moved-out' } satisfies Move);
  assert.ok(r.at - 30e3 <= RULES.evictedFor * 2000 + 2000);
  g.done(r.m, true, r.at);
  // still moved out, the voice fast enough: nothing else goes
  assert.equal(
    until(g, r.at + 2000, 60, at => look(at, 12100, { shared: 900, on: { translate: 'cpu' } })),
    undefined,
  );
});
test('the voice leaves the card only when it is slow there as well', () => {
  const g = new Governor({ ...NEED });
  until(g, 0, 5, at => look(at, 11000));
  const a = until(g, 30e3, 20, at => look(at, 12100, { shared: 900 }))!;
  g.done(a.m, true, a.at);
  const b = until(g, a.at + 2000, 60, at => look(at, 12100, { shared: 900, voice: 1.4, on: { translate: 'cpu' } }))!;
  assert.deepEqual(b.m, { stage: 'speak', to: 'cpu', why: 'moved-out' });
  assert.ok(b.at - a.at >= RULES.settleMs, 'waits to see what the first move did');
});
test('recognition without a model that keeps up on the processor never leaves the card', () => {
  const g = new Governor({ ...NEED }, new Set(), new Set(['hear']));
  until(g, 0, 5, at => look(at, 11000));
  let at = 30e3;
  const on: Record<string, 'gpu' | 'cpu'> = {};
  for (let k = 0; k < 4; k++) {
    const r = until(g, at, 200, t => {
      const l = look(t, 12100, { shared: 900, voice: 1.5, on });
      l.stages.hear!.slow = 9;
      return l;
    });
    if (!r) break;
    assert.notEqual(r.m.stage, 'hear');
    on[r.m.stage] = 'cpu';
    g.done(r.m, true, r.at);
    at = r.at + 2000;
  }
  assert.equal(on.hear, undefined);
});
test('a full card alone gives translation to the game after half a minute', () => {
  const g = new Governor({ ...NEED });
  const r = until(g, 0, 40, at => look(at, 12227 - 100))!;
  assert.deepEqual(r.m, { stage: 'translate', to: 'cpu', why: 'full' });
  assert.ok(r.at >= (RULES.fullFor - 1) * 2000);
});
test('back to the card once there has been room for a while, recognition first', () => {
  const g = new Governor({ ...NEED });
  const on = { hear: 'cpu', speak: 'cpu', translate: 'cpu' } as const;
  // room for recognition but not much more
  const r = until(g, 0, 60, at => look(at, 12227 - 3200, { on }))!;
  assert.deepEqual(r.m, { stage: 'hear', to: 'gpu', why: 'room' });
  assert.ok(r.at >= (RULES.roomFor - 1) * 2000);
  // too little room for anything: nothing comes back
  const h = new Governor({ ...NEED });
  assert.equal(
    until(h, 0, 300, at => look(at, 12227 - 2000, { on })),
    undefined,
  );
});
test('a game near the edge does not make a stage go back and forth', () => {
  const g = new Governor({ ...NEED });
  until(g, 0, 5, at => look(at, 9000));
  let at = 20e3,
    on: 'gpu' | 'cpu' = 'gpu';
  const moves: number[] = [];
  // the game alternately fills the card and leaves room, every 3 minutes, for two hours
  for (; at < 7200e3; at += 2000) {
    const busy = Math.floor(at / 180e3) % 2 === 0;
    const m = g.look(look(at, busy ? 12150 : 8000, { shared: busy ? 900 : 200, on: { translate: on } }));
    if (m && m.stage === 'translate') {
      g.done(m, true, at);
      on = m.to;
      moves.push(at);
    }
  }
  if (process.env.SHOW) console.log(moves.map(x => Math.round(x / 1000)));
  assert.ok(moves.length >= 2, 'it does follow the game');
  assert.ok(moves.length <= 12, `but not every time: ${moves.length} moves in two hours`);
  const gaps = moves.slice(1).map((x, i) => x - moves[i]);
  assert.ok(gaps.at(-1)! >= gaps[0], 'and waits longer the more it has to');
});
test('a stage the person put on the processor stays there', () => {
  const g = new Governor({ ...NEED }, new Set(['translate']));
  assert.equal(
    until(g, 0, 200, at => look(at, 4000, { on: { translate: 'cpu' } })),
    undefined,
  );
});
test('a failed move is not tried again at once', () => {
  const g = new Governor({ ...NEED });
  const on = { hear: 'cpu' } as const;
  const a = until(g, 0, 60, at => look(at, 4000, { on }))!;
  g.done(a.m, false, a.at);
  const b = until(g, a.at + 2000, 200, at => look(at, 4000, { on }))!;
  assert.ok(b.at - a.at >= RULES.dwellMs * 2 - 2000);
});
test('typeperf columns and a sample', () => {
  const h = [
    '(PDH-CSV 4.0)',
    '\\\\PC\\GPU Adapter Memory(luid_0x00000000_0x00012CD4_phys_0)\\Dedicated Usage',
    '\\\\PC\\GPU Adapter Memory(luid_0x00000000_0x000161C8_phys_0)\\Dedicated Usage',
    '\\\\PC\\GPU Process Memory(pid_49528_luid_0x00000000_0x00012CD4_phys_0)\\Dedicated Usage',
    '\\\\PC\\GPU Process Memory(pid_49528_luid_0x00000000_0x000161C8_phys_0)\\Dedicated Usage',
    '\\\\PC\\GPU Process Memory(pid_49528_luid_0x00000000_0x00012CD4_phys_0)\\Shared Usage',
  ];
  assert.deepEqual(column(h[3]), { pid: 49528, luid: 'luid_0x00000000_0x00012cd4', kind: 'dedicated' });
  const v = [
    '12/21/2026 08:56:18.155',
    String(7677 * 2 ** 20),
    String(2 * 2 ** 20),
    String(1856 * 2 ** 20),
    '118784',
    String(209 * 2 ** 20),
  ];
  const { sample, luid } = parse(h, v, 1);
  assert.equal(luid, 'luid_0x00000000_0x00012cd4');
  assert.equal(Math.round(sample.usedMB), 7677);
  assert.deepEqual(
    [...sample.procs].map(([p, x]) => [p, Math.round(x.dedicatedMB), Math.round(x.sharedMB)]),
    [[49528, 1856, 209]],
  );
  // nothing of ours on a card yet: the busiest adapter, where a game would be
  assert.equal(parse(h.slice(0, 3), v.slice(0, 3), 1).luid, 'luid_0x00000000_0x00012cd4');
});
