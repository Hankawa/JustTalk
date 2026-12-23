import type { Lang } from '../shared/langs.ts';

// A punctuation mark at the end of a partial is usually supplied by ASR itself.
// Require words *after* the break on both sides, in two growing revisions.
const stop = /[。！？!?؟।]|(?<![\d.])\.(?=\s)/u;
const clause = /[，,;；،؛:：、](?!\p{N})/u;
const letters = (s: string) => s.match(/\p{L}/gu)?.length ?? 0;
function boundary(s: string, lang: Lang, source: boolean) {
  const hard = stop.exec(s);
  let soft = clause.exec(s);
  if (source || lang === 'ko') {
    const link =
      lang === 'ko'
        ? /(?:는데|지만|어서|아서|와서|해서|니까|다가)(?=\s)/u
        : lang === 'ja'
          ? /(?:けど|ので|から|のに|ですが)(?=[、\p{L}])/u
          : undefined;
    const word = link?.exec(s);
    if (word && (!soft || word.index < soft.index)) soft = word;
  }
  if (lang === 'th' && !soft) soft = /\s+(?=แต่|เพราะ|ดังนั้น|แล้ว|เลย|ก็|เขา|เรา|ฉัน|มัน|คุณ)/u.exec(s);
  const cut = hard && (!soft || hard.index <= soft.index) ? hard : soft;
  if (!cut) return;
  const head = s.slice(0, cut.index + cut[0].length),
    rest = s.slice(head.length).trim();
  // A short completed event can carry more information than a long topic.
  const complete = !source && lang === 'zh' && /^\p{Script=Han}{2}了[，。]$/u.test(head);
  if (!letters(rest) || (!complete && letters(head) < 4) || head.length > 100 || /\p{N}|\.\.|…/u.test(head)) return;
  if (cut === hard && head.endsWith('.') && /(?:\b\p{L}|mr|mrs|dr|prof|etc)\.$/iu.test(head)) return;
  return { head, hard: cut === hard, question: /[?？؟]$/u.test(head) };
}
// Repeated rewrites at the same source boundary make one identical pair
// weak evidence. Count distinct wordings, not punctuation at the live end.
export class ClauseHistory {
  last?: Revision;
  private source = '';
  private wording = '';
  private changes = 0;
  private streak = 0;
  // A rewrite invalidates agreement, not evidence that this clause is unstable.
  invalidate() {
    this.last = undefined;
    this.streak = 0;
  }
  observe(r: Revision) {
    const old = this.last;
    this.last = r;
    // Fold case only for remembering instability, never to approve a match.
    const src = boundary(r.src, r.from, true)?.head.toLowerCase();
    const dst = boundary(r.text, r.to, false)?.head;
    if (!src || !dst) return old;
    if (this.source !== src) {
      this.source = src;
      this.changes = this.streak = 0;
      this.wording = dst;
    }
    if (dst !== this.wording) {
      this.changes++;
      this.wording = dst;
      this.streak = 0;
    }
    if (old?.src !== r.src) this.streak++;
    return this.changes > 0 && this.streak < 3 ? undefined : old;
  }
}
export interface Revision {
  src: string;
  text: string;
  from: Lang;
  to: Lang;
}
// A Korean connective ends in a letter, not punctuation. A changed ending
// inside the same word is not a continuation, even in the final translation.
export function followsHead(text: string, head: string) {
  return text.startsWith(head) && !(/\p{L}$/u.test(head) && /^[\p{L}\p{M}\p{N}]/u.test(text.slice(head.length)));
}
// A declarative break can change when the translator sees the whole line.
// Match at a real break on both sides, never across changed words or a question.
export function spokenOffset(text: string, head: string) {
  if (followsHead(text, head)) return head.length;
  const separator = /[，,;；。.]$/u;
  if (!separator.test(head) || /[.\p{N}]$/u.test(head.slice(0, -1))) return 0;
  const body = head.slice(0, -1);
  if (!text.startsWith(body)) return 0;
  const rest = text.slice(body.length);
  if (!rest) return body.length;
  if (!separator.test(rest[0]) || /^[.](?!\s|$)|^.[.!?！？…\p{N}]/u.test(rest)) return 0;
  return head.length;
}
// Once a clause has actually gone out, align later revisions only after
// the two confirmed boundaries. Never synthesize an overlapping span.
export function nextSpan(a: Revision | undefined, b: Revision, source = '', spoken = '') {
  if (!a || ![a, b].every(x => x.src.startsWith(source) && followsHead(x.text, spoken))) return;
  const rest = (x: Revision) => ({
    ...x,
    src: x.src.slice(source.length).trimStart(),
    text: x.text.slice(spoken.length).trimStart(),
  });
  const left = rest(a),
    right = rest(b),
    head = continuousHead(left, right);
  if (!head) return;
  const cut = boundary(left.src, left.from, true)!;
  return {
    head,
    source: b.src.slice(0, b.src.length - right.src.length + cut.head.length),
    spoken: b.text.slice(0, b.text.length - right.text.length + head.length),
  };
}
export function continuousHead(a: Revision | undefined, b: Revision) {
  if (
    !a ||
    b.from === 'vi' ||
    b.to === 'vi' ||
    a.from !== b.from ||
    a.to !== b.to ||
    b.src === a.src ||
    !b.src.startsWith(a.src.replace(/[.。!?！？؟।]+$/u, '').trimEnd())
  )
    return;
  const s = boundary(a.src, a.from, true),
    t = boundary(a.text, a.to, false);
  if (
    !s ||
    !t ||
    s.question !== t.question ||
    s.hard !== t.hard ||
    !followsHead(b.text, t.head) ||
    !letters(b.src.slice(a.src.replace(/[.。!?！？؟।]+$/u, '').trimEnd().length)) ||
    !letters(b.text.slice(t.head.length))
  )
    return;
  // Japanese and Korean sentence endings often acquire a register marker in
  // the final translation. A connective is safer than a provisional full stop.
  if (t.hard && (a.to === 'ja' || a.to === 'ko')) return;
  if (!s.hard) {
    // The words before a comma may agree while the relation to what follows
    // is still changing. Let the next revision confirm that turn of thought.
    if (a.to === 'zh') {
      const link = (text: string) =>
        text
          .slice(t.head.length)
          .trimStart()
          .match(/^(?:但|却|可是|不过|所以|于是|因此|因为|然后|而且|如果|除非)/u)?.[0];
      const first = link(a.text);
      if (first !== link(b.text)) return;
      // A bare conjunction isn't yet evidence of how the clause continues.
      if (first && !letters(a.text.slice(t.head.length).trimStart().slice(first.length))) return;
    }
    // Prefer linked clauses over introductory phrases and enumerations.
    if (a.from === 'en' && !/^\s*(?:and|but|so|because|then|yet|or)\b/iu.test(a.src.slice(s.head.length))) return;
    if (
      a.from === 'zh' &&
      !/^\s*(?:所以|因此|于是|因为|而且|并且|后来|然后|结果|但是|可是|不过)/u.test(a.src.slice(s.head.length))
    )
      return;
    // A conditional, contrast or still-open negation can reverse the meaning.
    if (
      /^(?:if|unless|although|si|wenn|se|если|jika|kalau|nếu|ถ้า|如果|要是|虽然|假如|もし|만약)(?:\b|(?=[^a-z]))/iu.test(
        s.head,
      ) ||
      /ない|ません|なかった|아니|않|못|없|다면|たら|なら|場合|\b(?:not|never|no|ne|nicht|kein|не|нет|não|non)\b/iu.test(
        s.head.replace(/(?:なきゃ|なければ|なくては)いけない(?=から|ので)/gu, ''),
      )
    )
      return;
    if (
      (a.from === 'ja' || a.from === 'ko') &&
      !/(?:けど|ので|から|のに|ですが|는데|지만|어서|아서|와서|해서|니까|다가)[、,]?$/u.test(s.head)
    )
      return;
  }
  return t.head;
}
