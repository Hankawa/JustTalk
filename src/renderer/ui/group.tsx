// A group as a whole: its menu behind its name, its settings in one place, and inviting people. Daily talk does not have to see any of this.
import { useState } from 'react';
import { app, type Group } from '../app.ts';
import { CopyBtn, Dialog, I, Seg, Sure, Switch, useApp, useT } from './common.tsx';
import { GroupPic } from './face.tsx';
import { Float, Item, Part, SureItem, type MenuHandle } from './menu.tsx';
import { ChannelDialog, ChannelMenu, fixed, iconOf, type Edit } from './channels.tsx';
import { PersonRow } from './people.tsx';
import { FriendPick } from './chat.tsx';
import { usePictureFile } from './profile.tsx';
import { Background } from './background.tsx';
import { useMenu } from './menu.tsx';

export type GroupTab = 'about' | 'members' | 'channels' | 'ai';
/** Behind the name of a group: everything about the group, and about the channel I am looking at. */
export function GroupMenu({
  m,
  g,
  ch,
  open,
  poll,
}: {
  m: MenuHandle;
  g: Group;
  ch?: string;
  open: (d: string) => void;
  /** a poll can be started in the channel on screen */ poll?: boolean;
}) {
  const t = useT(),
    may = app.mayManage(g),
    c = ch !== undefined ? app.channel(g, ch) : undefined,
    done = (f: () => void) => () => {
      m.close();
      f();
    };
  return (
    <Float m={m} label={g.name}>
      <h4 className="mhead">
        <GroupPic g={g} size={22} />
        {g.name}
      </h4>
      <Item icon="userplus" label={t('invite')} act={done(() => open('invite'))} />
      {poll && <Item icon="poll" label={t('poll.new')} act={done(() => open('poll'))} />}
      <Item icon="gear" label={t('g.settings')} act={done(() => open('about'))} />
      <Item icon="people" label={t('g.people')} act={done(() => open('members'))} />
      {may && <Item icon="plus" label={t('ch.add')} act={done(() => open('newchannel'))} />}
      {c && (
        <>
          <Part title={c.name} />
          <Item icon={may ? 'pen' : 'info'} label={t(may ? 'ch.edit' : 'ch.info')} act={done(() => open('channel'))} />
          {c.kind === 'voice' && app.inRoom(g.secret, c.id) && (
            <Item icon="leave" label={t('ch.leave')} act={done(() => app.hangup())} />
          )}
        </>
      )}
      <Part title={t('m.mine')} />
      <Item
        icon="pin"
        label={t(app.pinned('g:' + g.secret) ? 'msg.unpin' : 'msg.pin')}
        act={done(() => app.pin('g:' + g.secret, !app.pinned('g:' + g.secret)))}
      />
      <Item
        icon={g.mute ? 'bell' : 'belloff'}
        label={t(g.mute ? 'g.unmute' : 'g.mute')}
        act={done(() => app.setGroup(g.secret, { mute: !g.mute }))}
      />
      <SureItem icon="leave" label={t('g.leave')} sure={t('g.leave.sure')} act={done(() => app.leaveGroup(g.secret))} />
    </Float>
  );
}

/** Asking friends in, or handing out the link. */
export function InviteDialog({ g, close }: { g: Group; close: () => void }) {
  const s = useApp(),
    t = useT(),
    [sel, setSel] = useState<string[]>([]),
    fr = s.friends.filter(f => f.state === 'friend' && !g.members.some(m => m.pk === f.pk));
  return (
    <Dialog title={t('invite.to', { a: g.name })} onClose={close}>
      <div className="stack">
        {fr.length ? (
          <>
            <FriendPick fr={fr} sel={sel} set={setSel} />
            <button
              className="btn main"
              disabled={!sel.length}
              onClick={() => {
                app.inviteToGroup(g, sel);
                app.toast('toast.invited');
                close();
              }}
            >
              {t('invite.send')}
            </button>
          </>
        ) : (
          <p className="sub">{t('invite.nofriends')}</p>
        )}
        <p className="sub">{t('invite.link.d')}</p>
        <CopyBtn text={app.channelLink(g, '')} label={t('invite.copy')} />
      </div>
    </Dialog>
  );
}

/** Everything about a group in one place, sorted by what one wants to do. Who may not change something reads it. */
export function GroupDialog({ g, tab: t0, close }: { g: Group; tab: GroupTab; close: () => void }) {
  const s = useApp(),
    t = useT(),
    [tab, setTab] = useState<GroupTab>(t0),
    place = app.place(g),
    may = app.mayManage(g),
    founder = place.founder === s.me.pk,
    picture = usePictureFile(true, b => app.setGroup(g.secret, { picture: b })),
    [edit, setEdit] = useState<{ id?: string; kind?: 'text' | 'voice' }>(),
    members = [s.me.pk, ...g.members.map(m => m.pk).filter(p => p !== s.me.pk)];
  return (
    <Dialog title={g.name} onClose={close} kind="wide groupdlg">
      <Seg
        label={t('g.settings')}
        v={tab}
        set={setTab}
        o={[
          ['about', t('g.tab.about')],
          ['members', t('g.tab.members')],
          ['channels', t('g.tab.channels')],
          ['ai', t('g.tab.ai')],
        ]}
      />
      {tab === 'about' && (
        <div className="stack">
          <div className="who" {...(may ? picture.drop : {})}>
            <button
              type="button"
              className="facebtn square"
              aria-label={t('g.picture')}
              disabled={!may}
              onClick={picture.choose}
            >
              <GroupPic g={g} size={88} />
              {may && (
                <span>
                  <I n="camera" s={18} />
                </span>
              )}
            </button>
            {may && g.av && (
              <button className="btn text" onClick={() => app.setGroup(g.secret, { picture: null })}>
                {t('pic.remove')}
              </button>
            )}
          </div>
          {may && picture.ui}
          <label className="field">
            <span>{t('g.name')}</span>
            <input
              key={g.name}
              maxLength={32}
              readOnly={!may}
              defaultValue={g.name}
              onBlur={e => e.target.value.trim() && app.setGroup(g.secret, { name: e.target.value })}
            />
          </label>
          <label className="field">
            <span>{t('g.about')}</span>
            {may ? (
              <textarea
                key={place.about}
                rows={4}
                maxLength={500}
                defaultValue={place.about}
                placeholder={t('g.about.ph')}
                onBlur={e => app.setGroup(g.secret, { about: e.target.value.trim() })}
              />
            ) : (
              <p className="bio long">{place.about || t('g.noabout')}</p>
            )}
            <small>{t('g.about.d')}</small>
          </label>
          {!may && <p className="sub">{t('g.notyours')}</p>}
          <Switch
            label={t('g.mute')}
            hint={t('g.mute.d')}
            on={!!g.mute}
            set={mute => app.setGroup(g.secret, { mute })}
          />
          <div className="acts">
            <Sure label={t('g.leave')} sure={t('g.leave.sure')} act={() => app.leaveGroup(g.secret)} />
          </div>
        </div>
      )}
      {tab === 'members' && (
        <div className="stack">
          {!place.founder && (
            <div className="note box">
              <p>{t('g.nofounder')}</p>
              {may && <Sure label={t('g.found')} sure={t('g.found.sure')} act={() => app.foundAnew(g.secret)} />}
            </div>
          )}
          <p className="sub">{t('g.people.d')}</p>
          <div className="plist">
            {members.map(pk => (
              <PersonRow key={pk} pk={pk} g={g} />
            ))}
          </div>
          {founder && (
            <Switch
              label={t('g.open')}
              hint={t('g.open.d')}
              on={place.open}
              set={open => app.setCrew(g.secret, { open })}
            />
          )}
        </div>
      )}
      {tab === 'channels' && (
        <div className="stack">
          <p className="sub">{t('ch.d')}</p>
          {(['text', 'voice'] as const).map(kind => (
            <div key={kind} className="chans">
              <div className="cathead">
                <span>{t(kind === 'text' ? 'ch.texts' : 'ch.voices')}</span>
              </div>
              {app
                .channels(g)
                .filter(c => c.kind === kind)
                .map(c => (
                  <ChannelLine key={c.id || 'main'} g={g} id={c.id} edit={(id, k) => setEdit({ id, kind: k })} />
                ))}
              {may && (
                <button className="btn soft" onClick={() => setEdit({ kind })}>
                  <I n="plus" s={17} />
                  {t(kind === 'voice' ? 'ch.addvoice' : 'ch.addtext')}
                </button>
              )}
            </div>
          ))}
          {edit && <ChannelDialog g={g} id={edit.id} kind={edit.kind} close={() => setEdit(undefined)} />}
        </div>
      )}
      {tab === 'ai' && (
        <div className="stack">
          <p className="sub">{t('g.ai.d')}</p>
          <Background key={g.secret} scope={{ kind: 'group', id: g.secret }} />
        </div>
      )}
    </Dialog>
  );
}
function ChannelLine({ g, id, edit }: { g: Group; id: string; edit: Edit }) {
  const t = useT(),
    m = useMenu(),
    c = app.channel(g, id)!;
  return (
    <div className="chan" {...m.bind}>
      <button onClick={() => edit(c.id)}>
        <I n={iconOf(c.kind)} s={17} />
        <span>{c.name}</span>
        {fixed(c) && <small>{t('ch.always')}</small>}
        {c.about && <small className="about">{c.about}</small>}
      </button>
      <ChannelMenu m={m} g={g} c={c} edit={edit} />
    </div>
  );
}
