// Showing a screen in a call, and watching what others show: in the call, full screen, or in a window of its own beside a game.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { app, type Call, type Settings } from '../app.ts';
import { jt, type Source } from '../engine-client.ts';
import type { ScreenMode } from '../../net/screens.ts';
import { Dialog, I, IconBtn, Pop, Seg, Spin, Switch, useApp, useT } from './common.tsx';
import { Face } from './face.tsx';
import { Float, Item, useMenu } from './menu.tsx';

/** Phones cannot show their screen from a browser. */
const touch = matchMedia('(pointer: coarse)').matches;
/** On an iPhone only a video itself can fill the screen. */
const fill = (box: HTMLElement | null) => {
  if (box?.requestFullscreen) return void box.requestFullscreen().catch(() => {});
  (box?.querySelector('video') as any)?.webkitEnterFullscreen?.();
};
export const canShow = 'getDisplayMedia' in (navigator.mediaDevices ?? {});

/** The button in the bar of a call, with everything one may want to change while something is shown. */
/** `small`: an icon, for the bar at the bottom of the list */
export function ShowButton({ c, small }: { c: Call; small?: boolean }) {
  const t = useT(),
    [dlg, setDlg] = useState(false),
    [menu, setMenu] = useState(false);
  if (!canShow) return null;
  return (
    <span className="anchor">
      {small ? (
        <IconBtn
          n="screen"
          label={t(c.show ? 'scr.on' : 'scr')}
          on={!!c.show}
          onClick={() => (c.show ? setMenu(!menu) : setDlg(true))}
        />
      ) : (
        <button
          className={'ctl' + (c.show ? ' on' : '')}
          aria-label={t(c.show ? 'scr.on' : 'scr')}
          aria-pressed={!!c.show}
          onClick={() => (c.show ? setMenu(!menu) : setDlg(true))}
        >
          <I n="screen" s={22} />
          <span>{t(c.show ? 'scr.on' : 'scr')}</span>
        </button>
      )}
      {c.show && (
        <Pop open={menu} close={() => setMenu(false)} kind="menu up">
          <button
            onClick={() => {
              setMenu(false);
              setDlg(true);
            }}
          >
            <I n="screen" />
            {t('scr.switch')}
          </button>
          <button
            onClick={() => {
              setMenu(false);
              app.peekShow(!c.show?.peek);
            }}
          >
            <I n="eye" />
            {t(c.show.peek ? 'scr.unpeek' : 'scr.peek')}
          </button>
          <button
            onClick={() => {
              setMenu(false);
              app.stopShow();
            }}
          >
            <I n="x" />
            {t('scr.stop')}
          </button>
        </Pop>
      )}
      {dlg && <ShowDialog close={() => setDlg(false)} />}
    </span>
  );
}
function ShowDialog({ close }: { close: () => void }) {
  const s = useApp(),
    t = useT(),
    x = s.set,
    put = (p: Partial<Settings>) => app.setSetting(p),
    [all, setAll] = useState<Source[]>(),
    [tab, setTab] = useState<'window' | 'screen'>('window'),
    [busy, setBusy] = useState(''),
    [err, setErr] = useState('');
  useEffect(() => {
    if (!jt.screens) return;
    let on = true,
      full = false;
    // names at once, pictures when they are ready (3 s and more for many windows)
    void app.sources(true).then(l => on && !full && setAll(l));
    const look = () =>
      void app.sources().then(l => {
        full = true;
        if (on) setAll(l);
      });
    look();
    const i = setInterval(look, 5000);
    return () => {
      on = false;
      clearInterval(i);
    };
  }, []);
  const go = async (src?: Source) => {
    setBusy(src?.id ?? 'x');
    setErr('');
    const e = await app.startShow(src);
    setBusy('');
    if (!e) return close();
    if (e !== 'cancelled') setErr(e);
  };
  const options = (
    <>
      <Seg
        label={t('scr.mode')}
        v={x.showMode}
        set={(v: ScreenMode) => put({ showMode: v })}
        o={[
          ['motion', t('scr.motion')],
          ['detail', t('scr.detail')],
        ]}
      />
      <Switch
        label={t('scr.sound')}
        hint={t(jt.screens ? 'scr.sound.d' : 'scr.sound.web')}
        on={x.showSound}
        set={v => put({ showSound: v })}
      />
    </>
  );
  const list = all?.filter(a => a.kind === tab);
  return (
    <Dialog title={t('scr.title')} onClose={close} kind={jt.screens ? 'wide' : ''}>
      <div className="stack">
        {jt.screens ? (
          <>
            <Seg
              label={t('scr.what')}
              v={tab}
              set={setTab}
              o={[
                ['window', t('scr.window')],
                ['screen', t('scr.screen')],
              ]}
            />
            <div className="sources">
              {!list && <Spin />}
              {list?.map(a => (
                <button key={a.id} disabled={!!busy} onClick={() => void go(a)} title={a.title}>
                  <span className="shotbox">
                    {a.picture ? <img src={a.picture} alt="" /> : <I n="screen" s={30} />}
                    {busy === a.id && <Spin />}
                  </span>
                  <span className="cap">
                    {a.icon && <img src={a.icon} alt="" width={16} height={16} />}
                    <span>{a.title}</span>
                  </span>
                </button>
              ))}
            </div>
            {options}
          </>
        ) : (
          <>
            {options}
            <div className="acts end">
              <button className="btn main" disabled={!!busy} onClick={() => void go()}>
                {t('scr.choose')}
              </button>
            </div>
          </>
        )}
        {err && <p className="warn">{t(err)}</p>}
        <p className="sub">{t('scr.d')}</p>
      </div>
    </Dialog>
  );
}
/** Always visible while I show something, so nobody forgets it. */
export function Showing({ c }: { c: Call }) {
  const t = useT(),
    m = c.show;
  if (!m) return null;
  return (
    <div className="strip showing">
      <I n="screen" s={18} />
      <span className="txt">
        <b>{t('scr.mine', { a: m.title || t('scr.' + m.kind) })}</b>
        <small>
          {t(m.viewers.length ? 'scr.seen' : 'scr.unseen', { a: m.viewers.map(v => app.nameOf(v)).join(', ') })}
          {m.audio && ' · ' + t('scr.withsound')}
        </small>
      </span>
      <button className="btn soft" aria-pressed={m.peek} onClick={() => app.peekShow(!m.peek)}>
        <I n="eye" s={18} />
        {t(m.peek ? 'scr.unpeek' : 'scr.peek')}
      </button>
      <button className="btn soft" onClick={() => app.stopShow()}>
        {t('scr.stop')}
      </button>
    </div>
  );
}

const Subs = ({ c }: { c: Call }) => {
  const now = Date.now(),
    l = c.lines.filter(x => x.who !== app.state.me.pk && !x.gone && (x.out || x.text) && now - x.at < 12e3).slice(-2);
  const [, tick] = useState(0);
  useEffect(() => {
    const i = setInterval(() => tick(n => n + 1), 1500);
    return () => clearInterval(i);
  }, []);
  return (
    <div className="subs" aria-hidden="true">
      {l.map(x => (
        <p key={x.key}>
          <b>{app.nameOf(x.who)}</b> {x.out ?? x.text}
        </p>
      ))}
    </div>
  );
};
/** One picture, wherever it is put. Tells the sender how large it really is. */
function Screen({
  id,
  doc = document,
  sound,
  video,
}: {
  id: string;
  doc?: Document;
  sound: boolean;
  /** gets the video element, for picture-in-picture */
  video?: (v: HTMLVideoElement | null) => void;
}) {
  const s = useApp(),
    t = useT(),
    r = useRef<HTMLVideoElement>(null),
    w = s.call?.shows.find(x => x.id === id);
  useEffect(() => {
    video?.(r.current);
    return () => video?.(null);
  }, [video]);
  useEffect(() => {
    const v = r.current;
    if (!v) return;
    v.srcObject = app.screens?.streamOf(id) ?? null;
    void v.play().catch(() => {});
  }, [id, w?.live]);
  useEffect(() => {
    const v = r.current;
    if (!v || !sound) return;
    app.hearShow(id, v);
    return () => app.hearShow(id, undefined, v);
  }, [id, sound]);
  useEffect(() => {
    const v = r.current,
      win = doc.defaultView;
    if (!v || !win) return;
    // in picture-in-picture the picture is as large as that window, whatever the page shows (0.7.6)
    let pip:
      | {
          width: number;
          height: number;
          addEventListener: Window['addEventListener'];
          removeEventListener: Window['removeEventListener'];
        }
      | undefined;
    const tell = () => {
      const b = v.getBoundingClientRect(),
        k = win.devicePixelRatio || 1;
      if (pip) app.screens?.size(id, pip.width * k, pip.height * k, true);
      else app.screens?.size(id, b.width * k, b.height * k, !doc.hidden && b.width > 1);
    };
    const enter = (e: Event) => {
      pip = (e as Event & { pictureInPictureWindow: typeof pip }).pictureInPictureWindow;
      pip?.addEventListener('resize', tell);
      tell();
    };
    const leave = () => {
      pip?.removeEventListener('resize', tell);
      pip = undefined;
      tell();
    };
    const o = new win.ResizeObserver(tell);
    o.observe(v);
    doc.addEventListener('visibilitychange', tell);
    v.addEventListener('enterpictureinpicture', enter);
    v.addEventListener('leavepictureinpicture', leave);
    tell();
    return () => {
      o.disconnect();
      doc.removeEventListener('visibilitychange', tell);
      v.removeEventListener('enterpictureinpicture', enter);
      v.removeEventListener('leavepictureinpicture', leave);
      pip?.removeEventListener('resize', tell);
    };
  }, [id, doc]);
  // the spinner stays until a picture is really shown, and says so when it takes longer than it should
  const [shown, setShown] = useState(false),
    [, tick] = useState(0);
  useEffect(() => {
    setShown(false);
    const v = r.current;
    if (!v || !w?.live) return;
    const ok = () => {
      setShown(true);
      app.screens?.seen(id);
    };
    v.addEventListener('playing', ok);
    v.addEventListener('resize', ok);
    return () => {
      v.removeEventListener('playing', ok);
      v.removeEventListener('resize', ok);
    };
  }, [id, w?.live]);
  useEffect(() => {
    if (shown && w?.live) return;
    const i = setInterval(() => tick(n => n + 1), 1000);
    return () => clearInterval(i);
  }, [shown, w?.live]);
  const wait = app.screens?.waiting(id),
    long = wait ? Date.now() - wait.since : 0;
  return (
    <>
      <video ref={r} playsInline autoPlay muted={!sound} />
      {!(w?.live && shown) && (
        <span className="waiting">
          <Spin />
          {long > 4000 && <small>{t(long > 12000 ? 'scr.slow' : 'scr.connecting')}</small>}
        </span>
      )}
    </>
  );
}
/** What I show, straight from what is captured: nothing is encoded or sent for it. Tells how large it is shown, so that
 * pictures made only for it (net/screens.ts `peek`) are no larger than needed. */
function Mine({ video }: { video?: (v: HTMLVideoElement | null) => void }) {
  const s = useApp(),
    r = useRef<HTMLVideoElement>(null),
    live = s.call?.show && app.screens?.mine?.stream.id;
  useEffect(() => {
    video?.(r.current);
    return () => video?.(null);
  }, [video]);
  useEffect(() => {
    const v = r.current;
    if (!v) return;
    v.srcObject = app.screens?.mine?.stream ?? null;
    void v.play().catch(() => {});
  }, [live]);
  useEffect(() => {
    const v = r.current;
    if (!v) return;
    // in picture-in-picture my own picture is as large as that window (0.7.6)
    let pip:
      | {
          width: number;
          height: number;
          addEventListener: Window['addEventListener'];
          removeEventListener: Window['removeEventListener'];
        }
      | undefined;
    const tell = () => {
      const b = v.getBoundingClientRect(),
        k = devicePixelRatio || 1;
      if (pip) app.screens?.peek(pip.width * k, pip.height * k);
      else if (document.hidden || b.width <= 1) app.screens?.peek();
      else app.screens?.peek(b.width * k, b.height * k);
    };
    const enter = (e: Event) => {
      pip = (e as Event & { pictureInPictureWindow: typeof pip }).pictureInPictureWindow;
      pip?.addEventListener('resize', tell);
      tell();
    };
    const leave = () => {
      pip?.removeEventListener('resize', tell);
      pip = undefined;
      tell();
    };
    const o = new ResizeObserver(tell);
    o.observe(v);
    document.addEventListener('visibilitychange', tell);
    v.addEventListener('enterpictureinpicture', enter);
    v.addEventListener('leavepictureinpicture', leave);
    tell();
    return () => {
      o.disconnect();
      document.removeEventListener('visibilitychange', tell);
      v.removeEventListener('enterpictureinpicture', enter);
      v.removeEventListener('leavepictureinpicture', leave);
      pip?.removeEventListener('resize', tell);
      app.screens?.peek();
    };
  }, []);
  return <video ref={r} playsInline autoPlay muted />;
}
/** A window that can stand on another display or beside a game. It belongs to this page, so it closes with the call. */
function Own({
  id,
  title,
  close,
  children,
}: {
  id: string;
  title: string;
  close: () => void;
  children: (d: Document) => ReactNode;
}) {
  const [win, setWin] = useState<Window>(),
    shut = useRef(close);
  shut.current = close;
  useEffect(() => {
    const w = window.open('', 'jt-watch-' + id, 'popup,width=1120,height=630');
    if (!w) return shut.current();
    w.document.title = title;
    w.document.documentElement.className = 'own ' + document.documentElement.className;
    w.document.documentElement.dataset.theme = 'dark';
    w.document.documentElement.style.cssText = document.documentElement.style.cssText; // the caption look
    for (const l of document.querySelectorAll<HTMLLinkElement>('link[rel=stylesheet]')) {
      const x = w.document.createElement('link');
      x.rel = 'stylesheet';
      x.href = l.href;
      w.document.head.append(x);
    }
    const gone = () => shut.current();
    w.addEventListener('pagehide', gone);
    setWin(w);
    return () => {
      w.removeEventListener('pagehide', gone);
      w.close();
    };
  }, [id]);
  return win ? createPortal(children(win.document), win.document.body) : null;
}

/** One picture somebody shows, with everything that can be done with it behind a right click or a long press. */
function Shown({
  c,
  id,
  full,
  fill,
  own,
  children,
}: {
  c: Call;
  id: string;
  full: boolean;
  fill: () => void;
  own: () => void;
  children: ReactNode;
}) {
  const t = useT(),
    m = useMenu(),
    x = c.shows.find(v => v.id === id)!,
    done = (f: () => void) => () => {
      m.close();
      f();
    };
  return (
    <div className="scr" onDoubleClick={fill} {...m.bind}>
      {children}
      <Float m={m} label={app.nameOf(id)}>
        <h4 className="mhead">
          <Face p={app.look(id)} size={22} />
          {app.nameOf(id)}
        </h4>
        <Item
          icon={full ? 'shrink' : 'expand'}
          label={t(full ? 'scr.small' : 'scr.full')}
          act={done(() => void (full ? document.exitFullscreen() : fill()))}
        />
        {!full && !touch && <Item icon="popout" label={t('scr.own')} act={done(own)} />}
        {x.audio && (
          <Item
            icon={x.volume ? 'speak' : 'cc'}
            label={t(x.volume ? 'scr.quiet' : 'scr.loud')}
            act={done(() => app.setShowVolume(id, x.volume ? 0 : 1))}
          />
        )}
        <Item icon="x" label={t('scr.leave')} act={done(() => app.watch(id, false))} />
      </Float>
    </div>
  );
}
/** What others show and I am not watching yet: one card each. */
export function ShowCards({ c }: { c: Call }) {
  const t = useT();
  return (
    <>
      {c.shows
        .filter(x => !x.watching)
        .map(x => (
          <div key={x.id} className="strip showcard">
            <Face p={app.look(x.id)} size={32} />
            <span className="txt">
              {t('scr.shows', { a: app.nameOf(x.id), b: t('scr.' + x.kind).toLocaleLowerCase() })}
            </span>
            <button className="btn main" onClick={() => app.watch(x.id, true)}>
              <I n="screen" s={18} />
              {t('scr.watch')}
            </button>
          </div>
        ))}
    </>
  );
}

const pipOk = typeof document !== 'undefined' && !!document.pictureInPictureEnabled;
const MINE = ' mine'; // my own picture among the watched ones (no person key starts with a space)
export type ShareLayout = NonNullable<Settings['share']>;
export const defaultShare: ShareLayout = { mode: 'auto', split: 0.5, side: 0.62, collapsed: false };
const shareOf = (s: Settings): ShareLayout => ({ ...defaultShare, ...s.share });
const putShare = (p: Partial<ShareLayout>) => app.setSetting({ share: { ...shareOf(app.state.set), ...p } });

/** The pictures being watched beside the conversation: stacked above it or at its side, the divider between them can be dragged,
 * and the pictures can be folded into one line or taken out in picture-in-picture (0.7.6: a large preview used to squeeze the
 * transcript and the chat to almost nothing). The conversation is always the same element, so nothing typed is lost. */
export function Work({ c, watching, children }: { c: Call; watching: boolean; children: ReactNode }) {
  const s = useApp(),
    t = useT(),
    l = shareOf(s.set),
    box = useRef<HTMLDivElement>(null),
    [wide, setWide] = useState(false),
    [drag, setDrag] = useState<number>();
  useEffect(() => {
    const b = box.current;
    if (!b) return;
    const o = new ResizeObserver(() => setWide(b.clientWidth >= 1100));
    o.observe(b);
    return () => o.disconnect();
  }, []);
  const side = watching && !l.collapsed && (l.mode === 'side' || (l.mode === 'auto' && wide));
  const frac = drag ?? (side ? l.side : l.split);
  const at = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect();
    const x = side ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height;
    return Math.min(0.8, Math.max(0.25, x));
  };
  const save = (v: number) => putShare(side ? { side: v } : { split: v });
  return (
    <div
      ref={box}
      className={'work' + (watching ? ' watching' : '') + (side ? ' side' : '') + (l.collapsed ? ' folded' : '')}
      style={
        watching && !l.collapsed
          ? ({
              '--share': frac,
              '--talk-min': frac > (side ? defaultShare.side : defaultShare.split) + 0.01 ? '44px' : '96px',
            } as CSSProperties)
          : undefined
      }
    >
      {watching && (
        <Watch
          c={c}
          collapsed={l.collapsed}
          side={side}
          fold={collapsed => putShare({ collapsed })}
          turn={() => putShare({ mode: side ? 'stack' : 'side' })}
        />
      )}
      {watching && !l.collapsed && (
        <div
          className="divider"
          role="separator"
          tabIndex={0}
          aria-orientation={side ? 'vertical' : 'horizontal'}
          aria-label={t('scr.divider')}
          aria-valuemin={25}
          aria-valuemax={80}
          aria-valuenow={Math.round(frac * 100)}
          onPointerDown={e => {
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
            setDrag(at(e));
          }}
          onPointerMove={e => drag !== undefined && setDrag(at(e))}
          onPointerUp={e => {
            if (drag === undefined) return;
            save(at(e));
            setDrag(undefined);
          }}
          onLostPointerCapture={() => setDrag(undefined)}
          onDoubleClick={() => save(side ? defaultShare.side : defaultShare.split)}
          onKeyDown={e => {
            const k = side ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
            const d = e.key === k[0] ? -0.05 : e.key === k[1] ? 0.05 : 0;
            if (!d) return;
            e.preventDefault();
            save(Math.min(0.8, Math.max(0.25, frac + d)));
          }}
        />
      )}
      <div className="convo">{children}</div>
    </div>
  );
}

/** The pictures that were chosen. */
function Watch({
  c,
  collapsed,
  side,
  fold,
  turn,
}: {
  c: Call;
  collapsed: boolean;
  side: boolean;
  fold: (collapsed: boolean) => void;
  turn: () => void;
}) {
  const t = useT(),
    [own, setOwn] = useState<string[]>([]),
    [full, setFull] = useState(false),
    [pip, setPip] = useState<string>(),
    box = useRef<HTMLDivElement>(null),
    videos = useRef(new Map<string, HTMLVideoElement>()),
    refs = useRef(new Map<string, (v: HTMLVideoElement | null) => void>()),
    seen = c.shows.filter(x => x.watching),
    peek = !!c.show?.peek;
  useEffect(() => {
    const out = () => setPip(undefined);
    document.addEventListener('leavepictureinpicture', out, true);
    return () => {
      document.removeEventListener('leavepictureinpicture', out, true);
      if (document.pictureInPictureElement) void document.exitPictureInPicture().catch(() => {});
    };
  }, []);
  const togglePip = async (id: string) => {
    if (pip === id) {
      await document.exitPictureInPicture().catch(() => {});
      return;
    }
    const v = videos.current.get(id);
    if (!v) return;
    try {
      await v.requestPictureInPicture();
      setPip(id);
    } catch {
      app.toast('scr.pip.no', 'bad');
    }
  };
  // picture-in-picture, conversation below or beside, fold: for the others' pictures and for my own
  const layoutTools = (id: string) => (
    <>
      {pipOk && (
        <IconBtn
          n="pip"
          s={17}
          label={t(pip === id ? 'scr.pip.off' : 'scr.pip')}
          on={pip === id}
          onClick={() => void togglePip(id)}
        />
      )}
      {!full && (
        <>
          <IconBtn n={side ? 'rows' : 'side'} s={17} label={t(side ? 'scr.stack' : 'scr.side')} onClick={turn} />
          <IconBtn n="min" s={17} label={t('scr.fold')} onClick={() => fold(true)} />
        </>
      )}
    </>
  );
  const keep = (id: string) => {
    let f = refs.current.get(id);
    if (!f)
      refs.current.set(
        id,
        (f = (v: HTMLVideoElement | null) => {
          if (v) videos.current.set(id, v);
          else videos.current.delete(id);
        }),
      );
    return f;
  };
  useEffect(() => {
    const f = () => setFull(document.fullscreenElement === box.current && !!box.current);
    document.addEventListener('fullscreenchange', f);
    return () => document.removeEventListener('fullscreenchange', f);
  }, []);
  const tools = (id: string, where: 'here' | 'own') => {
    const x = c.shows.find(v => v.id === id)!;
    return (
      <div className="tools2">
        <Face p={app.look(id)} size={24} />
        <b>{app.nameOf(id)}</b>
        {x.audio && (
          <label title={t('scr.volume')}>
            <I n="speak" s={17} />
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={x.volume}
              aria-label={t('scr.volume')}
              onChange={e => app.setShowVolume(id, +e.target.value)}
            />
          </label>
        )}
        {where === 'here' && (
          <>
            {layoutTools(id)}
            {!full && !touch && <IconBtn n="popout" s={17} label={t('scr.own')} onClick={() => setOwn([...own, id])} />}
            <IconBtn
              n={full ? 'shrink' : 'expand'}
              s={18}
              label={t(full ? 'scr.small' : 'scr.full')}
              onClick={() => void (full ? document.exitFullscreen() : fill(box.current))}
            />
          </>
        )}
        <IconBtn n="x" s={17} label={t('scr.leave')} onClick={() => app.watch(id, false)} />
      </div>
    );
  };
  const names = [...(peek ? [t('scr.mine.short')] : []), ...seen.map(x => app.nameOf(x.id))].join(', ');
  return (
    <>
      {collapsed && (
        <div className="watchbar">
          <I n="screen" s={18} />
          <span className="txt">{t('scr.folded', { a: names })}</span>
          {pip && <small>{t('scr.pip.on')}</small>}
          <button className="btn soft" onClick={() => fold(false)}>
            <I n="expand" s={17} />
            {t('scr.unfold')}
          </button>
        </div>
      )}
      {(!!seen.length || peek) && (
        <div
          ref={box}
          className={'watch' + (full ? ' full' : '') + (collapsed ? ' hidden' : '')}
          data-n={Math.min(4, seen.length + +peek)}
        >
          {peek && (
            <div className="scr mine" onDoubleClick={() => void (full ? document.exitFullscreen() : fill(box.current))}>
              <Mine video={keep(MINE)} />
              {pip === MINE && (
                <div className="pipped">
                  <p className="sub">{t('scr.pip.on')}</p>
                  <button className="btn soft" onClick={() => void togglePip(MINE)}>
                    {t('scr.back')}
                  </button>
                </div>
              )}
              <div className="tools2">
                <Face p={app.state.me} size={24} mine />
                <b>{t('scr.mine', { a: c.show!.title || t('scr.' + c.show!.kind) })}</b>
                {layoutTools(MINE)}
                <IconBtn
                  n={full ? 'shrink' : 'expand'}
                  s={18}
                  label={t(full ? 'scr.small' : 'scr.full')}
                  onClick={() => void (full ? document.exitFullscreen() : fill(box.current))}
                />
                <IconBtn n="x" s={17} label={t('scr.unpeek')} onClick={() => app.peekShow(false)} />
              </div>
            </div>
          )}
          {seen.map(x =>
            own.includes(x.id) ? (
              <div key={x.id} className="scr away">
                <p className="sub">{t('scr.isown', { a: app.nameOf(x.id) })}</p>
                <button className="btn soft" onClick={() => setOwn(own.filter(o => o !== x.id))}>
                  {t('scr.back')}
                </button>
                <Own id={x.id} title={app.nameOf(x.id)} close={() => setOwn(o => o.filter(y => y !== x.id))}>
                  {doc => (
                    <div className="scr">
                      <Screen id={x.id} doc={doc} sound />
                      {tools(x.id, 'own')}
                      <Subs c={c} />
                    </div>
                  )}
                </Own>
              </div>
            ) : (
              <Shown
                key={x.id}
                c={c}
                id={x.id}
                full={full}
                fill={() => fill(box.current)}
                own={() => setOwn([...own, x.id])}
              >
                <Screen id={x.id} sound video={keep(x.id)} />
                {pip === x.id && (
                  <div className="pipped">
                    <p className="sub">{t('scr.pip.on')}</p>
                    <button className="btn soft" onClick={() => void togglePip(x.id)}>
                      {t('scr.back')}
                    </button>
                  </div>
                )}
                {tools(x.id, 'here')}
              </Shown>
            ),
          )}
          {full && <Subs c={c} />}
        </div>
      )}
    </>
  );
}
