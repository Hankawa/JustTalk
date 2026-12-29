import type { Line } from '../net/interpreter.ts';
import type { CaptionLook } from './captions.ts';

export interface Overlay {
  on: boolean;
  mode: 'both' | 'source' | 'target';
  names: boolean;
  size: number;
  color: string;
  shade: number;
  x: number;
  y: number;
  display?: number;
  protect?: boolean;
}
export const defaultOverlay: Overlay = {
  on: false,
  protect: true,
  mode: 'both',
  names: true,
  size: 26,
  color: '#ffffff',
  shade: 55,
  x: 50,
  y: 92,
};
export interface Caption {
  name: string;
  hue: number;
  main: string;
  sub: string;
}
export interface Frame {
  style: Overlay;
  rows: Caption[];
  /** the caption look of settings → captions (0.7.6): font and weight; the size stays the overlay's own */
  look?: CaptionLook;
}
export interface Panel {
  id: number;
  label: string;
}
export interface OverlayBridge {
  show: (frame: Frame | null) => void;
  toggle: (fn: () => void) => () => void;
  shortcut: (active: boolean) => Promise<boolean>;
  displays: () => Promise<Panel[]>;
}

// Keep a short, non-replaying tail. A voice playback state change must not restart the reading clock.
export class Tail {
  private seen = new Map<string, { text: string; out?: string; live: boolean; until: number }>();
  update(
    lines: Line[],
    style: Overlay,
    now: number,
    person: (id: string) => { name: string; hue: number } | undefined,
    playing?: ReadonlySet<string>,
  ) {
    let anchor: Caption | undefined;
    const next: typeof this.seen = new Map(),
      rows: Caption[] = [];
    let wake = Infinity;
    for (const l of lines.slice(-12)) {
      const old = this.seen.get(l.key);
      const text = l.text.trim(),
        out = (l.out ?? l.preview?.text)?.trim();
      const duration = Math.min(12000, 4500 + Math.max(text.length, out?.length ?? 0) * 75);
      const until =
        old && old.text === text && old.out === out && old.live === l.live ? old.until : (old ? now : l.at) + duration;
      next.set(l.key, { text, out, live: l.live, until });
      const current = playing?.has(l.key) || l.parts?.some(x => playing?.has(`${l.who}:${x.uid}:${x.seq}`));
      if ((!current && until <= now) || !text || l.gone || l.nonverbal) continue;
      const speaker = person(l.who);
      if (!speaker) continue;
      const main = style.mode === 'source' ? text : out || (style.mode === 'target' ? '' : text);
      if (!main) continue;
      rows.push({
        name: style.names ? speaker.name : '',
        hue: speaker.hue,
        main,
        sub: style.mode === 'both' && out && out !== text ? text : '',
      });
      if (current) anchor = rows.at(-1);
      if (until > now) wake = Math.min(wake, until);
    }
    this.seen = next;
    const visible = rows.slice(-2);
    if (anchor && !visible.includes(anchor)) visible[0] = anchor;
    return { rows: visible, wake };
  }
}
