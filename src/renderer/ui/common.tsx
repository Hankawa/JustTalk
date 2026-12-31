// Building blocks shared by every screen.
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { app } from '../app.ts';
import { jt } from '../engine-client.ts';
import { makeT, type TFn } from '../i18n.ts';

export const useApp = () => useSyncExternalStore(app.subscribe, app.get);
export const useT = (): TFn => makeT(useApp().set.ui);
/** On a phone, focusing a field opens the keyboard over half the screen: only when somebody touches it. */
export const EAGER = !matchMedia('(pointer: coarse)').matches;
/** Who may use my voice. A browser cannot speak itself, so "only this computer" would mean nobody there. */
export const VOICES = jt.web ? (['all', 'none'] as const) : (['all', 'self', 'none'] as const);
export const GB = (n: number) => (n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : Math.max(0, Math.round(n / 1e6)) + ' MB');
/** Any size, small ones too: a speed under a megabyte a second is not 0 MB. */
export const bytes = (n: number) =>
  n >= 1e9
    ? (n / 1e9).toFixed(1) + ' GB'
    : n >= 1e7
      ? Math.round(n / 1e6) + ' MB'
      : n >= 1e6
        ? (n / 1e6).toFixed(1) + ' MB'
        : n >= 1e3
          ? Math.round(n / 1e3) + ' KB'
          : Math.max(0, Math.round(n)) + ' B';

const PATHS: Record<string, string> = {
  home: 'M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z',
  mic: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3ZM6 11a6 6 0 0 0 12 0M12 17v4',
  micoff: 'M4 4l16 16M9 6a3 3 0 0 1 6 0v4m0 3.5A3 3 0 0 1 9 11M6 11a6 6 0 0 0 9.5 4.9M18 11a6 6 0 0 1-.5 2.4M12 17v4',
  phone: 'M6 3h3l2 5-2.500 1.500a11 11 0 0 0 6 6L16 13l5 2v3a3 3 0 0 1-3 3A15 15 0 0 1 3 6a3 3 0 0 1 3-3Z',
  wave: 'M4 10v4M8 7v10M12 4v16M16 8v8M20 10v4',
  chat: 'M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-5 4v-4H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z',
  gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM19.400 14.600l1.800 1.400-1.900 3.300-2.100-.900a7.500 7.500 0 0 1-1.800 1L15 21.700h-3.900l-.400-2.300a7.500 7.500 0 0 1-1.800-1l-2.100.900-1.900-3.300 1.800-1.400a7.600 7.600 0 0 1 0-2.200L4.900 11l1.900-3.300 2.100.900a7.500 7.500 0 0 1 1.800-1l.400-2.300H15l.400 2.300a7.500 7.500 0 0 1 1.800 1l2.100-.900L21.200 11l-1.800 1.400a7.600 7.600 0 0 1 0 2.200Z',
  plus: 'M12 5v14M5 12h14',
  userplus: 'M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM3 21a7 7 0 0 1 14 0M19 8v6M16 11h6',
  people:
    'M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7ZM2.500 20a6.500 6.500 0 0 1 13 0M16 4.500a3.500 3.500 0 0 1 0 6.300M18 14.500a6.500 6.500 0 0 1 3.500 5.500',
  door: 'M14 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M4 12h11M11 8l4 4-4 4',
  file: 'M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM14 3v5h5',
  clip: 'M20 11.500 12.500 19a5 5 0 0 1-7-7L13 4.500a3.300 3.300 0 0 1 4.700 4.700l-7.400 7.400a1.700 1.700 0 0 1-2.400-2.400L14.500 7.600',
  copy: 'M10 9h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1ZM5 15H4V5a1 1 0 0 1 1-1h10v1',
  play: 'M8 5.500l10 6.500-10 6.500z',
  send: 'M4 12 20 4l-5 16-4-6.500zM11 13.500 20 4',
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  x: 'M6 6l12 12M18 6 6 18',
  check: 'M5 12.500 10 17 19 7',
  link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
  speakoff: 'M4 9v6h4l5 4V5L8 9H4ZM16 10l5 5M21 10l-5 5',
  speak: 'M4 9v6h4l5 4V5L8 9H4ZM16 9a4 4 0 0 1 0 6M18.500 6.500a8 8 0 0 1 0 11',
  cc: 'M4 6h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1ZM7 14h4M14 14h3M7 10.500h2M12 10.500h5',
  note: 'M6 4h12a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM8.500 9h7M8.500 13h7M8.500 17h4',
  pen: 'M4 20l1-4L16 5l3 3L8 19l-4 1Z',
  camera:
    'M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1ZM12 10a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7Z',
  image:
    'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM3 16l5-5 4 4 3-3 6 6M15.500 9.500v.500',
  smile: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM8.500 14.500q3.500 4 7 0M9 9.500v.500M15 9.500v.500',
  dice: 'M4 12a8 8 0 0 1 14-5l2 2M20 4v5h-5M20 12a8 8 0 0 1-14 5l-2-2M4 20v-5h5',
  bell: 'M6 17V11a6 6 0 0 1 12 0v6l1.500 1.500h-15zM10 21h4',
  belloff: 'M4 4l16 16M8 6.500A6 6 0 0 1 18 11v4M6 11v6l-1.500 1.500H17M10 21h4',
  down: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  side: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM15 5v14',
  alert: 'M12 4 2.500 20h19zM12 10v4.500M12 17v.500',
  screen: 'M4 5h16a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM9 20h6M12 16v4',
  popout: 'M13 5h6v6M19 5l-8 8M16 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1h4',
  min: 'M5 12h14',
  pad: 'M6 10h4M8 8v4M15 11h.01M18 9.5h.01M7.5 5h9a4.5 4.5 0 0 1 4.4 3.6l1 5.2a2.9 2.9 0 0 1-5 2.5L15.5 15h-7l-1.4 1.3a2.9 2.9 0 0 1-5-2.5l1-5.2A4.5 4.5 0 0 1 7.5 5Z',
  pip: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM13 12h5v4h-5z',
  rows: 'M4 4h16a1 1 0 0 1 1 1v6H3V5a1 1 0 0 1 1-1ZM3 13h18v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z',
  up: 'M12 19V6M6 11l6-6 6 6',
  dn: 'M12 5v13M6 13l6 6 6-6',
  lower: 'M12 5v13M6 13l6 6 6-6',
  chev: 'M7 10l5 5 5-5',
  max: 'M6 6h12v12H6z',
  /** full screen and back: the corners of a screen, so it is never taken for a stop button */
  expand: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  shrink: 'M9 4v5H4M15 4v5h5M20 15h-5v5M4 15h5v5',
  eye: 'M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12ZM12 9.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5Z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.500 21a7.500 7.500 0 0 1 15 0',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18',
  headset: 'M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v6H5a1 1 0 0 1-1-1zM20 14h-3v6h2a1 1 0 0 0 1-1z',
  chip: 'M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4',
  lock: 'M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3',
  key: 'M8 19a4.5 4.5 0 1 1 3.2-7.7A4.5 4.5 0 0 1 8 19ZM11.2 11.3 20 2.5M16 6.5l3 3M18 4.5l2 2',
  mail: 'M4 6h16v12H4zM4 7l8 6 8-6',
  idcard:
    'M4 6h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1ZM8.500 12.500a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM5.500 15.500a3.200 3.200 0 0 1 6 0M14.500 10h4M14.500 14h4',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 11v5.500M12 7.500v.500',
  ask: 'M10 3.5c.7 3.8 2.7 5.8 6.5 6.5-3.8.7-5.8 2.7-6.5 6.5-.7-3.8-2.7-5.8-6.5-6.5 3.8-.7 5.8-2.7 6.5-6.5ZM18 14c.3 1.8 1.2 2.7 3 3-1.8.3-2.7 1.2-3 3-.3-1.8-1.2-2.7-3-3 1.8-.3 2.7-1.2 3-3Z',
  more: 'M6 12h.01M12 12h.01M18 12h.01',
  crown: 'M4 18h16M5 15 3.500 7l5 3.500L12 5l3.500 5.500 5-3.500L19 15z',
  shield: 'M12 3 5 6v5c0 4.500 3 8 7 10 4-2 7-5.500 7-10V6z',
  ban: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM5.600 5.600l12.800 12.800',
  leave: 'M10 4H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4M14 8l4 4-4 4M18 12H9',
  hash: 'M9 4 7 20M17 4l-2 16M4.500 9h16M3.500 15h16',
  reply: 'M10 8 5 12.500 10 17M5 12.500h9a5 5 0 0 1 5 5V19',
  forward: 'M14 8l5 4.500-5 4.500M19 12.500h-9a5 5 0 0 0-5 5V19',
  pin: 'M9 4h6M10 4v5l-3 4h10l-3-4V4M12 13v7',
  search: 'M10.500 17a6.500 6.500 0 1 0 0-13 6.500 6.500 0 0 0 0 13ZM15.500 15.500 20 20',
  undo: 'M8 6 4 10l4 4M4 10h10a5 5 0 0 1 0 10h-3',
  stop: 'M7 7h10v10H7z',
  pause: 'M8 6v12M16 6v12',
  star: 'M12 4l2.400 5 5.400.700-4 3.800 1 5.400L12 16.300 7.200 18.900l1-5.400-4-3.800L9.600 9Z',
  poll: 'M5 20V11M12 20V5M19 20v-6',
};
export const I = ({ n, s = 20 }: { n: string; s?: number }) => (
  <svg
    className="i"
    width={s}
    height={s}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d={PATHS[n]} />
  </svg>
);

export const IconBtn = ({
  n,
  label,
  onClick,
  on,
  kind = '',
  disabled,
  s,
}: {
  n: string;
  label: string;
  onClick: (e?: React.MouseEvent<HTMLButtonElement>) => void;
  on?: boolean;
  kind?: string;
  disabled?: boolean;
  s?: number;
}) => (
  <button
    type="button"
    className={`icon ${kind} ${on ? 'on' : ''}`}
    title={label}
    aria-label={label}
    aria-pressed={on}
    disabled={disabled}
    onClick={onClick}
  >
    <I n={n} s={s} />
  </button>
);

/** Phones show the list or a page, not both; elsewhere this is hidden by the styles. */
export const Back = () => {
  const t = useT();
  return <IconBtn n="back" kind="backbtn" label={t('home')} onClick={() => app.go({ k: 'home' })} />;
};

export function CopyBtn({ text, label, kind = 'soft' }: { text: string; label: string; kind?: string }) {
  const t = useT(),
    [ok, set] = useState(false);
  return (
    <button
      type="button"
      className={'btn ' + kind}
      onClick={() => {
        void navigator.clipboard.writeText(text);
        set(true);
        setTimeout(() => set(false), 1800);
      }}
    >
      <I n={ok ? 'check' : 'copy'} s={17} />
      {ok ? t('copied') : label}
    </button>
  );
}

export const Switch = ({
  on,
  set,
  label,
  hint,
  disabled,
}: {
  on: boolean;
  set: (b: boolean) => void;
  label: string;
  hint?: string;
  disabled?: boolean;
}) => (
  <label className="row switch">
    <span>
      <b>{label}</b>
      {hint && <small>{hint}</small>}
    </span>
    <input type="checkbox" role="switch" checked={on} disabled={disabled} onChange={e => set(e.target.checked)} />
  </label>
);

export const Range = ({
  v,
  set,
  label,
  hint,
  max = 1,
  min = 0,
  step = 0.01,
  format = (n: number) => Math.round(n * 100) + '%',
}: {
  v: number;
  set: (n: number) => void;
  label: string;
  hint?: string;
  max?: number;
  min?: number;
  step?: number;
  format?: (n: number) => string;
}) => (
  <label className="row range">
    <span>
      <b>{label}</b>
      {hint && <small>{hint}</small>}
    </span>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={v}
      style={{ '--v': `${(100 * (v - min)) / (max - min)}%` } as CSSProperties}
      onChange={e => set(+e.target.value)}
    />
    <output>{format(v)}</output>
  </label>
);

export const Seg = <K extends string>({
  v,
  set,
  o,
  label,
}: {
  v: K;
  set: (k: K) => void;
  o: [K, string][];
  label: string;
}) => (
  <div className="row">
    <b>{label}</b>
    <div className="seg" role="radiogroup" aria-label={label}>
      {o.map(([k, n]) => (
        <button
          type="button"
          key={k}
          role="radio"
          aria-checked={v === k}
          className={v === k ? 'on' : ''}
          onClick={() => set(k)}
        >
          {n}
        </button>
      ))}
    </div>
  </div>
);

export function Dialog({
  title,
  onClose,
  children,
  kind = '',
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  kind?: string;
}) {
  const t = useT(),
    r = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    r.current?.showModal();
  }, []);
  return (
    <dialog
      ref={r}
      className={kind}
      // a dialog opened from inside this one (a language list in the settings) closes on its own; React would pass its close on to this one
      onClose={e => e.target === r.current && onClose()}
      onMouseDown={e => {
        if (e.target === r.current) r.current?.close();
      }}
    >
      <div className="dlg">
        <header>
          <h2>{title}</h2>
          <IconBtn n="x" label={t('close')} onClick={() => r.current?.close()} />
        </header>
        {children}
      </div>
    </dialog>
  );
}

/** A button whose destructive effect needs a second, deliberate click. */
export function Sure({ label, sure, act }: { label: string; sure: string; act: () => void }) {
  const [armed, arm] = useState(false);
  return (
    <button
      type="button"
      className={'btn danger' + (armed ? ' armed' : '')}
      onBlur={() => arm(false)}
      onClick={() => {
        if (armed) act();
        else {
          arm(true);
          setTimeout(() => arm(false), 4000);
        }
      }}
    >
      {armed ? sure : label}
    </button>
  );
}

/** Something that opens a small panel next to itself and closes on any click outside. */
export function Pop({
  open,
  close,
  children,
  kind = '',
}: {
  open: boolean;
  close: () => void;
  children: ReactNode;
  kind?: string;
}) {
  const r = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: Event) => {
      if (!r.current?.parentElement?.contains(e.target as Node)) close();
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    addEventListener('pointerdown', out);
    addEventListener('keydown', esc);
    return () => {
      removeEventListener('pointerdown', out);
      removeEventListener('keydown', esc);
    };
  }, [open, close]);
  return open ? (
    <div ref={r} className={'pop ' + kind}>
      {children}
    </div>
  ) : null;
}

export const Empty = ({
  icon,
  title,
  text,
  children,
}: {
  icon: string;
  title: string;
  text?: string;
  children?: ReactNode;
}) => (
  <div className="empty">
    <span className="emblem">
      <I n={icon} s={26} />
    </span>
    <b>{title}</b>
    {text && <p>{text}</p>}
    {children}
  </div>
);

export const Spin = () => <span className="spin" role="presentation" />;

/** Keeps a growing list scrolled to the end, unless the reader scrolled up. */
export function useStick(dep: unknown) {
  const r = useRef<HTMLDivElement>(null),
    stick = useRef(true);
  useEffect(() => {
    const e = r.current;
    if (e && stick.current) e.scrollTop = e.scrollHeight;
  }, [dep]);
  return {
    ref: r,
    onScroll: () => {
      const e = r.current!;
      stick.current = e.scrollHeight - e.scrollTop - e.clientHeight < 60;
    },
  };
}

/** Writes a sound level into --lv on every frame without re-rendering. */
export function useLevel(read: () => number) {
  const r = useRef<HTMLDivElement>(null),
    f = useRef(read);
  f.current = read;
  useEffect(() => {
    let raf = 0,
      v = 0;
    const go = () => {
      const l = f.current();
      v += (l - v) * (l > v ? 0.5 : 0.14);
      r.current?.style.setProperty('--lv', v < 0.01 ? '0' : v.toFixed(3));
      raf = requestAnimationFrame(go);
    };
    go();
    return () => cancelAnimationFrame(raf);
  }, []);
  return r;
}

const DAY = 864e5;
export function when(at: number, ui: string, now = Date.now()) {
  const d = new Date(at),
    today = new Date(now).setHours(0, 0, 0, 0);
  if (at >= today) return d.toLocaleTimeString(ui, { hour: '2-digit', minute: '2-digit' });
  if (at >= today - 6 * DAY) return d.toLocaleDateString(ui, { weekday: 'short' });
  return d.toLocaleDateString(ui, { month: 'numeric', day: 'numeric' });
}
