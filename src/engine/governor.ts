// Which device each stage should be on while the engine runs, from what the graphics card and the stages are doing. Only this computer's own
// processor and graphics card; never another computer (AGENTS.md 6). Decides; engine.ts moves, without breaking what is being said.
//
// A game that arrives takes graphics memory. When the card is full, Windows moves somebody's memory out to main memory, and work on it gets ten
// times slower (docs/research/4-latency.md): that is when a stage goes to the processor, translation first (it costs least there). A stage that is
// on the processor, because the card was full when the engine started or because a game came, goes back once there has been room for it for a
// while. One move at a time, a pause after each, and a stage that had to leave again soon after coming back waits twice as long the next time,
// so that a game that keeps its memory near the edge does not make the engine go back and forth. docs/research/37-games.md
import type { Stage } from '../shared/catalog.ts';
export type Where = 'gpu' | 'cpu';
export interface StageNow {
  on: Where;
  /** from the sampler, on the graphics card only */
  dedicatedMB?: number;
  sharedMB?: number;
  /** how much slower than its own normal it has been lately (1 = as usual); recognition time, or the voice's real-time factor */
  slow?: number;
}
export interface Look {
  at: number;
  totalMB: number;
  usedMB: number;
  stages: Partial<Record<Stage, StageNow>>;
}
export interface Move {
  stage: Stage;
  to: Where;
  why: 'moved-out' | 'full' | 'room';
}
export const RULES = {
  /** samples are two seconds apart */
  evictedFor: 3,
  /** a full card alone (nothing of ours moved out yet) for this long gives translation to the processor, which leaves the game its memory.
   *  Windows keeps the models and moves the game's memory out instead (a game beside the engine fell from 90 to 45 frames), and the card never
   *  looks fuller than about 0.6 GB below its size: "full" is less than 0.9 GB left (research 37) */
  fullFor: 15,
  fullMB: 900,
  /** moved out: this much more of a server in main memory than when it was settled, or this share of it gone from the card */
  sharedGrowMB: 300,
  dedicatedLeft: 0.7,
  /** back to the card: room for the stage and this much more, for this many samples */
  roomMB: 1200,
  roomFor: 23,
  /** after any move, look at the result before the next one */
  settleMs: 20e3,
  /** a stage stays where it was moved at least this long; doubled when it has to leave the card again within `flapMs` of coming back */
  dwellMs: 120e3,
  maxDwellMs: 1800e3,
  flapMs: 600e3,
  /** the voice and recognition leave the card only when they really are slow there; the processor beside a game is no better for them otherwise */
  slowVoice: 0.9,
  slowEar: 2.5,
};
export class Governor {
  private evicted: Partial<Record<Stage, number>> = {};
  private base: Partial<Record<Stage, { ded: number; sh: number; n: number }>> = {};
  /** the last `fullFor` samples: was the card full */
  private full: boolean[] = [];
  private room: Partial<Record<Stage, number>> = {};
  private last = 0;
  private moved: Partial<Record<Stage, { at: number; to: Where }>> = {};
  private dwell: Partial<Record<Stage, number>> = {};
  private need: Partial<Record<Stage, number>>;
  private fixed: Set<Stage>;
  private stay: Set<Stage>;
  /** `need`: graphics memory each stage takes on the card; `fixed`: stages the person put somewhere, never moved; `stay`: stages that may come to
   *  the card but never leave it (no model that keeps up on the processor) */
  constructor(need: Partial<Record<Stage, number>>, fixed: Set<Stage> = new Set(), stay: Set<Stage> = new Set()) {
    this.need = need;
    this.fixed = fixed;
    this.stay = stay;
  }
  setNeed(s: Stage, mb: number) {
    this.need[s] = mb;
  }
  /** A move happened (or failed: then nothing changed, and it is not tried again before its dwell is over). */
  done(m: Move, ok: boolean, at: number) {
    this.last = at;
    const d = this.dwell[m.stage] ?? RULES.dwellMs,
      before = this.moved[m.stage];
    // leaving the card again soon after coming back: wait longer before the next try
    this.dwell[m.stage] =
      m.to === 'cpu' && before?.to === 'gpu' && at - before.at < RULES.flapMs ? Math.min(RULES.maxDwellMs, d * 2) : d;
    if (!ok) this.dwell[m.stage] = Math.min(RULES.maxDwellMs, d * 2);
    this.moved[m.stage] = { at, to: ok ? m.to : m.to === 'gpu' ? 'cpu' : 'gpu' };
    delete this.base[m.stage];
    delete this.evicted[m.stage];
    this.room = {};
    this.full = [];
  }
  private mayMove(s: Stage, at: number) {
    const m = this.moved[s];
    return !this.fixed.has(s) && (!m || at - m.at >= (this.dwell[s] ?? RULES.dwellMs));
  }
  look(l: Look): Move | undefined {
    const free = l.totalMB - l.usedMB;
    if (!Number.isFinite(free)) return;
    let movedOut = false;
    for (const [s, n] of Object.entries(l.stages) as [Stage, StageNow][]) {
      if (n.on !== 'gpu' || n.dedicatedMB === undefined || n.sharedMB === undefined) continue;
      // its own normal: the most it held on the card and the least it had out, over its first samples after a start or a move
      const b = this.base[s];
      if (!b || b.n < 3) {
        this.base[s] = {
          ded: Math.max(b?.ded ?? 0, n.dedicatedMB),
          sh: Math.min(b?.sh ?? Infinity, n.sharedMB),
          n: (b?.n ?? 0) + 1,
        };
        continue;
      }
      const out = n.sharedMB - b.sh > RULES.sharedGrowMB || n.dedicatedMB < b.ded * RULES.dedicatedLeft;
      this.evicted[s] = out ? (this.evicted[s] ?? 0) + 1 : 0;
      if (this.evicted[s]! >= RULES.evictedFor) movedOut = true;
    }
    // a game's use swings by a few hundred MB every half minute: full most of the time is full
    this.full.push(free < RULES.fullMB);
    if (this.full.length > RULES.fullFor) this.full.shift();
    const full = this.full.length === RULES.fullFor && this.full.filter(Boolean).length >= RULES.fullFor * 0.8;
    for (const s of ['hear', 'speak', 'translate'] as Stage[])
      this.room[s] =
        l.stages[s]?.on === 'cpu' && free >= (this.need[s] ?? Infinity) + RULES.roomMB ? (this.room[s] ?? 0) + 1 : 0;
    if (l.at - this.last < RULES.settleMs) return;
    if (movedOut || full) {
      const why = movedOut ? 'moved-out' : 'full';
      // translation costs least on the processor; the voice and recognition only go when they are slow on the card as it is now
      const order: [Stage, boolean][] = [
        ['translate', true],
        ['speak', movedOut && (l.stages.speak?.slow ?? 0) > RULES.slowVoice],
        ['hear', movedOut && (l.stages.hear?.slow ?? 0) > RULES.slowEar],
      ];
      for (const [s, ok] of order)
        if (ok && l.stages[s]?.on === 'gpu' && !this.stay.has(s) && this.mayMove(s, l.at))
          return { stage: s, to: 'cpu', why };
      return;
    }
    // back to the card in the order that gains most
    for (const s of ['hear', 'speak', 'translate'] as Stage[])
      if ((this.room[s] ?? 0) >= RULES.roomFor && this.mayMove(s, l.at)) return { stage: s, to: 'gpu', why: 'room' };
  }
}
