// The in-game overlay (0.7.6, docs/research/46-game-overlay.md). Separate small windows over other programs, never code inside a game:
// pinned widgets (who is in the call and who speaks, the written chat) let mouse and keyboard through and never take the focus; a hotkey
// opens the interactive layer, where the widgets can be moved, resized and switched, messages written and the call controlled. The
// captions widget is the desktop caption window of 0.6.33 (shared/overlay.ts), unchanged.
import type { CaptionLook } from './captions.ts';

export interface HudWidget {
  /** shown over other programs while pinned */
  on: boolean;
  /** position as a share of the free room on the display, 0-100, like the caption window */
  x: number;
  y: number;
  /** 0.2-1 */
  opacity: number;
}
export interface Hud {
  on: boolean;
  /** `game`: widgets show while a full-screen program is in front (main/hud.ts asks capture.exe); `always`: during every call */
  when: 'game' | 'always';
  /** Electron accelerator that opens and closes the interactive layer */
  key: string;
  /** the display the overlay stands on; absent: the primary display, where games usually run */
  display?: number;
  voice: HudWidget & { show: 'always' | 'speaking'; names: 'always' | 'speaking' | 'never'; size: 's' | 'm' | 'l' };
  chat: HudWidget & { show: 'always' | 'new'; w: number; h: number };
}
export const HUD_KEY = 'Shift+`';
export const defaultHud: Hud = {
  // on unless the person turned it off (owner, 0.7.6 test); it only shows over full-screen programs, so it costs others nothing
  on: true,
  when: 'game',
  key: HUD_KEY,
  voice: { on: true, x: 1, y: 18, opacity: 0.92, show: 'always', names: 'always', size: 'm' },
  chat: { on: true, x: 1, y: 72, opacity: 0.9, show: 'new', w: 380, h: 240 },
};
const pct = (n: unknown, d: number) =>
  typeof n === 'number' && Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : d;
const op = (n: unknown, d: number) => (typeof n === 'number' && Number.isFinite(n) ? Math.min(1, Math.max(0.2, n)) : d);
/** Whatever is stored, a usable overlay setting: unknown values fall back to the defaults. */
export function normalHud(x: Partial<Hud> | undefined): Hud {
  const d = defaultHud,
    v = { ...d.voice, ...x?.voice },
    c = { ...d.chat, ...x?.chat };
  return {
    on: x?.on === undefined ? d.on : !!x.on,
    when: x?.when === 'always' ? 'always' : 'game',
    key: typeof x?.key === 'string' && x.key.trim() ? x.key : d.key,
    ...(typeof x?.display === 'number' ? { display: x.display } : {}),
    voice: {
      on: v.on !== false,
      x: pct(v.x, d.voice.x),
      y: pct(v.y, d.voice.y),
      opacity: op(v.opacity, d.voice.opacity),
      show: v.show === 'speaking' ? 'speaking' : 'always',
      names: v.names === 'speaking' || v.names === 'never' ? v.names : 'always',
      size: v.size === 's' || v.size === 'l' ? v.size : 'm',
    },
    chat: {
      on: c.on !== false,
      x: pct(c.x, d.chat.x),
      y: pct(c.y, d.chat.y),
      opacity: op(c.opacity, d.chat.opacity),
      show: c.show === 'always' ? 'always' : 'new',
      w: Math.round(Math.min(900, Math.max(240, Number(c.w) || d.chat.w))),
      h: Math.round(Math.min(800, Math.max(120, Number(c.h) || d.chat.h))),
    },
  };
}

/** One person as the overlay shows them. `face` is markup the main window rendered from its own Face component (React escapes it). */
export interface HudPerson {
  id: string;
  name: string;
  hue: number;
  face: string;
  talking: boolean;
  muted: boolean;
  me?: boolean;
}
/** One written message: what I read (the translation when there is one) and, smaller, what was written. */
export interface HudMsg {
  key: string;
  name: string;
  hue: number;
  text: string;
  sub?: string;
  at: number;
  mine?: boolean;
}
/** Everything the overlay windows draw. Sent only while a call is on and the overlay is switched on. */
export interface HudFrame {
  hud: Hud;
  call: { name: string; muted: boolean; aloud: boolean; cc: boolean; ptt: boolean; canWrite: boolean };
  people: HudPerson[];
  chat: HudMsg[];
  /** the current captions, for the caption box in the interactive layer */
  captions: { name: string; hue: number; text: string }[];
  /** where the caption window stands, to draw its box in the interactive layer */
  cc: { on: boolean; x: number; y: number; size: number };
  look?: CaptionLook;
  /** the interface texts the overlay needs, in the interface language */
  t: Record<string, string>;
  /** the interface language, for lang= and number formats */
  lang: string;
  /** keep the overlay out of recordings and shared screens, as the caption window (settings → captions) */
  protect?: boolean;
  now: number;
}
/** What the interactive layer asks of the main window. */
export type HudAct =
  | { k: 'mute' }
  | { k: 'aloud' }
  | { k: 'cc' }
  | { k: 'leave' }
  | { k: 'open' }
  | { k: 'close' }
  | { k: 'send'; text: string }
  | { k: 'hud'; hud: Partial<Hud> }
  | { k: 'ccMove'; x: number; y: number };
export type HudWin = 'voice' | 'chat' | 'hub';
export interface HudBridge {
  frame: (f: HudFrame | null) => void;
  acts: (fn: (a: HudAct) => void) => () => void;
  /** register the hotkey while a call is on; false when another program has it */
  shortcut: (key: string | null) => Promise<boolean>;
  /** what the hub did with focus; true while it is open */
  open: (fn: (open: boolean) => void) => () => void;
  /** open or close the interactive layer from the main window (settings → overlay) */
  toggle: () => void;
  /** the hotkey was wanted and another program has it */
  busy: (fn: () => void) => () => void;
}

/** The written messages worth showing: the latest, and in `new` mode only for a while after they came. */
export function recentChat(all: HudMsg[], show: 'always' | 'new', now: number, max = 6, keep = 20000): HudMsg[] {
  const l = all.slice(-max);
  return show === 'always' ? l : l.filter(m => now - m.at < keep);
}
/** Who the voice widget lists: everybody, or only who speaks right now. */
export function shownPeople(people: HudPerson[], show: 'always' | 'speaking'): HudPerson[] {
  return show === 'always' ? people : people.filter(p => p.talking);
}

const CODES: Record<string, string> = {
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Space: 'Space',
  Tab: 'Tab',
  Insert: 'Insert',
  Delete: 'Delete',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
};
/** A key press as an Electron accelerator; undefined while only modifiers are held, or for a plain key that would block typing. */
export function accelerator(e: {
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}): string | undefined {
  const k =
    /^Key([A-Z])$/.exec(e.code)?.[1] ??
    /^Digit(\d)$/.exec(e.code)?.[1] ??
    /^(F\d{1,2})$/.exec(e.code)?.[1] ??
    CODES[e.code];
  if (!k) return undefined;
  const mods = [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super'].filter(
    Boolean,
  ) as string[];
  if (!mods.length && !/^F\d/.test(k)) return undefined;
  return [...mods, k].join('+');
}
