// Showing a screen in a call, and watching what others show: in the call, full screen, or in a window of its own beside a game.
import { useEffect, useRef, useState, type ReactNode } from 'react';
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
function Screen({ id, doc = document, sound }: { id: string; doc?: Document; sound: boolean }) {
  const s = useApp(),
    t = useT(),
    r = useRef<HTMLVideoElement>(null),
    w = s.call?.shows.find(x => x.id === id);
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
    const tell = () => {
      const b = v.getBoundingClientRect(),
        k = win.devicePixelRatio || 1;
      app.screens?.size(id, b.width * k, b.height * k, !doc.hidden && b.width > 0);
    };
    const o = new win.ResizeObserver(tell);
    o.observe(v);
    doc.addEventListener('visibilitychange', tell);
    tell();
    return () => {
      o.disconnect();
      doc.removeEventListener('visibilitychange', tell);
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
function Mine() {
  const s = useApp(),
    r = useRef<HTMLVideoElement>(null),
    live = s.call?.show && app.screens?.mine?.stream.id;
  useEffect(() => {
    const v = r.current;
    if (!v) return;
    v.srcObject = app.screens?.mine?.stream ?? null;
    void v.play().catch(() => {});
  }, [live]);
  useEffect(() => {
    const v = r.current;
    if (!v) return;
    const tell = () => {
      const b = v.getBoundingClientRect(),
        k = devicePixelRatio || 1;
      if (document.hidden || !b.width) app.screens?.peek();
      else app.screens?.peek(b.width * k, b.height * k);
    };
    const o = new ResizeObserver(tell);
    o.observe(v);
    document.addEventListener('visibilitychange', tell);
    tell();
    return () => {
      o.disconnect();
      document.removeEventListener('visibilitychange', tell);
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
/** Everything that is shown by others: cards to choose from, and the pictures that were chosen. */
export function Watch({ c }: { c: Call }) {
  const t = useT(),
    [own, setOwn] = useState<string[]>([]),
    [full, setFull] = useState(false),
    box = useRef<HTMLDivElement>(null),
    seen = c.shows.filter(x => x.watching),
    rest = c.shows.filter(x => !x.watching),
    peek = !!c.show?.peek;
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
  return (
    <>
      {rest.map(x => (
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
      {(!!seen.length || peek) && (
        <div ref={box} className={'watch' + (full ? ' full' : '')} data-n={Math.min(4, seen.length + +peek)}>
          {peek && (
            <div className="scr mine" onDoubleClick={() => void (full ? document.exitFullscreen() : fill(box.current))}>
              <Mine />
              <div className="tools2">
                <Face p={app.state.me} size={24} mine />
                <b>{t('scr.mine', { a: c.show!.title || t('scr.' + c.show!.kind) })}</b>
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
                <Screen id={x.id} sound />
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
