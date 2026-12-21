// People in a group or a call: who they are, and what can be done about them. What counts only for me and what counts for everybody are kept apart.
import { Shared, withActs } from './msgparts.tsx';
import { app, type Group } from '../app.ts';
import { friendCode } from '../../net/crypto.ts';
import { roomOf } from '../../net/place.ts';
import { LANG } from '../../shared/langs.ts';
import { I, IconBtn, Range, useApp, useT } from './common.tsx';
import { Face, hue, type Dot } from './face.tsx';
import { Float, Item, Part, SureItem, useMenu, type MenuHandle } from './menu.tsx';
import type { ReactNode } from 'react';

/** founder, admin, or nobody special */
export function roleOf(g: Group | undefined, pk: string): '' | 'g.founder' | 'g.admin' {
  if (!g) return '';
  const p = app.place(g);
  return pk === p.founder ? 'g.founder' : p.admins.includes(pk) ? 'g.admin' : '';
}
/** May I hold this person back, send them out of a room, or remove them? Admins don't manage each other. */
export function mayHandle(g: Group | undefined, pk: string) {
  if (!g || !app.mayManage(g)) return false;
  const p = app.place(g),
    me = app.state.me.pk;
  if (pk === me || pk === p.founder) return false;
  return !p.founder || me === p.founder || !p.admins.includes(pk);
}
/** Everything about one person, opened from wherever they appear. */
export function PersonMenu({ m, pk, g, children }: { m: MenuHandle; pk: string; g?: Group; children?: ReactNode }) {
  const s = useApp(),
    t = useT(),
    me = pk === s.me.pk,
    f = app.friend(pk),
    look = app.look(pk),
    role = roleOf(g, pk),
    p = g && app.place(g),
    founder = !!p && p.founder === s.me.pk,
    tune = app.tuneOf(pk),
    blocked = app.blocked(pk),
    held = !!p?.hush.includes(pk),
    live = g && s.live[g.secret]?.[pk],
    inVoice =
      !!g &&
      (app.inVoice(g.secret).includes(pk) || (s.call?.group === g.secret && s.call.people.some(x => x.id === pk))),
    manage = mayHandle(g, pk),
    done = (f: () => void) => () => {
      f();
      m.close();
    };
  return (
    <Float m={m} label={look.name}>
      <div className="whois" style={hue(look.hue)}>
        <Face p={look} size={48} mine={me} mark={app.markOf(pk)} />
        <span className="txt">
          <b>{me ? s.me.name : app.nameOf(pk)}</b>
          <small>
            {[role && t(role), me && t('you'), blocked && t('m.blocked'), held && t('m.held')]
              .filter(Boolean)
              .join(' · ')}
          </small>
          {f?.bio && <small className="bio">{f.bio}</small>}
          {!!f?.hears.length && <small>{f.hears.map(l => LANG[l].native).join(', ')}</small>}
        </span>
      </div>
      {children}
      {me ? (
        <Item icon="user" label={t('set.me')} act={done(() => app.ask?.('settings:me'))} />
      ) : (
        <>
          {f?.state === 'friend' ? (
            <Item icon="chat" label={t('m.dm')} act={done(() => app.go({ k: 'dm', pk }))} />
          ) : (
            !f && <Item icon="userplus" label={t('addfriend')} act={done(() => void app.addFriend(friendCode(pk)))} />
          )}
          <Part title={t('m.mine')} />
          <Item
            icon="micoff"
            label={t('m.mute')}
            hint={t('m.mute.d')}
            on={!!s.set.tune[pk]?.m}
            act={() => app.tune(pk, { m: !s.set.tune[pk]?.m })}
          />
          <div className="tunes">
            <Range label={t('m.orig')} v={tune.o} max={2} set={o => app.tune(pk, { o })} />
            <Range label={t('m.dub')} v={tune.d} max={2} set={d => app.tune(pk, { d })} />
          </div>
          <Item
            icon="ban"
            label={t(blocked ? 'm.unblock' : 'm.block')}
            hint={blocked ? undefined : t('m.block.d')}
            danger={!blocked}
            act={done(() => app.block(pk, !blocked))}
          />
          {manage && g && (
            <>
              <Part title={t('m.group')} />
              <Item
                icon="micoff"
                label={t(held ? 'm.unhold' : 'm.hold')}
                hint={held ? undefined : t('m.hold.d')}
                act={done(() => app.hush(g.secret, pk, !held))}
              />
              {inVoice && (
                <Item
                  icon="leave"
                  label={t('m.kick')}
                  hint={t('m.kick.d', { a: app.channel(g, live?.ch || 'voice')?.name ?? '' })}
                  act={done(() => app.kickVoice(g.secret, pk))}
                />
              )}
              {founder && (
                <Item
                  icon="shield"
                  label={t(p!.admins.includes(pk) ? 'g.admin.no' : 'g.admin.yes')}
                  hint={t('g.admin.d')}
                  act={done(() =>
                    app.setCrew(g.secret, {
                      admins: p!.admins.includes(pk) ? p!.admins.filter(a => a !== pk) : [...p!.admins, pk],
                    }),
                  )}
                />
              )}
              <SureItem
                icon="leave"
                label={t('g.out')}
                sure={t('g.out.sure')}
                hint={t(p!.founder ? 'g.out.d' : 'g.out.found')}
                act={done(() => app.removeMember(g.secret, pk))}
              />
            </>
          )}
        </>
      )}
    </Float>
  );
}

/** One line for a person; a click or a right click opens what can be done. */
export function PersonRow({ pk, g, dot, note }: { pk: string; g?: Group; dot?: Dot; note?: string }) {
  const s = useApp(),
    t = useT(),
    m = useMenu(),
    me = pk === s.me.pk,
    role = roleOf(g, pk),
    held = g && app.place(g).hush.includes(pk);
  return (
    <div className={'prow' + (m.at ? ' on' : '')} {...m.bind}>
      <button onClick={e => m.openAt(e.currentTarget)} aria-haspopup="menu">
        <Face p={app.look(pk)} size={32} dot={dot} mine={me} mark={app.markOf(pk)} />
        <span className="txt">
          <b>{me ? s.me.name : app.nameOf(pk)}</b>
          {(note || me || held || app.blocked(pk)) && (
            <small>
              {[me && t('you'), note, held && t('m.held'), app.blocked(pk) && t('m.blocked')]
                .filter(Boolean)
                .join(' · ')}
            </small>
          )}
        </span>
        {role === 'g.founder' && <I n="crown" s={15} />}
        {role === 'g.admin' && <I n="shield" s={15} />}
        {app.tuneOf(pk).m && !me && <I n="micoff" s={15} />}
      </button>
      <PersonMenu m={m} pk={pk} g={g} />
    </div>
  );
}

/** Beside a group: who is talking, who is around, who is not. Everything else about the group is in its menu. */
export function MembersPanel({ g, close, invite }: { g: Group; close: () => void; invite: () => void }) {
  const s = useApp(),
    t = useT(),
    all = [s.me.pk, ...g.members.map(m => m.pk).filter(p => p !== s.me.pk)],
    room = (pk: string) =>
      pk === s.me.pk
        ? s.call?.group === g.secret
          ? (s.call.ch ?? '')
          : undefined
        : s.call?.group === g.secret && s.call.people.some(p => p.id === pk)
          ? (s.call.ch ?? '')
          : app.inVoice(g.secret).includes(pk)
            ? (s.live[g.secret]?.[pk]?.ch ?? '')
            : undefined,
    around = new Set([...app.around(g.secret), ...all.filter(p => app.online(p)), s.me.pk]),
    voice = all.filter(p => room(p) !== undefined),
    on = all.filter(p => room(p) === undefined && around.has(p)),
    off = all.filter(p => room(p) === undefined && !around.has(p)),
    part = (title: string, l: string[], dot: Dot) =>
      !!l.length && (
        <>
          <h3>
            {title} · {l.length}
          </h3>
          {l.map(pk => (
            <PersonRow
              key={pk}
              pk={pk}
              g={g}
              dot={dot}
              note={dot === 'call' ? app.channel(g, room(pk) || 'voice')?.name : undefined}
            />
          ))}
        </>
      );
  return (
    <aside className="panel members">
      <header>
        <h2>{t('g.members', { a: all.length })}</h2>
        <IconBtn n="userplus" label={t('invite')} onClick={invite} />
        <IconBtn n="x" label={t('close')} onClick={close} />
      </header>
      <div className="plist">
        {part(t('m.invoice'), voice, 'call')}
        {part(t('online'), on, 'on')}
        {part(t('offline'), off, 'off')}
      </div>
      <Shared list={withActs({ k: 'g', secret: g.secret, ch: '' }, s.gmsgs[g.secret] ?? [])} g={g.secret} />
    </aside>
  );
}
/** People in a voice channel, under its name: whether it is lively, who is muted, who shows something. Seen without joining. */
export function InRoom({ g, id }: { g: Group; id: string }) {
  const s = useApp(),
    t = useT(),
    room = roomOf(id),
    mine = app.inRoom(g.secret, id),
    pks = [...(mine ? [s.me.pk] : []), ...app.inVoice(g.secret, room).filter(p => p !== s.me.pk)];
  if (!pks.length) return null;
  return (
    <div className="inroom">
      {pks.map(pk => (
        <InRoomOne key={pk} g={g} pk={pk} mine={mine} />
      ))}
      {!mine && pks.some(p => s.live[g.secret]?.[p]?.active) && <small className="lively">{t('ch.lively')}</small>}
    </div>
  );
}
function InRoomOne({ g, pk, mine }: { g: Group; pk: string; mine: boolean }) {
  const s = useApp(),
    t = useT(),
    m = useMenu(),
    me = pk === s.me.pk,
    p = s.call?.people.find(x => x.id === pk),
    live = s.live[g.secret]?.[pk],
    muted = me ? !!s.call?.muted : mine ? p?.muted : live?.muted,
    showing = me ? !!s.call?.show : mine ? s.call?.shows.some(x => x.id === pk) : live?.show,
    talking = mine && (me ? false : p?.talking);
  return (
    <div className={'one' + (talking ? ' talking' : '')} style={hue(app.look(pk).hue)} {...m.bind}>
      <button onClick={e => m.openAt(e.currentTarget)} aria-haspopup="menu">
        <Face p={app.look(pk)} size={22} mine={me} />
        <span className="nm">{me ? s.me.name : app.nameOf(pk)}</span>
        {showing && (
          <em className="tag" title={t('scr.on')}>
            <I n="screen" s={13} />
          </em>
        )}
        {muted && <I n="micoff" s={14} />}
      </button>
      <PersonMenu m={m} pk={pk} g={g} />
    </div>
  );
}
