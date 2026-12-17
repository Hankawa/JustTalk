// The channels of a group: written ones, and voice ones that have their own written conversation. The same click does the same everywhere:
// a written channel opens, a voice channel is joined and opened. Everything else is in the channel's menu.
import { useState } from 'react';
import { app, spot, type Group } from '../app.ts';
import { roomOf, VOICE, type Channel, type ChannelKind } from '../../net/place.ts';
import { Dialog, I, IconBtn, Seg, Sure, useApp, useT } from './common.tsx';
import { Float, Item, More, useMenu, type MenuHandle } from './menu.tsx';
import { InRoom } from './people.tsx';

export const fixed = (c: Channel) => c.id === '' || c.id === VOICE;
export const iconOf = (k: ChannelKind) => (k === 'voice' ? 'headset' : 'hash');
export type Edit = (id?: string, kind?: ChannelKind) => void;

/** What can be done with one channel. */
export function ChannelMenu({ m, g, c, edit }: { m: MenuHandle; g: Group; c: Channel; edit: Edit }) {
  const s = useApp(),
    t = useT(),
    may = app.mayManage(g),
    inside = app.inRoom(g.secret, c.id),
    n = s.unread[spot(g.secret, c.id)] ?? 0,
    same = app.channels(g).filter(x => x.kind === c.kind && !fixed(x)),
    i = same.findIndex(x => x.id === c.id),
    done = (f: () => void) => () => {
      m.close();
      f();
    };
  return (
    <Float m={m} label={c.name}>
      <h4 className="mhead">
        <I n={iconOf(c.kind)} s={16} />
        {c.name}
      </h4>
      {c.kind === 'voice' ? (
        inside ? (
          <Item icon="leave" label={t('ch.leave')} act={done(() => app.hangup())} />
        ) : (
          <>
            <Item icon="headset" label={t('g.join')} act={done(() => app.openChannel(g.secret, c.id))} />
            <Item
              icon="chat"
              label={t('ch.read')}
              hint={t('ch.read.d')}
              act={done(() => app.go({ k: 'group', secret: g.secret, ch: c.id }))}
            />
          </>
        )
      ) : (
        <Item icon="chat" label={t('ch.open')} act={done(() => app.openChannel(g.secret, c.id))} />
      )}
      <Item
        icon="link"
        label={t('ch.invite')}
        act={done(() => {
          void navigator.clipboard.writeText(app.channelLink(g, c.id));
          app.toast('copied');
        })}
      />
      {!!n && <Item icon="check" label={t('ch.markread')} act={done(() => app.markRead(spot(g.secret, c.id)))} />}
      <Item icon={may ? 'pen' : 'info'} label={t(may ? 'ch.edit' : 'ch.info')} act={done(() => edit(c.id))} />
      {may && !fixed(c) && i > 0 && (
        <Item icon="up" label={t('ch.up')} act={done(() => app.moveChannel(g.secret, c.id, -1))} />
      )}
      {may && !fixed(c) && i >= 0 && i < same.length - 1 && (
        <Item icon="lower" label={t('ch.down')} act={done(() => app.moveChannel(g.secret, c.id, 1))} />
      )}
      {may && (
        <Item
          icon="plus"
          label={t(c.kind === 'voice' ? 'ch.addvoice' : 'ch.addtext')}
          act={done(() => edit(undefined, c.kind))}
        />
      )}
    </Float>
  );
}

function Row({ g, c, edit, done }: { g: Group; c: Channel; edit: Edit; done?: () => void }) {
  const s = useApp(),
    t = useT(),
    m = useMenu(),
    v = s.view,
    inside = app.inRoom(g.secret, c.id),
    on = v.k === 'group' && v.secret === g.secret && (v.ch ?? '') === c.id,
    voice = c.kind === 'voice',
    lively = voice && app.inVoice(g.secret, roomOf(c.id)).some(p => s.live[g.secret]?.[p]?.active),
    n = s.unread[spot(g.secret, c.id)] ?? 0;
  return (
    <>
      <div
        className={
          'chan' + (on ? ' on' : '') + (inside ? ' inside' : '') + (n ? ' unread' : '') + (m.at ? ' menu' : '')
        }
        {...m.bind}
      >
        <button
          onClick={() => {
            done?.();
            app.openChannel(g.secret, c.id);
          }}
          title={voice ? t(inside ? 'ch.here' : 'g.join') : undefined}
        >
          <I n={iconOf(c.kind)} s={17} />
          <span>{c.name}</span>
          {lively && !inside && <I n="wave" s={14} />}
          {!!n && <em className={'badge num' + (g.mute ? ' quiet' : '')}>{n > 99 ? '99+' : n}</em>}
        </button>
        <More m={m} label={t('ch.menu', { a: c.name })} />
        <ChannelMenu m={m} g={g} c={c} edit={edit} />
      </div>
      {voice && <InRoom g={g} id={c.id} />}
    </>
  );
}
/** Written channels, then voice channels, each with a plus for those who may add one. */
export function ChannelTree({ g, done }: { g: Group; done?: () => void }) {
  useApp();
  const t = useT(),
    [edit, setEdit] = useState<{ id?: string; kind?: ChannelKind }>(),
    all = app.channels(g),
    may = app.mayManage(g),
    open: Edit = (id, kind) => setEdit({ id, kind });
  return (
    <div className="chans">
      {(['text', 'voice'] as const).map(kind => (
        <div key={kind} className="cat" role="group" aria-label={t(kind === 'text' ? 'ch.texts' : 'ch.voices')}>
          <div className="cathead">
            <span>{t(kind === 'text' ? 'ch.texts' : 'ch.voices')}</span>
            {may && (
              <IconBtn
                n="plus"
                s={15}
                label={t(kind === 'voice' ? 'ch.addvoice' : 'ch.addtext')}
                onClick={() => open(undefined, kind)}
              />
            )}
          </div>
          {all
            .filter(c => c.kind === kind)
            .map(c => (
              <Row key={c.id || 'main'} g={g} c={c} edit={open} done={done} />
            ))}
        </div>
      ))}
      {edit && <ChannelDialog g={g} id={edit.id} kind={edit.kind} close={() => setEdit(undefined)} />}
    </div>
  );
}

/** Adding, changing or only reading about a channel; who may not change it reads its description and rules. */
export function ChannelDialog({
  g,
  id,
  kind: k0,
  close,
}: {
  g: Group;
  id?: string;
  kind?: ChannelKind;
  close: () => void;
}) {
  const t = useT(),
    c = id === undefined ? undefined : app.channel(g, id),
    may = app.mayManage(g),
    own = c && app.place(g).channels.find(x => x.id === c.id),
    [name, setName] = useState(c ? (own?.name ?? '') : ''),
    [about, setAbout] = useState(c?.about ?? ''),
    [kind, setKind] = useState<ChannelKind>(c?.kind ?? k0 ?? 'text');
  if (c && !may)
    return (
      <Dialog title={c.name} onClose={close}>
        <div className="stack">
          <p className="sub">{t(c.kind === 'voice' ? 'ch.voice.d' : 'ch.text.d')}</p>
          {c.about ? <p className="bio long">{c.about}</p> : <p className="sub">{t('ch.noabout')}</p>}
        </div>
      </Dialog>
    );
  return (
    <Dialog title={t(c ? 'ch.edit' : kind === 'voice' ? 'ch.addvoice' : 'ch.addtext')} onClose={close}>
      <form
        className="stack"
        onSubmit={e => {
          e.preventDefault();
          const made = app.setChannel(g.secret, c?.id, { kind, name: name.trim(), about: about.trim() });
          close();
          // a new voice channel opens without switching on anybody's microphone
          if (!c && made) app.go({ k: 'group', secret: g.secret, ch: made });
        }}
      >
        {!c && (
          <Seg
            label={t('ch.kind')}
            v={kind}
            set={setKind}
            o={[
              ['text', t('ch.text')],
              ['voice', t('ch.voice.kind')],
            ]}
          />
        )}
        {!c && <p className="sub">{t(kind === 'voice' ? 'ch.voice.d' : 'ch.text.d')}</p>}
        <label className="field">
          <span>{t('ch.name')}</span>
          <input
            autoFocus
            maxLength={32}
            value={name}
            placeholder={c && fixed(c) ? c.name : undefined}
            onChange={e => setName(e.target.value)}
          />
        </label>
        <label className="field">
          <span>{t('ch.about')}</span>
          <textarea
            rows={3}
            maxLength={500}
            value={about}
            placeholder={t('ch.about.ph')}
            onChange={e => setAbout(e.target.value)}
          />
          <small>{t('ch.about.d')}</small>
        </label>
        <div className="acts end">
          {c && !fixed(c) && (
            <Sure
              label={t('ch.delete')}
              sure={t('ch.delete.sure')}
              act={() => {
                app.deleteChannel(g.secret, c.id);
                close();
              }}
            />
          )}
          <button className="btn main" disabled={!(c && fixed(c)) && !name.trim()}>
            {t(c ? 'save' : 'create')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
