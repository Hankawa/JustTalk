// What only the browser version shows: one page instead of a set-up, a reminder to keep the identity safe, and the second tab.
import { useEffect, useState } from 'react';
import { app } from '../app.ts';
import { jt } from '../engine-client.ts';
import { Dialog, I, Spin, Switch, useApp, useT } from './common.tsx';
import { Record } from './audio.tsx';
import { Face } from './face.tsx';
import { PictureEditor } from './profile.tsx';
import { RegionPick, UiLangSelect } from './settings.tsx';
import { RegionChips } from './newcomer.tsx';
import { LangOne, langName } from './langs.tsx';
import { Greeting } from './onboarding.tsx';
import { PasskeySignIn } from './keep.tsx';

/** Somebody followed a link and wants to talk. One press: the name and the language are already there, and can be changed here or any time later.
 *  The press is needed anyway: browsers play nothing and ask for the microphone of nobody who has not touched the page, and it keeps
 *  anybody who allowed the microphone before from being heard the moment they open an old link (docs/research/35-first-join.md). */
export function Start() {
  const s = useApp(),
    t = useT(),
    name = s.me.name.trim(),
    first = s.me.hears[0],
    [open, setOpen] = useState(false),
    offer = jt.web?.cloud()?.auto && !s.set.cloud && s.set.cloudCalls === undefined,
    [allow, setAllow] = useState(true),
    [before, setBefore] = useState(false);
  const go = () => {
    if (!name) return;
    const i = s.invite;
    void app.mixer.ctx.resume();
    if (offer) app.setSetting({ cloudCalls: allow });
    app.finishOnboarding();
    if (i) app.acceptInvite(i);
  };
  return (
    <main className="ob start">
      <aside>
        <Greeting />
      </aside>
      <form
        className="page"
        onSubmit={e => {
          e.preventDefault();
          go();
        }}
      >
        <div className="body stack">
          <h1>
            {s.invite
              ? t(s.invite.ch ? (s.invite.ch.kind === 'voice' ? 'invited.voice' : 'invited.text') : 'invited.d', {
                  a: s.invite.name || t('room'),
                })
              : t('web.start')}
          </h1>
          <p className="lead">{t(jt.web ? 'web.start.d' : 'start.d')}</p>
          {open ? (
            <>
              <label className="field">
                <span>{t('p.name')}</span>
                <input
                  autoFocus
                  maxLength={24}
                  value={s.me.name}
                  onChange={e => app.setProfile({ name: e.target.value })}
                />
              </label>
              <PictureEditor size={72} />
              <div className="field">
                <span>{t('lang.hear')}</span>
                <LangOne value={first} label={t('lang.hear')} set={l => app.hearFirst(l)} />
                <small>{t('lang.hear.d')}</small>
              </div>
              <RegionPick />
            </>
          ) : (
            <div className="item me-line">
              <Face p={s.me} size={44} mine mark={{ lang: first, from: s.me.from }} />
              <span className="txt">
                <b>{s.me.name}</b>
                <small>{t('start.hears', { a: langName(first, s.set.ui) })}</small>
              </span>
              <button type="button" className="btn text" onClick={() => setOpen(true)}>
                {t('change')}
              </button>
            </div>
          )}
          {!open && <RegionChips />}
          {offer && <Switch on={allow} set={setAllow} label={t('cloud.use')} hint={t('cloud.calls')} />}
          {before ? (
            <>
              <PasskeySignIn />
              <button
                type="button"
                className="btn text"
                onClick={() => void jt.cardPick().then(r => r && app.gotCard(r))}
              >
                <I n="idcard" s={18} />
                {t('ob.card')}
              </button>
              <small className="sub">{t('ho.hint')}</small>
            </>
          ) : (
            <button type="button" className="btn text before" onClick={() => setBefore(true)}>
              {t('start.before')}
            </button>
          )}
        </div>
        <footer>
          <UiLangSelect />
          <button className="btn main wide" disabled={!name} autoFocus={!open}>
            {offer && allow ? t(s.invite ? 'cloud.join' : 'cloud.start') : t(s.invite ? 'join' : 'web.go')}
          </button>
        </footer>
      </form>
    </main>
  );
}

/** The browser may forget everything. Only said once there is something to lose. */
export function KeepSafe({ ask, at }: { ask: (d: string) => void; at: 'list' | 'page' }) {
  const s = useApp(),
    t = useT(),
    [hidden, hide] = useState(() => +(localStorage.keepLater ?? 0));
  if (!jt.web || s.call || s.cardAt || s.keeping || Date.now() - hidden < 3 * 864e5) return null;
  if (!s.friends.some(f => f.state === 'friend') && !s.groups.length) return null;
  // once there is something to lose: keeping the account where this server offers it (0.6.23), else an identity card
  const keep = app.keepOffered();
  return (
    <div className={'strip keep in' + at}>
      <I n={keep ? 'key' : 'idcard'} s={18} />
      <span className="txt">{t(keep ? 'keep.offer' : 'web.keep')}</span>
      <button className="btn text" onClick={() => hide((localStorage.keepLater = Date.now()))}>
        {t('later')}
      </button>
      <button className="btn soft" onClick={() => ask('settings:id')}>
        {t(keep ? 'keep.t' : 'id.save')}
      </button>
    </div>
  );
}

/** Where translations come from when there are no models on this device. */
export function WhoTranslates() {
  const s = useApp(),
    t = useT(),
    can = app.helpers();
  return (
    <>
      <p className="sub">{t('who.d')}</p>
      <h3>{t('who.friends')}</h3>
      {can.map(f => (
        <div key={f.pk} className="item">
          <Face p={f} size={38} dot="on" />
          <span className="txt">
            <b>{app.nameOf(f.pk)}</b>
            <small>{t(app.abilityOf(f.pk) === 3 ? 'who.free' : 'who.ask')}</small>
          </span>
        </div>
      ))}
      {!can.length && (
        <p className="sub">{t(s.friends.some(f => f.state === 'friend') ? 'who.none' : 'who.nofriends')}</p>
      )}
      {jt.web?.cloud() && (
        <>
          <h3>{t('cloud')}</h3>
          <CommunityPool />
          <CloudService />
        </>
      )}
    </>
  );
}

/** The community cloud of this server: a switch, one line on what it means, and the rest folded away until somebody wants to read it. */
export function CloudService({ close }: { close?: () => void }) {
  const s = useApp(),
    t = useT(),
    info = app.cloudInfo(),
    c = s.cloud,
    [code, setCode] = useState(''),
    [bad, setBad] = useState(''),
    [busy, setBusy] = useState(false),
    /** the browser asks only when nobody else can; the desktop program uses it instead of its own engine, by choice */
    key = jt.web ? 'cloud' : 'cloudSelf',
    auto = !!jt.web?.cloud()?.auto,
    on = auto ? s.set.cloud || !!s.set.cloudCalls : s.set[key],
    active = on && (!auto || s.set.cloud || s.call?.cloudNeeded);
  const need = on && c?.up && c.no === 'no-access';
  return (
    <>
      <Switch
        label={t(jt.web ? 'cloud.use' : 'cloud.self')}
        hint={t(auto ? 'cloud.calls' : jt.web ? 'cloud.use.d' : 'cloud.self.d')}
        on={on}
        set={v => {
          app.setSetting(auto ? { cloudCalls: v, cloud: false } : { [key]: v });
          setBad('');
        }}
      />
      {active && !c?.up && (
        <p className="busy">
          <Spin />
          {t('link.connecting')}
        </p>
      )}
      {active && c?.up && (c.no ? c.no !== 'no-access' : !(c.hear && c.speak)) && (
        <p className="sub">{t(c.no ? 'cloud.no.' + c.no : 'cloud.part')}</p>
      )}
      {need && (
        <form
          className="stack"
          onSubmit={async e => {
            e.preventDefault();
            setBusy(true);
            setBad('');
            try {
              await app.redeem(code);
              setCode('');
              close?.();
            } catch (x) {
              setBad((x as Error).message === 'slow-down' ? 'cloud.wait' : 'cloud.bad');
            }
            setBusy(false);
          }}
        >
          <label className="field">
            <span>{t('cloud.code')}</span>
            <span className="pair">
              <input value={code} spellCheck={false} autoCapitalize="none" onChange={e => setCode(e.target.value)} />
              <button className="btn main" disabled={!code.trim() || busy}>
                {t('cloud.go')}
              </button>
            </span>
            <small>{t('cloud.code.d')}</small>
          </label>
          {bad && <p className="warn">{t(bad)}</p>}
        </form>
      )}
      <details className="more">
        <summary>{t('cloud.how')}</summary>
        {auto && on && (
          <Switch
            label={t('cloud.text')}
            hint={t('cloud.text.d')}
            on={s.set.cloud}
            set={v => app.setSetting({ cloud: v, cloudCalls: true })}
          />
        )}
        <p>
          {t('cloud.who', { a: info?.ours ? t('cloud') : (info?.by ?? '') })}
          {info?.ours && ' ' + t('cloud.who.ours')}
        </p>
      </details>
    </>
  );
}
/** The community's month, for everybody: a shared resource, not anybody's balance, and nothing to pay. */
export function CommunityPool() {
  const t = useT(),
    [p, setP] = useState<{ on: boolean; left?: number }>();
  useEffect(() => {
    let live = true;
    const get = () => void app.poolStatus().then(x => live && setP(x));
    get();
    const i = setInterval(get, 60e3);
    return () => {
      live = false;
      clearInterval(i);
    };
  }, []);
  if (p?.left === undefined) return null;
  return (
    <div className="field pool">
      <span>{t('pool.t')}</span>
      <progress value={p.on ? p.left : 0} max={1} />
      <small>{p.on && p.left > 0 ? t('pool.left', { a: Math.round(p.left * 100) }) : t('pool.off')}</small>
    </div>
  );
}
/** Asked for from inside a call where nobody can translate. */
export function CloudDialog({ close }: { close: () => void }) {
  const t = useT(),
    s = useApp(),
    ready = (s.set.cloud || s.set.cloudCalls) && s.cloud?.up && !s.cloud.no;
  return (
    <Dialog title={t('cloud')} onClose={close}>
      <div className="stack">
        <CloudService close={close} />
        {ready && (
          <div className="acts end">
            <button className="btn main" onClick={close}>
              {t('done')}
            </button>
          </div>
        )}
      </div>
    </Dialog>
  );
}

/** One's own voice without models on the device: friends' computers learn it by listening, or a recording is stored with the paid service. */
export function WebVoice() {
  const s = useApp(),
    t = useT();
  return (
    <>
      <p className="sub">{t('voice.friends')}</p>
      {s.voice && (
        <div className="acts">
          <span className="good">
            <I n="check" s={17} />
            {s.voice.synced && !s.voice.n ? t('vs.restored') : t('voice.learned', { a: s.voice.n })}
          </span>
          <button className="btn text bad" onClick={() => void app.deleteVoice()}>
            {t('voice.delete')}
          </button>
        </div>
      )}
      <CloudVoice />
    </>
  );
}
/** A voice of one's own in the cloud: made from a recording only after the person has read who receives it and what is kept. */
export function CloudVoice() {
  const s = useApp(),
    t = useT(),
    c = app.cloudInfo(),
    on = jt.web ? s.set.cloud : s.set.cloudSelf,
    [st, setSt] = useState<'idle' | 'agree' | 'rec' | 'work'>('idle'),
    [err, setErr] = useState('');
  const run = async (f: () => Promise<void>) => {
    setSt('work');
    setErr('');
    try {
      await f();
    } catch (e) {
      const m = (e as Error).message;
      setErr(/^(voice-|mic\.)/.test(m) ? m : 'cloud.voice.fail');
    }
    setSt('idle');
  };
  if (!c?.voices || !on || !s.cloud?.up || s.cloud.no) return null;
  return (
    <>
      <h3>{t('cloud.voice')}</h3>
      {st === 'rec' ? (
        <Record
          done={x => void run(() => app.makeCloudVoice(x))}
          failed={m => {
            setErr(m);
            setSt('idle');
          }}
        />
      ) : st === 'work' ? (
        <p className="busy">
          <Spin />
          {t('voice.work')}
        </p>
      ) : s.cloud.voice ? (
        <div className="acts">
          <span className="good">
            <I n="check" s={17} />
            {t('cloud.voice.on')}
          </span>
          <button className="btn text bad" onClick={() => void run(() => app.dropCloudVoice())}>
            {t('voice.delete')}
          </button>
        </div>
      ) : st === 'agree' ? (
        <div className="note">
          <p>{t(c.ours ? 'cloud.voice.agree.ours' : 'cloud.voice.agree', { a: c.ours ? t('cloud') : c.by })}</p>
          <div className="acts">
            <button className="btn main" onClick={() => setSt('rec')}>
              {t('cloud.voice.yes')}
            </button>
            <button className="btn text" onClick={() => setSt('idle')}>
              {t('cancel')}
            </button>
          </div>
        </div>
      ) : (
        <>
          <p className="sub">{t('cloud.voice.d')}</p>
          <button className="btn soft" onClick={() => setSt('agree')}>
            <I n="mic" s={18} />
            {t('voice.rec')}
          </button>
        </>
      )}
      {err && <p className="warn">{t(err)}</p>}
    </>
  );
}
/** Desktop: the community cloud as a choice, never by itself. The computer's own engine stays the default. */
export function DesktopCloud() {
  const s = useApp(),
    t = useT(),
    c = app.cloudInfo();
  useEffect(() => void app.lookCloud(), []);
  return (
    <>
      <h3>{t('cloud.self.t')}</h3>
      <CommunityPool />
      {c ? (
        <>
          <CloudService />
          {s.set.cloudSelf && <CloudVoice />}
        </>
      ) : (
        <p className="sub">{t(s.set.cloudSelf ? 'link.connecting' : 'cloud.self.none')}</p>
      )}
    </>
  );
}
