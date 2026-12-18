// The first screen: who is here, and the four things one can do about it.
import { useState } from 'react';
import { roomOf } from '../../net/place.ts';
import { app } from '../app.ts';
import { LANG } from '../../shared/langs.ts';
import { CopyBtn, I, IconBtn, useApp, useT } from './common.tsx';
import { jt } from '../engine-client.ts';
import { WEB_HOME } from '../../net/crypto.ts';
import { Face, Faces, GroupPic, hue } from './face.tsx';
import { byPresence, dotOf, statusOf, type Ask } from './sidebar.tsx';

export const FriendCode = () => {
  const s = useApp(),
    t = useT();
  return (
    <div className="mycode">
      <span className="txt">
        <b>{t('f.mycode')}</b>
        <small>{t('f.mycode.d')}</small>
      </span>
      <code>
        {s.me.code.slice(0, 12)}…{s.me.code.slice(-6)}
      </code>
      <CopyBtn text={s.me.code} label={t('copy')} />
    </div>
  );
};

export function Tiles({ ask }: { ask: Ask }) {
  const s = useApp(),
    t = useT();
  const actions: [string, string, number, () => void][] = [
    ['newroom', 'wave', 38, () => void app.newRoom(t('roomname', { a: s.me.name }))],
    ['joinroom', 'door', 170, () => ask('join')],
    ['addfriend', 'userplus', 270, () => ask('friend')],
    ['newgroup', 'people', 225, () => ask('group')],
  ];
  return (
    <div className="tiles">
      {actions.map(([k, icon, h, go]) => (
        <button key={k} className="tile" style={hue(h)} onClick={go}>
          <span>
            <I n={icon} s={24} />
          </span>
          <b>{t(k)}</b>
        </button>
      ))}
    </div>
  );
}

/** In a browser on a Windows computer: the desktop program translates on this computer, free and faster. Once, quietly, and gone for good with one click. */
export function AppHint({ ask }: { ask?: (d: string) => void }) {
  const s = useApp(),
    t = useT(),
    [got, setGot] = useState(false);
  if (!jt.web?.desktop || !s.set.appHint) return null;
  return (
    <div className="apphint">
      <I n="chip" s={22} />
      <span className="txt">
        <b>{t('app.hint')}</b>
        <small>{t('app.hint.d')}</small>
      </span>
      {got && ask ? (
        <button className="btn main" onClick={() => ask('handoff')}>
          <I n="popout" s={18} />
          {t('ho.app')}
        </button>
      ) : (
        <button
          className="btn soft"
          onClick={() => {
            jt.openExternal(WEB_HOME + 'download/');
            setGot(true);
          }}
        >
          <I n="down" s={18} />
          {t('about.download')}
        </button>
      )}
      <IconBtn n="x" label={t('app.hint.hide')} onClick={() => app.setSetting({ appHint: false })} />
    </div>
  );
}

export function Home({ ask }: { ask: Ask }) {
  const s = useApp(),
    t = useT(),
    friends = s.friends.filter(f => f.state === 'friend').sort(byPresence),
    here = friends.filter(f => app.online(f.pk)),
    away = friends.filter(f => !app.online(f.pk)),
    // every room somebody is in, and I am not
    live = s.groups.flatMap(g =>
      app
        .channels(g)
        .filter(c => c.kind === 'voice')
        .flatMap(c =>
          app.inVoice(g.secret, roomOf(c.id)).length && !app.inRoom(g.secret, c.id) ? [{ g, ch: c.id }] : [],
        ),
    );
  return (
    <section className="page home">
      <Tiles ask={ask} />
      <AppHint ask={ask} />
      {!!live.length && (
        <>
          <h2>{t('home.live')}</h2>
          <div className="cards wide">
            {live.map(({ g, ch }) => (
              <div key={g.secret + ch} className="card live">
                <GroupPic g={g} size={52} />
                <span className="txt">
                  <b>{[g.name, app.channel(g, ch)?.name].filter(Boolean).join(' · ')}</b>
                  <Faces pks={app.inVoice(g.secret, roomOf(ch))} size={26} max={6} />
                </span>
                <button className="btn main" onClick={() => app.openChannel(g.secret, ch)}>
                  {t('join')}
                </button>
              </div>
            ))}
          </div>
        </>
      )}
      {!!here.length && (
        <>
          <h2>{t('home.online')}</h2>
          <div className="cards">
            {here.map(f => (
              <div key={f.pk} className="card person" style={hue(f.hue)}>
                <button onClick={() => app.go({ k: 'dm', pk: f.pk })}>
                  <Face p={f} size={76} dot={dotOf(f)} />
                  <b>{app.nameOf(f.pk)}</b>
                  <small>{f.hears[0] && LANG[f.hears[0]].native}</small>
                </button>
                <span className="acts">
                  <IconBtn n="chat" label={t('message')} onClick={() => app.go({ k: 'dm', pk: f.pk })} />
                  <IconBtn
                    n="phone"
                    label={t('call')}
                    kind="solid"
                    disabled={!!s.call || f.dnd}
                    onClick={() => void app.callFriend(f.pk)}
                  />
                </span>
              </div>
            ))}
          </div>
        </>
      )}
      {!!away.length && (
        <>
          <h2>{t('home.offline')}</h2>
          <div className="cards small">
            {away.map(f => (
              <button key={f.pk} className="card row" onClick={() => app.go({ k: 'dm', pk: f.pk })}>
                <Face p={f} size={40} />
                <span className="txt">
                  <b>{app.nameOf(f.pk)}</b>
                  <small>{statusOf(f, t)}</small>
                </span>
              </button>
            ))}
          </div>
        </>
      )}
      {!friends.length && <First ask={ask} />}
      {!!s.records.length && (
        <button className="card row recent" onClick={() => ask('records')}>
          <I n="note" s={22} />
          <span className="txt">
            <b>{t('rec.title')}</b>
            <small>{t('rec.home', { n: s.records.length, a: s.records[0]!.place })}</small>
          </span>
        </button>
      )}
      <FriendCode />
    </section>
  );
}

/** Nobody here yet: the two ways to change that, with three characters keeping the place warm. */
function First({ ask }: { ask: Ask }) {
  const t = useT();
  return (
    <div className="nobody">
      <span className="crowd" aria-hidden="true">
        {[
          ['a3f00c', 300, 62],
          ['1b7e42', 38, 84],
          ['9c21d7', 190, 62],
        ].map(([pk, h, size]) => (
          <Face key={pk} p={{ pk: '000000' + pk, name: '', hue: h as number }} size={size as number} />
        ))}
      </span>
      <h1>{t('home.first')}</h1>
      <ol>
        <li>{t('home.first1')}</li>
        <li>{t('home.first2')}</li>
      </ol>
      <span className="acts">
        <button className="btn main" onClick={() => ask('friend')}>
          <I n="userplus" s={18} />
          {t('addfriend')}
        </button>
      </span>
    </div>
  );
}
