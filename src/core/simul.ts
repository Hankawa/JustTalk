// SPDX-License-Identifier: GPL-3.0-or-later OR LicenseRef-JustChat-Commercial
// Copyright (C) 2026 Hankawa. JustChat core technology, not under the project's Apache-2.0 licence: see src/core/README.md.
// Simultaneous interpretation (experimental, 0.7.8): the voice starts while the other person is still talking. A port of the low-latency lab's
// scheme v2.1, the one the owner tried with a real microphone (internal research, notes 2026-12-31): the speaker's captions arrive every 0.3 s;
// what two of them agree on is translated as a prefix; a piece of that translation is committed only when two passes agree on it; the voice
// starts after about six syllables and speaks the rest as it comes, at one speed per sentence, holding back so it never runs past the text.
// When the speaker finishes, the end is translated as a continuation of what was already said; a sentence not yet voiced is spoken from the
// ordinary whole-sentence translation instead. Pure logic: translation, voice and playback are injected.
import { LANG, type Lang } from '../shared/langs.ts';
import { spokenOffset } from '../net/continuation.ts';

export interface SimulAi {
  /** translation of `text` continuing `forced`, with the prefix adapter at weight `lora` */
  prefix(text: string, to: Lang, forced: string, lora: number): Promise<string>;
  /** a paced utterance: opens with `text`, more arrives through feed; resolves when its voice has ended */
  paced(r: { id: string; text: string; spk?: string }, onAudio: (pcm: Int16Array) => void): Promise<unknown>;
  feed(
    id: string,
    f: { text?: string; final?: boolean; allow?: number; stop?: boolean },
  ): Promise<{ step: number; nxt: number; eos: number } | undefined>;
}
export interface SimulIo {
  /** plays on this computer at a fixed speed; `null` ends the clip */
  play(who: string, clip: string, pcm: Int16Array | null, line: string, rate: number): void;
  backlog(who: string): number;
  trace?(e: Record<string, unknown>): void;
}
export interface SimulStart {
  key: string;
  who: string;
  line: string;
  /** order of this sentence among the person's sentences (uid, then seq) */ order: number;
  from: Lang;
  to: Lang;
  /** when the person started this sentence, ms (performance.now) */ t0: number;
  /** the voice to use, 1024 numbers in base64 */ spk?: string;
  /** use this voice at once, not only after a pause (withdrawn consent, a generic voice they chose, a learned voice that failed) */ now?: boolean;
  /** the lines of one utterance (one uid) share one chain: a later line continues the translation after what the earlier ones said, so a
   *  clause the recogniser settled early is neither cut short nor said twice */ chain?: string;
}

// ---- text: the lab's helpers (lab.py), word for word where they decide commits
const CJK = (l: Lang) => l === 'zh' || l === 'ja' || l === 'yue';
const LATIN = new Set<Lang>(['en', 'de', 'fr', 'es', 'ru']);
const FOREIGN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const PUNCT_END = /[,，。.!?！？;；:：—、]\s*$/u;
const segmenters = new Map<string, Intl.Segmenter>();
/** words with the punctuation and spaces that follow them */
export function units(t: string, l: Lang): string[] {
  if (!CJK(l)) return t.trim() ? (t.match(/\S+\s*/gu) ?? []) : [];
  let seg = segmenters.get(l);
  if (!seg) segmenters.set(l, (seg = new Intl.Segmenter(l === 'yue' ? 'zh' : l, { granularity: 'word' })));
  const out: string[] = [];
  for (const s of seg.segment(t)) {
    if (out.length && /^[\s\p{P}]+$/u.test(s.segment)) out[out.length - 1] += s.segment;
    else if (s.segment.trim() || out.length) {
      if (s.segment.trim()) out.push(s.segment);
      else out[out.length - 1] += s.segment;
    }
  }
  return out;
}
const key = (u: string) => u.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');
export function lcp(x: string[], y: string[]) {
  let i = 0;
  while (i < x.length && i < y.length && key(x[i]) === key(y[i]) && key(x[i]) !== '') i++;
  return i;
}
/** words, or letters in Chinese and Japanese */
export const speechUnitsOf = (t: string, l: Lang) =>
  CJK(l) ? (t.match(/\p{L}/gu) ?? []).length : t.split(/\s+/).filter(Boolean).length;
export function syllables(t: string, l: Lang) {
  if (CJK(l) || l === 'ko') return (t.match(/\p{L}/gu) ?? []).length;
  return (t.match(/[\w']+/gu) ?? []).reduce(
    (n, w) => n + Math.max(1, (w.toLowerCase().match(/[aeiouy]+/g) ?? []).length),
    0,
  );
}
const RATE: Partial<Record<Lang, number>> = { zh: 5.7, ja: 6.5, yue: 5.7 };
const stripEnd = (t: string) => t.replace(/[。．.!?！？…]+$/u, '');
const FUNC_EN = new Set(
  'a an the this that these those my your his her its our their some any to of in on at for with from by about as into onto over under after before and or but so if than because when while is are was were be been am do does did have has had will would can could should may might must not i you he she it we they me him us them who which what where how just very really also too more most gonna wanna gotta going want need got get make let every each few little like without through until since'.split(
    ' ',
  ),
);
const FUNC_ZH = new Set(
  '的 地 得 和 跟 与 在 把 被 给 对 从 向 是 这 那 这个 那个 一个 很 也 都 就 还 要 会 能 可以 如果 但是 因为 所以 而且 我 你 他 她 我们 你们 他们 不 没 再 不得不 想 能够 应该 必须 打算 准备 正在 刚 刚才 已经 一直 有点 点 些 一点 一些 几 去 来 拿 让 叫 帮 等 看 说 做 用 带 找 买 吃 喝'.split(
    ' ',
  ),
);
/** a word that waits for the next piece: it says little alone and binds to what follows */
export function isFunc(u: string, l: Lang) {
  if (l === 'zh') return FUNC_ZH.has(u.replace(/[\s\p{P}]/gu, ''));
  if (l === 'en') return FUNC_EN.has(key(u)) && !/\p{P}\s*$/u.test(u);
  return false;
}
/** the next unit belongs to the word before it, so a commit must not end just before it (Japanese: short particles and endings in kana) */
export function boundNext(u: string, l: Lang) {
  const w = u.replace(/[\s\p{P}]/gu, '');
  if (l === 'zh') return w.length === 1 && '样了的们吗呢吧着过子儿么啊呀嘛得地'.includes(w);
  if (l === 'ja') return /^\p{Script=Hiragana}{1,3}$/u.test(w);
  return false;
}
const spaced = (t: string, to: Lang) => (LATIN.has(to) ? t.replace(/([,.;:!?])(?=[^\W\d_])/gu, '$1 ') : t);

// ---- the scheme (lab.py SCHEMES['v2.1'])
export const V21 = {
  agree: 2,
  minsrc: 8,
  gate: true,
  startSyl: 6,
  rbN: 6,
  rbTmax: 1.0,
  pauseCap: 0.3,
  quiet: 0.6,
  quietGuard: 0.7,
  lagRate: 0.1,
  lead: 0.45,
  outbuf: 0.2,
  voiceHold: 1.5,
  /** seconds without a new caption or an end before a turn is voiced anyway, or its voice ended */ idle: 8,
};
const FRAME = 1920; // samples of one codec frame (80 ms at 24 kHz)
const CHUNK = FRAME * 2;

interface Turn extends SimulStart {
  hyps: string[][];
  vis: string;
  hist: string[][];
  said: string[];
  carry: string;
  chunks: string[];
  final: boolean;
  /** the speaker finished: the whole source and the ordinary translation of it */ end?: {
    src: string;
    text: Promise<string>;
  };
  mtBusy: boolean;
  mtDirty: boolean;
  started: boolean;
  cancelled: boolean;
  failed: boolean;
  voicedSec: number;
  done: Promise<boolean>;
  resolve: (voiced: boolean) => void;
  seen: number;
  /** the earlier lines of its utterance: their source and what was said for them; set before the first pass */ base?: {
    src: string;
    said: string;
  };
  /** resolves when the end of this line has been translated (or the line is gone) */ settled: Promise<void>;
  settle: () => void;
  /** the earlier line of the same chain */ after?: Promise<void>;
  heardAny: boolean;
}
interface Chain {
  src: string;
  said: string;
  tail: Promise<void>;
  dead: boolean;
  at: number;
}
const bare = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const joinText = (a: string, b: string, l: Lang) =>
  !a ? b : !b ? a : CJK(l) ? a + b : a.trimEnd() + ' ' + b.trimStart();
export class Simul {
  private ai: SimulAi;
  private io: SimulIo;
  private turns: Turn[] = [];
  private byKey = new Map<string, Turn>();
  private working = false;
  private wake?: () => void;
  private n = 0;
  /** per speaker: the voice last heard, and when it was last heard */
  private heard = new Map<string, { spk?: string; at: number }>();
  private chains = new Map<string, Chain>();
  now = () => performance.now();
  constructor(ai: SimulAi, io: SimulIo) {
    this.ai = ai;
    this.io = io;
  }
  has(k: string) {
    return this.byKey.has(k);
  }
  /** a turn of this line (speaker:uid:seq) waits or speaks */
  hasLine(line: string) {
    for (const k of this.byKey.keys()) if (k.startsWith(line + '>')) return true;
    return false;
  }
  /** turns waiting or speaking (for the interpreter: whether simultaneous voices are behind) */
  get pending() {
    return this.turns.length;
  }
  private turn(s: SimulStart): Turn {
    let t = this.byKey.get(s.key);
    if (t) return t;
    let resolve!: (v: boolean) => void, settle!: () => void;
    const done = new Promise<boolean>(r => (resolve = r)),
      settled = new Promise<void>(r => (settle = r));
    let after: Promise<void> | undefined;
    if (s.chain) {
      for (const [k, c] of this.chains) if (this.now() - c.at > 120000) this.chains.delete(k);
      const c = this.chains.get(s.chain);
      if (c && !c.dead) after = c.tail;
      if (!c) this.chains.set(s.chain, { src: '', said: '', tail: settled, dead: false, at: this.now() });
      else c.tail = settled;
    }
    t = {
      ...s,
      settled,
      settle,
      after,
      heardAny: false,
      hyps: [],
      vis: '',
      hist: [],
      said: [],
      carry: '',
      chunks: [],
      final: false,
      mtBusy: false,
      mtDirty: false,
      started: false,
      cancelled: false,
      failed: false,
      voicedSec: 0,
      done,
      resolve,
      seen: this.now(),
    };
    this.byKey.set(s.key, t);
    // a sentence goes after the earlier sentences of the same person that have not started yet
    const later = this.turns.findIndex(x => !x.started && x.who === s.who && x.order > s.order);
    if (later >= 0) this.turns.splice(later, 0, t);
    else this.turns.push(t);
    void this.work();
    return t;
  }
  /** A new caption of a sentence still being spoken. */
  partial(s: SimulStart, src: string) {
    const t = this.turn(s);
    if (t.end || t.cancelled) return;
    t.seen = this.now();
    const text = src.replace(/[\s\p{P}]+$/u, ''),
      us = CJK(t.from) ? [...text.replace(/\s/g, '')] : units(text, t.from),
      prev = t.hyps[t.hyps.length - 1] ?? [];
    const k = lcp(us, prev),
      vis = us.slice(0, k).join('').trim();
    t.hyps.push(us);
    if (t.hyps.length > 8) t.hyps.shift();
    if (vis.length > t.vis.length) {
      t.vis = vis;
      void this.translate(t);
    }
  }
  /** The speaker finished the sentence: `text` is its ordinary whole-sentence translation (also the caption). Resolves when its voice has
   *  ended: true when it was voiced here, false when the ordinary voice should speak it (nothing could be voiced simultaneously). */
  finish(s: SimulStart, src: string, text: Promise<string>): Promise<boolean> {
    const t = this.turn(s);
    if (!t.end && !t.cancelled) {
      t.end = { src, text };
      void this.translate(t);
    }
    return t.done;
  }
  cancel(match: (k: string) => boolean) {
    for (const t of [...this.turns])
      if (match(t.key)) {
        t.cancelled = true;
        this.drop(t);
        if (t.chain) {
          const c = this.chains.get(t.chain);
          if (c) c.dead = true; // what follows does not know what this line said: it starts afresh
        }
        t.settle();
        t.resolve(t.heardAny);
      }
    this.wake?.();
  }
  private drop(t: Turn) {
    this.byKey.delete(t.key);
    const i = this.turns.indexOf(t);
    if (i >= 0 && !t.started) this.turns.splice(i, 1);
  }
  // ---- translation passes
  private async translate(t: Turn) {
    if (t.mtBusy) {
      t.mtDirty = true;
      return;
    }
    t.mtBusy = true;
    try {
      if (t.chain && !t.base) {
        // the earlier line of this utterance first: its end decides what this one continues (never wait for a line that never ends)
        if (t.after) await Promise.race([t.after, new Promise(r => setTimeout(r, 6000))]);
        const c = this.chains.get(t.chain);
        t.base = c && !c.dead ? { src: c.src, said: c.said } : { src: '', said: '' };
        t.said = t.base.said ? units(t.base.said, t.to) : [];
      }
      do {
        t.mtDirty = false;
        if (t.cancelled) return;
        if (t.end) {
          await this.last(t);
          return;
        }
        await this.pass(t, t.vis);
      } while (t.mtDirty);
    } catch (e) {
      this.io.trace?.({ ev: 'simul-mt-fail', key: t.key, err: String((e as Error)?.message ?? e).slice(0, 120) });
      if (t.end && !t.final) {
        // the end could not be translated as a continuation: what was said stays said, the turn ends
        this.give(t, '', true);
        this.close(t, t.said.join(''));
      }
    } finally {
      t.mtBusy = false;
      if (t.mtDirty && !t.cancelled) void this.translate(t);
    }
  }
  /** One pass over what is stable so far (lab.py mt_pass, partial). */
  private async pass(t: Turn, vis: string) {
    const S = t.from,
      T = t.to;
    if (!vis) return;
    if (!t.said.length && speechUnitsOf(vis, S) < (CJK(S) ? V21.minsrc : Math.max(3, V21.minsrc >> 1))) return;
    const full = joinText(t.base?.src ?? '', vis, S);
    let out = await this.ai.prefix(full + (CJK(S) ? '……' : '...'), T, t.said.join('').trimEnd(), 1);
    if (t.cancelled || t.end) return;
    out = spaced(out.replace(/\s*(\.\.\.|…+)\s*$/u, ''), T);
    this.io.trace?.({ ev: 'simul-pass', key: t.key, n: t.hist.length + 1 });
    const u = units(stripEnd(out), T);
    if (u.length && !PUNCT_END.test(u[u.length - 1])) u.pop(); // the last word may still change
    t.hist.push(u);
    if (t.hist.length < V21.agree) return;
    const cur = t.hist[t.hist.length - 1];
    let k = lcp(t.hist[t.hist.length - 1], t.hist[t.hist.length - 2]);
    if (/[，。,.!?！？；;：:、]\s*$/u.test(vis)) {
      // the source ended a clause: what the translation has up to its own last punctuation may go
      let p = cur.length;
      while (p > 0 && !PUNCT_END.test(cur[p - 1])) p--;
      k = Math.max(k, p);
    }
    while (k > t.said.length && k < cur.length && boundNext(cur[k], T)) k--;
    if (LATIN.has(T))
      for (let i = t.said.length; i < k; i++)
        if (FOREIGN.test(cur[i])) {
          k = i;
          break;
        }
    if (k <= t.said.length) return;
    const cand = cur.slice(0, k),
      piece = cand.join('').slice(t.said.join('').length),
      comma = /[，,、;；:：—]\s*$/u.test(piece),
      nu = speechUnitsOf(piece, T);
    if (nu < (CJK(T) ? 2 : 1) && !(comma && nu >= (CJK(T) ? 3 : 2))) return;
    // a "continuation" that only repeats what was said (the source so far is behind what the earlier line already said) waits
    if (this.repeats(t.said.join(''), piece, T)) return;
    t.said = cand;
    this.commit(t, piece, false);
  }
  /** The end of the sentence (lab.py mt_pass, final): not voiced yet, the ordinary translation; otherwise a continuation of what was said. */
  private async last(t: Turn) {
    const end = t.end!,
      T = t.to;
    const base = t.base ?? { src: '', said: '' },
      src = joinText(base.src, end.src.trim(), t.from);
    // not voiced yet and the first line of its utterance: the ordinary translation; a later line continues after what the earlier ones said
    if (!t.started && !base.said) {
      const text = (await end.text).trim();
      if (t.cancelled) return;
      if (!t.started) {
        t.chunks = text ? [text] : [];
        t.carry = '';
        t.final = true;
        this.wake?.();
        this.close(t, joinText(base.said, text, T), src);
        return;
      }
    }
    const pre = t.said.join('').trimEnd();
    if (!end.src.trim()) {
      this.give(t, '', true);
      return this.close(t, pre, src);
    }
    let rest: string | undefined;
    for (let i = 0; i < 2 && rest === undefined && !t.cancelled; i++) {
      try {
        const fin = spaced(await this.ai.prefix(src, T, pre, 1), T);
        if (fin.startsWith(pre)) rest = fin.slice(pre.length);
      } catch {
        /* once more, then the ordinary translation */
      }
    }
    if (t.cancelled) return;
    if (rest === undefined) {
      // no continuation: the rest of the ordinary translation, where it starts with what was said
      const whole = (await end.text.catch(() => '')).trim(),
        own = t.said.join('').slice(base.said.length).trim(),
        at = own ? spokenOffset(whole, own) : 0;
      rest = at ? whole.slice(at) : own ? '' : whole;
      this.io.trace?.({ ev: 'simul-end-fallback', key: t.key, aligned: at > 0 });
    }
    if (LATIN.has(T) && rest && pre && !pre.endsWith(' ') && !rest.startsWith(' ') && /^[^\W\d_]/u.test(rest))
      rest = ' ' + rest;
    if (LATIN.has(T)) rest = rest.replace(new RegExp(FOREIGN.source + '+', 'gu'), '');
    // what was said already covered this line (the voice ran ahead of where the recogniser cut it): a "continuation" that only repeats it is dropped
    if (this.repeats(pre, rest, T)) rest = '';
    this.commit(t, rest.trim() ? rest : '', true);
    this.close(t, pre + rest, src);
  }
  /** a substantial stretch (not one short word) that was said already */
  private repeats(said: string, piece: string, l: Lang) {
    const b = bare(piece);
    return b.length >= (CJK(l) ? 4 : 10) && bare(said).includes(b);
  }
  /** The end of a line is known: the next line of its utterance continues after this one. Only this line is kept, not the whole utterance:
   *  in a long monologue (one utterance) the context would otherwise grow with every sentence, and with it every translation pass. */
  private close(t: Turn, said: string, src?: string) {
    if (t.chain) {
      const c = this.chains.get(t.chain);
      if (c && !c.dead) {
        const b = t.base ?? { src: '', said: '' },
          all = said.trim(),
          whole = (src ?? '').trim(),
          own = t.end?.src.trim() ?? '';
        c.src = own || (whole.startsWith(b.src) ? whole.slice(b.src.length).trim() : whole);
        c.said = b.said && all.startsWith(b.said) ? all.slice(b.said.length).trim() : all;
        c.at = this.now();
      }
    }
    t.settle();
  }
  private commit(t: Turn, piece: string, final: boolean) {
    const T = t.to;
    let u = units(t.carry + piece, T);
    t.carry = '';
    if (!final && V21.gate) {
      let h = u.length;
      while (h > 0 && isFunc(u[h - 1], T)) h--;
      t.carry = u.slice(h).join('');
      u = u.slice(0, h);
    }
    const text = u.join('');
    this.io.trace?.({ ev: 'simul-commit', key: t.key, final, chars: text.length });
    if (text.trim() || final) this.give(t, text, final);
  }
  private give(t: Turn, text: string, final: boolean) {
    if (text.trim()) t.chunks.push(text);
    if (final) t.final = true;
    this.wake?.();
  }
  // ---- the voice: one sentence at a time, in order
  /** a turn that may be voiced now: the first of its speaker's turns, with about six syllables there, complete, gone, or long silent */
  private ready(t: Turn) {
    return (
      t.cancelled ||
      t.final ||
      syllables(t.chunks.join(''), t.to) >= V21.startSyl ||
      this.now() - t.seen > V21.idle * 1000
    );
  }
  private async work() {
    if (this.working) return;
    this.working = true;
    try {
      while (this.turns.length) {
        // each person's sentences in their order; somebody else's sentence that is ready does not wait behind one that is not
        const firsts = this.turns.filter((x, i) => this.turns.findIndex(y => y.who === x.who) === i),
          t = firsts.find(x => this.ready(x));
        if (!t) {
          await new Promise<void>(r => {
            this.wake = r;
            setTimeout(r, 100);
          });
          continue;
        }
        const out = () => {
          const i = this.turns.indexOf(t);
          if (i >= 0) this.turns.splice(i, 1);
          if (this.byKey.get(t.key) === t) this.byKey.delete(t.key);
        };
        if (t.cancelled || (!t.final && !t.chunks.length) || (t.final && !t.chunks.join('').trim())) {
          // nothing to say (or the speaker went quiet without finishing): the ordinary voice decides
          out();
          if (!t.end) t.settle();
          t.resolve(false);
          continue;
        }
        t.started = true;
        try {
          await this.speak(t);
        } catch (e) {
          t.failed = true;
          this.io.trace?.({
            ev: 'simul-voice-fail',
            key: t.key,
            err: String((e as Error)?.message ?? e).slice(0, 120),
          });
        }
        out();
        // voiced when anything was heard: a voice that broke off is not repeated from the start by the ordinary one
        t.resolve(t.heardAny);
      }
    } finally {
      this.working = false;
    }
  }
  /** lab.py speak(): the paced voice with the v2.1 rules for releasing text, pauses, silence and its end */
  private async speak(t: Turn): Promise<boolean> {
    const T = t.to,
      rate = RATE[T] ?? 4.9,
      id = `simul-${++this.n}-${Math.random().toString(36).slice(2, 8)}`,
      clip = `simul:${t.key}`,
      LEAD = 0.24;
    let used = 0,
      free = -1,
      held: string[] = [],
      holdT = 0,
      firstWord = true;
    const sec = () => this.now() / 1000;
    const take = (): [string[], boolean] => {
      const ch = t.chunks.slice(used),
        fin = t.final;
      used = t.chunks.length;
      const out: string[] = [];
      for (const text of ch) {
        const idle = sec() + LEAD >= free;
        if ((!held.length && !idle) || V21.rbN <= 0) {
          out.push(text);
          free = Math.max(free, sec() + LEAD) + syllables(text, T) / rate;
          continue;
        }
        if (!held.length) holdT = sec();
        held.push(text);
      }
      if (held.length) {
        const n = syllables(held.join(''), T);
        if (
          n >= V21.rbN ||
          /\p{P}\s*$/u.test(held[held.length - 1]) ||
          (fin && used === t.chunks.length) ||
          sec() - holdT >= V21.rbTmax
        ) {
          const txt = held.join('');
          held = [];
          out.push(txt);
          free = Math.max(free, sec() + LEAD) + syllables(txt, T) / rate;
        }
      }
      return [out, fin && used === t.chunks.length && !held.length];
    };
    // as the voice model reads text: Chinese and Japanese without spaces, other languages word by word with their spaces
    const forVoice = (text: string) => {
      if (CJK(T)) return text.replace(/\s+/g, '');
      const w = text.trim().split(/\s+/).filter(Boolean);
      if (!w.length) return '';
      const s = (firstWord ? '' : ' ') + w.join(' ');
      firstWord = false;
      return s;
    };
    let [pieces, fin] = take();
    while (!pieces.length && !fin) {
      if (t.cancelled) return false;
      await new Promise(r => setTimeout(r, 20));
      [pieces, fin] = take();
    }
    const first = forVoice(pieces.join(''));
    if (!first) return false;
    let given = first;
    // one speed for the whole sentence: a little faster only when it starts far behind the speaker (lab: lag_rate)
    const lag0 = (this.now() - t.t0) / 1000,
      speed = lag0 > 3.5 ? Math.round((1 + Math.min(V21.lagRate, (lag0 - 3.5) * 0.05)) * 100) / 100 : 1;
    // the voice the listener already hears from this person, unless there was a pause long enough to change it (lab: voice_hold)
    const h = this.heard.get(t.who);
    let spk = t.spk;
    if (h && !t.now && h.spk !== spk && (this.io.backlog(t.who) > 0.05 || this.now() - h.at < V21.voiceHold * 1000))
      spk = h.spk;
    this.io.trace?.({ ev: 'simul-voice', key: t.key, lagMs: Math.round(lag0 * 1000), speed, held: spk !== t.spk });
    // the end of the text goes with the first feed, also when the text was complete from the start
    let finSent = false,
      nxt = 0,
      step = 0,
      eos = -1,
      got = 0,
      voiced = 0,
      heardAny = false,
      runSil = 0,
      started = false,
      stop = false,
      buf = new Int16Array(0),
      pending: Int16Array[] = [],
      startBuf: Int16Array[] = [],
      startLen = 0,
      tail: Float32Array[] = [],
      playedN = 0,
      quietPre = 0,
      quietPost = 0,
      atFin: number[] = [];
    const t1 = this.now();
    const push = (x: Int16Array) => {
      playedN += x.length;
      if (!started) {
        startBuf.push(x);
        startLen += x.length;
        if (startLen < V21.outbuf * 24000) return;
        started = true;
        for (const y of startBuf) this.io.play(t.who, clip, y, t.line, speed);
        startBuf = [];
        return;
      }
      this.io.play(t.who, clip, x, t.line, speed);
    };
    const voicedFrames = (x: Int16Array) => {
      let n = 0;
      for (let i = 0; i + FRAME <= x.length; i += FRAME) {
        let e = 0;
        for (let k = i; k < i + FRAME; k++) e += (x[k] / 32768) ** 2;
        if (Math.sqrt(e / FRAME) > 0.02) n++;
      }
      return n;
    };
    const chunk = (x: Int16Array) => {
      const nv = voicedFrames(x),
        textAhead = eos >= 0 || nxt - step > 2;
      voiced += nv;
      let played = true;
      if (nv === 0 && (!heardAny || finSent)) {
        pending.push(x); // silence before the first word, or after the text is complete: kept only if speech follows
        played = false;
      } else if (heardAny && nv === 0 && textAhead && runSil >= V21.pauseCap)
        played = false; // the listener need not wait through it
      else {
        if (heardAny) {
          const k = Math.round(V21.pauseCap / (CHUNK / 24000));
          for (const p of pending.slice(Math.max(0, pending.length - k))) push(p);
        } else if (nv > 0 && this.io.backlog(t.who) > 0) push(new Int16Array(Math.round(24000 * 0.2))); // a short pause between sentences
        pending = [];
        heardAny = t.heardAny = heardAny || nv > 0;
        if (nv === 0 && finSent) quietPost++;
        else if (nv === 0) quietPre++;
        push(x);
      }
      runSil = nv === 0 && played ? runSil + CHUNK / 24000 / speed : nv === 0 ? runSil : 0;
    };
    const onAudio = (pcm: Int16Array) => {
      got += pcm.length;
      const f = new Float32Array(pcm.length);
      for (let i = 0; i < pcm.length; i++) f[i] = pcm[i] / 32768;
      tail.push(f);
      if (tail.length > 64) tail.shift();
      const j = new Int16Array(buf.length + pcm.length);
      j.set(buf);
      j.set(pcm, buf.length);
      buf = j;
      while (buf.length >= CHUNK) {
        chunk(buf.subarray(0, CHUNK));
        buf = buf.slice(CHUNK);
      }
    };
    const quiet = (sec_: number) => {
      const need = Math.round(sec_ * 24000);
      let n = 0,
        e = 0;
      for (let i = tail.length - 1; i >= 0 && n < need; i--) {
        const x = tail[i];
        for (let k = x.length - 1; k >= 0 && n < need; k--, n++) e += x[k] * x[k];
      }
      return n >= need * 0.95 && Math.sqrt(e / Math.max(1, n)) < 0.01;
    };
    // feeding: more text, the end, how far ahead the voice may run, and when to stop
    let feeding = true;
    const feeder = (async () => {
      while (feeding) {
        await new Promise(r => setTimeout(r, 60));
        if (!feeding) break;
        const f: { text?: string; final?: boolean; allow?: number; stop?: boolean } = {};
        if (!finSent) {
          const [more, done] = take();
          const add = more.length ? forVoice(more.join('')) : '';
          if (add) {
            f.text = add;
            given += add;
          }
          // the end, or a speaker who went quiet without the sentence ever ending: end the voice with what was said
          if (done || (!t.end && this.now() - t.seen > V21.idle * 1000)) {
            f.final = finSent = true;
            atFin = [
              Math.round((this.now() - t1) / 10) / 100,
              Math.round((got / 24000) * 100) / 100,
              Math.round(this.io.backlog(t.who) * 100) / 100,
            ];
          }
        }
        const frames = Math.floor(got / FRAME);
        f.allow = finSent
          ? 100000 // the whole text is there: the voice may run ahead, so the next sentence starts without a gap
          : frames + Math.max(0, Math.ceil((V21.lead - this.io.backlog(t.who)) / 0.08));
        if (t.cancelled) f.stop = true;
        else if (eos >= 0 && frames - eos > Math.round(V21.quiet / 0.08) && frames > 20) {
          // the end of the text was read some time ago: stop at a long enough silence (v2.1: a pause, not the end, when far less was said)
          const expected = syllables(given, T) / rate,
            need = voiced * 0.08 < V21.quietGuard * expected ? 2.0 : V21.quiet;
          if (frames - eos > Math.round(need / 0.08) && quiet(need)) f.stop = true;
        }
        if (f.stop) stop = true;
        try {
          const r = await this.ai.feed(id, f);
          if (r) ({ step, nxt, eos } = r);
        } catch {
          /* the next round tries again */
        }
        if (stop) break;
      }
    })();
    try {
      await this.ai.paced({ id, text: first, spk }, onAudio);
    } finally {
      feeding = false;
      await feeder;
    }
    if (buf.length) chunk(buf);
    if (!started && startBuf.length) for (const y of startBuf) this.io.play(t.who, clip, y, t.line, speed);
    this.io.play(t.who, clip, null, t.line, speed);
    t.voicedSec = voiced * 0.08;
    this.heard.set(t.who, { spk, at: this.now() + this.io.backlog(t.who) * 1000 });
    this.io.trace?.({
      ev: 'simul-voice-end',
      key: t.key,
      voicedSec: Math.round(t.voicedSec * 100) / 100,
      // sent to the mixer, whose silence gate still trims pauses over 0.28 s (quiet made while waiting for text is not heard)
      sentSec: Math.round((playedN / 24000) * 100) / 100,
      quietSentSec: [quietPre, quietPost].map(n => Math.round(((n * CHUNK) / 24000) * 100) / 100),
      atFinal: atFin, // [seconds since the voice opened, seconds generated, listener backlog]
      expectedSec: Math.round((syllables(given, T) / rate) * 100) / 100,
      stopped: stop,
    });
    return heardAny;
  }
}
/** the languages simultaneous interpretation can listen to and speak in 0.7.8, and which voice model a listener needs */
export const SIMUL_LANGS: Lang[] = ['zh', 'en', 'ja'];
export const simulVariant = (hears: Lang): 'zhen' | 'ml' | undefined =>
  hears === 'zh' || hears === 'en' ? 'zhen' : hears === 'ja' ? 'ml' : undefined;
export const simulPair = (from: Lang | undefined, to: Lang) =>
  !!from && from !== to && SIMUL_LANGS.includes(from) && SIMUL_LANGS.includes(to) && !!LANG[to];
