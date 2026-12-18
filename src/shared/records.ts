// Transcripts of calls that somebody chose to keep: what was said and what it became, on this computer or in this browser only. Nothing here
// ever leaves it; the others in the call are told while it is kept (renderer/app.ts, keepCall).
import type { Lang } from './langs.ts';

export interface RecLine {
  at: number;
  /** who said or wrote it, and their name at the time */ who: string;
  name: string;
  text: string;
  lang?: Lang;
  /** what it became for the one who kept the transcript */ out?: string;
  outLang?: Lang;
  /** written in the call's chat, not said */ typed?: boolean;
}
export interface CallRecord {
  id: string;
  at: number;
  end: number;
  /** the call's name: a group and channel, a room, or a friend */ place: string;
  kind: 'friend' | 'group' | 'room';
  people: string[];
  lines: RecLine[];
}
export type RecordHead = Omit<CallRecord, 'lines'> & { n: number };
export const validRecordId = (id: unknown): id is string => typeof id === 'string' && /^[0-9a-z]{8,32}$/i.test(id);
/** A record from storage, checked: whatever is wrong is left out rather than failing the whole list. */
export function readRecord(r: any): CallRecord | undefined {
  if (!r || typeof r !== 'object' || !validRecordId(r.id) || !Array.isArray(r.lines)) return undefined;
  const str = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '');
  return {
    id: r.id,
    at: +r.at || 0,
    end: +r.end || +r.at || 0,
    place: str(r.place, 200),
    kind: r.kind === 'friend' || r.kind === 'group' ? r.kind : 'room',
    people: Array.isArray(r.people) ? r.people.map((p: unknown) => str(p, 80)).slice(0, 50) : [],
    lines: r.lines
      .filter((l: any) => l && typeof l.text === 'string')
      .map((l: any) => ({
        at: +l.at || 0,
        who: str(l.who, 80),
        name: str(l.name, 80),
        text: str(l.text, 4000),
        ...(typeof l.lang === 'string' ? { lang: l.lang } : {}),
        ...(typeof l.out === 'string' ? { out: str(l.out, 4000) } : {}),
        ...(typeof l.outLang === 'string' ? { outLang: l.outLang } : {}),
        ...(l.typed ? { typed: true } : {}),
      })),
  };
}
export const headOf = (r: CallRecord): RecordHead => {
  const { lines, ...h } = r;
  return { ...h, n: lines.length };
};
/** As plain text, to save or copy: time, name, what was said, and below it what it became. */
export function recordText(r: CallRecord, fmt: (at: number) => string): string {
  const head = `${r.place}\n${fmt(r.at)} – ${fmt(r.end)}\n${r.people.join(', ')}\n`;
  return (
    head +
    '\n' +
    r.lines
      .map(l => `[${fmt(l.at)}] ${l.name}: ${l.text}${l.out && l.out !== l.text ? `\n    → ${l.out}` : ''}`)
      .join('\n')
  );
}
