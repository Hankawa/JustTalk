// Written conversations: with one friend, and in a group.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { app, fileLine, placeKey, type FeedbackKind, type Friend, type Group, type Where } from '../app.ts';
import type { FileRef } from '../../net/files.ts';
import { roomOf } from '../../net/place.ts';
import { jt } from '../engine-client.ts';
import { LANG } from '../../shared/langs.ts';
import { CHAT_BYTES, CHAT_SIDE } from '../../net/pictures.ts';
import { Back, EAGER, Empty, I, IconBtn, Pop, useApp, useStick, useT } from './common.tsx';
import { Face, Faces, GroupPic } from './face.tsx';
import { dotOf, statusOf, type Ask } from './sidebar.tsx';
import { FriendPanel } from './profile.tsx';
import { ChannelDialog, ChannelTree, iconOf } from './channels.tsx';
import { Float, Item, More, useMenu } from './menu.tsx';
import { MembersPanel, PersonMenu } from './people.tsx';
import { GroupDialog, GroupMenu, InviteDialog, type GroupTab } from './group.tsx';
import { CallView } from './call.tsx';

export interface Msg {
  id: string;
  who: string;
  text: string;
  out?: string;
  at: number;
  /** not yet with them: still going out, or waiting in a mailbox */ sending?: boolean | 'stored';
  system?: string;
  /** a picture, by its hash */ p?: string;
  /** a file (net/files.ts) */ f?: FileRef;
  /** written as feedback */ fb?: FeedbackKind;
}
/** A picture chosen, pasted or dropped, made ready to send: at most CHAT_SIDE pixels and CHAT_BYTES, WebP. Drawing it anew also drops what the
 *  file says about itself, such as where a photo was taken. Undefined when this browser cannot write WebP (Safari, docs/WEB.md). */
export async function chatPicture(f: Blob): Promise<Uint8Array | undefined> {
  const img = await createImageBitmap(f);
  for (let side = CHAT_SIDE; side >= 400; side = Math.round(side * 0.75)) {
    const k = Math.min(1, side / Math.max(img.width, img.height)),
      c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * k));
    c.height = Math.max(1, Math.round(img.height * k));
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    for (const q of [0.85, 0.7, 0.55]) {
      const b = await new Promise<Blob | null>(r => c.toBlob(r, 'image/webp', q));
      if (!b || b.type !== 'image/webp') return undefined;
      if (b.size <= CHAT_BYTES) return new Uint8Array(await b.arrayBuffer());
    }
  }
  return undefined;
}
/** A picture in a message: small in the line, whole on a click. Asks for it again while it has not arrived. */
function Picture({ h, g, who }: { h: string; g?: Group; who: string }) {
  const s = useApp(),
    t = useT(),
    [big, setBig] = useState(false),
    src = s.pics[h];
  useEffect(() => {
    if (src) return;
    app.fetchPicture(g?.secret, { who, p: h });
    const k = setInterval(() => app.fetchPicture(g?.secret, { who, p: h }), 46e3);
    return () => clearInterval(k);
  }, [src, g, who, h]);
  useEffect(() => {
    if (!big) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setBig(false);
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [big]);
  if (!src)
    return (
      <span className="pic wait" role="img" aria-label={t('pic.wait')}>
        <I n="image" s={22} />
        <small>{t('pic.wait')}</small>
      </span>
    );
  return (
    <>
      <button className="pic" onClick={() => setBig(true)} aria-label={t('pic.open')}>
        <img src={src} alt="" draggable={false} />
      </button>
      {big && (
        <div className="picview" role="dialog" aria-label={t('pic.open')} onClick={() => setBig(false)}>
          <img src={src} alt="" />
          <IconBtn n="x" label={t('close')} onClick={() => setBig(false)} />
        </div>
      )}
    </>
  );
}
const bytes = (n: number) =>
  n >= 1e9
    ? (n / 1e9).toFixed(1) + ' GB'
    : n >= 1e6
      ? (n / 1e6).toFixed(1) + ' MB'
      : n >= 1e3
        ? Math.round(n / 1e3) + ' KB'
        : n + ' B';
/** A file in a message: its name and size; a click brings it here if needed and saves it where the person chooses. */
function FileCard({ f, who, g }: { f: FileRef; who: string; g?: Group }) {
  const s = useApp(),
    t = useT(),
    p = s.files[f.h],
    here = app.hasFile(f.h),
    state =
      p === 'up'
        ? t('file.up')
        : p === 'failed'
          ? t('file.failed')
          : typeof p === 'number'
            ? `${Math.round(p * 100)}%`
            : here
              ? bytes(f.s)
              : `${bytes(f.s)} · ${t('file.notyet')}`;
  return (
    <button
      className={'filecard' + (p === 'failed' ? ' bad' : '')}
      disabled={typeof p === 'number' || p === 'up'}
      title={t('file.save')}
      onClick={() => void app.saveFile(f, who, g?.secret)}
    >
      <I n="file" s={22} />
      <span className="txt">
        <b dir="auto">{f.n}</b>
        <small className="num">{state}</small>
      </span>
      {typeof p === 'number' ? <progress value={p} max={1} /> : <I n="down" s={18} />}
    </button>
  );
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
/** One written message. `first`/`last`: where a run of messages by the same person begins and ends. */
export function MsgRow({
  m,
  first,
  last,
  fresh,
  names,
  g,
}: {
  m: Msg;
  first: boolean;
  last: boolean;
  fresh: boolean;
  names?: boolean;
  g?: Group;
}) {
  const s = useApp(),
    t = useT(),
    menu = useMenu(),
    who = useMenu(),
    [orig, setOrig] = useState(false),
    mine = m.who === s.me.pk,
    // a file without words: the name that older versions show stays out of sight here
    words = m.f && m.text === fileLine(m.f) ? '' : m.text,
    shown = m.out && !orig ? m.out : words,
    under = m.out ? (orig ? m.out : m.text) : undefined,
    copy = (x: string) => () => {
      void navigator.clipboard.writeText(x).then(() => app.toast('copied'));
      menu.close();
    };
  return (
    <div
      className={'msg typed' + (mine ? ' mine' : '') + (first ? ' first' : '') + (last ? ' last' : '')}
      {...menu.bind}
    >
      {fresh && <time className="day">{day(m.at, s.set.ui, t)}</time>}
      <div className="line">
        {!mine && (
          <span className="av">
            {last && (
              <button className="facebtn" aria-label={app.nameOf(m.who)} onClick={e => who.openAt(e.currentTarget)}>
                <Face p={app.look(m.who)} size={32} />
              </button>
            )}
          </span>
        )}
        <div className="body">
          {first && names && !mine && (
            <button className="name" onClick={e => who.openAt(e.currentTarget)}>
              {app.nameOf(m.who)}
            </button>
          )}
          <div className={'bub' + (bare(words) || ((m.p || m.f) && !words) ? ' bare' : '')}>
            {m.fb && <small className="fbtag">{t('fb.tag')}</small>}
            {m.p && <Picture h={m.p} g={g} who={m.who} />}
            {m.f && <FileCard f={m.f} who={m.who} g={g} />}
            {/* dir: Arabic reads from the right, in any interface */}
            {!!words && (
              <p dir="auto">
                <Text s={shown} />
              </p>
            )}
            {under && <small dir="auto">{under}</small>}
          </div>
        </div>
        <time className={m.sending ? 'pending' : undefined}>
          {m.sending
            ? t(m.sending === 'stored' ? 'stored' : 'sending')
            : new Date(m.at).toLocaleTimeString(s.set.ui, { hour: '2-digit', minute: '2-digit' })}
        </time>
        <More m={menu} />
      </div>
      <Float m={menu} label={t('msg.menu')}>
        {!!words && <Item icon="copy" label={t('msg.copy')} act={copy(words)} />}
        {m.f && (
          <Item
            icon="down"
            label={t('file.save')}
            act={() => {
              menu.close();
              void app.saveFile(m.f!, m.who, g?.secret);
            }}
          />
        )}
        {m.out && <Item icon="copy" label={t('msg.copyout')} act={copy(m.out)} />}
        {m.out && (
          <Item
            icon="globe"
            label={t(orig ? 'msg.showout' : 'msg.showorig')}
            act={() => {
              setOrig(!orig);
              menu.close();
            }}
          />
        )}
        {!mine && (
          <Item
            icon="user"
            label={app.nameOf(m.who)}
            act={() => {
              const at = menu.at!;
              menu.close();
              who.open(at.x, at.y);
            }}
          />
        )}
      </Float>
      {!mine && <PersonMenu m={who} pk={m.who} g={g} />}
    </div>
  );
}
/** A conversation as people see it: runs of messages by the same person, days between them. */
export function Messages({ list, empty, names, g }: { list: Msg[]; empty: ReactNode; names?: boolean; g?: Group }) {
  const stick = useStick(list);
  return (
    <div className="msgs" {...stick} role="log">
      {!list.length && empty}
      {list.map((m, i) => {
        const prev = list[i - 1],
          next = list[i + 1],
          fresh = !prev || new Date(prev.at).toDateString() !== new Date(m.at).toDateString(),
          first = fresh || prev.who !== m.who || m.at - prev.at > BREAK || !!prev.system,
          last = !next || next.who !== m.who || next.at - m.at > BREAK || !!next.system;
        if (m.system)
          return (
            <p key={m.id} className="sys">
              {m.system}
            </p>
          );
        return <MsgRow key={m.id} m={m} first={first} last={last} fresh={fresh} names={names} g={g} />;
      })}
    </div>
  );
}

const EMOJI = [...'😀😂🤣😊😍🥰😘😎🤔😅😭😢😡🥺😴🤯🙄😱🤗🤭👍👎👏🙏💪👌👋🤝🎉🔥✨💯🧡💔🌸☕🍜🍻🎮🎵🐱🐶🌙🚀'].filter(
  x => x.trim(),
);
/** "Ana is writing…": one quiet line over the composer, never what they write. */
function Typing({ p }: { p: Where }) {
  useApp();
  const t = useT(),
    who = app.typers(p),
    n = who.map(pk => app.nameOf(pk));
  return (
    <p className="typing" aria-live="polite">
      {!who.length
        ? ''
        : who.length === 1
          ? t('typing.one', { a: n[0] })
          : who.length === 2
            ? t('typing.two', { a: n[0], b: n[1] })
            : t('typing.many', { a: who.length })}
    </p>
  );
}
export function Composer({
  label,
  send,
  auto,
  picture,
  file: sendFile,
  place,
}: {
  label: string;
  send: (s: string) => void;
  auto?: boolean;
  /** where pictures can go: groups and their channels */ picture?: (b: Uint8Array) => void;
  /** where files can go (0.6.1); pictures go as pictures where they can */ file?: (f: File) => Promise<void>;
  /** where the others learn that I am writing, and where I see that they are */ place?: Where;
}) {
  const t = useT(),
    [v, set] = useState(''),
    [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    r = useRef<HTMLTextAreaElement>(null),
    file = useRef<HTMLInputElement>(null);
  const put = async (f: File | undefined | null) => {
    if (!f || busy) return;
    // a picture where pictures go, anything else as a file
    if (!picture || !f.type.startsWith('image/')) {
      if (!sendFile) return;
      setBusy(true);
      return void sendFile(f).finally(() => setBusy(false));
    }
    setBusy(true);
    try {
      const b = await chatPicture(f);
      if (b) picture(b);
      else app.toast('pic.cant');
    } catch {
      app.toast('pic.bad');
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    const e = r.current;
    if (!e) return;
    e.style.height = '0';
    e.style.height = Math.min(160, e.scrollHeight) + 'px';
  }, [v]);
  const k = place && placeKey(place);
  useEffect(() => () => void (place && app.typing(place, false)), [k]);
  const go = () => {
    if (!v.trim()) return;
    if (place) app.typing(place, 'sent');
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
      onDragOver={e => (picture || sendFile) && [...e.dataTransfer.types].includes('Files') && e.preventDefault()}
      onDrop={e => {
        const f = sendFile ? e.dataTransfer.files[0] : [...e.dataTransfer.files].find(x => x.type.startsWith('image/'));
        if (!(picture || sendFile) || !f) return;
        e.preventDefault();
        void put(f);
      }}
    >
      {place && <Typing p={place} />}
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
      {(picture || sendFile) && (
        <>
          <IconBtn
            n={sendFile ? 'clip' : 'image'}
            label={t(sendFile ? 'file.send' : 'pic.send')}
            on={busy}
            onClick={() => file.current?.click()}
          />
          <input
            ref={file}
            type="file"
            accept={sendFile ? undefined : 'image/*'}
            hidden
            onChange={e => {
              void put(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </>
      )}
      <textarea
        ref={r}
        rows={1}
        autoFocus={auto && EAGER}
        onPaste={e => {
          const f = sendFile
            ? e.clipboardData.files[0]
            : [...e.clipboardData.files].find(x => x.type.startsWith('image/'));
          if (!(picture || sendFile) || !f) return;
          e.preventDefault();
          void put(f);
        }}
        maxLength={4000}
        dir="auto"
        value={v}
        placeholder={label}
        aria-label={label}
        onChange={e => {
          set(e.target.value);
          if (place) app.typing(place, !!e.target.value.trim());
        }}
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
          list={l.map(m => ({
            ...m,
            who: m.mine ? s.me.pk : f.pk,
            sending: m.state === 'sending' || (m.state === 'stored' ? 'stored' : false),
          }))}
          empty={
            <div className="empty">
              <Face p={f} size={88} />
              <b>{f.name ? app.nameOf(f.pk) : t('f.pending')}</b>
              <p>{t(mates ? 'dm.empty' : 'f.pending.d')}</p>
            </div>
          }
        />
        {mates && (
          <Composer
            label={t('dm.ph', { a: app.nameOf(f.pk) })}
            send={x => app.sendDm(f.pk, x)}
            file={x => app.sendFile({ k: 'd', pk: f.pk }, x)}
            place={{ k: 'd', pk: f.pk }}
            auto
          />
        )}
      </section>
      {panel.open && <FriendPanel f={f} close={panel.close} />}
    </div>
  );
}

/** Which group dialog is open: settings on one of their pages, inviting, a new channel, or the channel I am in. */
type GroupDlg = GroupTab | 'invite' | 'newchannel' | 'channel' | undefined;
/** The top of a group's page: the channel and its group, and behind them everything that can be done with both. */
export function GroupHead({
  g,
  ch,
  panel,
  children,
}: {
  g: Group;
  ch: string;
  panel: { open: boolean; toggle: () => void };
  children?: ReactNode;
}) {
  const t = useT(),
    m = useMenu(),
    pick = useMenu(),
    [dlg, setDlg] = useState<GroupDlg>(),
    // before the group's channels have arrived, the voice room I am in stands for its channel
    c = app.channel(g, ch) ?? { id: ch, kind: 'voice' as const, name: app.state.call?.name ?? '', about: '' };
  return (
    <>
      <header className="top">
        <Back />
        <button
          className="item who title"
          aria-haspopup="menu"
          aria-expanded={!!m.at}
          onClick={e => (m.at ? m.close() : m.openAt(e.currentTarget))}
          {...m.bind}
        >
          <GroupPic g={g} size={40} />
          <span className="txt">
            <b>
              <I n={iconOf(c.kind)} s={16} />
              {c.name}
            </b>
            <small>{g.name}</small>
          </span>
          <I n="chev" s={16} />
        </button>
        <span className="chswitch">
          <IconBtn n="hash" label={t('ch')} on={!!pick.at} onClick={e => pick.openAt(e!.currentTarget)} />
        </span>
        {children}
        <IconBtn n="people" label={t('g.people')} on={panel.open} onClick={panel.toggle} />
      </header>
      <GroupMenu m={m} g={g} ch={ch} open={d => setDlg(d as GroupDlg)} />
      <Float m={pick} label={t('ch')}>
        <ChannelTree g={g} done={pick.close} />
      </Float>
      {(dlg === 'about' || dlg === 'members' || dlg === 'channels' || dlg === 'ai') && (
        <GroupDialog g={g} tab={dlg} close={() => setDlg(undefined)} />
      )}
      {dlg === 'invite' && <InviteDialog g={g} close={() => setDlg(undefined)} />}
      {dlg === 'newchannel' && <ChannelDialog g={g} close={() => setDlg(undefined)} />}
      {dlg === 'channel' && <ChannelDialog g={g} id={ch} close={() => setDlg(undefined)} />}
    </>
  );
}
/** The members beside a group, which also opens where people are invited from. */
export function useMembers(g?: Group) {
  const panel = usePanel(),
    [invite, setInvite] = useState(false);
  return {
    panel,
    aside: g && (
      <>
        {panel.open && <MembersPanel g={g} close={panel.close} invite={() => setInvite(true)} />}
        {invite && <InviteDialog g={g} close={() => setInvite(false)} />}
      </>
    ),
  };
}

export function GroupView({ g, ch = '', ask }: { g: Group; ch?: string; ask: Ask }) {
  const s = useApp(),
    t = useT(),
    { panel, aside } = useMembers(g),
    [whole, setWhole] = useState(false),
    place = app.place(g),
    c = app.channel(g, ch) ?? app.channel(g, '')!,
    voice = c.kind === 'voice',
    room = roomOf(c.id),
    here = voice ? app.inVoice(g.secret, room).filter(p => p !== s.me.pk) : [],
    inside = voice && app.inRoom(g.secret, c.id),
    list = app.messagesOf(g.secret, c.id),
    about = c.about || (c.id === '' ? place.about : ''),
    held = place.hush.includes(s.me.pk);
  // somebody who came by a link is in the voice room before the group's channels have reached them: the call, not an empty chat
  if (ch && s.call && !app.channel(g, ch) && app.inRoom(g.secret, ch))
    return <CallView key={s.call.secret} c={s.call} ask={ask} group={{ g, ch }} />;
  if (inside && s.call) return <CallView key={s.call.secret} c={s.call} ask={ask} group={{ g, ch: c.id }} />;
  return (
    <div className="split">
      <section className="chat">
        <GroupHead g={g} ch={c.id} panel={panel}>
          {voice && (
            <button className="btn main" onClick={() => app.openChannel(g.secret, c.id)}>
              <I n="headset" s={18} />
              {t('g.join')}
            </button>
          )}
        </GroupHead>
        {about && (
          <button className={'aboutline' + (whole ? ' whole' : '')} onClick={() => setWhole(!whole)}>
            {about}
          </button>
        )}
        {voice && (
          <div className={'strip roomstrip' + (here.length ? ' live' : '')}>
            <I n={here.length ? 'wave' : 'headset'} s={18} />
            <span className="txt">{t(here.length ? 'g.voice' : 'ch.empty', { a: here.length })}</span>
            {!!here.length && <Faces pks={here} size={26} max={6} />}
          </div>
        )}
        <Messages
          key={ch}
          names
          g={g}
          list={list}
          empty={
            <Empty
              icon={voice ? 'headset' : 'chat'}
              title={t(voice ? 'ch.voicefirst' : 'g.first')}
              text={t(voice ? 'ch.voicefirst.d' : 'g.first.d')}
            />
          }
        />
        {held ? (
          <p className="sub held">{t('m.held.me')}</p>
        ) : (
          <Composer
            key={'c' + ch}
            label={t('dm.ph', { a: c.name })}
            send={x => void app.sendGroup(g.secret, x, c.id)}
            picture={b => void app.sendGroup(g.secret, '', c.id, b)}
            file={x => app.sendFile({ k: 'g', secret: g.secret, ch: c.id }, x)}
            place={{ k: 'g', secret: g.secret, ch: c.id }}
            auto
          />
        )}
      </section>
      {aside}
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
