// "Keep my account" (net/keep.ts, docs/research/35-first-join.md). Off until the person turns it on, here in Settings › Account or from the reminder
// that appears once there is something to lose. A passkey where it really works; a link sent to one's own mailbox everywhere else.
import { useEffect, useState } from 'react';
import { app } from '../app.ts';
import { jt } from '../engine-client.ts';
import { CopyBtn, I, Spin, useApp, useT } from './common.tsx';

/** Whether a passkey can hold the key in this browser: asked once. */
let passkeyHere: Promise<boolean> | undefined;
export function usePasskeyHere() {
  const [can, set] = useState(false);
  useEffect(() => {
    let live = true;
    void (passkeyHere ??= jt.web?.passkey.can() ?? Promise.resolve(false)).then(v => live && set(v));
    return () => {
      live = false;
    };
  }, []);
  return can;
}
/** Opens the person's own mail program with the link, to themselves: we send no mail and never learn the address. */
export function mailLink(t: (k: string, v?: Record<string, string>) => string) {
  const link = app.keepLink();
  if (!link) return;
  const body = t('keep.mail.body', { a: app.state.me.name, b: link });
  location.href = `mailto:?subject=${encodeURIComponent(t('keep.mail.subject'))}&body=${encodeURIComponent(body)}`;
}

/** Settings › Account */
export function KeepAccount() {
  const s = useApp(),
    t = useT(),
    can = usePasskeyHere(),
    [busy, setBusy] = useState(false),
    [mail, setMail] = useState(false),
    [err, setErr] = useState('');
  if (!jt.web || !app.keepOffered()) return null;
  const k = s.keeping,
    run = async (f: () => Promise<unknown>) => {
      setBusy(true);
      setErr('');
      try {
        await f();
      } finally {
        setBusy(false);
      }
    };
  return (
    <>
      <h3>{t('keep.t')}</h3>
      <p className="sub">{t('keep.d')}</p>
      {k && (
        <p className="good">
          <I n="check" s={17} />
          {t(k.passkey ? 'keep.on.passkey' : 'keep.on')}
          {k.at
            ? ' ' +
              t('keep.at', { a: new Date(k.at).toLocaleString(s.set.ui, { dateStyle: 'medium', timeStyle: 'short' }) })
            : ''}
        </p>
      )}
      {busy ? (
        <p className="busy">
          <Spin />
          {t('keep.busy')}
        </p>
      ) : (
        <div className="acts">
          {can && !k?.passkey && (
            <button
              className="btn main"
              onClick={() =>
                void run(async () => {
                  const r = await app.keepPasskey();
                  if (r !== 'ok') setErr(r === 'no' ? 'keep.nopasskey' : 'keep.failed');
                })
              }
            >
              <I n="key" s={17} />
              {t('keep.passkey')}
            </button>
          )}
          <button
            className={'btn mailme ' + (can && !k?.passkey ? 'soft' : k ? 'soft' : 'main')}
            onClick={() => setMail(true)}
          >
            <I n="mail" s={17} />
            {t('keep.mail')}
          </button>
          {k && (
            <button
              className="btn text bad"
              onClick={() => void run(async () => setErr((await app.keepOff()) ? '' : 'keep.failed'))}
            >
              {t('keep.off')}
            </button>
          )}
        </div>
      )}
      {can && !k?.passkey && <p className="sub">{t('keep.passkey.d')}</p>}
      {mail && (
        <div className="note">
          <p className="warn">{t('keep.mail.warn')}</p>
          <div className="acts">
            <button
              className="btn main"
              onClick={() =>
                void run(async () => {
                  if (!(await app.keepOn())) return setErr('keep.failed');
                  mailLink(t);
                  setMail(false);
                })
              }
            >
              {t('keep.mail.go')}
            </button>
            {k && <CopyBtn text={app.keepLink() ?? ''} label={t('keep.copy')} />}
            <button className="btn text" onClick={() => setMail(false)}>
              {t('cancel')}
            </button>
          </div>
        </div>
      )}
      {k && <p className="sub">{t('keep.off.d')}</p>}
      {err && <p className="warn">{t(err)}</p>}
    </>
  );
}

/** On the start page, under "Used JustChat before?": a passkey brings the kept account back. */
export function PasskeySignIn() {
  const t = useT(),
    can = usePasskeyHere(),
    [busy, setBusy] = useState(false);
  if (!can || !app.keepOffered()) return null;
  return (
    <button
      type="button"
      className="btn soft"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await app.restorePasskey();
        setBusy(false);
      }}
    >
      <I n="key" s={18} />
      {t('keep.signin')}
    </button>
  );
}
