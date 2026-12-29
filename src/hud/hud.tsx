// The in-game overlay windows (shared/hud.ts, main/hud.ts). One bundle for the three windows: ?w=voice and ?w=chat are pinned widgets that
// only draw what the main window sends; ?w=hub is the interactive layer, the only one that takes mouse and keyboard.
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as PE,
  type ReactNode,
} from 'react';
import { createRoot } from 'react-dom/client';
import { captionFamily } from '../shared/captions.ts';
import {
  recentChat,
  shownPeople,
  type Hud,
  type HudAct,
  type HudFrame,
  type HudMsg,
  type HudPerson,
  type HudWin,
} from '../shared/hud.ts';
import './hud.css';

type Area = { x: number; y: number; w: number; h: number };
type Frame = HudFrame & { area?: Area };
declare global {
  interface Window {
    hud: {
      frame: (fn: (f: Frame | null) => void) => () => void;
      act: (a: HudAct) => void;
      size: (w: number, h: number) => void;
    };
  }
}
const kind = (new URLSearchParams(location.search).get('w') ?? 'voice') as HudWin;
document.documentElement.dataset.theme = 'dark';
const SIZE = { s: 26, m: 34, l: 46 } as const;
const hueOf = (h: number) => ({ '--h': String(h) }) as CSSProperties;

function useFrame() {
  const [f, setF] = useState<Frame | null>(null);
  useEffect(() => window.hud.frame(setF), []);
  useEffect(() => {
    if (f) document.documentElement.lang = f.lang;
  }, [f?.lang]);
  return f;
}
function useNow(every: number) {
  const [n, setN] = useState(Date.now());
  useEffect(() => {
    const i = setInterval(() => setN(Date.now()), every);
    return () => clearInterval(i);
  }, [every]);
  return n;
}
/** A pinned widget tells the main process how large it is; nothing to show is size 0 and hides the window. */
function useReport(on: boolean) {
  const r = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = r.current;
    if (!el) return;
    const tell = () => {
      const b = el.getBoundingClientRect();
      window.hud.size(on ? Math.ceil(b.width) : 0, on ? Math.ceil(b.height) : 0);
    };
    const o = new ResizeObserver(tell);
    o.observe(el);
    tell();
    return () => o.disconnect();
  }, [on]);
  return r;
}

function Person({ p, v }: { p: HudPerson; v: Hud['voice'] }) {
  const name = v.names === 'always' || (v.names === 'speaking' && p.talking);
  return (
    <div className={'hp' + (p.talking ? ' talking' : '') + (p.muted ? ' muted' : '')} style={hueOf(p.hue)}>
      <span
        className="hface"
        style={{ '--s': SIZE[v.size] + 'px' } as CSSProperties}
        dangerouslySetInnerHTML={{ __html: p.face }}
      />
      {name && <b dir="auto">{p.name}</b>}
      {p.muted && <Icon d={MIC_OFF} />}
    </div>
  );
}
function VoiceList({ f, edit }: { f: Frame; edit?: boolean }) {
  const v = f.hud.voice,
    people = edit ? f.people : shownPeople(f.people, v.show);
  return (
    <div className={'hvoice ' + v.size}>
      {people.map(p => (
        <Person key={p.id} p={p} v={v} />
      ))}
    </div>
  );
}
function Msg({ m }: { m: HudMsg }) {
  return (
    <p className={'hm' + (m.mine ? ' mine' : '')}>
      <b style={hueOf(m.hue)} dir="auto">
        {m.name}
      </b>{' '}
      <span dir="auto">{m.text}</span>
      {m.sub && (
        <small dir="auto">
          <br />
          {m.sub}
        </small>
      )}
    </p>
  );
}
const capStyle = (f: Frame): CSSProperties => ({
  fontFamily: captionFamily(
    f.look,
    "'Segoe UI','Microsoft YaHei UI','Yu Gothic UI','Malgun Gothic','Leelawadee UI',sans-serif",
  ),
});

// ---- pinned widgets ---------------------------------------------------------------------------------------------------------
function Pinned() {
  const f = useFrame(),
    now = useNow(1000);
  const v = f?.hud.voice,
    c = f?.hud.chat;
  const people = f && v ? shownPeople(f.people, v.show) : [],
    chat = f && c ? recentChat(f.chat, c.show, now) : [];
  const has = !!f && (kind === 'voice' ? people.length > 0 : chat.length > 0);
  const r = useReport(has);
  if (!f) return <div ref={r} />;
  return (
    <div
      ref={r}
      className={'pinned ' + kind}
      style={{ opacity: f.hud[kind as 'voice' | 'chat'].opacity, ...capStyle(f) }}
    >
      {kind === 'voice' && has && <VoiceList f={f} />}
      {kind === 'chat' && has && (
        <div className="hchat" style={{ width: c!.w, maxHeight: c!.h }}>
          {chat.map(m => (
            <Msg key={m.key} m={m} />
          ))}
        </div>
      )}
    </div>
  );
}

// ---- the interactive layer ---------------------------------------------------------------------------------------------------
type Box = 'voice' | 'chat' | 'cc';
function Hub() {
  const f = useFrame(),
    [drag, setDrag] = useState<{ box: Box; dx: number; dy: number; x: number; y: number } | null>(null),
    [grow, setGrow] = useState<{ x0: number; y0: number; w: number; h: number; w2: number; h2: number } | null>(null),
    [text, setText] = useState(''),
    refs = {
      voice: useRef<HTMLDivElement>(null),
      chat: useRef<HTMLDivElement>(null),
      cc: useRef<HTMLDivElement>(null),
    },
    list = useRef<HTMLDivElement>(null),
    input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
  }, [!!f]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        window.hud.act({ k: 'close' });
      }
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, []);
  useEffect(() => {
    list.current?.scrollTo({ top: 1e9 });
  }, [f?.chat.length]);
  if (!f) return null;
  const t = (k: string, a?: string) => (f.t[k] ?? k).replace('{a}', a ?? '');
  const area = f.area ?? { x: 0, y: 0, w: innerWidth, h: innerHeight };
  const act = (a: HudAct) => window.hud.act(a);
  const set = (h: Partial<Hud>) => act({ k: 'hud', hud: h });
  // where a box stands: its share of the free room, as the pinned window will be placed
  const pos = (box: Box, x: number, y: number): CSSProperties => {
    const el = refs[box].current,
      w = el?.offsetWidth ?? 0,
      h = el?.offsetHeight ?? 0;
    if (drag?.box === box) return { left: drag.x, top: drag.y };
    return { left: area.x + ((area.w - w) * x) / 100, top: area.y + ((area.h - h) * y) / 100 };
  };
  const start = (box: Box) => (e: PE) => {
    if ((e.target as HTMLElement).closest('button,input,select')) return;
    const el = refs[box].current!;
    const b = el.getBoundingClientRect();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({ box, dx: e.clientX - b.left, dy: e.clientY - b.top, x: b.left, y: b.top });
  };
  const move = (e: PE) => {
    if (drag) setDrag({ ...drag, x: e.clientX - drag.dx, y: e.clientY - drag.dy });
    if (grow)
      setGrow({
        ...grow,
        w2: Math.max(240, grow.w + e.clientX - grow.x0),
        h2: Math.max(120, grow.h + e.clientY - grow.y0),
      });
  };
  const end = () => {
    if (drag) {
      const el = refs[drag.box].current!,
        w = el.offsetWidth,
        h = el.offsetHeight;
      const x = Math.round(Math.min(100, Math.max(0, ((drag.x - area.x) / Math.max(1, area.w - w)) * 100)) * 10) / 10,
        y = Math.round(Math.min(100, Math.max(0, ((drag.y - area.y) / Math.max(1, area.h - h)) * 100)) * 10) / 10;
      if (drag.box === 'cc') act({ k: 'ccMove', x, y });
      else set({ [drag.box]: { ...f.hud[drag.box], x, y } });
      setDrag(null);
    }
    if (grow) {
      set({ chat: { ...f.hud.chat, w: Math.round(grow.w2), h: Math.round(grow.h2) } });
      setGrow(null);
    }
  };
  const head = (
    box: Box,
    title: string,
    on: boolean,
    toggle: () => void,
    opacity?: number,
    setOpacity?: (v: number) => void,
  ) => (
    <header className="hhead" onPointerDown={start(box)}>
      <Icon d={GRIP} />
      <b>{title}</b>
      {setOpacity && (
        <label className="hop" title={t('hud.opacity')}>
          <input
            type="range"
            min={20}
            max={100}
            value={Math.round((opacity ?? 1) * 100)}
            aria-label={t('hud.opacity')}
            onChange={e => setOpacity(+e.target.value / 100)}
          />
        </label>
      )}
      <button
        className={'hpin' + (on ? ' on' : '')}
        aria-pressed={on}
        title={t(on ? 'hud.pinned' : 'hud.unpinned')}
        onClick={toggle}
      >
        <Icon d={on ? EYE : EYE_OFF} />
      </button>
    </header>
  );
  const chatW = grow ? grow.w2 : f.hud.chat.w,
    chatH = grow ? grow.h2 : f.hud.chat.h;
  const c = f.call;
  return (
    <div className="hub" onPointerMove={move} onPointerUp={end} onPointerCancel={end} style={capStyle(f)}>
      <div className="hbar" role="toolbar" aria-label={c.name}>
        <b className="hname" dir="auto">
          {c.name}
        </b>
        <Btn
          on={!c.muted}
          label={t(c.muted ? 'hud.unmute' : 'hud.mute')}
          d={c.muted ? MIC_OFF : MIC}
          off={c.muted}
          disabled={c.ptt}
          onClick={() => act({ k: 'mute' })}
        />
        <Btn
          on={c.aloud}
          label={t(c.aloud ? 'hud.aloud' : 'hud.aloud.off')}
          d={c.aloud ? SPEAK : SPEAK_OFF}
          off={!c.aloud}
          onClick={() => act({ k: 'aloud' })}
        />
        <Btn on={c.cc} label={t('hud.cc')} d={CC} off={!c.cc} onClick={() => act({ k: 'cc' })} />
        <Btn label={t('hud.open')} d={WINDOW} onClick={() => act({ k: 'open' })} />
        <Btn label={t('hud.leave')} d={PHONE} danger onClick={() => act({ k: 'leave' })} />
        <span className="hsep" />
        <button className="hback" onClick={() => act({ k: 'close' })}>
          {t('hud.back')}
        </button>
      </div>

      <section
        ref={refs.voice}
        className={'hbox voice' + (f.hud.voice.on ? '' : ' off')}
        style={{ ...pos('voice', f.hud.voice.x, f.hud.voice.y) }}
      >
        {head(
          'voice',
          t('hud.voice'),
          f.hud.voice.on,
          () => set({ voice: { ...f.hud.voice, on: !f.hud.voice.on } }),
          f.hud.voice.opacity,
          opacity => set({ voice: { ...f.hud.voice, opacity } }),
        )}
        <div style={{ opacity: f.hud.voice.opacity }}>
          <VoiceList f={f} edit />
        </div>
      </section>

      <section ref={refs.cc} className={'hbox cc' + (f.cc.on ? '' : ' off')} style={{ ...pos('cc', f.cc.x, f.cc.y) }}>
        {head('cc', t('hud.cc'), f.cc.on, () => act({ k: 'cc' }))}
        <div className="hcc" style={{ fontSize: Math.max(14, Math.min(28, f.cc.size * 0.7)) }}>
          {f.captions.length ? (
            f.captions.slice(-2).map((x, i) => (
              <p key={i}>
                <b style={hueOf(x.hue)}>{x.name}</b> <span dir="auto">{x.text}</span>
              </p>
            ))
          ) : (
            <p className="hdim">{t('hud.cc.d')}</p>
          )}
        </div>
      </section>

      <section
        ref={refs.chat}
        className={'hbox chat' + (f.hud.chat.on ? '' : ' off')}
        style={{ ...pos('chat', f.hud.chat.x, f.hud.chat.y), width: chatW }}
      >
        {head(
          'chat',
          t('hud.chat'),
          f.hud.chat.on,
          () => set({ chat: { ...f.hud.chat, on: !f.hud.chat.on } }),
          f.hud.chat.opacity,
          opacity => set({ chat: { ...f.hud.chat, opacity } }),
        )}
        <div ref={list} className="hchat open" style={{ height: chatH }}>
          {f.chat.length ? f.chat.map(m => <Msg key={m.key} m={m} />) : <p className="hdim">{t('hud.nochat')}</p>}
        </div>
        <form
          className="hsend"
          onSubmit={e => {
            e.preventDefault();
            const x = text.trim();
            if (!x || !c.canWrite) return;
            act({ k: 'send', text: x });
            setText('');
          }}
        >
          <input
            ref={input}
            value={text}
            maxLength={4000}
            disabled={!c.canWrite}
            placeholder={t(c.canWrite ? 'hud.ph' : 'hud.held')}
            aria-label={t('hud.ph')}
            onChange={e => setText(e.target.value)}
          />
          <button disabled={!text.trim() || !c.canWrite} aria-label={t('hud.send')}>
            <Icon d={SEND} />
          </button>
        </form>
        <span
          className="hgrow"
          aria-hidden="true"
          onPointerDown={e => {
            e.stopPropagation();
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            setGrow({ x0: e.clientX, y0: e.clientY, w: chatW, h: chatH, w2: chatW, h2: chatH });
          }}
        />
      </section>

      <p className="hhint">{t('hud.hint', f.hud.key)}</p>
    </div>
  );
}
function Btn({
  d,
  label,
  onClick,
  on,
  off,
  danger,
  disabled,
}: {
  d: string;
  label: string;
  onClick: () => void;
  on?: boolean;
  off?: boolean;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      className={'hctl' + (off ? ' off' : '') + (danger ? ' danger' : '')}
      aria-pressed={on}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon d={d} />
      <span>{label}</span>
    </button>
  );
}
const Icon = ({ d }: { d: string }): ReactNode => (
  <svg
    className="i"
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d={d} />
  </svg>
);
const MIC = 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM5 11a7 7 0 0 0 14 0M12 18v3';
const MIC_OFF =
  'M3 3l18 18M9 9v3a3 3 0 0 0 5.1 2.1M15 9.3V6a3 3 0 0 0-5.7-1.3M19 11a7 7 0 0 1-1.1 3.8M5 11a7 7 0 0 0 11.2 5.6M12 18v3';
const SPEAK = 'M11 5 6 9H3v6h3l5 4V5ZM15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13';
const SPEAK_OFF = 'M11 5 6 9H3v6h3l5 4V5ZM16 9l5 6M21 9l-5 6';
const CC =
  'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM10 10.5a2 2 0 1 0 0 3M17 10.5a2 2 0 1 0 0 3';
const WINDOW = 'M13 5h6v6M19 5l-8 8M16 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1h4';
const PHONE =
  'M3.5 14.5c4.8-4.6 12.2-4.6 17 0l-2 2.6a1 1 0 0 1-1.3.3l-2.6-1.4a1 1 0 0 1-.5-1v-1.8a11 11 0 0 0-4.2 0V15a1 1 0 0 1-.5 1l-2.6 1.4a1 1 0 0 1-1.3-.3l-2-2.6Z';
const SEND = 'm4 12 16-8-6 16-2.5-6.5L4 12Z';
const EYE = 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z';
const EYE_OFF =
  'M3 3l18 18M10.6 5.1A10.7 10.7 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.2M6.6 6.6C3.7 8.4 2 12 2 12s3.5 7 10 7a9.9 9.9 0 0 0 5.4-1.6';
const GRIP = 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01';

createRoot(document.getElementById('root')!).render(kind === 'hub' ? <Hub /> : <Pinned />);
