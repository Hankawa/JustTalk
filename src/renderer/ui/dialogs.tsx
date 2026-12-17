// Short questions in front of everything else: adding somebody, joining, inviting, and answering a call.
import { useEffect, useState } from 'react';
import { app } from '../app.ts';
import { jt } from '../engine-client.ts';
import { appInvite, parseInvite, WEB_HOME } from '../../net/crypto.ts';
import { CopyBtn, Dialog, I, useApp, useT } from './common.tsx';
import { Face } from './face.tsx';
import { FriendCode } from './home.tsx';
import { FriendPick } from './chat.tsx';
import { byPresence } from './sidebar.tsx';

export function AddFriend({ close }: { close: () => void }) {
  const t = useT(),
    [v, set] = useState(app.state.adding ?? ''),
    [r, setR] = useState<string>();
  return (
    <Dialog title={t('addfriend')} onClose={close}>
      <form
        className="stack"
        onSubmit={e => {
          e.preventDefault();
          const x = app.addFriend(v);
          setR(x);
          if (x === 'ok') set('');
        }}
      >
        <label className="field">
          <span>{t('add.code')}</span>
          <span className="pair">
            <input
              autoFocus
              value={v}
              onChange={e => {
                set(e.target.value);
                setR(undefined);
              }}
              placeholder="jt1…"
              spellCheck={false}
            />
            <button className="btn main" disabled={!v.trim()}>
              {t('add')}
            </button>
          </span>
        </label>
        {r && <p className={r === 'ok' ? 'good' : 'warn'}>{t('add.' + r)}</p>}
      </form>
      <FriendCode />
    </Dialog>
  );
}
export function JoinRoom({ close }: { close: () => void }) {
  const t = useT(),
    [v, set] = useState(''),
    [bad, setBad] = useState(false);
  return (
    <Dialog title={t('joinroom')} onClose={close}>
      <form
        className="stack"
        onSubmit={e => {
          e.preventDefault();
          const i = parseInvite(v);
          if (!i) return setBad(true);
          close();
          void app.join(i.secret, i.name || t('room'), 'room');
        }}
      >
        <label className="field">
          <span>{t('join.link')}</span>
          <span className="pair">
            <input
              autoFocus
              value={v}
              onChange={e => {
                set(e.target.value);
                setBad(false);
              }}
              placeholder={(jt.web?.base ?? WEB_HOME) + '#join/…'}
              spellCheck={false}
            />
            <button className="btn main" disabled={!v.trim()}>
              {t('join')}
            </button>
          </span>
        </label>
        {bad && <p className="warn">{t('join.bad')}</p>}
      </form>
    </Dialog>
  );
}
export function NewGroup({ close }: { close: () => void }) {
  const s = useApp(),
    t = useT(),
    [v, set] = useState(''),
    [sel, setSel] = useState<string[]>([]),
    fr = s.friends.filter(f => f.state === 'friend').sort(byPresence);
  return (
    <Dialog title={t('newgroup')} onClose={close}>
      <form
        className="stack"
        onSubmit={e => {
          e.preventDefault();
          const g = app.createGroup(v, sel);
          close();
          app.go({ k: 'group', secret: g.secret });
        }}
      >
        <label className="field">
          <span>{t('g.name')}</span>
          <input autoFocus maxLength={32} value={v} onChange={e => set(e.target.value)} />
        </label>
        {!!fr.length && (
          <div className="field">
            <span>{t('invite')}</span>
            <FriendPick fr={fr} sel={sel} set={setSel} />
          </div>
        )}
        <div className="acts end">
          <button className="btn main" disabled={!v.trim()}>
            {t('create')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
export function CallInvite({ close }: { close: () => void }) {
  const s = useApp(),
    t = useT(),
    [sent, setSent] = useState<string[]>([]),
    c = s.call,
    fr = s.friends.filter(f => f.state === 'friend' && app.online(f.pk) && !c?.people.some(p => p.id === f.pk));
  useEffect(() => {
    if (!c) close();
  }, [!c]);
  if (!c) return null;
  return (
    <Dialog title={t('invite')} onClose={close}>
      <div className="stack">
        {fr.map(f => (
          <div key={f.pk} className="item">
            <Face p={f} size={38} />
            <span className="txt">
              <b>{app.nameOf(f.pk)}</b>
            </span>
            <button
              className="btn soft"
              disabled={sent.includes(f.pk) || f.dnd}
              onClick={() => {
                app.inviteToCall(f.pk);
                setSent([...sent, f.pk]);
              }}
            >
              {t(f.dnd ? 'dnd' : sent.includes(f.pk) ? 'invite.sent' : 'call')}
            </button>
          </div>
        ))}
        {!fr.length && <p className="sub">{t('invite.none')}</p>}
        <hr />
        <p className="sub">{t('invite.d')}</p>
        <CopyBtn text={app.inviteLink(c.secret, c.name)} label={t('invite.copy')} kind="main" />
      </div>
    </Dialog>
  );
}
export function Invited() {
  const s = useApp(),
    t = useT(),
    i = s.invite!,
    name = i.name || t('room');
  return (
    <Dialog title={t('invited')} onClose={() => app.dismissInvite()}>
      <div className="stack">
        <p className="lead">
          {t(i.ch ? (i.ch.kind === 'voice' ? 'invited.voice' : 'invited.text') : 'invited.d', { a: name })}
        </p>
        {jt.web && !matchMedia('(pointer: coarse)').matches && (
          <a className="sub" href={appInvite(i.secret, name, i.ch)}>
            {t('invited.app')}
          </a>
        )}
        <div className="acts end">
          {!i.ch && (
            <button className="btn soft" onClick={() => app.keepGroup(i.secret, name)}>
              {t('invited.keep')}
            </button>
          )}
          <button className="btn main" onClick={() => app.acceptInvite(i)}>
            {t('join')}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
export function Incoming() {
  const s = useApp(),
    t = useT(),
    i = s.incoming!,
    f = app.friend(i.from);
  useEffect(() => {
    void app.mixer.ctx.resume();
    if (!s.set.sounds) return;
    app.mixer.chime('ring');
    const x = setInterval(() => app.mixer.chime('ring'), 2400);
    return () => {
      clearInterval(x);
      app.mixer.hush('~ui');
    };
  }, []);
  if (!f) return null;
  return (
    <div className="incoming" role="alertdialog" aria-label={t('ring', { a: app.nameOf(f.pk) })}>
      <Face p={f} size={56} />
      <span className="txt">
        <b>{app.nameOf(f.pk)}</b>
        <small>{t(s.call ? 'ring.switch' : 'ring.d')}</small>
      </span>
      <button className="icon hang" aria-label={t('decline')} title={t('decline')} onClick={() => app.answer(false)}>
        <I n="phone" />
      </button>
      <button className="btn go" autoFocus onClick={() => app.answer(true)}>
        <I n="phone" s={18} />
        {t('answer')}
      </button>
    </div>
  );
}
