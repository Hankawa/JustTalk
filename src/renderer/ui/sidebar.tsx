// The list that is always there: the current call, requests, groups, friends, and me.
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { app, spot, type Friend, type Group } from '../app.ts';
import { LANG } from '../../shared/langs.ts';
import type { TFn } from '../i18n.ts';
import { I, IconBtn, Pop, useApp, useT, when } from './common.tsx';
import { Face, Faces, GroupPic, type Dot } from './face.tsx';
import { ChannelDialog, ChannelTree } from './channels.tsx';
import { GroupDialog, GroupMenu, InviteDialog, type GroupTab } from './group.tsx';
import { Item, More, useMenu } from './menu.tsx';
import { PersonMenu } from './people.tsx';
import { ShowButton } from './screens.tsx';
import { snippet } from './msgparts.tsx';
import { Tiles } from './home.tsx';
import { KeepSafe } from './web.tsx';
import { jt } from '../engine-client.ts';

export type Ask = (d: string) => void;

export const dotOf = (f: Friend): Dot =>
  f.state !== 'friend' || !app.online(f.pk) ? 'off' : f.dnd ? 'dnd' : f.room ? 'call' : 'on';
export function statusOf(f: Friend, t: TFn) {
  if (f.state === 'out') return t('f.pending');
  return t({ on: 'online', call: 'incall', dnd: 'dnd', off: 'offline' }[dotOf(f)]);
}
/** Friends by how likely a conversation is right now, then by how recent the last one was. */
export const byPresence = (a: Friend, b: Friend) =>
  +app.online(b.pk) - +app.online(a.pk) || last(b) - last(a) || app.nameOf(a.pk).localeCompare(app.nameOf(b.pk));
const last = (f: Friend) => app.state.dms[f.pk]?.at(-1)?.at ?? 0;

export const Clock = ({ at }: { at: number }) => {
  const [, f] = useState(0);
  useEffect(() => {
    const i = setInterval(() => f(x => x + 1), 1000);
    return () => clearInterval(i);
  }, []);
  const n = Math.max(0, Math.floor((Date.now() - at) / 1000)),
    h = Math.floor(n / 3600),
    two = (x: number) => String(x).padStart(2, '0');
  return (
    <small className="num">
      {h ? `${h}:${two(Math.floor(n / 60) % 60)}` : Math.floor(n / 60)}:{two(n % 60)}
    </small>
  );
};

const Unread = ({ ids, quiet }: { ids: string[]; quiet?: boolean }) => {
  const u = useApp().unread,
    n = ids.reduce((n, id) => n + (u[id] ?? 0), 0);
  return n ? <em className={'badge num' + (quiet ? ' quiet' : '')}>{n > 99 ? '99+' : n}</em> : null;
};

function GroupItem({ g, t }: { g: Group; t: TFn }) {
  const s = useApp(),
    on = s.view.k === 'group' && s.view.secret === g.secret,
    voice = [...new Set([...(s.call?.group === g.secret ? [s.me.pk] : []), ...app.inVoice(g.secret)])],
    m = s.gmsgs[g.secret]?.at(-1),
    o = m && app.outcomes({ k: 'g', secret: g.secret, ch: '' }).get(m.id),
    named = Object.keys(s.mentions).some(k => k === g.secret || k.startsWith(g.secret + ':')),
    menu = useMenu(),
    [dlg, setDlg] = useState<string>(),
    close = () => setDlg(undefined);
  return (
    <div className={'gitem' + (menu.at ? ' menu' : '')} {...menu.bind}>
      <button className={'item' + (on ? ' on' : '')} onClick={() => app.go({ k: 'group', secret: g.secret })}>
        <GroupPic g={g} size={40} />
        <span className="txt">
          <b>{g.name}</b>
          {voice.length ? (
            <small className="live">
              <I n="wave" s={14} />
              {t('g.voice', { a: voice.length })}
            </small>
          ) : (
            <small>{m ? `${app.nameOf(m.who)}: ${snippet({ ...m, o }, t)}` : t('g.none')}</small>
          )}
        </span>
        <span className="end">
          {app.pinned('g:' + g.secret) && <I n="pin" s={14} />}
          {voice.length ? <Faces pks={voice} size={20} max={3} /> : m && <time>{when(m.at, s.set.ui)}</time>}
          {named && <em className="badge at">@</em>}
          <Unread ids={app.channels(g).map(c => spot(g.secret, c.id))} quiet={g.mute} />
        </span>
      </button>
      <More m={menu} label={t('g.menu', { a: g.name })} />
      <GroupMenu m={menu} g={g} open={setDlg} />
      {(dlg === 'about' || dlg === 'members' || dlg === 'channels' || dlg === 'ai') && (
        <GroupDialog g={g} tab={dlg as GroupTab} close={close} />
      )}
      {dlg === 'invite' && <InviteDialog g={g} close={close} />}
      {dlg === 'newchannel' && <ChannelDialog g={g} close={close} />}
    </div>
  );
}
/** While I am in a call: where, and the few things one wants to reach from anywhere. */
function VoiceDock() {
  const s = useApp(),
    t = useT(),
    c = s.call!,
    g = app.group(c.group),
    here =
      s.view.k === 'call' ||
      (g && s.view.k === 'group' && s.view.secret === g.secret && app.inRoom(g.secret, s.view.ch ?? ''));
  return (
    <div className={'dock' + (here ? ' here' : '')} role="region" aria-label={t('dock')}>
      <button className="where" onClick={() => app.go({ k: 'call' })} title={t('dock.back')}>
        <I n="wave" s={18} />
        <span className="txt">
          <b>{t(c.people.length ? 'dock.on' : 'dock.alone')}</b>
          <small>
            {[g?.name, c.name]
              .filter(Boolean)
              .filter((x, i, l) => l.indexOf(x) === i)
              .join(' · ')}{' '}
            · <Clock at={c.since} />
          </small>
        </span>
      </button>
      <div className="dockbar">
        <IconBtn
          n={c.muted ? 'micoff' : 'mic'}
          label={t(c.muted ? 'unmute' : 'mute')}
          kind={c.muted ? 'off' : ''}
          disabled={s.set.ptt}
          onClick={() => app.setMuted(!c.muted)}
        />
        <IconBtn
          n={s.set.aloud ? 'speak' : 'cc'}
          label={t(s.set.aloud ? 'aloud' : 'aloud.off')}
          kind={s.set.aloud ? '' : 'off'}
          onClick={() => app.setSetting({ aloud: !s.set.aloud })}
        />
        <ShowButton c={c} small />
        <IconBtn n="phone" label={t(g ? 'ch.leave' : 'hangup')} kind="hang" onClick={() => app.hangup()} />
      </div>
    </div>
  );
}
function FriendItem({ f, t }: { f: Friend; t: TFn }) {
  const menu = useMenu(),
    pin = app.pinned('d:' + f.pk);
  return (
    <div className={'gitem' + (menu.at ? ' menu' : '')} {...menu.bind}>
      <FriendButton f={f} t={t} />
      {f.state === 'friend' && (
        <>
          <More m={menu} label={t('msg.menu')} />
          <PersonMenu m={menu} pk={f.pk}>
            <Item
              icon="pin"
              label={t(pin ? 'msg.unpin' : 'msg.pin')}
              act={() => (menu.close(), app.pin('d:' + f.pk, !pin))}
            />
            <Item
              icon={f.mute ? 'bell' : 'belloff'}
              label={t(f.mute ? 'g.unmute' : 'g.mute')}
              act={() => (menu.close(), app.muteFriend(f.pk, !f.mute))}
            />
          </PersonMenu>
        </>
      )}
    </div>
  );
}
function FriendButton({ f, t }: { f: Friend; t: TFn }) {
  const s = useApp(),
    on = s.view.k === 'dm' && s.view.pk === f.pk,
    m = s.dms[f.pk]?.at(-1),
    o = m && app.outcomes({ k: 'd', pk: f.pk }).get(m.id),
    draft = !on && localStorage['draft:d:' + f.pk],
    live = app.online(f.pk) && f.room;
  return (
    <button className={'item' + (on ? ' on' : '')} onClick={() => app.go({ k: 'dm', pk: f.pk })}>
      <Face p={f} size={40} dot={f.state === 'out' ? undefined : dotOf(f)} />
      <span className="txt">
        <b>{f.name ? app.nameOf(f.pk) : t('f.pending')}</b>
        <small className={live ? 'live' : ''}>
          {draft ? (
            <>
              <span className="draft">{t('draft')}</span> {draft}
            </>
          ) : live || f.state === 'out' || !m ? (
            statusOf(f, t)
          ) : (
            (m.mine ? t('you') + ': ' : '') + snippet({ ...m, o }, t)
          )}
        </small>
      </span>
      <span className="end">
        {app.pinned('d:' + f.pk) && <I n="pin" s={14} />}
        {m && <time>{when(m.at, s.set.ui)}</time>}
        <Unread ids={[f.pk]} quiet={f.mute} />
      </span>
    </button>
  );
}

export const Section = ({ title, children }: { title: string; children?: ReactNode }) => (
  <h3>
    <span>{title}</span>
    {children}
  </h3>
);

export function Sidebar({ ask }: { ask: Ask }) {
  const s = useApp(),
    t = useT(),
    [menu, setMenu] = useState(false),
    c = s.call,
    requests = s.friends.filter(f => f.state === 'in'),
    pinned = (k: string) => +app.pinned(k),
    friends = s.friends
      .filter(f => f.state !== 'in')
      .sort((a, b) => pinned('d:' + b.pk) - pinned('d:' + a.pk) || byPresence(a, b)),
    groups = [...s.groups].sort(
      (a, b) =>
        pinned('g:' + b.secret) - pinned('g:' + a.secret) ||
        app.inVoice(b.secret).length - app.inVoice(a.secret).length ||
        (s.gmsgs[b.secret]?.at(-1)?.at ?? b.at) - (s.gmsgs[a.secret]?.at(-1)?.at ?? a.at),
    );
  const pick = (d: string) => () => {
    setMenu(false);
    ask(d);
  };
  return (
    <nav className="side">
      <div className="sidehead">
        <button className={'item home' + (s.view.k === 'home' ? ' on' : '')} onClick={() => app.go({ k: 'home' })}>
          <I n="home" />
          <b>{t('home')}</b>
        </button>
        <div className="anchor">
          <IconBtn n="plus" label={t('new')} kind="solid" on={menu} onClick={() => setMenu(!menu)} />
          <Pop open={menu} close={() => setMenu(false)} kind="menu">
            <button onClick={pick('friend')}>
              <I n="userplus" />
              {t('addfriend')}
            </button>
            <button onClick={pick('group')}>
              <I n="people" />
              {t('newgroup')}
            </button>
            <button
              onClick={() => {
                setMenu(false);
                void app.newRoom(t('roomname', { a: s.me.name }));
              }}
            >
              <I n="wave" />
              {t('newroom')}
            </button>
            <button onClick={pick('join')}>
              <I n="door" />
              {t('joinroom')}
            </button>
          </Pop>
        </div>
      </div>
      <div className="list">
        {jt.web && <KeepSafe ask={ask} at="list" />}
        {jt.web && <Tiles ask={ask} />}
        {!!requests.length && <Section title={t('f.requests')} />}
        {requests.map(f => (
          <div key={f.pk} className="item req">
            <Face p={f} size={40} />
            <span className="txt">
              <b>{f.name || '…'}</b>
              <small>
                {f.was ? t('f.moved', { a: app.nameOf(f.was) }) : f.hears.map(l => LANG[l].native).join(', ')}
              </small>
            </span>
            <IconBtn n="check" label={t('accept')} kind="solid" onClick={() => app.accept(f.pk)} />
            <IconBtn n="x" label={t('decline')} onClick={() => app.removeFriend(f.pk)} />
          </div>
        ))}
        <Section title={t('groups')}>
          <IconBtn n="plus" s={17} label={t('newgroup')} onClick={() => ask('group')} />
        </Section>
        {!groups.length && <p className="hint">{t('g.empty')}</p>}
        {groups.map(g => (
          <Fragment key={g.secret}>
            <GroupItem g={g} t={t} />
            {((s.view.k === 'group' && s.view.secret === g.secret) || c?.group === g.secret) && <ChannelTree g={g} />}
          </Fragment>
        ))}
        <Section title={t('friends')}>
          <IconBtn n="plus" s={17} label={t('addfriend')} onClick={() => ask('friend')} />
        </Section>
        {!friends.length && <p className="hint">{t('f.empty')}</p>}
        {friends.map(f => (
          <FriendItem key={f.pk} f={f} t={t} />
        ))}
      </div>
      {c && <VoiceDock />}
      <Me ask={ask} />
    </nav>
  );
}

/** What the translation engine is doing, but only while there is something to say. */
function engineNote(t: TFn): string | undefined {
  const s = app.state,
    e = s.engine;
  if (s.asleep) return undefined;
  if (s.busy) return t(s.busy === 'probe' ? 'ai.testing' : 'ai.starting');
  if (!s.relays.some(r => r.up)) return t('sig.off');
  if (jt.web || !e || (e.hear === 'ready' && e.translate === 'ready')) return undefined;
  return t([e.hear, e.translate].includes('failed') ? 'ai.failed' : 'ai.missing');
}
function Me({ ask }: { ask: Ask }) {
  const s = useApp(),
    t = useT(),
    [open, setOpen] = useState(false),
    note = engineNote(t),
    fresh = !jt.web && ['available', 'ready'].includes(s.update.state);
  return (
    <footer>
      {note && (
        <button className="engine" onClick={() => ask('settings:' + (s.relays.some(r => r.up) ? 'ai' : 'net'))}>
          {s.busy ? <span className="spin" /> : <I n="alert" s={16} />}
          {note}
        </button>
      )}
      <div className="mebar">
        <button className="item me" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Face p={s.me} size={38} dot={s.me.dnd ? 'dnd' : 'on'} />
          <span className="txt">
            <b>{s.me.name}</b>
            <small>{t(s.me.dnd ? 'dnd' : 'online')}</small>
          </span>
        </button>
        <Pop open={open} close={() => setOpen(false)} kind="menu up">
          <button
            onClick={() => {
              setOpen(false);
              ask('settings:me');
            }}
          >
            <I n="user" />
            {t('set.me')}
          </button>
          <button
            onClick={() => {
              setOpen(false);
              ask('settings:id');
            }}
          >
            <I n="idcard" />
            {t('set.id')}
          </button>
          <hr />
          {[false, true].map(d => (
            <button
              key={String(d)}
              role="menuitemradio"
              aria-checked={s.me.dnd === d}
              onClick={() => {
                app.setProfile({ dnd: d });
                setOpen(false);
              }}
            >
              <i className={'dot ' + (d ? 'dnd' : 'on')} />
              <span className="txt">
                {t(d ? 'dnd' : 'online')}
                {d && <small>{t('dnd.d')}</small>}
              </span>
              {s.me.dnd === d && <I n="check" s={17} />}
            </button>
          ))}
        </Pop>
        <span className="anchor">
          <IconBtn n="gear" label={t('settings')} onClick={() => ask('settings:' + (fresh ? 'about' : 'me'))} />
          {fresh && <i className="pip" />}
        </span>
      </div>
    </footer>
  );
}
