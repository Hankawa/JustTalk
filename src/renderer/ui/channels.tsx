// The rooms of a group. A group without extra channels shows none of this: its conversation and its voice room are simply there.
import { useState } from 'react';
import { app, spot, type Group } from '../app.ts';
import type { ChannelKind } from '../../net/place.ts';
import { Dialog, I, IconBtn, Seg, Sure, useApp, useT } from './common.tsx';
import { Faces } from './face.tsx';

const Row = ({
  g,
  ch,
  kind,
  name,
  done,
}: {
  g: Group;
  ch: string;
  kind: ChannelKind;
  name: string;
  done?: () => void;
}) => {
  const s = useApp(),
    t = useT(),
    v = s.view,
    inside = s.call?.group === g.secret && (s.call.ch ?? '') === ch && kind === 'voice',
    here = kind === 'voice' ? app.inVoice(g.secret, ch) : [],
    // the voice room every group has is not a page of its own
    on = v.k === 'group' && v.secret === g.secret && (v.ch ?? '') === ch && !(kind === 'voice' && !ch),
    n = kind === 'voice' && !ch ? 0 : (s.unread[spot(g.secret, ch)] ?? 0);
  const join = () => {
    done?.();
    if (inside) app.go({ k: 'call' });
    else void app.joinVoice(g.secret, ch);
  };
  return (
    <div className={'chan' + (on ? ' on' : '') + (here.length || inside ? ' live' : '')}>
      <button
        onClick={() => {
          if (kind === 'voice' && !ch) return join();
          done?.();
          app.go({ k: 'group', secret: g.secret, ch: ch || undefined });
        }}
      >
        <I n={kind === 'voice' ? 'headset' : 'chat'} s={16} />
        <span>{name}</span>
        {kind === 'voice' && app.showing(g.secret, ch) && <I n="screen" s={15} />}
        {!!here.length && <Faces pks={here} size={20} max={4} />}
        {!!n && <em className={'badge num' + (g.mute ? ' quiet' : '')}>{n > 99 ? '99+' : n}</em>}
      </button>
      {kind === 'voice' && (
        <IconBtn
          n={inside ? 'wave' : 'door'}
          s={16}
          label={t(inside ? 'ch.back' : 'g.join')}
          on={inside}
          onClick={join}
        />
      )}
    </div>
  );
};
/** All rooms of a group: beside it in the list, or behind the name of the channel where there is no room for a list. */
export function ChannelList({ g, done }: { g: Group; done?: () => void }) {
  useApp();
  const t = useT(),
    all = app.place(g).channels,
    part = (k: ChannelKind) => all.filter(c => c.kind === k);
  return (
    <div className="chans">
      <Row g={g} ch="" kind="text" name={t('ch.main')} done={done} />
      {part('text').map(c => (
        <Row key={c.id} g={g} ch={c.id} kind="text" name={c.name} done={done} />
      ))}
      <Row g={g} ch="" kind="voice" name={t('ch.voice')} done={done} />
      {part('voice').map(c => (
        <Row key={c.id} g={g} ch={c.id} kind="voice" name={c.name} done={done} />
      ))}
    </div>
  );
}

export function ChannelDialog({ g, id, close }: { g: Group; id?: string; close: () => void }) {
  const t = useT(),
    c = app.channel(g, id),
    [name, setName] = useState(c?.name ?? ''),
    [about, setAbout] = useState(c?.about ?? ''),
    [kind, setKind] = useState<ChannelKind>(c?.kind ?? 'text');
  return (
    <Dialog title={t(c ? 'ch.edit' : 'ch.add')} onClose={close}>
      <form
        className="stack"
        onSubmit={e => {
          e.preventDefault();
          const made = app.setChannel(g.secret, id, { kind, name, about });
          close();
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
              ['voice', t('ch.voice')],
            ]}
          />
        )}
        <label className="field">
          <span>{t('ch.name')}</span>
          <input autoFocus maxLength={32} value={name} onChange={e => setName(e.target.value)} />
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
          {c && (
            <Sure
              label={t('ch.delete')}
              sure={t('ch.delete.sure')}
              act={() => {
                app.deleteChannel(g.secret, c.id);
                close();
              }}
            />
          )}
          <button className="btn main" disabled={!name.trim()}>
            {t(c ? 'save' : 'create')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
/** In the panel of a group: the same rooms, with the means to arrange them. */
export function ChannelAdmin({ g }: { g: Group }) {
  useApp();
  const t = useT(),
    [edit, setEdit] = useState<string>(),
    all = app.place(g).channels,
    may = app.mayManage(g);
  if (!all.length && !may) return null;
  return (
    <>
      <h3>{t('ch')}</h3>
      {!!all.length && (
        <div className="chans">
          {(['text', 'voice'] as const).flatMap(kind =>
            all
              .filter(c => c.kind === kind)
              .map((c, i, l) => (
                <div key={c.id} className="chan">
                  <button onClick={() => app.go({ k: 'group', secret: g.secret, ch: c.id })}>
                    <I n={kind === 'voice' ? 'headset' : 'chat'} s={16} />
                    <span>{c.name}</span>
                  </button>
                  {may && i > 0 && (
                    <IconBtn n="up" s={15} label={t('ch.up')} onClick={() => app.moveChannel(g.secret, c.id, -1)} />
                  )}
                  {may && i === 0 && l.length > 1 && (
                    <IconBtn n="lower" s={15} label={t('ch.down')} onClick={() => app.moveChannel(g.secret, c.id, 1)} />
                  )}
                  {may && <IconBtn n="pen" s={15} label={t('ch.edit')} onClick={() => setEdit(c.id)} />}
                </div>
              )),
          )}
        </div>
      )}
      {may && (
        <button className="btn soft" onClick={() => setEdit('')}>
          <I n="plus" s={17} />
          {t('ch.add')}
        </button>
      )}
      {edit !== undefined && <ChannelDialog g={g} id={edit || undefined} close={() => setEdit(undefined)} />}
    </>
  );
}
