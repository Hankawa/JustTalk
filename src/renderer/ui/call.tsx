// A call: who is here, who is speaking, and what is being said.
import { OverlayButton } from './overlay.tsx';
import { MoveHint } from './card.tsx';
import { useEffect, useState } from 'react';
import { app, type Call, type Group, type Person } from '../app.ts';
import { chatOf } from '../../net/place.ts';
import { fit } from '../../shared/compat.ts';
import type { Line } from '../../net/interpreter.ts';
import { LANG, type Lang } from '../../shared/langs.ts';
import { LangFinder, likely } from './langs.tsx';
import { Back, CopyBtn, I, IconBtn, Pop, Seg, Spin, useApp, useLevel, useStick, useT } from './common.tsx';
import { Face, hue } from './face.tsx';
import { Clock, type Ask } from './sidebar.tsx';
import {
  Composer,
  ConvProvider,
  ForwardDialog,
  GroupHead,
  MsgRow,
  useConv,
  useConvHere,
  useMembers,
  withActs,
  type Msg,
} from './chat.tsx';
import { PersonMenu } from './people.tsx';
import { useMenu } from './menu.tsx';
import { Background } from './background.tsx';
import { Showing, ShowButton, ShowCards, Work } from './screens.tsx';
import { CloudDialog } from './web.tsx';
import { jt } from '../engine-client.ts';
import { WEB_HOME } from '../../net/crypto.ts';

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

/** Somebody asks to translate my voice with a cloud service for themselves (low latency, experimental, 0.7.3): only I decide. */
function LiveAsk({ c }: { c: Call }) {
  const t = useT(),
    id = c.liveAsks?.[0],
    given = c.liveGiven?.filter(x => c.people.some(p => p.id === x)) ?? [];
  if (!id && given.length)
    return (
      <div className="strip">
        <span className="txt">{t('live.given', { a: given.map(x => app.nameOf(x)).join(', ') })}</span>
        <button className="btn text" onClick={() => given.forEach(x => app.liveAnswer(x, false))}>
          {t('live.stop')}
        </button>
      </div>
    );
  if (!id) return null;
  return (
    <div className="strip">
      <span className="txt">{t('live.ask', { a: app.nameOf(id) })}</span>
      <button className="btn text" onClick={() => app.liveAnswer(id, false)}>
        {t('decline')}
      </button>
      <button className="btn main" onClick={() => app.liveAnswer(id, true)}>
        {t('give.yes')}
      </button>
    </div>
  );
}

const linked = (p: Person) => p.stats?.state === 'direct' || p.stats?.state === 'relayed';
/** Nobody here can translate. A friend's computer may, even if the friend is busy with something else. */
function Lost({ c }: { c: Call }) {
  const s = useApp(),
    t = useT(),
    [cloud, setCloud] = useState(false),
    auto = jt.web?.cloud()?.auto && c.cloudNeeded,
    agreed = s.set.cloud || (auto && s.set.cloudCalls),
    paid = jt.web?.cloud() && !(agreed && s.cloud?.up && !s.cloud.no),
    can = app.helpers().slice(0, 3);
  if (auto && !s.set.cloud && s.set.cloudCalls === undefined)
    return (
      <div className="strip lost">
        <span className="txt">{t('cloud.allowCall')}</span>
        <button className="btn text" onClick={() => app.setSetting({ cloudCalls: false })}>
          {t('decline')}
        </button>
        <button className="btn main" onClick={() => app.setSetting({ cloudCalls: true })}>
          {t('give.yes')}
        </button>
      </div>
    );
  if (auto && agreed && !s.cloud?.no && !s.cloud?.busy) return null;
  if (
    auto &&
    agreed &&
    s.cloud?.busy &&
    s.cloud.hear &&
    s.cloud.translate &&
    c.people.some(p => !p.helper && !p.caps.hear && p.hears.length && !s.me.hears.includes(p.hears[0]))
  )
    return (
      <div className="strip lost">
        <span className="txt">{t('cloud.peer')}</span>
      </div>
    );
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
      {jt.web?.desktop && !can.length && (
        <button className="btn soft" onClick={() => jt.openExternal(WEB_HOME + 'download/')}>
          {t('about.download')}
        </button>
      )}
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
function Seat({ p, size, g }: { p: Person; size: number; g?: Group }) {
  const s = useApp(),
    t = useT(),
    m = useMenu(),
    level = useLevel(() => app.mixer.level(p.id)),
    ok = linked(p),
    st = p.stats?.state ?? 'connecting',
    lang = p.speakingLang ?? p.hears[0],
    me = s.me.hears,
    foreign = lang && !me.includes(lang),
    mine = s.info?.version ?? '',
    ver = p.ready && mine ? fit(mine, p.ver, p.min) : 'same';
  return (
    <div
      ref={level}
      className={'seat' + (ok ? '' : ' away') + (p.talking ? ' talking' : '') + (p.muted ? ' muted' : '')}
      style={hue(p.hue)}
    >
      <button
        className="bubble"
        aria-haspopup="menu"
        aria-expanded={!!m.at}
        aria-label={app.nameOf(p.id)}
        onClick={e => m.openAt(e.currentTarget)}
        {...m.bind}
      >
        <Face p={{ ...p, pk: p.id }} size={size} mark={{ lang: p.hears[0], from: p.from }} />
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
      <PersonMenu m={m} pk={p.id} g={g}>
        {st === 'failed' && <p className="warn">{t('link.failed.d')}</p>}
        {ver !== 'same' && (
          <p className={ver.endsWith('must') ? 'warn' : 'note'}>{t('ver.' + ver, { a: p.ver ?? '0.2.0' })}</p>
        )}
        {foreign && (
          <Seg
            label={t('listen')}
            v={p.plain ? 'plain' : 'auto'}
            set={v => app.setPlain(p.id, v === 'plain')}
            o={[
              ['auto', t('listen.auto')],
              ['plain', t('listen.plain')],
            ]}
          />
        )}
        <p className="sub">
          {t('link.' + st)}
          {p.stats?.rttMs !== undefined && ` · ${p.stats.rttMs} ms`} · {t(p.voice ? 'voice.own' : 'voice.generic')}
        </p>
        {p.ready && !p.caps.hear && !p.caps.translate && <p className="sub">{t('peer.noai')}</p>}
        {p.caps.paid && <p className="sub">{t('peer.cloud')}</p>}
      </PersonMenu>
    </div>
  );
}
/** The language I hear the others in, changed without leaving the call: my languages at hand, any other one a search away. */
function MyLang() {
  const s = useApp(),
    t = useT(),
    [open, setOpen] = useState(false),
    [find, setFind] = useState(false),
    first = s.me.hears[0],
    // one of my languages first: the others stay mine; any other one takes the place of the first, as in the settings
    to = (l: Lang) =>
      app.setProfile({
        hears: s.me.hears.includes(l)
          ? [l, ...s.me.hears.filter(x => x !== l)]
          : [l, ...s.me.hears.slice(1).filter(x => x !== l)],
      }),
    list = [...new Set([...s.me.hears, ...likely([first], 4)])].slice(0, 5);
  return (
    <span className="anchor mylang">
      <button
        className="btn text"
        lang={first}
        aria-haspopup="menu"
        aria-expanded={open}
        title={t('lang.switch')}
        onClick={() => setOpen(!open)}
      >
        {LANG[first].native}
        <I n="chev" s={13} />
      </button>
      <Pop open={open} close={() => setOpen(false)} kind="menu langmenu">
        {list.map(l => (
          <button
            key={l}
            role="menuitemradio"
            aria-checked={l === first}
            lang={l}
            onClick={() => {
              to(l);
              setOpen(false);
            }}
          >
            <span className="txt">{LANG[l].native}</span>
            {l === first && <I n="check" s={16} />}
          </button>
        ))}
        <hr />
        <button
          onClick={() => {
            setOpen(false);
            setFind(true);
          }}
        >
          <I n="globe" s={16} />
          {t('lang.more')}
        </button>
      </Pop>
      {find && (
        <LangFinder
          title={t('lang.hear')}
          on={[first]}
          pick={l => {
            to(l);
            setFind(false);
          }}
          close={() => setFind(false)}
        />
      )}
    </span>
  );
}
function MySeat({ c, size, ask }: { c: Call; size: number; ask: Ask }) {
  const s = useApp(),
    t = useT(),
    level = useLevel(() => (c.muted ? 0 : app.mixer.micLevel()));
  return (
    <div ref={level} className={'seat me' + (c.muted ? ' muted' : '')} style={hue(s.me.hue)}>
      <span className="bubble">
        <Face p={s.me} size={size} mine mark={{ lang: s.me.hears[0], from: s.me.from }} />
        {c.muted && (
          <em title={t('muted')}>
            <I n="micoff" s={16} />
          </em>
        )}
      </span>
      <b>{t('you')}</b>
      <MyLang />
      {!!c.via?.length && (
        <small className="via" title={t('via.d')}>
          {t('via', { a: c.via.map(id => app.nameOf(id)).join(', ') })}
        </small>
      )}
      {!!c.via?.length && c.viaWhy && !['via.other', 'via.web'].includes(c.viaWhy) && (
        <small className="via why">
          {t(c.viaWhy)}
          {c.viaFix && (
            <button className="btn text" onClick={() => ask('settings:' + c.viaFix)}>
              {t('via.fix')}
            </button>
          )}
        </small>
      )}
      {!!c.serving && (
        <button
          className="btn text serving"
          title={t(s.set.holdBack ? 'serve.back.d' : 'serve.d')}
          aria-pressed={s.set.holdBack}
          onClick={() => app.setSetting({ holdBack: !s.set.holdBack })}
        >
          {t(s.set.holdBack ? 'serve.back' : 'serve', { n: c.serving })}
        </button>
      )}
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
    ask = mine && !l.live && (l.unsure || !!huh),
    cv = useConvHere();
  const tools = !l.live && edit === undefined && (
    <span className="tools">
      {s.set.replay && (
        <IconBtn
          n="play"
          s={15}
          label={t('replay')}
          onClick={() => {
            if (!app.replay(l)) app.toast('replay.gone');
          }}
        />
      )}
      {mine && !l.nonverbal && <IconBtn n="pen" s={15} label={t('fix')} onClick={() => setEdit(l.text)} />}
      {mine && !l.nonverbal && (
        <IconBtn
          n="globe"
          s={15}
          label={t('mirror')}
          on={s.set.seeMine}
          onClick={() => app.seeMine(!s.set.seeMine, l.key)}
        />
      )}
      {cv?.w && !l.nonverbal && (
        <IconBtn
          n="reply"
          s={15}
          label={t('msg.reply')}
          onClick={() => cv.setReply({ who: l.who, text: (!mine && l.out) || l.text })}
        />
      )}
      {!mine && !l.nonverbal && (
        <button className="btn text" disabled={!!huh} onClick={() => app.huh(l)}>
          {t(huh ? 'huh.sent' : 'huh')}
        </button>
      )}
    </span>
  );
  return (
    <div
      className={`msg said ${mine ? 'mine' : ''} ${first ? 'first' : ''} ${last ? 'last' : ''} ${l.live || l.preview ? 'live' : ''} ${l.state ?? ''}`}
      style={hue(who.hue)}
    >
      <div className="line">
        {!mine && <span className="av">{first && <Face p={who} size={36} />}</span>}
        <div className="body">
          {first && !mine && (
            <b>
              <I n="wave" s={13} />
              {who.name}
            </b>
          )}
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
              <p lang={l.out ? l.outLang : (l.preview?.lang ?? l.lang)} dir="auto">
                <Named text={l.out ?? l.preview?.text ?? l.text} />
                {l.state === 'speaking' && <I n="speak" s={15} />}
              </p>
              {(l.out || l.preview) && (
                <small lang={l.lang} dir="auto">
                  <Named text={l.text} />
                </small>
              )}
              {mine &&
                s.set.seeMine &&
                Object.entries(l.mirror ?? {}).map(([k, x]) => (
                  <small key={k} className="mirror" lang={k} dir="auto">
                    <span className="lg">{LANG[k as Lang]?.native ?? k}</span>
                    {x}
                  </small>
                ))}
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
          {ask && huh && edit === undefined && <small className="sub">{t('huh.hint')}</small>}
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

type Side = 'bg' | undefined;
const CALL = { k: 'call' } as const;
type Item = { k: 'm'; at: number; who: string; m: Msg } | { k: 'l'; at: number; who: string; l: Line };
/** Everything said and written in this conversation, in the order it happened. Said things live only as long as the call; written ones stay. */
/** What was written in a call's conversation: in the group's channel or between the friends; in a room, only in the call. */
export function typedOf(c: Call, g: Group | undefined, t: (k: string, v?: any) => string): Msg[] {
  const s = app.state,
    me = s.me.pk,
    w = app.whereOfCall(c),
    // a guest who came by a link writes beside the group or the friendship: in the call, never into its history
    aside = (l: Msg[]) =>
      c.chat.some(x => x.aside) ? [...l, ...c.chat.filter(x => x.aside).map(({ system: _s, ...x }) => x)] : l,
    l: Msg[] = g
      ? app.messagesOf(g.secret, chatOf(c.ch ?? ''))
      : c.with
        ? (s.dms[c.with] ?? []).map(d => ({ ...d, who: d.mine ? me : c.with! }))
        : c.chat.map(x => ({ ...x, system: x.system ? t('call.' + x.text, { a: x.name }) : undefined }));
  return g || c.with ? aside(w ? withActs(w, l) : l) : l;
}
function Timeline({ c, g }: { c: Call; g?: Group }) {
  const s = useApp(),
    t = useT(),
    held = (pk: string) => app.blocked(pk) || (!!g && app.place(g).hush.includes(pk)),
    typed = useConvHere()?.list ?? [],
    items: Item[] = [
      ...typed.filter(m => !held(m.who)).map(m => ({ k: 'm' as const, at: m.at, who: m.who, m })),
      ...(s.set.spoken
        ? c.lines.filter(l => !held(l.who)).map(l => ({ k: 'l' as const, at: l.at, who: l.who, l }))
        : []),
    ].sort((a, b) => a.at - b.at),
    stick = useStick(items.length + (c.lines.at(-1)?.text ?? ''));
  return (
    <div className="msgs talk" {...stick} role="log" aria-label={t('captions')}>
      <p className="sys spokennote">
        <I n="lock" s={14} />
        {t(s.set.spoken ? 'call.spoken.note' : 'call.spoken.off')}
        <button className="btn text" onClick={() => app.setSetting({ spoken: !s.set.spoken })}>
          {t(s.set.spoken ? 'call.spoken.hide' : 'call.spoken.show')}
        </button>
      </p>
      {items.map((x, i) => {
        const prev = items[i - 1],
          next = items[i + 1],
          first = !prev || prev.k !== x.k || prev.who !== x.who,
          last = !next || next.k !== x.k || next.who !== x.who;
        if (x.k === 'l') return <Said key={x.l.key} l={x.l} c={c} first={first} last={last} />;
        if (x.m.system)
          return (
            <p key={x.m.id} className="sys">
              {x.m.system}
            </p>
          );
        const fresh = !prev || new Date(prev.at).toDateString() !== new Date(x.at).toDateString();
        return <MsgRow key={x.m.id} m={x.m} first={first} last={last} fresh={fresh && !!prev} names g={g} />;
      })}
    </div>
  );
}
/** Somebody records this call for research, voices included: always in sight, and everybody can keep their own voice out. */
function Researching({ c }: { c: Call }) {
  const t = useT(),
    them = c.people.filter(p => p.researching && !p.helper);
  if (c.research) {
    const skip = c.people.filter(p => p.noRec).map(p => app.nameOf(p.id)),
      old = c.people.filter(p => !p.helper && p.ver && older(p.ver, '0.4.8')).map(p => app.nameOf(p.id));
    return (
      <div className="strip bad">
        <I n="mic" s={18} />
        <span className="txt">
          {t('res.me')}
          {!!skip.length && <small> {t('res.skipped', { a: skip.join(', ') })}</small>}
          {!!old.length && <small> {t('rec.old', { a: old.join(', ') })}</small>}
        </span>
      </div>
    );
  }
  if (!them.length) return null;
  return (
    <div className="strip bad">
      <I n="mic" s={18} />
      <span className="txt">{t('res.on', { a: them.map(p => app.nameOf(p.id)).join(', ') })}</span>
      <button className="btn soft" onClick={() => app.skipResearch(!c.noRec)}>
        {t(c.noRec ? 'res.unskip' : 'res.skip')}
      </button>
    </div>
  );
}
/** Told once, in the first call with somebody else (0.6.2): every computer keeps calls a few days for fault reports, voices included, and sends them
 *  only with feedback. Saying no here is the same setting as in Privacy; refusing in one call is the research strip's button. */
function DiagTold({ c }: { c: Call }) {
  const s = useApp(),
    t = useT();
  if (s.set.diagTold || !c.people.some(p => !p.helper)) return null;
  return (
    <div className="strip keeps told">
      <I n="info" s={18} />
      <span className="txt">{t('diag.told')}</span>
      <button className="btn text" onClick={() => app.setSetting({ letDiag: false, diagTold: true })}>
        {t('diag.notmine')}
      </button>
      <button className="btn text" onClick={() => app.setSetting({ study: true, diagTold: true })}>
        {t('diag.alsohelp')}
      </button>
      <button className="btn soft" onClick={() => app.setSetting({ diagTold: true })}>
        {t('diag.ok')}
      </button>
    </div>
  );
}
/** Who keeps a transcript of this call: always in sight while somebody does. Versions before 0.4.8 are not told, so the one who keeps it is told who. */
function Keeping({ c, ask }: { c: Call; ask: Ask }) {
  const t = useT(),
    others = c.people.filter(p => p.keeps && !p.helper).map(p => app.nameOf(p.id)),
    old = c.rec ? c.people.filter(p => !p.helper && p.ver && older(p.ver, '0.4.8')).map(p => app.nameOf(p.id)) : [];
  if (!c.rec && !others.length) return null;
  const who = new Intl.ListFormat(app.state.set.ui, { type: 'conjunction' }).format([
    ...(c.rec ? [t('rec.you')] : []),
    ...others,
  ]);
  return (
    <div className="strip keeps">
      <I n="note" s={18} />
      <span className="txt">
        {t('rec.who', { a: who })}
        {!!old.length && <small> {t('rec.old', { a: old.join(', ') })}</small>}
      </span>
      {c.rec && (
        <button className="btn text" onClick={() => ask('records')}>
          {t('rec.all')}
        </button>
      )}
    </div>
  );
}
const older = (a: string, b: string) => {
  const x = a.split('.').map(Number),
    y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0);
  return false;
};
function CallRecords({ c, ask }: { c: Call; ask: Ask }) {
  const t = useT(),
    s = useApp(),
    [open, setOpen] = useState(false);
  const active = !!(c.rec || c.research);
  const text = () => {
    setOpen(false);
    app.keepCall(!c.rec);
  };
  const hint = t(c.rec ? 'rec.stop.d' : 'rec.keep.d');
  // People without the research tools still have a single action.
  if (!c.research && !(app.mayResearch && s.set.research))
    return (
      <button
        className={'ctl rec' + (c.rec ? ' on' : '')}
        aria-label={t(c.rec ? 'rec.keeping' : 'rec.keep')}
        aria-pressed={!!c.rec}
        title={hint}
        onClick={text}
      >
        <I n="note" s={22} />
        <span>{t(c.rec ? 'rec.keeping' : 'rec.keep')}</span>
      </button>
    );
  const title = t(c.research ? 'rec.audio' : c.rec ? 'rec.keeping' : 'rec.menu');
  return (
    <div className="anchor">
      <button
        className={'ctl rec' + (active ? ' on' : '')}
        aria-expanded={open}
        aria-label={title}
        title={title}
        onClick={() => setOpen(!open)}
      >
        <I n={c.research ? 'wave' : 'note'} s={22} />
        <span>{title}</span>
      </button>
      <Pop open={open} close={() => setOpen(false)} kind="menu up">
        <button title={hint} onClick={text}>
          <I n="note" s={17} />
          {t(c.rec ? 'rec.endText' : 'rec.startText')}
        </button>
        <button
          className="res"
          onClick={() => {
            setOpen(false);
            if (c.research) app.researchCall(false);
            else ask('research');
          }}
        >
          <I n="wave" s={17} />
          {t(c.research ? 'res.stop' : 'res.btn')}
        </button>
      </Pop>
    </div>
  );
}

export function CallView({ c, ask, group }: { c: Call; ask: Ask; group?: { g: Group; ch: string } }) {
  const s = useApp(),
    t = useT(),
    g = group?.g,
    mem = useMembers(g),
    [side, setSide] = useState<Side>(),
    people = [...c.people].sort((a, b) => +!!a.helper - +!!b.helper || (a.id < b.id ? -1 : 1)),
    n = people.length + 1,
    watching = c.shows.some(x => x.watching) || !!c.show?.peek,
    size = watching ? 44 : (n <= 2 ? 120 : n <= 4 ? 100 : n <= 6 ? 84 : 72) - (side || mem.panel.open ? 18 : 0),
    held = !!g && app.place(g).hush.includes(s.me.pk),
    cv = useConv(app.whereOfCall(c), typedOf(c, g, t), g),
    // the desktop program is offered once the call has settled, never while somebody is joining
    [settled, settle] = useState(() => Date.now() - c.since > 60e3);
  useEffect(() => {
    if (settled) return;
    const k = setTimeout(() => settle(true), Math.max(0, 60e3 - (Date.now() - c.since)));
    return () => clearTimeout(k);
  }, [settled]);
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
  const toggle = (x: Side) => setSide(side === x ? undefined : x),
    paid = s.cloud?.busy && (
      <small className="paid" title={t('cloud.busy.d')}>
        <I n="globe" s={15} />
        {t('cloud.busy')}
      </small>
    );
  return (
    <ConvProvider value={cv}>
      <div className="split">
        <section className={'call' + (watching ? ' watching' : '')}>
          {g ? (
            <GroupHead g={g} ch={group!.ch} panel={mem.panel}>
              <Clock at={c.since} />
              {paid}
            </GroupHead>
          ) : (
            <header className="top">
              <Back />
              <span className="txt">
                <b>{c.name}</b>
                <Clock at={c.since} />
              </span>
              {paid}
              <IconBtn n="note" label={t('bg')} on={side === 'bg'} onClick={() => toggle('bg')} />
              <button className="btn soft" onClick={() => ask('invite')}>
                <I n="userplus" s={18} />
                {t('invite')}
              </button>
            </header>
          )}
          {c.micError && (
            <div className="strip bad">
              <I n="micoff" s={18} />
              <span className="txt">{t(c.micError === 'NotAllowedError' ? 'mic.denied' : 'mic.none')}</span>
              <button className="btn soft" onClick={() => void app.mic()}>
                {t('retry')}
              </button>
            </div>
          )}
          {c.offerGroup && (
            <div className="strip">
              <I n="users" s={18} />
              <span className="txt">{t('call.group.offer', { a: c.offerGroup })}</span>
              <button className="btn soft" onClick={() => app.takeGroup()}>
                {t('call.group.join')}
              </button>
            </div>
          )}
          {held && <div className="strip bad">{t('m.held.me')}</div>}
          {c.full && <div className="strip bad">{t('call.full')}</div>}
          {(c.lost || (c.cloudNeeded && jt.web?.cloud()?.auto && !s.set.cloud && s.set.cloudCalls === undefined)) && (
            <Lost c={c} />
          )}
          {settled && <MoveHint call />}
          <LiveAsk c={c} />
          <Researching c={c} />
          <DiagTold c={c} />
          <Keeping c={c} ask={ask} />
          <Showing c={c} />
          <ShowCards c={c} />
          <Work c={c} watching={watching}>
            <div className="stage" data-n={n}>
              {people.map(p =>
                p.helper ? <HelperSeat key={p.id} p={p} /> : <Seat key={p.id} p={p} size={size} g={g} />,
              )}
              {c.ringing && !people.some(p => p.id === c.ringing) && (
                <div className="seat ringing" style={hue(app.look(c.ringing).hue)}>
                  <span className="bubble">
                    <Face p={app.look(c.ringing)} size={size} />
                  </span>
                  <b>{app.nameOf(c.ringing)}</b>
                  <small>{t('call.ringing')}</small>
                </div>
              )}
              <MySeat c={c} size={size} ask={ask} />
            </div>
            {!people.length && !c.ringing && (
              <div className="alone">
                <b>{t('call.alone')}</b>
                {g ? (
                  <small>{t('call.alone.group')}</small>
                ) : (
                  <CopyBtn text={app.inviteLink(c.secret, c.name)} label={t('invite.copy')} kind="main" />
                )}
              </div>
            )}
            <Timeline c={c} g={g} />
            {!held && (
              <Composer
                label={t('chat.ph')}
                send={(x, e) => app.sendChat(x, undefined, e)}
                picture={app.group(c.group) ? b => app.sendChat('', b) : undefined}
                place={CALL}
                members={g?.members.map(m => ({ pk: m.pk, name: app.nameOf(m.pk) }))}
              />
            )}
          </Work>
          <footer className="bar">
            <button
              className={'ctl' + (c.muted ? ' off' : '')}
              aria-label={s.set.ptt ? t('ptt.hint') : t(c.muted ? 'unmute' : 'mute')}
              aria-pressed={c.muted}
              disabled={s.set.ptt || held}
              onClick={() => app.setMuted(!c.muted)}
            >
              <I n={c.muted ? 'micoff' : 'mic'} s={22} />
              <span>{s.set.ptt ? t('ptt.hint') : t(c.muted ? 'unmute' : 'mute')}</span>
            </button>
            <button
              className={'ctl' + (s.set.aloud ? '' : ' off')}
              aria-label={t(s.set.aloud ? 'aloud' : 'aloud.off')}
              aria-pressed={s.set.aloud}
              title={t('aloud.d')}
              onClick={() => app.setSetting({ aloud: !s.set.aloud })}
            >
              <I n={s.set.aloud ? 'speak' : 'speakoff'} s={22} />
              <span>{t(s.set.aloud ? 'aloud' : 'aloud.off')}</span>
            </button>
            <ShowButton c={c} />
            {jt.overlay && <OverlayButton />}
            <CallRecords c={c} ask={ask} />
            <button className="ctl" aria-label={t('settings')} onClick={() => ask('settings:audio')}>
              <I n="gear" s={22} />
              <span>{t('settings')}</span>
            </button>
            <button className="ctl hang" aria-label={t(g ? 'ch.leave.short' : 'hangup')} onClick={() => app.hangup()}>
              <I n="phone" s={22} />
              <span>{t(g ? 'ch.leave.short' : 'hangup')}</span>
            </button>
          </footer>
          {s.busy && (
            <p className="busy float">
              <Spin />
              {t('ai.starting')}
            </p>
          )}
        </section>
        {mem.aside}
        {side === 'bg' && (
          <aside className="panel">
            <IconBtn n="x" label={t('close')} kind="shut" onClick={() => setSide(undefined)} />
            <h2>{t('bg')}</h2>
            <Background key={c.secret} scope={app.scope()!} />
          </aside>
        )}
        <ForwardDialog />
      </div>
    </ConvProvider>
  );
}
