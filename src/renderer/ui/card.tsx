// The identity card (secret, with a password) and the name card (for everybody). They look different on purpose, so that nobody shows the wrong one.
import { KeepAccount } from './keep.tsx';
import { useEffect, useRef, useState } from 'react';
import { app } from '../app.ts';
import { jt, type CardInfo, type CardOwner } from '../engine-client.ts';
import { LANG } from '../../shared/langs.ts';
import { WEB_HOME } from '../../net/crypto.ts';
import type { Go } from '../../net/handoff.ts';
import { CopyBtn, Dialog, I, IconBtn, Spin, Sure, Switch, useApp, useT } from './common.tsx';
import { Character, Face } from './face.tsx';

export type CardKind = 'identity' | 'name';
const W = 1200,
  H = 756;
const picture = (src: string) =>
  new Promise<HTMLImageElement>((ok, no) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = no;
    i.src = src;
  });
async function draw(c: HTMLCanvasElement, kind: CardKind, face: SVGElement | null, t: (k: string) => string) {
  const g = c.getContext('2d')!,
    me = app.state.me,
    dark = kind === 'identity',
    h = me.hue,
    ink = dark ? '#f6f1fb' : '#2a1f3d',
    soft = dark ? 'rgba(246,241,251,.62)' : 'rgba(42,31,61,.62)',
    font = (px: number, w = 600) =>
      `${w} ${px}px "Segoe UI Variable Display","Segoe UI","Microsoft YaHei UI","Yu Gothic UI","Malgun Gothic","Leelawadee UI",sans-serif`;
  c.width = W;
  c.height = H;
  g.beginPath();
  g.roundRect(0, 0, W, H, [64, 64, 64, 18]);
  g.clip();
  g.fillStyle = dark ? 'oklch(24% .045 300)' : `oklch(95% .035 ${h})`;
  g.fillRect(0, 0, W, H);
  // two speech bubbles in a corner without text: the person's colour, and somebody answering
  for (const [x, y, r, fill, left] of [
    [1010, 716, 236, `oklch(74% .13 ${h})`, 0],
    [742, 770, 128, dark ? 'oklch(38% .06 300)' : '#ffffff', 1],
  ] as const) {
    g.fillStyle = fill;
    g.beginPath();
    g.roundRect(x - r, y - r, 2 * r, 2 * r, left ? [r, r, r, r * 0.3] : [r, r, r * 0.3, r]);
    g.fill();
  }
  const S = 300,
    X = 76,
    Y = 150;
  g.save();
  g.beginPath();
  g.roundRect(X, Y, S, S, [S / 2, S / 2, S / 2, S * 0.16]);
  g.clip();
  g.fillStyle = `oklch(78% .12 ${h})`;
  g.fillRect(X, Y, S, S);
  const src = me.av && app.state.pics[me.av];
  if (src) g.drawImage(await picture(src), X, Y, S, S);
  else if (face) {
    const s = face.cloneNode(true) as SVGElement;
    s.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    s.setAttribute('width', String(S * 2));
    s.setAttribute('height', String(S * 2));
    s.setAttribute('color', '#3a2233');
    s.querySelector('.open')?.remove();
    s.querySelector('.back')?.setAttribute('fill', '#ffffff');
    s.querySelector('.back')?.setAttribute('opacity', '0.35');
    s.querySelector('.eyes')?.setAttribute('fill', 'currentColor');
    g.drawImage(
      await picture('data:image/svg+xml;utf8,' + encodeURIComponent(new XMLSerializer().serializeToString(s))),
      X,
      Y,
      S,
      S,
    );
  }
  g.restore();
  g.fillStyle = ink;
  g.textBaseline = 'alphabetic';
  g.font = font(34, 700);
  g.fillText('JustChat', X, 96);
  g.textAlign = 'right';
  g.font = font(28, 600);
  g.fillStyle = soft;
  g.fillText(t('card.' + kind), W - 76, 96);
  g.textAlign = 'left';
  const L = X + S + 56,
    room = W - L - 76;
  let px = 84;
  g.fillStyle = ink;
  do g.font = font(px, 700);
  while (g.measureText(me.name).width > room && (px -= 4) > 34);
  g.fillText(me.name, L, 268);
  g.font = font(30, 500);
  g.fillStyle = soft;
  g.fillText(
    [...new Set([...me.hears, ...me.learning])]
      .slice(0, 4)
      .map(l => LANG[l].native)
      .join('  ·  '),
    L,
    320,
    room,
  );
  if (me.bio) {
    g.fillStyle = ink;
    g.font = font(30, 400);
    const lines: string[] = [''];
    for (const ch of me.bio.replace(/\s+/g, ' ').match(/[A-Za-zÀ-ӿ0-9'’.,!?-]+\s?|./gu) ?? []) {
      if (g.measureText(lines.at(-1) + ch).width > room) lines.push('');
      lines[lines.length - 1] += ch;
    }
    lines
      .slice(0, 2)
      .forEach((l, i) => g.fillText(i === 1 && lines.length > 2 ? l.trimEnd() + '…' : l, L, 390 + i * 44, room));
  }
  g.font = '500 25px ui-monospace, Consolas, monospace';
  g.fillStyle = soft;
  if (kind === 'name') {
    const code = me.code;
    g.fillText(code.slice(0, 30), X, 620);
    g.fillText(code.slice(30), X, 656);
  } else {
    g.fillText(new Date().toLocaleDateString('sv'), X, 620);
    g.font = font(28, 600);
    g.fillStyle = ink;
    g.fillText(t('card.identity.keep'), X, 668, 530);
  }
}
/** In a browser on a Windows computer: the desktop program, and moving there without starting again. One click downloads it under a name that lets
 *  the new program take over this account and this call (app.moveToApp); a second button opens it when it is already installed. */
export function MoveHint({ call }: { call?: boolean }) {
  const s = useApp(),
    t = useT(),
    c = useRef<HTMLCanvasElement>(null),
    [code, setCode] = useState<string>(),
    [busy, setBusy] = useState(false);
  if (!jt.web?.desktop || !s.set.appHint) return null;
  const get = async () => {
    setBusy(true);
    // the tab must open while the click still counts; it learns where to go once the account waits in the mailboxes
    const tab = open('about:blank', '_blank');
    const r = await app.moveToApp(await bytes(c.current!)).catch(() => ({ error: 'ho.failed' }));
    setBusy(false);
    const to = 'error' in r ? WEB_HOME + 'download/' : `${R2}get.html#latest~${r.code}`;
    if (tab) tab.location.href = to;
    else jt.openExternal(to);
    if (!('error' in r)) setCode(r.code);
  };
  return (
    <div className={'apphint' + (call ? ' strip' : '')}>
      <span hidden>
        <CardView kind="identity" at={c} />
      </span>
      <I n="chip" s={22} />
      <span className="txt">
        <b>{t(code ? 'move.wait' : 'app.hint')}</b>
        {!call && !code && <small>{t('app.hint.d')}</small>}
      </span>
      {code ? (
        <button className="btn soft" onClick={() => (location.href = `justchat://move/${code}`)}>
          <I n="popout" s={18} />
          {t('ho.app')}
        </button>
      ) : (
        <button className="btn soft" disabled={busy} onClick={() => void get()}>
          {busy ? <Spin /> : <I n="down" s={18} />}
          {t('about.download')}
        </button>
      )}
      <IconBtn n="x" label={t('app.hint.hide')} onClick={() => app.setSetting({ appHint: false })} />
    </div>
  );
}
const R2 = 'https://models.justchat.party/download/';
const bytes = (c: HTMLCanvasElement) =>
  new Promise<Uint8Array>((ok, no) =>
    c.toBlob(b => (b ? void b.arrayBuffer().then(a => ok(new Uint8Array(a))) : no(new Error('canvas'))), 'image/png'),
  );
export function CardView({ kind, at }: { kind: CardKind; at?: React.RefObject<HTMLCanvasElement | null> }) {
  const s = useApp(),
    t = useT(),
    own = useRef<HTMLCanvasElement>(null),
    c = at ?? own,
    face = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (c.current) void draw(c.current, kind, face.current?.querySelector('svg') ?? null, t);
  }, [s.me, s.set.ui, kind, s.pics]);
  return (
    <>
      <span ref={face} hidden>
        <Character pk={s.me.pk} look={s.me} />
      </span>
      <canvas ref={c} className="idcard" role="img" aria-label={t('card.' + kind)} />
    </>
  );
}

/** Settings › Identity */
/** "5 minutes ago", in the reader's language */
const ago = (at: number, ui: string) => {
  const m = Math.round((Date.now() - at) / 60e3),
    f = new Intl.RelativeTimeFormat(ui, { numeric: 'auto' });
  return m < 60
    ? f.format(-m, 'minute')
    : m < 2880
      ? f.format(-Math.round(m / 60), 'hour')
      : f.format(-Math.round(m / 1440), 'day');
};
/** The same few letters on every device of one account, to see that it is the same one. */
export const accountId = (pk: string) =>
  pk
    .slice(0, 12)
    .toUpperCase()
    .replace(/(.{4})(?=.)/g, '$1 ');
export function Identity() {
  const s = useApp(),
    t = useT(),
    [dlg, setDlg] = useState<'save' | 'renew' | 'rc' | 'handoff'>(),
    [code, setCode] = useState(''),
    name = useRef<HTMLCanvasElement>(null);
  return (
    <>
      <div className="account">
        <Face p={s.me} size={64} />
        <span className="txt">
          <b>{s.me.name}</b>
          <small>{t('acc.id', { a: accountId(s.me.pk) })}</small>
          <small>{t('acc.devices', { a: Object.keys(s.devices).length + 1 })}</small>
        </span>
      </div>
      <p className="sub">{t('id.d')}</p>
      <div className="acts">
        <button className="btn main" onClick={() => setDlg('handoff')}>
          <I n="link" s={17} />
          {t('ho.go')}
        </button>
      </div>
      {jt.web && !s.keeping && (
        <p className={s.cardAt ? 'sub' : 'warn'}>
          {s.cardAt
            ? t('acc.backup.at', { a: new Date(s.cardAt).toLocaleDateString(s.set.ui, { dateStyle: 'medium' }) })
            : t('acc.backup.no')}
        </p>
      )}
      <KeepAccount />
      <h3>{t('card.identity')}</h3>
      <CardView kind="identity" />
      <div className="acts">
        <button className="btn soft" onClick={() => setDlg('save')}>
          <I n="down" s={17} />
          {t('id.save')}
        </button>
        <button className="btn soft" onClick={() => void jt.cardPick().then(r => r && app.gotCard(r))}>
          {t('id.restore')}
        </button>
      </div>
      <p className="sub">{t('id.one')}</p>
      <h3>{t('dev.list')}</h3>
      <ul className="devs">
        <li>
          <b>{app.thisDevice()}</b>
          <small>{t('dev.this')}</small>
        </li>
        {Object.entries(s.devices)
          .sort((x, y) => y[1].at - x[1].at)
          .map(([id, d]) => (
            <li key={id}>
              <b>{app.deviceLabel(d.n)}</b>
              <small>{ago(d.at, s.set.ui)}</small>
            </li>
          ))}
      </ul>
      {Object.keys(s.devices).length > 0 && <p className="sub">{t('dev.new.d')}</p>}
      <h3>{t('card.name')}</h3>
      <p className="sub">{t('card.name.d')}</p>
      <CardView kind="name" at={name} />
      <div className="acts">
        <button
          className="btn soft"
          onClick={async () => {
            const r = await jt.cardSave({
              png: await bytes(name.current!),
              kind: 'name',
              code: s.me.code,
              name: s.me.name,
            });
            if (r && 'path' in r) app.toast('card.saved');
          }}
        >
          <I n="down" s={17} />
          {t('card.name.save')}
        </button>
        <CopyBtn text={s.me.code} label={t('f.mycode')} />
      </div>
      <h3>{t('rc.t')}</h3>
      <p className="sub">{t(s.me.rk ? 'rc.done' : 'rc.d')}</p>
      {!s.me.rk && (
        <div className="acts">
          <button className="btn soft" onClick={() => setDlg('rc')}>
            {t('rc.make')}
          </button>
        </div>
      )}
      <h3>{t('id.renew')}</h3>
      <p className="sub">{t('id.renew.d')}</p>
      {s.me.rk && (
        <form
          className="acts"
          onSubmit={async e => {
            e.preventDefault();
            if (!(await app.recover(code))) app.toast('rc.bad', 'bad');
          }}
        >
          <input
            className="code"
            value={code}
            placeholder="jtr-…"
            aria-label={t('rc.use')}
            onChange={e => setCode(e.target.value)}
          />
          <button className="btn main" disabled={code.replace(/[^a-z2-7]/gi, '').length < 32}>
            {t('rc.use')}
          </button>
        </form>
      )}
      <div className="acts">
        <Sure
          label={t(s.me.rk ? 'id.renew.plain' : 'id.renew')}
          sure={t('id.renew.sure')}
          act={() => void app.renew()}
        />
      </div>
      {dlg === 'save' && <SaveCard close={() => setDlg(undefined)} />}
      {dlg === 'rc' && <MakeRecovery close={() => setDlg(undefined)} />}
      {dlg === 'handoff' && <HandoffDialog close={() => setDlg(undefined)} />}
    </>
  );
}
/** The recovery code is shown once. Nothing of it is kept here but its public half, and only after it was saved. */
function MakeRecovery({ close }: { close: () => void }) {
  const t = useT(),
    [r] = useState(() => app.newRecovery()),
    [saved, setSaved] = useState(false);
  return (
    <Dialog title={t('rc.t')} onClose={close}>
      <div className="stack">
        <p>{t('rc.show')}</p>
        <div className="mycode">
          <code className="big">{r.code}</code>
          <CopyBtn text={r.code} label={t('copy')} />
        </div>
        <Switch label={t('rc.saved')} on={saved} set={setSaved} />
        <div className="acts">
          <button
            className="btn main"
            disabled={!saved}
            onClick={() => {
              app.keepRecovery(r.pk);
              close();
            }}
          >
            {t('done')}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
/** Sign in on another device: a link made here, valid for a while, opened there. */
export function HandoffDialog({ close }: { close: () => void }) {
  const t = useT(),
    c = useRef<HTMLCanvasElement>(null),
    [talks, setTalks] = useState(true),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState(''),
    [links, setLinks] = useState<{ web: string; app: string }>();
  return (
    <Dialog title={t('ho.go')} onClose={close}>
      <div className="stack">
        <p>{t('ho.d')}</p>
        {!links ? (
          <>
            <span hidden>
              <CardView kind="identity" at={c} />
            </span>
            <Switch label={t('id.talks')} on={talks} set={setTalks} />
            {err && <p className="warn">{t(err)}</p>}
            <div className="acts end">
              <button
                className="btn main"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  const l = await app.giveHandoff(await bytes(c.current!), talks).catch(() => ({ error: 'ho.failed' }));
                  setBusy(false);
                  if ('error' in l) setErr(l.error);
                  else setLinks(l);
                }}
              >
                {busy && <Spin />}
                {t('ho.make')}
              </button>
            </div>
          </>
        ) : (
          <>
            <input
              className="code holink"
              readOnly
              value={links.web}
              aria-label={t('ho.copy')}
              onFocus={e => e.currentTarget.select()}
            />
            <div className="acts">
              {jt.web ? (
                jt.web.desktop && (
                  <button className="btn main" onClick={() => (location.href = links.app)}>
                    <I n="popout" s={17} />
                    {t('ho.app')}
                  </button>
                )
              ) : (
                <button className="btn main" onClick={() => jt.openExternal(links.web)}>
                  <I n="globe" s={17} />
                  {t('ho.browser')}
                </button>
              )}
              <CopyBtn text={links.web} label={t('ho.copy')} />
            </div>
            {jt.web?.desktop && (
              <p className="sub">
                {t('ho.noapp')}{' '}
                <button className="btn text" onClick={() => jt.openExternal(WEB_HOME + 'download/')}>
                  {t('about.download')}
                </button>
              </p>
            )}
            <p className="warn">{t('ho.note', { a: 30 })}</p>
          </>
        )}
      </div>
    </Dialog>
  );
}
/** A sign-in link was opened here and the account is on its way. */
export function HandoffWait() {
  const t = useT();
  return (
    <Dialog title={t('ho.go')} onClose={() => app.stopHandoff()}>
      <div className="stack">
        <p>
          <Spin /> {t('ho.wait')}
        </p>
        <div className="acts end">
          <button className="btn soft" onClick={() => app.stopHandoff()}>
            {t('cancel')}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
function SaveCard({ close }: { close: () => void }) {
  const s = useApp(),
    t = useT(),
    c = useRef<HTMLCanvasElement>(null),
    [a, setA] = useState(''),
    [b, setB] = useState(''),
    [talks, setTalks] = useState(true),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState('');
  const bad = [...a].length < 8 ? 'id.pw.short' : a !== b ? 'id.pw.differ' : '';
  return (
    <Dialog title={t('id.save')} onClose={close}>
      <form
        className="stack"
        onSubmit={async e => {
          e.preventDefault();
          if (bad) return setErr(bad);
          setBusy(true);
          const r = await jt.cardSave({
            png: await bytes(c.current!),
            kind: 'identity',
            password: a,
            talks,
            code: s.me.code,
            name: s.me.name,
          });
          setBusy(false);
          if (r && 'error' in r) return setErr('card.failed');
          if (r) {
            app.cardSaved();
            app.toast('card.saved');
            close();
          }
        }}
      >
        <CardView kind="identity" at={c} />
        <label className="field">
          <span>{t('id.pw')}</span>
          <input
            type="password"
            autoFocus
            autoComplete="new-password"
            value={a}
            onChange={e => (setA(e.target.value), setErr(''))}
          />
          <small>{t('id.pw.d')}</small>
        </label>
        <label className="field">
          <span>{t('id.pw2')}</span>
          <input
            type="password"
            autoComplete="new-password"
            value={b}
            onChange={e => (setB(e.target.value), setErr(''))}
          />
        </label>
        <Switch label={t('id.talks')} on={talks} set={setTalks} />
        {err && <p className="warn">{t(err)}</p>}
        <p className="sub">{t('id.file')}</p>
        <div className="acts end">
          <button className="btn main" disabled={busy || !a || !b}>
            {busy && <Spin />}
            {t('save')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
/** A card was chosen or dropped onto the window. */
export function CardDialog({
  info,
}: {
  info: Extract<CardInfo, { kind: 'identity' }> & { pw?: string; recovery?: boolean; go?: Go };
}) {
  const s = useApp(),
    t = useT(),
    [pw, setPw] = useState(''),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState(''),
    [who, setWho] = useState<CardOwner>();
  const close = () => {
    void jt.cardForget();
    app.gotCard(undefined);
  };
  // a sign-in link carries the password: straight to "who is this"
  useEffect(() => {
    if (!info.pw) return;
    void jt.cardOpen(info.pw, info.recovery).then(r => ('error' in r ? setErr('card.e.' + r.error) : setWho(r)));
  }, [info.pw]);
  if (info.pw && !who)
    return (
      <Dialog title={t('ho.use')} onClose={close}>
        <div className="stack">{err ? <p className="warn">{t(err)}</p> : <Spin />}</div>
      </Dialog>
    );
  if (who)
    return (
      <Dialog title={t(info.pw ? 'ho.use' : 'id.restore')} onClose={close}>
        <div className="stack">
          <div className="item">
            {who.picture ? (
              <span className="face" style={{ '--s': '64px' } as React.CSSProperties}>
                <span className="pic">
                  <img src={'data:image/webp;base64,' + who.picture} alt="" />
                </span>
              </span>
            ) : (
              <Face p={{ ...who, av: undefined }} size={64} />
            )}
            <span className="txt">
              <b>{who.name}</b>
              <small>
                {t('id.has', { a: who.friends, b: who.groups })}
                {who.voice && ' · ' + t('set.voice')}
                {who.talks && ' · ' + t('id.talks.short')}
              </small>
              <small>{new Date(info.at).toLocaleDateString(s.set.ui, { dateStyle: 'long' })}</small>
            </span>
          </div>
          <p className={who.replaces !== undefined ? 'warn' : 'sub'}>
            {who.replaces !== undefined ? t('id.replaces', { a: who.replaces }) : t(who.same ? 'id.same' : 'id.moves')}
            {info.go && ' ' + t('move.call', { a: info.go.name || t('room') })}
          </p>
          {err && <p className="warn">{t(err)}</p>}
          <div className="acts end">
            <button className="btn soft" onClick={close}>
              {t('cancel')}
            </button>
            <button
              className="btn main"
              disabled={!!s.call}
              onClick={async () => {
                // the call it came with goes on as soon as the account is in use here (app.ts, resume)
                if (info.go) localStorage.resume = JSON.stringify({ ...info.go, at: Date.now() });
                await app.beforeRestore(who); // a newcomer's groups come along (0.6.23)
                const r = await jt.cardApply();
                if (r !== true) {
                  delete localStorage.resume;
                  setErr('card.failed');
                }
              }}
            >
              {t(info.pw ? 'ho.signin' : 'id.use')}
            </button>
          </div>
        </div>
      </Dialog>
    );
  return (
    <Dialog title={t('id.restore')} onClose={close}>
      <form
        className="stack"
        onSubmit={async e => {
          e.preventDefault();
          setBusy(true);
          const r = await jt.cardOpen(pw, info.recovery);
          setBusy(false);
          if ('error' in r) setErr('card.e.' + r.error);
          else setWho(r);
        }}
      >
        <label className="field">
          <span>{t('id.pw.enter')}</span>
          <input type="password" autoFocus value={pw} onChange={e => (setPw(e.target.value), setErr(''))} />
        </label>
        {err && <p className="warn">{t(err)}</p>}
        <div className="acts end">
          <button className="btn main" disabled={busy || !pw}>
            {busy && <Spin />}
            {t('next')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
/** This identity is in use on another computer. */
export function Elsewhere() {
  const s = useApp(),
    t = useT();
  return (
    <main className="boot elsewhere">
      <Face p={s.me} size={120} />
      <h1>{t('else.t')}</h1>
      <p className="lead">{t('else.d')}</p>
      <button className="btn main" onClick={() => void app.useHere()}>
        {t('else.use')}
      </button>
      <p className="sub">{t('else.not')}</p>
    </main>
  );
}
