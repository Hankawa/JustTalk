// Written conversations: with one friend, and in a group.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { app, type Friend, type Group } from '../app.ts';
import { jt } from '../engine-client.ts';
import { LANG } from '../../shared/langs.ts';
import { Back, CopyBtn, EAGER, Empty, I, IconBtn, Pop, Sure, Switch, useApp, useStick, useT } from './common.tsx';
import { Face, Faces, GroupPic } from './face.tsx';
import { dotOf, statusOf } from './sidebar.tsx';
import { FriendPanel, usePictureFile } from './profile.tsx';
import { Background } from './background.tsx';
import { ChannelAdmin, ChannelList } from './channels.tsx';

export interface Msg {
  id: string;
  who: string;
  text: string;
  out?: string;
  at: number;
  sending?: boolean;
  system?: string;
}
const DAY = 864e5,
  BREAK = 5 * 60e3;
function day(at: number, ui: string, t: (k: string) => string) {
  const today = new Date().setHours(0, 0, 0, 0);
  if (at >= today) return t('today');
  if (at >= today - DAY) return t('yesterday');
  const d = new Date(at),
    y = d.getFullYear() !== new Date().getFullYear();
  return d.toLocaleDateString(ui, {
    month: 'long',
    day: 'numeric',
    weekday: 'long',
    ...(y ? { year: 'numeric' } : {}),
  });
}
/** Only pictures of feeling, no words: shown large, without a bubble. */
const bare = (s: string) => s.length < 24 && /^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|[‍️\s])+$/u.test(s);
const LINK = /(https?:\/\/[^\s<>"'）)】」]+)/;
const Text = ({ s }: { s: string }) => (
  <>
    {s.split(LINK).map((p, i) =>
      i % 2 ? (
        <a
          key={i}
          href={p}
          onClick={e => {
            e.preventDefault();
            jt.openExternal(p);
          }}
        >
          {p}
        </a>
      ) : (
        p
      ),
    )}
  </>
);
/** A conversation as people see it: runs of messages by the same person, days between them. */
export function Messages({ list, empty, names }: { list: Msg[]; empty: ReactNode; names?: boolean }) {
  const s = useApp(),
    t = useT(),
    me = s.me.pk,
    stick = useStick(list);
  return (
    <div className="msgs" {...stick} role="log">
      {!list.length && empty}
      {list.map((m, i) => {
        const prev = list[i - 1],
          next = list[i + 1],
          fresh = !prev || new Date(prev.at).toDateString() !== new Date(m.at).toDateString(),
          first = fresh || prev.who !== m.who || m.at - prev.at > BREAK || !!prev.system,
          last = !next || next.who !== m.who || next.at - m.at > BREAK || !!next.system,
          mine = m.who === me;
        if (m.system)
          return (
            <p key={m.id} className="sys">
              {m.system}
            </p>
          );
        return (
          <div key={m.id} className={'msg' + (mine ? ' mine' : '') + (first ? ' first' : '') + (last ? ' last' : '')}>
            {fresh && <time className="day">{day(m.at, s.set.ui, t)}</time>}
            <div className="line">
              {!mine && <span className="av">{last && <Face p={app.look(m.who)} size={32} />}</span>}
              <div className="body">
                {first && names && !mine && <b>{app.nameOf(m.who)}</b>}
                <div className={'bub' + (bare(m.text) ? ' bare' : '')}>
                  <p>
                    <Text s={m.out ?? m.text} />
                  </p>
                  {m.out && <small>{m.text}</small>}
                </div>
              </div>
              <time>
                {m.sending
                  ? t('sending')
                  : new Date(m.at).toLocaleTimeString(s.set.ui, { hour: '2-digit', minute: '2-digit' })}
              </time>
            </div>
          </div>
        );
      })}
    </div>
  );
}

const EMOJI = [...'😀😂🤣😊😍🥰😘😎🤔😅😭😢😡🥺😴🤯🙄😱🤗🤭👍👎👏🙏💪👌👋🤝🎉🔥✨💯🧡💔🌸☕🍜🍻🎮🎵🐱🐶🌙🚀'].filter(
  x => x.trim(),
);
export function Composer({ label, send, auto }: { label: string; send: (s: string) => void; auto?: boolean }) {
  const t = useT(),
    [v, set] = useState(''),
    [open, setOpen] = useState(false),
    r = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const e = r.current;
    if (!e) return;
    e.style.height = '0';
    e.style.height = Math.min(160, e.scrollHeight) + 'px';
  }, [v]);
  const go = () => {
    if (!v.trim()) return;
    send(v);
    set('');
    r.current?.focus();
  };
  return (
    <form
      className="composer"
      onSubmit={e => {
        e.preventDefault();
        go();
      }}
    >
      <div className="anchor">
        <IconBtn n="smile" label={t('emoji')} on={open} onClick={() => setOpen(!open)} />
        <Pop open={open} close={() => setOpen(false)} kind="emoji up">
          {EMOJI.map(e => (
            <button
              type="button"
              key={e}
              onClick={() => {
                const x = r.current!,
                  a = x.selectionStart,
                  b = x.selectionEnd;
                set(v.slice(0, a) + e + v.slice(b));
                x.focus();
              }}
            >
              {e}
            </button>
          ))}
        </Pop>
      </div>
      <textarea
        ref={r}
        rows={1}
        autoFocus={auto && EAGER}
        maxLength={4000}
        value={v}
        placeholder={label}
        aria-label={label}
        onChange={e => set(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            go();
          }
        }}
      />
      <button className="icon solid" aria-label={t('send')} title={t('send')} disabled={!v.trim()}>
        <I n="send" />
      </button>
    </form>
  );
}

/** The side panel starts open where there is room for it and remembers what the user chose. */
function usePanel() {
  const [open, set] = useState(
    () => innerWidth > 1060 && (localStorage.panel ? localStorage.panel === '1' : innerWidth >= 1180),
  );
  return {
    open,
    toggle: () =>
      set(o => {
        localStorage.panel = o ? '0' : '1';
        return !o;
      }),
    close: () => {
      localStorage.panel = '0';
      set(false);
    },
  };
}

export function DmView({ f }: { f: Friend }) {
  const s = useApp(),
    t = useT(),
    panel = usePanel(),
    l = s.dms[f.pk] ?? [],
    on = app.online(f.pk),
    mates = f.state === 'friend';
  return (
    <div className="split">
      <section className="chat">
        <header className="top">
          <Back />
          <button className="item who" onClick={panel.toggle}>
            <Face p={f} size={40} dot={dotOf(f)} />
            <span className="txt">
              <b>{f.name ? app.nameOf(f.pk) : t('f.pending')}</b>
              <small>
                {statusOf(f, t)}
                {mates && f.hears[0] && ' · ' + LANG[f.hears[0]].native}
              </small>
            </span>
          </button>
          {mates && (
            <button
              className="btn main"
              disabled={!on || !!s.call || f.dnd}
              title={!on ? t('offline') : f.dnd ? t('dnd') : undefined}
              onClick={() => void app.callFriend(f.pk)}
            >
              <I n="phone" s={18} />
              {t('call')}
            </button>
          )}
          <IconBtn n="side" label={t('p.title')} on={panel.open} onClick={panel.toggle} />
        </header>
        <Messages
          list={l.map(m => ({ ...m, who: m.mine ? s.me.pk : f.pk, sending: m.state === 'sending' }))}
          empty={
            <div className="empty">
              <Face p={f} size={88} />
              <b>{f.name ? app.nameOf(f.pk) : t('f.pending')}</b>
              <p>{t(mates ? 'dm.empty' : 'f.pending.d')}</p>
            </div>
          }
        />
        {mates && <Composer label={t('dm.ph', { a: app.nameOf(f.pk) })} send={x => app.sendDm(f.pk, x)} auto />}
      </section>
      {panel.open && <FriendPanel f={f} close={panel.close} />}
    </div>
  );
}

export function GroupView({ g, ch = '' }: { g: Group; ch?: string }) {
  const s = useApp(),
    t = useT(),
    panel = usePanel(),
    [pick, setPick] = useState(false),
    [whole, setWhole] = useState(false),
    place = app.place(g),
    c = app.channel(g, ch),
    room = c?.kind === 'voice' ? ch : '',
    voice = app.inVoice(g.secret, room).filter(p => p !== s.me.pk),
    inside = s.call?.group === g.secret && (s.call.ch ?? '') === room,
    list = app.messagesOf(g.secret, ch),
    about = c ? c.about : place.about,
    old = ch ? app.behind(g) : [];
  return (
    <div className="split">
      <section className="chat">
        <header className="top">
          <Back />
          <button className="item who" onClick={panel.toggle}>
            <GroupPic g={g} size={40} />
            <span className="txt">
              <b>{c ? c.name : g.name}</b>
              <small>{c ? g.name : t('g.members', { a: g.members.filter(m => m.pk !== s.me.pk).length + 1 })}</small>
            </span>
          </button>
          {!!place.channels.length && (
            <span className="anchor chswitch">
              <IconBtn n="chev" label={t('ch')} on={pick} onClick={() => setPick(!pick)} />
              <Pop open={pick} close={() => setPick(false)} kind="menu">
                <ChannelList g={g} done={() => setPick(false)} />
              </Pop>
            </span>
          )}
          {!inside && (
            <button className="btn main" onClick={() => void app.joinVoice(g.secret, room)}>
              <I n="headset" s={18} />
              {t('g.join')}
            </button>
          )}
          <IconBtn n="side" label={t('g.title')} on={panel.open} onClick={panel.toggle} />
        </header>
        {about && (
          <button className={'aboutline' + (whole ? ' whole' : '')} onClick={() => setWhole(!whole)}>
            {about}
          </button>
        )}
        {!!voice.length && !inside && (
          <div className="strip live">
            <I n="wave" s={18} />
            <span className="txt">{t('g.voice', { a: voice.length })}</span>
            <Faces pks={voice} size={26} max={6} />
          </div>
        )}
        {!!old.length && <p className="sub oldies">{t('ch.old', { a: old.map(p => app.nameOf(p)).join(', ') })}</p>}
        <Messages
          key={ch}
          names
          list={list}
          empty={<Empty icon={c?.kind === 'voice' ? 'headset' : 'chat'} title={t('g.first')} text={t('g.first.d')} />}
        />
        <Composer
          key={'c' + ch}
          label={t('dm.ph', { a: c ? c.name : g.name })}
          send={x => void app.sendGroup(g.secret, x, ch)}
          auto
        />
      </section>
      {panel.open && <GroupPanel g={g} close={panel.close} />}
    </div>
  );
}

export const FriendPick = ({ fr, sel, set }: { fr: Friend[]; sel: string[]; set: (s: string[]) => void }) => (
  <div className="pick">
    {fr.map(f => (
      <label key={f.pk} className={sel.includes(f.pk) ? 'on' : ''}>
        <input
          type="checkbox"
          checked={sel.includes(f.pk)}
          onChange={() => set(sel.includes(f.pk) ? sel.filter(x => x !== f.pk) : [...sel, f.pk])}
        />
        <Face p={f} size={30} />
        <span>{app.nameOf(f.pk)}</span>
      </label>
    ))}
  </div>
);

function GroupPanel({ g, close }: { g: Group; close: () => void }) {
  const s = useApp(),
    t = useT(),
    [sel, setSel] = useState<string[]>([]),
    [adding, setAdding] = useState(false),
    picture = usePictureFile(true, b => app.setGroup(g.secret, { picture: b })),
    around = new Set([...app.around(g.secret), ...g.members.map(m => m.pk).filter(p => app.online(p))]),
    voice = new Set(app.inVoice(g.secret)),
    members = [s.me.pk, ...g.members.map(m => m.pk).filter(p => p !== s.me.pk)].sort(
      (a, b) => +(b === s.me.pk) - +(a === s.me.pk) || +voice.has(b) - +voice.has(a) || +around.has(b) - +around.has(a),
    ),
    fr = s.friends.filter(f => f.state === 'friend' && !g.members.some(m => m.pk === f.pk)),
    place = app.place(g),
    may = app.mayManage(g),
    mine = place.founder === s.me.pk,
    [whom, setWhom] = useState<string>();
  return (
    <aside className="panel">
      <IconBtn n="x" label={t('close')} kind="shut" onClick={close} />
      <div className="who" {...(may ? picture.drop : {})}>
        <button
          type="button"
          className="facebtn square"
          aria-label={t('g.picture')}
          disabled={!may}
          onClick={picture.choose}
        >
          <GroupPic g={g} size={96} />
          {may && (
            <span>
              <I n="camera" s={18} />
            </span>
          )}
        </button>
        <input
          key={g.name}
          className="title"
          aria-label={t('g.name')}
          maxLength={32}
          readOnly={!may}
          defaultValue={g.name}
          onBlur={e => app.setGroup(g.secret, { name: e.target.value })}
          onKeyDown={e => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
        />
        {g.av && may && (
          <button className="btn text" onClick={() => app.setGroup(g.secret, { picture: null })}>
            {t('pic.remove')}
          </button>
        )}
      </div>
      {may && picture.ui}
      {may ? (
        <label className="field">
          <span>{t('g.about')}</span>
          <textarea
            key={place.about}
            rows={2}
            maxLength={500}
            defaultValue={place.about}
            placeholder={t('g.about.ph')}
            onBlur={e => app.setGroup(g.secret, { about: e.target.value.trim() })}
          />
        </label>
      ) : (
        place.about && <p className="bio">{place.about}</p>
      )}
      <div className="acts">
        <CopyBtn text={app.inviteLink(g.secret, g.name)} label={t('invite.copy')} />
        {!!fr.length && (
          <button className="btn soft" aria-expanded={adding} onClick={() => setAdding(!adding)}>
            <I n="userplus" s={17} />
            {t('invite')}
          </button>
        )}
      </div>
      {adding && !!fr.length && (
        <div className="stack">
          <FriendPick fr={fr} sel={sel} set={setSel} />
          <button
            className="btn main"
            disabled={!sel.length}
            onClick={() => {
              app.inviteToGroup(g, sel);
              setSel([]);
              setAdding(false);
              app.toast('toast.invited');
            }}
          >
            {t('invite.send')}
          </button>
        </div>
      )}
      <ChannelAdmin g={g} />
      <h3>{t('g.members', { a: members.length })}</h3>
      <div className="mini">
        {members.map(pk => {
          const me = pk === s.me.pk,
            f = app.friend(pk);
          const role = pk === place.founder ? 'g.founder' : place.admins.includes(pk) ? 'g.admin' : '';
          return (
            <div key={pk}>
              <span className="memberrow">
                <button disabled={me || !f} onClick={() => app.go({ k: 'dm', pk })}>
                  <Face p={app.look(pk)} size={30} dot={voice.has(pk) ? 'call' : me || around.has(pk) ? 'on' : 'off'} />
                  <span>{app.nameOf(pk)}</span>
                  {role && <small>{t(role)}</small>}
                  {me ? <small>{t('you')}</small> : voice.has(pk) && <I n="wave" s={15} />}
                </button>
                {mine && !me && (
                  <IconBtn
                    n="pen"
                    s={15}
                    label={t('edit')}
                    on={whom === pk}
                    onClick={() => setWhom(whom === pk ? undefined : pk)}
                  />
                )}
              </span>
              {whom === pk && mine && (
                <div className="acts">
                  <button
                    className="btn soft"
                    onClick={() =>
                      app.setCrew(g.secret, {
                        admins: place.admins.includes(pk) ? place.admins.filter(a => a !== pk) : [...place.admins, pk],
                      })
                    }
                  >
                    {t(place.admins.includes(pk) ? 'g.admin.no' : 'g.admin.yes')}
                  </button>
                  <Sure label={t('g.out')} sure={t('g.out.sure')} act={() => app.removeMember(g.secret, pk)} />
                  <small>{t('g.out.d')}</small>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {mine && (
        <Switch
          label={t('g.open')}
          hint={t('g.open.d')}
          on={place.open}
          set={open => app.setCrew(g.secret, { open })}
        />
      )}
      <h3>{t('bg')}</h3>
      <Background key={g.secret} scope={{ kind: 'group', id: g.secret }} />
      <Switch label={t('g.mute')} hint={t('g.mute.d')} on={!!g.mute} set={mute => app.setGroup(g.secret, { mute })} />
      <Sure label={t('g.leave')} sure={t('g.leave.sure')} act={() => app.leaveGroup(g.secret)} />
    </aside>
  );
}
