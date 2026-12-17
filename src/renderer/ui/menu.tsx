// What can be done with a thing is found at the thing itself: a right click, a long press on a phone, or the visible "more" button beside it.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { I, IconBtn, useT } from './common.tsx';

export interface At {
  x: number;
  y: number;
}
const PRESS = 480;
/** `bind` goes onto the thing; `more` is the button for those who don't know right clicks or long presses. */
export function useMenu() {
  const [at, setAt] = useState<At | null>(null),
    timer = useRef<ReturnType<typeof setTimeout>>(undefined),
    pressed = useRef(false),
    stop = () => clearTimeout(timer.current);
  return {
    at,
    open: (x: number, y: number) => setAt({ x, y }),
    /** below an element, as for a button */
    openAt: (el: Element) => {
      const r = el.getBoundingClientRect();
      setAt({ x: r.left, y: r.bottom + 4 });
    },
    close: () => setAt(null),
    bind: {
      onContextMenu: (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setAt({ x: e.clientX, y: e.clientY });
      },
      onTouchStart: (e: React.TouchEvent) => {
        const t = e.touches[0];
        pressed.current = false;
        stop();
        timer.current = setTimeout(() => {
          pressed.current = true;
          navigator.vibrate?.(10);
          setAt({ x: t.clientX, y: t.clientY });
        }, PRESS);
      },
      onTouchMove: stop,
      onTouchEnd: stop,
      onTouchCancel: stop,
      // a long press must not also count as a tap
      onClickCapture: (e: React.MouseEvent) => {
        if (!pressed.current) return;
        pressed.current = false;
        e.preventDefault();
        e.stopPropagation();
      },
    },
  };
}
export type MenuHandle = ReturnType<typeof useMenu>;

/** The menu itself, where the pointer was, and always inside the window. */
export function Float({ m, children, label }: { m: MenuHandle; children: ReactNode; label?: string }) {
  const r = useRef<HTMLDivElement>(null),
    [pos, setPos] = useState<At | null>(null);
  useLayoutEffect(() => {
    const e = r.current;
    if (!m.at || !e) return setPos(null);
    const w = e.offsetWidth,
      h = e.offsetHeight,
      pad = 8;
    setPos({
      x: Math.max(pad, Math.min(m.at.x, innerWidth - w - pad)),
      y: Math.max(pad, m.at.y + h + pad > innerHeight ? Math.max(pad, m.at.y - h) : m.at.y),
    });
  }, [m.at]);
  useEffect(() => {
    if (!m.at) return;
    const out = (e: Event) => {
        if (!r.current?.contains(e.target as Node)) m.close();
      },
      key = (e: KeyboardEvent) => {
        if (e.key === 'Escape') m.close();
      };
    // the same press that opened it must not close it again
    const t = setTimeout(() => {
      addEventListener('pointerdown', out, true);
      addEventListener('keydown', key);
      addEventListener('resize', m.close);
    }, 0);
    r.current?.querySelector<HTMLElement>('button:not([disabled]),input')?.focus({ preventScroll: true });
    return () => {
      clearTimeout(t);
      removeEventListener('pointerdown', out, true);
      removeEventListener('keydown', key);
      removeEventListener('resize', m.close);
    };
  }, [m.at]);
  if (!m.at) return null;
  return (
    <div
      ref={r}
      className="mfloat"
      role="menu"
      aria-label={label}
      style={{ left: pos?.x ?? m.at.x, top: pos?.y ?? m.at.y, visibility: pos ? 'visible' : 'hidden' }}
      onClick={e => e.stopPropagation()}
      onContextMenu={e => e.preventDefault()}
    >
      {children}
    </div>
  );
}
/** One thing to do. `then`: what happens afterwards, usually closing the menu. */
export function Item({
  icon,
  label,
  hint,
  act,
  danger,
  on,
  disabled,
}: {
  icon: string;
  label: string;
  hint?: string;
  act: () => void;
  danger?: boolean;
  on?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      role={on === undefined ? 'menuitem' : 'menuitemcheckbox'}
      aria-checked={on}
      className={danger ? 'danger' : ''}
      disabled={disabled}
      onClick={act}
    >
      <I n={icon} s={18} />
      <span className="txt">
        {label}
        {hint && <small>{hint}</small>}
      </span>
      {on && <I n="check" s={16} />}
    </button>
  );
}
/** A heading inside a menu that says for whom the following things count. */
export const Part = ({ title }: { title: string }) => <h4>{title}</h4>;
/** Asks once more before something that cannot simply be undone. */
export function SureItem(p: { icon: string; label: string; sure: string; act: () => void; hint?: string }) {
  const [ask, setAsk] = useState(false);
  return (
    <Item
      icon={p.icon}
      label={ask ? p.sure : p.label}
      hint={p.hint}
      danger
      act={() => (ask ? p.act() : setAsk(true))}
    />
  );
}
/** The visible way in: shown when the pointer is over the thing, always on touch screens. */
export function More({ m, label }: { m: MenuHandle; label?: string }) {
  const t = useT();
  return (
    <IconBtn
      n="more"
      s={16}
      label={label ?? t('more')}
      kind="more"
      on={!!m.at}
      onClick={e => {
        e?.stopPropagation();
        if (m.at) m.close();
        else m.openAt((e?.currentTarget as Element) ?? document.body);
      }}
    />
  );
}
