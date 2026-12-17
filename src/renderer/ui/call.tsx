// A call: who is here, who is speaking, and what is being said.
import { useEffect, useState } from 'react';
import { app, type Call, type Person } from '../app.ts';
import { fit } from '../../shared/compat.ts';
import { friendCode } from '../../net/crypto.ts';
import type { Line } from '../../net/interpreter.ts';
import { LANG } from '../../shared/langs.ts';
import { Back, CopyBtn, I, IconBtn, Pop, Range, Seg, Spin, useApp, useLevel, useStick, useT } from './common.tsx';
import { Face, hue } from './face.tsx';
import { Clock, type Ask } from './sidebar.tsx';
import { Composer, Messages } from './chat.tsx';
import { Background } from './background.tsx';
import { Showing, ShowButton, Watch } from './screens.tsx';
import { CloudDialog } from './web.tsx';
import { jt } from '../engine-client.ts';

/** Names in a caption carry their owner's colour: 小鱼 the friend, not a small fish. */
const Named = ({ text }: { text: string }) => {
  const n = app.namesIn(text);
  if (!n.length) return <>{text}</>;
  const by = new Map(n.map(x => [x.name, x.hue])),
    re = new RegExp(
      '(' +
        n
          .map(x => x.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
          .sort((a, b) => b.length - a.length)
          .join('|') +
        ')',
    );
  return (
    <>
      {text.split(re).map((p, i) =>
        by.has(p) ? (
          <span key={i} className="name" style={hue(by.get(p)!)}>
            {p}
          </span>
        ) : (
          p
        ),
      )}
    </>
  );
};

const linked = (p: Person) => p.stats?.state === 'direct' || p.stats?.state === 'relayed';
/** Nobody here can translate. A friend's computer may, even if the friend is busy with something else. */
function Lost({ c }: { c: Call }) {
  const s = useApp(),
    t = useT(),
    [cloud, setCloud] = useState(false),
    paid = jt.web?.cloud() && !(s.set.cloud && s.cloud?.up && !s.cloud.no),
    can = app.helpers().slice(0, 3);
  return (
    <div className="strip lost">
      {c.asked ? <Spin /> : <I n="chip" s={18} />}
      <span className="txt">
        {c.asked ? t('help.asked', { a: app.nameOf(c.asked) }) : t(can.length ? 'help.lost' : 'help.none')}
      </span>
      {!c.asked &&
        can.map(f => (
          <button key={f.pk} className="btn soft" onClick={() => app.askHelp(f.pk)}>
            {t('help.ask', { a: app.nameOf(f.pk) })}
          </button>
        ))}
      {paid && (
        <button className="btn soft" onClick={() => setCloud(true)}>
          {t('cloud.use')}
        </button>
      )}
      {cloud && <CloudDialog close={() => setCloud(false)} />}
    </div>
  );
}
/** A computer that only translates: small, and clearly not a person. */
const HelperSeat = ({ p }: { p: Person }) => {
  const t = useT();
  return (
    <div className="seat helper" style={hue(p.hue)} title={t('help.seat.d')}>
      <span className="emblem">
        <I n="chip" s={24} />
      </span>
      <b>{t('help.seat', { a: app.friend(p.id) ? app.nameOf(p.id) : p.name.replace(/ \(PC\)$/, '') })}</b>
      <small>{t(linked(p) ? 'help.works' : 'link.' + (p.stats?.state ?? 'connecting'))}</small>
    </div>
  );
};
/** One person at the table. The bubble grows and its mouth moves with the voice. */
function Seat({ p, size }: { p: Person; size: number }) {
  const s = useApp(),
    t = useT(),
    [open, setOpen] = useState(false),
    level = useLevel(() => app.mixer.level(p.id)),
    ok = linked(p),
    st = p.stats?.state ?? 'connecting',
    lang = p.speakingLang ?? p.hears[0],
    me = s.me.hears,
    foreign = lang && !me.includes(lang),
    known = app.friend(p.id),
    mine = s.info?.version ?? '',
    ver = p.ready && mine ? fit(mine, p.ver, p.min) : 'same';
  return (
    <div
      ref={level}
      className={'seat' + (ok ? '' : ' away') + (p.talking ? ' talking' : '') + (p.muted ? ' muted' : '')}
      style={hue(p.hue)}
    >
      <button className="bubble" aria-expanded={open} aria-label={app.nameOf(p.id)} onClick={() => setOpen(!open)}>
        <Face p={{ ...p, pk: p.id }} size={size} />
        {p.muted && (
          <em title={t('muted')}>
            <I n="micoff" s={16} />
          </em>
        )}
      </button>
      <b>{app.nameOf(p.id)}</b>
      {ok ? (
        <small>
          {lang && <span lang={lang}>{LANG[lang].native}</span>}
          {foreign &&
            (p.plain ? (
              <> · {t('listen.plain')}</>
            ) : (
              <>
                <I n="next" s={12} />
                <span lang={me[0]}>{LANG[me[0]].native}</span>
              </>
            ))}
        </small>
      ) : (
        <small className={st === 'failed' ? 'badtxt' : ''}>{t('link.' + st)}</small>
      )}
      <Pop open={open} close={() => setOpen(false)} kind="card2">
        {st === 'failed' && <p className="warn">{t('link.failed.d')}</p>}
        {ver !== 'same' && (
          <p className={ver.endsWith('must') ? 'warn' : 'note'}>{t('ver.' + ver, { a: p.ver ?? '0.2.0' })}</p>
        )}
        <Range label={t('volume')} v={p.volume} max={2} set={v => app.setVolume(p.id, v)} />
        <Seg
          label={t('listen')}
          v={p.plain ? 'plain' : 'auto'}
          set={v => app.setPlain(p.id, v === 'plain')}
          o={[
            ['auto', t('listen.auto')],
            ['plain', t('listen.plain')],
          ]}
        />
        <dl>
          <dt>{t('set.net')}</dt>
          <dd className="num">
            {t('link.' + st)}
            {p.stats?.rttMs !== undefined && ` · ${p.stats.rttMs} ms`}
          </dd>
          <dt>{t('voice.label')}</dt>
          <dd>{t(p.voice ? 'voice.own' : 'voice.generic')}</dd>
        </dl>
        {p.ready && !p.caps.hear && !p.caps.translate && <p className="sub">{t('peer.noai')}</p>}
        {p.caps.paid && <p className="sub">{t('peer.cloud')}</p>}
        {!known && p.ready && (
          <button className="btn soft" onClick={() => app.addFriend(friendCode(p.id)) === 'ok' && setOpen(false)}>
            <I n="userplus" s={17} />
            {t('addfriend')}
          </button>
        )}
      </Pop>
    </div>
  );
}
function MySeat({ c, size }: { c: Call; size: number }) {
  const s = useApp(),
    t = useT(),
    level = useLevel(() => (c.muted ? 0 : app.mixer.micLevel()));
  return (
    <div ref={level} className={'seat me' + (c.muted ? ' muted' : '')} style={hue(s.me.hue)}>
      <span className="bubble">
        <Face p={s.me} size={size} mine />
        {c.muted && (
          <em title={t('muted')}>
            <I n="micoff" s={16} />
          </em>
        )}
      </span>
      <b>{t('you')}</b>
      <small lang={s.me.hears[0]}>{LANG[s.me.hears[0]].native}</small>
    </div>
  );
}

/** One thing somebody said: what I need to read first, what was really said below it, and only then the tools. */
function Said({ l, c, first, last }: { l: Line; c: Call; first: boolean; last: boolean }) {
  const s = useApp(),
    t = useT(),
    [edit, setEdit] = useState<string>(),
    mine = l.who === s.me.pk,
    who = app.look(l.who),
    huh = c.huh[l.key],
    learn = c.learn[l.key],
    ask = mine && !l.live && (l.unsure || !!huh);
  const tools = !l.live && edit === undefined && (
    <span className="tools">
      {s.set.replay && (
        <IconBtn
          n="play"
          s={15}
          label={t('replay')}
          onClick={() => {
            if (!app.replay(l.who, l.uid)) app.toast('replay.gone');
          }}
        />
      )}
      {mine && !l.nonverbal && <IconBtn n="pen" s={15} label={t('fix')} onClick={() => setEdit(l.text)} />}
      {!mine && !l.nonverbal && (
        <button className="btn text" disabled={!!huh} onClick={() => app.huh(l)}>
          {t(huh ? 'huh.sent' : 'huh')}
        </button>
      )}
    </span>
  );
  return (
    <div
      className={`msg said ${mine ? 'mine' : ''} ${first ? 'first' : ''} ${last ? 'last' : ''} ${l.live ? 'live' : ''} ${l.state ?? ''}`}
      style={hue(who.hue)}
    >
      <div className="line">
        {!mine && <span className="av">{first && <Face p={who} size={36} />}</span>}
        <div className="body">
          {first && !mine && <b>{who.name}</b>}
          {edit !== undefined ? (
            <form
              className="pair"
              onSubmit={e => {
                e.preventDefault();
                app.fixLine(l.key, edit);
                setEdit(undefined);
              }}
            >
              <input
                autoFocus
                value={edit}
                aria-label={t('fix')}
                onChange={e => setEdit(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Escape') setEdit(undefined);
                }}
              />
              <button className="btn main">{t('fix.send')}</button>
            </form>
          ) : (
            <div className="bub">
              <p lang={l.out ? l.outLang : l.lang}>
                <Named text={l.out ?? l.text} />
                {l.state === 'speaking' && <I n="speak" s={15} />}
              </p>
              {l.out && (
                <small lang={l.lang}>
                  <Named text={l.text} />
                </small>
              )}
            </div>
          )}
          {!!l.fixed && <small>{t('fixed')}</small>}
          {!mine && l.unsure && !l.fixed && <small>{t('unsure')}</small>}
          {ask && edit === undefined && (
            <small className="ask">
              {huh ? t('huh.them', { a: huh.join(', ') }) : t('unsure.me')}
              <button className="btn text" onClick={() => setEdit(l.text)}>
                {t('fix')}
              </button>
            </small>
          )}
          {mine && learn && (
            <button className="btn text" onClick={() => app.learn(l.key)}>
              <I n="plus" s={15} />
              {t('learn', { a: learn })}
            </button>
          )}
          {l.state === 'translating' && !l.out && <small>{t('s.translating')}</small>}
          {l.state === 'failed' && <small className="badtxt">{t('s.failed')}</small>}
          {l.state === 'skipped' && <small>{t('s.skipped')}</small>}
        </div>
        {tools}
      </div>
    </div>
  );
}

type Side = 'chat' | 'bg' | undefined;
export function CallView({ c, ask }: { c: Call; ask: Ask }) {
  const s = useApp(),
    t = useT(),
    [side, setSide] = useState<Side>(),
    [read, setRead] = useState(0),
    stick = useStick(c.lines),
    people = [...c.people].sort((a, b) => +!!a.helper - +!!b.helper || (a.id < b.id ? -1 : 1)),
    n = people.length + 1,
    watching = c.shows.some(x => x.watching),
    size = watching ? 44 : (n <= 2 ? 132 : n <= 4 ? 112 : n <= 6 ? 92 : 76) - (side ? 18 : 0),
    others = c.chat.filter(m => !m.system && !m.mine).length;
  useEffect(() => {
    if (side === 'chat') setRead(others);
  }, [side, others]);
  useEffect(() => {
    const k = (d: boolean) => (e: KeyboardEvent) => {
        if (e.code !== 'Space' || (e.target as HTMLElement).matches('input,textarea,select,button,summary')) return;
        e.preventDefault();
        app.ptt(d);
      },
      a = k(true),
      b = k(false),
      blur = () => app.ptt(false);
    addEventListener('keydown', a);
    addEventListener('keyup', b);
    addEventListener('blur', blur);
    return () => {
      removeEventListener('keydown', a);
      removeEventListener('keyup', b);
      removeEventListener('blur', blur);
    };
  }, []);
  const toggle = (x: Side) => setSide(side === x ? undefined : x);
  return (
    <div className="split">
      <section className={'call' + (c.lines.length || watching ? '' : ' quiet') + (watching ? ' watching' : '')}>
        <header className="top">
          <Back />
          <span className="txt">
            <b>{c.name}</b>
            <Clock at={c.since} />
          </span>
          {s.cloud?.busy && (
            <small className="paid" title={t('cloud.busy.d')}>
              <I n="globe" s={15} />
              {t('cloud.busy')}
            </small>
          )}
          <IconBtn n="note" label={t('bg')} on={side === 'bg'} onClick={() => toggle('bg')} />
          <button className="btn soft" onClick={() => ask('invite')}>
            <I n="userplus" s={18} />
            {t('invite')}
          </button>
        </header>
        {c.micError && (
          <div className="strip bad">
            <I n="micoff" s={18} />
            <span className="txt">{t(c.micError === 'NotAllowedError' ? 'mic.denied' : 'mic.none')}</span>
            <button className="btn soft" onClick={() => void app.mic()}>
              {t('retry')}
            </button>
          </div>
        )}
        {c.full && <div className="strip bad">{t('call.full')}</div>}
        {c.lost && <Lost c={c} />}
        <Showing c={c} />
        <Watch c={c} />
        <div className="stage" data-n={n}>
          {people.map(p => (p.helper ? <HelperSeat key={p.id} p={p} /> : <Seat key={p.id} p={p} size={size} />))}
          {c.ringing && !people.some(p => p.id === c.ringing) && (
            <div className="seat ringing" style={hue(app.look(c.ringing).hue)}>
              <span className="bubble">
                <Face p={app.look(c.ringing)} size={size} />
              </span>
              <b>{app.nameOf(c.ringing)}</b>
              <small>{t('call.ringing')}</small>
            </div>
          )}
          <MySeat c={c} size={size} />
        </div>
        {!people.length && !c.ringing && (
          <div className="alone">
            <b>{t('call.alone')}</b>
            <CopyBtn text={app.inviteLink(c.secret, c.name)} label={t('invite.copy')} kind="main" />
          </div>
        )}
        <div className="msgs talk" {...stick} role="log" aria-label={t('captions')}>
          {!!people.length && !c.lines.length && <p className="sys">{t('call.silent')}</p>}
          {c.lines.map((l, i) => (
            <Said key={l.key} l={l} c={c} first={c.lines[i - 1]?.who !== l.who} last={c.lines[i + 1]?.who !== l.who} />
          ))}
        </div>
        <footer className="bar">
          <button
            className={'ctl' + (c.muted ? ' off' : '')}
            aria-pressed={c.muted}
            disabled={s.set.ptt}
            onClick={() => app.setMuted(!c.muted)}
          >
            <I n={c.muted ? 'micoff' : 'mic'} s={22} />
            <span>{s.set.ptt ? t('ptt.hint') : t(c.muted ? 'unmute' : 'mute')}</span>
          </button>
          <button
            className={'ctl' + (s.set.aloud ? '' : ' off')}
            aria-pressed={s.set.aloud}
            title={t('aloud.d')}
            onClick={() => app.setSetting({ aloud: !s.set.aloud })}
          >
            <I n={s.set.aloud ? 'speak' : 'cc'} s={22} />
            <span>{t(s.set.aloud ? 'aloud' : 'aloud.off')}</span>
          </button>
          <ShowButton c={c} />
          <button
            className={'ctl' + (side === 'chat' ? ' on' : '')}
            aria-pressed={side === 'chat'}
            onClick={() => toggle('chat')}
          >
            <I n="chat" s={22} />
            <span>{t('chat')}</span>
            {side !== 'chat' && others > read && <em className="badge num">{others - read}</em>}
          </button>
          <button className="ctl" onClick={() => ask('settings:audio')}>
            <I n="gear" s={22} />
            <span>{t('settings')}</span>
          </button>
          <button className="ctl hang" onClick={() => app.hangup()}>
            <I n="phone" s={22} />
            <span>{t('hangup')}</span>
          </button>
        </footer>
        {s.busy && (
          <p className="busy float">
            <Spin />
            {t('ai.starting')}
          </p>
        )}
      </section>
      {side === 'chat' && (
        <aside className="panel chatpanel">
          <header>
            <h2>{t('chat')}</h2>
            <IconBtn n="x" label={t('close')} onClick={() => setSide(undefined)} />
          </header>
          <Messages
            names
            list={c.chat.map(m => ({ ...m, system: m.system ? t('call.' + m.text, { a: m.name }) : undefined }))}
            empty={<p className="sys">{t('chat.empty')}</p>}
          />
          <Composer label={t('chat.ph')} send={x => app.sendChat(x)} auto />
        </aside>
      )}
      {side === 'bg' && (
        <aside className="panel">
          <IconBtn n="x" label={t('close')} kind="shut" onClick={() => setSide(undefined)} />
          <h2>{t('bg')}</h2>
          <Background key={c.secret} scope={app.scope()!} />
        </aside>
      )}
    </div>
  );
}
