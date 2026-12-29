import { useOverlay } from './ui/overlay.tsx';
import { HudFaces, useHud } from './ui/hudctl.tsx';
import { captionFamily, normalLook } from '../shared/captions.ts';
import { Viewer } from './ui/msgparts.tsx';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { app } from './app.ts';
import { jt } from './engine-client.ts';
import { Dialog, I, IconBtn, Spin, useApp, useT } from './ui/common.tsx';
import { Sidebar } from './ui/sidebar.tsx';
import { Home } from './ui/home.tsx';
import { DmView, GroupView } from './ui/chat.tsx';
import { CallView } from './ui/call.tsx';
import { chatOf } from '../net/place.ts';
import { SettingsView } from './ui/settings.tsx';
import { Onboarding } from './ui/onboarding.tsx';
import { AddFriend, CallInvite, Incoming, Invited, JoinRoom, NewGroup } from './ui/dialogs.tsx';
import { CardDialog, Elsewhere, HandoffDialog, HandoffWait } from './ui/card.tsx';
import { Download, GiveModels, Helping, Offer, progress, Upgrade, VoiceNotes } from './ui/models.tsx';
import { KeepSafe, Start } from './ui/web.tsx';
import './styles.css';
import { KeptStrip, RecordsDialog, ResearchAsk } from './ui/records.tsx';
import { FeedbackDialog } from './ui/feedback.tsx';
import { CallFeedback, RateStrip } from './ui/rate.tsx';
import { featureOf, FeatureIntro, NewsStrip } from './ui/news.tsx';
import { NewcomerStrips } from './ui/newcomer.tsx';

/** Tells about a new version once; never in the middle of a call. */
function UpdateStrip({ ask }: { ask: (d: string) => void }) {
  const s = useApp(),
    t = useT(),
    [hidden, hide] = useState(() => localStorage.updateSeen as string | undefined),
    u = s.update;
  if (app.mustUpdate && !s.call)
    return (
      <div className="strip bad">
        <I n="down" s={18} />
        <span className="txt">{t('up.must')}</span>
        <button
          className="btn main"
          onClick={() => {
            if (jt.web) return void jt.installUpdate();
            void jt.checkUpdate();
            ask('settings:about');
          }}
        >
          {t(jt.web ? 'web.reload' : 'up.now')}
        </button>
      </div>
    );
  const on = u.state === 'available' || u.state === 'downloading' || u.state === 'ready';
  if (s.call || !on || hidden === (u.state === 'downloading' ? 'available' : u.state) + u.version) return null;
  // what the new version brings, when an announcement tells it; else just that there is one
  const feature = !jt.web ? featureOf(u.version) : undefined,
    told = feature ? t('up.new', { a: app.newsIn(feature).title }) : undefined;
  return (
    <div className="strip">
      <I n="down" s={18} />
      <span className="txt">
        {jt.web
          ? t('web.new')
          : u.state === 'downloading'
            ? t('up.downloading', { a: u.version }) + ` ${Math.round(u.percent)}%`
            : u.state === 'ready'
              ? (told ?? t('up.ready', { a: u.version }))
              : (told ?? t('up.available', { a: u.version }))}
      </span>
      {jt.web ? (
        <button className="btn soft" onClick={() => void jt.installUpdate()}>
          {t('web.reload')}
        </button>
      ) : u.state === 'available' ? (
        <button className="btn main" onClick={() => void jt.downloadUpdate()}>
          {t('up.get')}
        </button>
      ) : u.state === 'ready' ? (
        <button className="btn main" onClick={() => void jt.installUpdate()}>
          {t('up.install')}
        </button>
      ) : null}
      {u.state !== 'downloading' && (
        <IconBtn
          n="x"
          s={16}
          label={t('close')}
          onClick={() => hide((localStorage.updateSeen = u.state + u.version))}
        />
      )}
    </div>
  );
}
function Stage({ ask }: { ask: (d: string) => void }) {
  const s = useApp(),
    v = s.view,
    f = v.k === 'dm' ? app.friend(v.pk) : undefined,
    g = v.k === 'group' ? s.groups.find(x => x.secret === v.secret) : undefined;
  if (v.k === 'call' && s.call) {
    // a group's voice is shown as its channel
    const cg = s.groups.find(x => x.secret === s.call!.group);
    if (cg) return <GroupView key={cg.secret} g={cg} ch={chatOf(s.call.ch ?? '')} ask={ask} />;
    return <CallView key={s.call.secret} c={s.call} ask={ask} />;
  }
  if (f) return <DmView key={f.pk} f={f} />;
  if (g && v.k === 'group') return <GroupView key={g.secret} g={g} ch={v.ch} ask={ask} />;
  return <Home ask={ask} />;
}
function Root() {
  const s = useApp(),
    t = useT(),
    [dlg, ask] = useState<string>();
  app.ask = ask;
  useOverlay(s);
  useHud(s);
  useEffect(() => {
    void app.boot();
  }, []);
  useEffect(() => {
    document.documentElement.lang = s.set.ui;
    document.documentElement.dataset.theme = s.set.theme;
  }, [s.set.ui, s.set.theme]);
  useEffect(() => {
    // the caption look (settings → captions): spoken lines and subtitles read these
    const l = normalLook(s.set.captions),
      st = document.documentElement.style;
    if (l.font) st.setProperty('--cap-font', captionFamily(l, 'var(--ui-font)'));
    else st.removeProperty('--cap-font');
    st.setProperty('--cap-scale', String(l.scale));
    st.setProperty('--cap-weight', l.bold ? '600' : '400');
  }, [s.set.captions]);
  useEffect(() => {
    // a card can simply be dropped onto the window
    const over = (e: DragEvent) => e.preventDefault(),
      drop = async (e: DragEvent) => {
        if (e.defaultPrevented) return;
        e.preventDefault();
        const f = e.dataTransfer?.files[0];
        if (f?.type === 'image/png' && !app.state.call)
          app.gotCard(await jt.cardLoad(new Uint8Array(await f.arrayBuffer())));
      };
    addEventListener('dragover', over);
    addEventListener('drop', drop);
    return () => {
      removeEventListener('dragover', over);
      removeEventListener('drop', drop);
    };
  }, []);
  if (!s.booted)
    return (
      <>
        <Bar />
        <HudFaces />
        <main className="boot">
          <Spin />
        </main>
      </>
    );
  if (s.elsewhere)
    return (
      <>
        <Bar />
        <Elsewhere />
      </>
    );
  const close = () => ask(undefined);
  return (
    <>
      <Bar />
      {!s.onboarded ? (
        // the desktop program opened by an invitation: straight to it; models are offered on the strip above the call
        jt.web || s.invite ? (
          <Start />
        ) : (
          <Onboarding />
        )
      ) : (
        <main className={'app' + (s.view.k === 'home' ? '' : ' deep')}>
          <Sidebar ask={ask} />
          <div className="view">
            <UpdateStrip ask={ask} />
            <NewsStrip />
            <KeptStrip ask={ask} />
            <RateStrip ask={ask} />
            <NewcomerStrips />
            <GiveModels />
            <Helping />
            <VoiceNotes />
            <KeepSafe ask={ask} at="page" />
            {jt.web ? null : app.outdated && !progress(s) ? <Upgrade /> : progress(s) ? <Download strip /> : <Offer />}
            <Stage ask={ask} />
          </div>
        </main>
      )}
      {(dlg === 'friend' || (s.adding && s.onboarded)) && (
        <AddFriend
          close={() => {
            close();
            app.linkDone();
          }}
        />
      )}
      {/* a new feature, once: never over another dialog, a call or someone calling */}
      <FeatureIntro busy={!!dlg || !!s.incoming || !!s.adding} />
      {dlg === 'join' && <JoinRoom close={close} />}
      {dlg === 'group' && <NewGroup close={close} />}
      {dlg === 'invite' && <CallInvite close={close} />}
      {dlg?.startsWith('settings') && <SettingsView tab={dlg.split(':')[1] ?? 'me'} close={close} />}
      {dlg?.startsWith('records') && <RecordsDialog id={dlg.split(':')[1]} close={close} />}
      {dlg === 'research' && <ResearchAsk close={close} />}
      {dlg === 'feedback' && <FeedbackDialog close={close} />}
      {dlg === 'feedback:call' && <CallFeedback close={close} />}
      {dlg === 'handoff' && <HandoffDialog close={close} />}
      {s.handoffIn && !s.cardIn && <HandoffWait />}
      {s.cardIn && <CardDialog info={s.cardIn} />}
      {s.invite && s.onboarded && <Invited />}
      {s.incoming && <Incoming key={s.incoming.secret} />}
      <Viewer />
      {s.toast && (
        <div className={'toast ' + s.toast.kind + (s.call ? ' in-call' : '')} role="status" key={s.toast.n}>
          {t(s.toast.text)}
        </div>
      )}
    </>
  );
}
function CloseChoice() {
  const t = useT(),
    [open, setOpen] = useState(false),
    [remember, setRemember] = useState(false);
  useEffect(() => jt.onCloseRequest?.(() => setOpen(true)), []);
  if (!open) return null;
  const cancel = () => {
    setOpen(false);
    setRemember(false);
  };
  const choose = (tray: boolean) => {
    if (remember) app.setSetting({ tray, askClose: false });
    cancel();
    jt.win(tray ? 'hide' : 'quit');
  };
  return (
    <Dialog title={t('exit.action')} onClose={cancel}>
      <div className="stack">
        <p className="sub">{t('tray.d')}</p>
        <label className="row check fbattach">
          <input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} />
          <span>{t('exit.remember')}</span>
        </label>
        <div className="acts end">
          <button className="btn soft" onClick={() => choose(false)}>
            {t('exit.quit')}
          </button>
          <button className="btn main" onClick={() => choose(true)}>
            {t('exit.hide')}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
const Bar = () =>
  jt.web ? null : (
    <>
      <CloseChoice />
      <header className="titlebar">
        <img src="./logo.svg" alt="" width={18} height={18} />
        <span>JustChat</span>
        <div>
          <button aria-label="Minimize" onClick={() => jt.win('min')}>
            <I n="min" s={14} />
          </button>
          <button aria-label="Maximize" onClick={() => jt.win('max')}>
            <I n="max" s={13} />
          </button>
          <button aria-label="Close" className="x" onClick={() => jt.win('close')}>
            <I n="x" s={14} />
          </button>
        </div>
      </header>
    </>
  );
(window as any).__jt = app;
createRoot(document.getElementById('root')!).render(<Root />);
