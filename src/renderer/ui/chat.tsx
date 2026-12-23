// Written conversations: with one friend, and in a group.
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AUTO_BYTES } from '../filebox.ts';
import {
  app,
  STICKER_BYTES,
  placeKey,
  spot,
  type FeedbackKind,
  type Friend,
  type Group,
  type Sticker,
  type Where,
} from '../app.ts';
import type { FileRef } from '../../net/files.ts';
import type { Extra, Outcome } from '../../net/acts.ts';
import type { Explained } from '../../net/groupchat.ts';
import { roomOf } from '../../net/place.ts';
import { jt } from '../engine-client.ts';
import { LANG } from '../../shared/langs.ts';
import { CHAT_BYTES, CHAT_SIDE } from '../../net/pictures.ts';
import { animated, pictureType } from '../../shared/anim.ts';
import { Back, bytes, Dialog, EAGER, Empty, I, IconBtn, Pop, Spin, Switch, useApp, useT } from './common.tsx';
import { Face, Faces, GroupPic } from './face.tsx';
import { dotOf, statusOf, type Ask } from './sidebar.tsx';
import { FriendPanel } from './profile.tsx';
import { ChannelDialog, ChannelTree, iconOf } from './channels.tsx';
import { Float, Item, More, useMenu } from './menu.tsx';
import { MembersPanel, PersonMenu } from './people.tsx';
import { GroupDialog, GroupMenu, InviteDialog, type GroupTab } from './group.tsx';
import { CallView } from './call.tsx';
import {
  EmojiPanel,
  isAudio,
  outOf,
  snippet,
  withActs,
  wordsOf,
  isImage,
  isVideo,
  Media,
  PollCard,
  QUICK,
  Reactions,
  stickerFits,
  usedEmoji,
  useRecorder,
  view,
  Voice,
  type Shot,
} from './msgparts.tsx';

export interface Msg {
  id: string;
  who: string;
  text: string;
  out?: string;
  /** the corrected words `out` translates */ outOf?: string;
  /** a voice message's words, as this computer heard them */ heard?: string;
  at: number;
  /** not yet with them: still going out, or waiting in a mailbox */ sending?: boolean | 'stored';
  system?: string;
  /** a picture, by its hash */ p?: string;
  /** a file (net/files.ts) */ f?: FileRef;
  /** written as feedback */ fb?: FeedbackKind;
  /** reply, mentions, sticker, voice, poll (net/acts.ts) */ x?: Extra;
  /** what was done with it since: reactions, correction, withdrawn, pinned, votes */ o?: Outcome;
  /** the picture explained, here only */ ex?: Explained;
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

// ---- one conversation: what is being answered, corrected, searched or chosen --------------------------------------------------------
type Quote = { id?: string; who: string; text: string };
export interface Conv {
  /** where acts go; none in a room that lives only as long as its call */ w?: Where;
  g?: Group;
  list: Msg[];
  reply?: Quote;
  setReply(q?: Quote): void;
  edit?: Msg;
  setEdit(m?: Msg): void;
  sel?: string[];
  setSel(l?: string[]): void;
  find?: string;
  setFind(s?: string): void;
  forward?: Msg[];
  setForward(l?: Msg[]): void;
}
const ConvCtx = createContext<Conv | undefined>(undefined);
export const ConvProvider = ConvCtx.Provider;
export const useConvHere = () => useContext(ConvCtx);
export { outOf, snippet, withActs, wordsOf };
export function useConv(w: Where | undefined, list: Msg[], g?: Group): Conv {
  const [reply, setReply] = useState<Quote>(),
    [edit, setEdit] = useState<Msg>(),
    [sel, setSel] = useState<string[]>(),
    [find, setFind] = useState<string>(),
    [forward, setForward] = useState<Msg[]>(),
    k = w && placeKey(w);
  useEffect(() => {
    setReply(undefined);
    setEdit(undefined);
    setSel(undefined);
    setFind(undefined);
  }, [k]);
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && !document.querySelector('dialog[open]')) {
        e.preventDefault();
        setFind(x => x ?? '');
      }
    };
    addEventListener('keydown', f);
    return () => removeEventListener('keydown', f);
  }, []);
  return { w, g, list, reply, setReply, edit, setEdit, sel, setSel, find, setFind, forward, setForward };
}
function jump(id: string) {
  const e = document.querySelector(`[data-mid="${CSS.escape(id)}"]`);
  if (!e) return void app.toast('msg.away');
  e.scrollIntoView({ block: 'center', behavior: 'smooth' });
  e.classList.remove('flash');
  void (e as HTMLElement).offsetWidth;
  e.classList.add('flash');
}

/** A picture in a message: small in the line, whole on a click. Asks for it again while it has not arrived. */
function Picture({ h, g, who, shots }: { h: string; g?: Group; who: string; shots: () => Shot[] }) {
  const s = useApp(),
    t = useT(),
    src = s.pics[h];
  useEffect(() => {
    if (src) return;
    app.fetchPicture(g?.secret, { who, p: h });
    const k = setInterval(() => app.fetchPicture(g?.secret, { who, p: h }), 46e3);
    return () => clearInterval(k);
  }, [src, g, who, h]);
  if (!src)
    return (
      <span className="pic wait" role="img" aria-label={t('pic.wait')}>
        <I n="image" s={22} />
        <small>{t('pic.wait')}</small>
      </span>
    );
  return (
    <button className="pic" onClick={() => view(shots(), h)} aria-label={t('pic.open')}>
      <img src={src} alt="" draggable={false} />
    </button>
  );
}
/** Every picture of the conversation, for the viewer: those that are here. */
function shotsOf(list: Msg[]): Shot[] {
  const s = app.state;
  return list.flatMap(m =>
    m.o?.gone || m.x?.s
      ? []
      : m.p && s.pics[m.p]
        ? [{ key: m.p, url: s.pics[m.p], name: 'picture.webp' }]
        : isImage(m.f) && app.urlNow(m.f!.h)
          ? [{ key: m.f!.h, url: app.urlNow(m.f!.h)!, name: m.f!.n }]
          : [],
  );
}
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
/** Pictures that came as files go to the viewer with the others once they are here. */
const FilePicture = ({ f, who, g, list }: { f: FileRef; who: string; g?: Group; list: Msg[] }) => (
  <Media f={f} get={() => void app.getFile(f, who, g?.secret)} shots={() => shotsOf(list)} />
);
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
const Text = ({ s, mark }: { s: string; mark?: string }) => (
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
      ) : mark ? (
        <Marked key={i} s={p} mark={mark} />
      ) : (
        p
      ),
    )}
  </>
);
function Marked({ s, mark }: { s: string; mark: string }) {
  const i = s.toLowerCase().indexOf(mark.toLowerCase());
  if (i < 0 || !mark) return <>{s}</>;
  return (
    <>
      {s.slice(0, i)}
      <mark>{s.slice(i, i + mark.length)}</mark>
      <Marked s={s.slice(i + mark.length)} mark={mark} />
    </>
  );
}
/** Does a message hold what is searched for, in its words, its translation or the name of its file? */
const hits = (m: Msg, q: string) => {
  const x = q.trim().toLowerCase();
  return (
    !!x &&
    !m.system &&
    !m.o?.gone &&
    [wordsOf(m), outOf(m), m.f?.n, m.x?.q?.t, ...(m.x?.q?.o ?? [])].some(s => s?.toLowerCase().includes(x))
  );
};
const mayEdit = (m: Msg) => !m.o?.gone && !m.x?.v && !m.x?.q && !m.x?.s && !!wordsOf(m);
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
    cv = useContext(ConvCtx),
    menu = useMenu(),
    who = useMenu(),
    [orig, setOrig] = useState(false),
    [more, setMore] = useState(false),
    mine = m.who === s.me.pk,
    w = cv?.w,
    words = wordsOf(m),
    out = outOf(m),
    shown = out && !orig ? out : words,
    under = out ? (orig ? out : words) : undefined,
    react = (e: string) => {
      if (!w) return;
      if (e) usedEmoji(e);
      app.act(w, m.id, 'r', e);
    },
    mineReact = Object.entries(m.o?.reacts ?? {}).find(([, l]) => l.includes(s.me.pk))?.[0],
    moderates = !!g && app.mayManage(g),
    close = (f: () => void) => () => {
      menu.close();
      f();
    },
    copy = (x: string) => close(() => void navigator.clipboard.writeText(x).then(() => app.toast('copied'))),
    picked = cv?.sel?.includes(m.id),
    find = cv?.find?.trim(),
    asked = m.x?.r ? cv?.list.find(x => x.id === m.x!.r) : undefined,
    sticker = !!m.x?.s && isImage(m.f),
    media = (isImage(m.f) || isVideo(m.f)) && !m.x?.v,
    get = () => m.f && void app.getFile(m.f, m.who, g?.secret);
  // History can outlive the local file cache. Only recover visible small images,
  // once per mount, under the same limits as incoming messages.
  useEffect(() => {
    const f = m.f;
    if (!f || !w || mine || m.o?.gone || !isImage(f) || app.hasFile(f.h)) return;
    if (f.s <= (g ? (sticker ? STICKER_BYTES : AUTO_BYTES / 8) : AUTO_BYTES)) get();
  }, [m.f?.h, m.o?.gone, m.who, g?.secret, sticker, mine, !!w]);
  if (m.o?.gone)
    return (
      <div className="msg gone" data-mid={m.id}>
        {fresh && <time className="day">{day(m.at, s.set.ui, t)}</time>}
        <p className="sys">
          {m.o.gone === m.who
            ? mine
              ? t('msg.gone.me')
              : t('msg.gone', { a: app.nameOf(m.who) })
            : t('msg.removed', { a: app.nameOf(m.o.gone) })}
        </p>
      </div>
    );
  return (
    <div
      className={
        'msg typed' +
        (mine ? ' mine' : '') +
        (first ? ' first' : '') +
        (last ? ' last' : '') +
        (picked ? ' picked' : '') +
        (find && hits(m, find) ? ' hit' : '')
      }
      data-mid={m.id}
      {...(cv?.sel ? {} : menu.bind)}
      onClickCapture={
        cv?.sel
          ? e => {
              e.preventDefault();
              e.stopPropagation();
              cv.setSel(picked ? cv.sel!.filter(x => x !== m.id) : [...cv.sel!, m.id]);
            }
          : undefined
      }
      onDoubleClick={() => w && !cv?.sel && cv?.setReply({ id: m.id, who: m.who, text: snippet(m, t) })}
    >
      {fresh && <time className="day">{day(m.at, s.set.ui, t)}</time>}
      <div className="line">
        {cv?.sel && <span className={'tick' + (picked ? ' on' : '')}>{picked && <I n="check" s={14} />}</span>}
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
          <div className="bubrow">
            <div
              className={
                'bub' +
                (sticker || (bare(words) && !m.x?.r && !m.x?.qt) || ((m.p || m.f) && !words && !m.x?.v && !m.x?.r)
                  ? ' bare'
                  : '') +
                (m.x?.q ? ' wide' : '')
              }
            >
              {m.fb && <small className="fbtag">{t('fb.tag')}</small>}
              {m.x?.fw && (
                <small className="fwtag">
                  <I n="forward" s={12} />
                  {t('msg.fwd')}
                </small>
              )}
              {m.x?.qt && !m.x.r && (
                <span className="quote said">
                  <b>
                    <I n="wave" s={12} />
                    {app.nameOf(m.x.qt.w)}
                  </b>
                  <span dir="auto">{m.x.qt.t}</span>
                </span>
              )}
              {m.x?.r && (
                <button className="quote" onClick={() => jump(m.x!.r!)}>
                  <b>{asked ? app.nameOf(asked.who) : '…'}</b>
                  <span dir="auto">{asked ? snippet(asked, t) : t('msg.away')}</span>
                </button>
              )}
              {m.p && <Picture h={m.p} g={g} who={m.who} shots={() => shotsOf(cv?.list ?? [m])} />}
              {m.f && sticker && <Media f={m.f} get={get} small />}
              {m.f && media && !sticker && <FilePicture f={m.f} who={m.who} g={g} list={cv?.list ?? [m]} />}
              {m.f && m.x?.v && isAudio(m.f) && <Voice f={m.f} sec={m.x.v} get={get} />}
              {m.f && !media && !sticker && !(m.x?.v && isAudio(m.f)) && <FileCard f={m.f} who={m.who} g={g} />}
              {(m.ex || app.explaining(m.id)) && (m.p || isImage(m.f)) && <Explain ex={m.ex} w={w} id={m.id} />}
              {m.x?.q && <PollCard q={m.x.q} o={m.o} id={m.id} w={w} />}
              {/* dir: Arabic reads from the right, in any interface */}
              {!!words && (
                <p dir="auto" className={m.x?.v ? 'said' : undefined}>
                  <Text s={shown} mark={find} />
                </p>
              )}
              {under && <small dir="auto">{under}</small>}
              {(m.ex || app.explaining(m.id)) && !(m.p || isImage(m.f)) && <Explain ex={m.ex} w={w} id={m.id} />}
            </div>
            {w && app.picOffered && !m.ex && !app.explaining(m.id) && (m.p || isImage(m.f) || (!mine && !!words)) && (
              <Ask w={w} id={m.id} picture={!!(m.p || isImage(m.f))} mine={mine} />
            )}
          </div>
          <Reactions o={m.o} mine={s.me.pk} react={react} />
        </div>
        <time className={m.sending ? 'pending' : undefined}>
          {m.sending
            ? t(m.sending === 'stored' ? 'stored' : 'sending')
            : (m.o?.edit ? t('msg.edited') + ' · ' : '') +
              new Date(m.at).toLocaleTimeString(s.set.ui, { hour: '2-digit', minute: '2-digit' })}
        </time>
        {!cv?.sel && <More m={menu} />}
      </div>
      <Float m={menu} label={t('msg.menu')}>
        {w && (
          <div className="quick">
            {QUICK.map(e => (
              <button
                key={e}
                className={mineReact === e ? 'on' : ''}
                onClick={close(() => react(mineReact === e ? '' : e))}
              >
                {e}
              </button>
            ))}
            <button aria-label={t('emoji')} onClick={() => setMore(true)}>
              <I n="plus" s={18} />
            </button>
            {more && (
              <div className="morereact">
                <EmojiPanel pick={e => (menu.close(), setMore(false), react(e))} />
              </div>
            )}
          </div>
        )}
        {w && (
          <Item
            icon="reply"
            label={t('msg.reply')}
            act={close(() => cv!.setReply({ id: m.id, who: m.who, text: snippet(m, t) }))}
          />
        )}
        {!!words && <Item icon="copy" label={t('msg.copy')} act={copy(shown)} />}
        {out && (
          <Item icon="globe" label={t(orig ? 'msg.showout' : 'msg.showorig')} act={close(() => setOrig(!orig))} />
        )}
        {!mine && !!words && w && (
          <Item
            icon="globe"
            label={t(out ? 'msg.again' : 'msg.translate')}
            act={close(() => void app.retranslate(w, m.id, words))}
          />
        )}
        {mine && w && mayEdit(m) && <Item icon="pen" label={t('msg.edit')} act={close(() => cv!.setEdit(m))} />}
        {w && !m.x?.q && <Item icon="forward" label={t('msg.forward')} act={close(() => cv!.setForward([m]))} />}
        {w && (mine || moderates || w.k === 'd') && (
          <Item
            icon="pin"
            label={t(m.o?.pin ? 'msg.unpin' : 'msg.pin')}
            act={close(() => app.act(w, m.id, 'p', m.o?.pin ? '' : '1'))}
          />
        )}
        {m.f && stickerFits(m.f) && !s.stickers.some(x => x.h === m.f!.h) && app.hasFile(m.f.h) && (
          <Item
            icon="star"
            label={t('stk.keep')}
            act={close(() => {
              void app.addSticker({ h: m.f!.h, m: m.f!.m!, s: m.f!.s });
              app.toast('stk.kept');
            })}
          />
        )}
        {m.p && s.pics[m.p] && <Item icon="star" label={t('stk.keep')} act={close(() => void keepPicture(m.p!))} />}
        {m.f && (
          <Item icon="down" label={t('file.save')} act={close(() => void app.saveFile(m.f!, m.who, g?.secret))} />
        )}
        {w && <Item icon="check" label={t('msg.select')} act={close(() => cv!.setSel([m.id]))} />}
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
        {w && (mine || moderates) && (
          <Item
            icon="undo"
            label={t(mine ? 'msg.withdraw' : 'msg.remove')}
            danger
            act={close(() => app.act(w, m.id, 'd'))}
          />
        )}
      </Float>
      {!mine && <PersonMenu m={who} pk={m.who} g={g} />}
    </div>
  );
}
/** "什么意思？" beside a message: a quiet "?" always there (also on touch screens). It opens a short note on what it does and where the words
 *  or the picture go, with the community's picture searches left for a picture, and one button to ask. */
function Ask({ w, id, picture, mine }: { w: Where; id: string; picture: boolean; mine: boolean }) {
  const t = useT(),
    [open, setOpen] = useState(false),
    lens = app.lensLeft;
  return (
    <span className={'ask' + (mine ? ' mine' : '')}>
      <button
        className="askq"
        title={t('meaning')}
        aria-label={t('meaning')}
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          if (picture && !open) void app.lensNow();
        }}
      >
        <I n="ask" s={17} />
        <span>{t('meaning')}</span>
      </button>
      <Pop open={open} close={() => setOpen(false)} kind="up askpop">
        <p>{t(picture ? 'meaning.pic.d' : 'meaning.text.d')}</p>
        {picture && lens && (lens.left ? <LensBar lens={lens} /> : <small>{t('meaning.no.month')}</small>)}
        <button
          className="btn main"
          onClick={() => {
            setOpen(false);
            void app.explain(w, id);
          }}
        >
          {t('meaning.go')}
        </button>
      </Pop>
    </span>
  );
}
/** The community's picture searches left this month: a slim bar (green, then yellow below 40 %, red below 15 %) and the number. */
function LensBar({ lens }: { lens: { left: number; of: number } }) {
  const t = useT(),
    share = lens.of ? lens.left / lens.of : 0;
  return (
    <span className={'lensbar' + (share < 0.15 ? ' out' : share < 0.4 ? ' low' : '')}>
      <span className="track" role="presentation">
        <i style={{ width: `${Math.round(Math.min(1, share) * 100)}%` }} />
      </span>
      {t('meaning.lens', { n: lens.left, m: lens.of })}
    </span>
  );
}
/** Why a picture could not be looked for. */
const NO_LENS = {
  month: 'meaning.no.month',
  person: 'meaning.no.person',
  none: 'meaning.no.none',
  failed: 'meaning.no.failed',
} as const;
/** "什么意思？": for a message its meaning, the words and references in it, the tone, what the translation lost; for a picture its words, what it is
 *  (only when visual evidence named it), the joke, where it comes from, how it is used, or why it cannot be told; what it may mean here, said as a
 *  possibility; the sources; the community's picture searches left; and a way to ask again when it is wrong. */
function Explain({ ex, w, id }: { ex?: Explained; w?: Where; id: string }) {
  const t = useT();
  if (!ex)
    return (
      <div className="picnote">
        <Spin />
      </div>
    );
  // folded: one line, its title or the start of what it says; nothing of it is lost
  if (ex.folded)
    return (
      <div className="picnote folded" dir="auto">
        <button className="fold" onClick={() => w && app.setExplained(w, id, { ...ex, folded: false })}>
          <I n="info" s={14} />
          <span>{ex.title || ex.what || ex.text[0]?.t || t('meaning')}</span>
          <small>{t('meaning.unfold')}</small>
        </button>
      </div>
    );
  const why =
    ex.web === 'none'
      ? 'meaning.web.none'
      : ex.private
        ? 'meaning.private'
        : ex.unavailable
          ? NO_LENS[ex.unavailable]
          : ex.unknown || ex.unfound
            ? 'meaning.unknown'
            : '';
  // three layers: what or who it is; why it is known and spread (the language and culture behind it); what the sender may mean
  const text = ex.kind === 'text',
    culture = text
      ? !!(ex.points?.length || ex.missed || ex.origin)
      : !!(ex.notes?.length || ex.origin || ex.joke || ex.use),
    intent = !!(ex.tone || ex.here),
    heads = [!!(ex.title || ex.what), culture, intent].filter(Boolean).length > 1;
  return (
    <div className="picnote" dir="auto">
      {w && (
        <button
          className="unfold"
          title={t('meaning.fold')}
          onClick={() => app.setExplained(w, id, { ...ex, folded: true })}
        >
          {t('meaning.fold')}
        </button>
      )}
      {ex.title && <b className="title">{ex.title}</b>}
      {ex.text.map((x, i) => (
        <p key={i} className="said">
          <span>{x.o}</span>
          {x.t && x.t !== x.o && <> · {x.t}</>}
        </p>
      ))}
      {why && <p className="why">{t(why)}</p>}
      {/* a screenshot of a stream or a post can look exactly like a private photo: only the person can say it is public (0.6.27) */}
      {ex.private && !ex.web && w && (
        <p className="webask">
          <button className="link" onClick={() => void app.explain(w, id, false, true)}>
            {t('meaning.web')}
          </button>{' '}
          <small>{t('meaning.web.d')}</small>
        </p>
      )}
      {ex.what && <p>{ex.what}</p>}
      {culture && (
        <div className="layer">
          {/* notes carry headings of their own */}
          {heads && !ex.notes?.length && <h5>{t(text ? 'meaning.know' : 'meaning.spread')}</h5>}
          {ex.notes?.map((x, i) => (
            <p key={i}>
              {x.h && <b>{x.h}</b>} {x.t}
            </p>
          ))}
          {ex.origin && <p>{ex.origin}</p>}
          {ex.joke && (
            <p>
              <b>{t('pic.joke')}</b> {ex.joke}
            </p>
          )}
          {ex.use && (
            <p>
              <b>{t('pic.use')}</b> {ex.use}
            </p>
          )}
          {ex.points?.map((x, i) => (
            <p key={i}>
              <b>{x.t}</b> {x.n}
            </p>
          ))}
          {ex.missed && (
            <p>
              <b>{t('meaning.missed')}</b> {ex.missed}
            </p>
          )}
        </div>
      )}
      {intent && (
        <div className="layer here">
          {heads && <h5>{t('meaning.here')}</h5>}
          {ex.tone && (
            <p>
              <b>{t('meaning.tone')}</b> {ex.tone}
            </p>
          )}
          {ex.here && (
            <p>
              {!heads && <b>{t('pic.here')}</b>} {ex.here}
            </p>
          )}
        </div>
      )}
      {!!ex.sources?.length && (
        <small className="sources">
          {t('pic.sources')}{' '}
          {ex.sources.map((x, k) => (
            <a
              key={k}
              href={x.url}
              onClick={e => {
                e.preventDefault();
                jt.openExternal(x.url);
              }}
            >
              {x.site}
            </a>
          ))}
        </small>
      )}
      <div className="foot">
        {ex.lens ? <LensBar lens={ex.lens} /> : <span />}
        {w && (
          <small className="sources">
            <button className="link" onClick={() => void app.explain(w, id, true)}>
              {t('meaning.redo')}
            </button>
          </small>
        )}
      </div>
    </div>
  );
}
async function keepPicture(h: string) {
  const u = app.state.pics[h];
  if (!u) return;
  const b = await fetch(u).then(r => r.blob());
  if (await app.importStickers([new File([b], 'picture.webp', { type: 'image/webp' })])) app.toast('stk.kept');
}
/** A conversation as people see it: runs of messages by the same person, days between them, where the new ones begin. */
export function Messages({
  list,
  empty,
  names,
  g,
  uid,
}: {
  list: Msg[];
  empty: ReactNode;
  names?: boolean;
  g?: Group;
  /** the conversation's key for unread numbers */ uid?: string;
}) {
  const t = useT(),
    r = useRef<HTMLDivElement>(null),
    stuck = useRef(true),
    seen = useRef(list.length),
    [below, setBelow] = useState(0),
    [mark] = useState(() => (uid ? app.unreadAt(uid) : 0)),
    newAt = mark > 0 && mark < list.length ? list[list.length - mark]?.id : undefined,
    end = list.length + ':' + (list.at(-1)?.id ?? '');
  const bottom = () => {
    const e = r.current;
    if (e) e.scrollTop = e.scrollHeight;
  };
  useLayoutEffect(() => {
    const d = r.current?.querySelector('.newline');
    if (d && mark > 4) d.scrollIntoView({ block: 'start' });
    else bottom();
    stuck.current = !d || mark <= 4;
  }, []);
  useLayoutEffect(() => {
    const added = list.length - seen.current;
    seen.current = list.length;
    if (stuck.current || list.at(-1)?.who === app.state.me.pk) {
      bottom();
      stuck.current = true;
    } else if (added > 0) setBelow(b => b + added);
  }, [end]);
  return (
    <div className="msgswrap">
      <div
        className="msgs"
        ref={r}
        role="log"
        onScroll={() => {
          const e = r.current!;
          stuck.current = e.scrollHeight - e.scrollTop - e.clientHeight < 60;
          if (stuck.current && below) setBelow(0);
        }}
        // a picture that arrives makes the conversation longer: the end stays in sight
        onLoadCapture={() => stuck.current && bottom()}
      >
        {!list.length && empty}
        {list.map((m, i) => {
          const prev = list[i - 1],
            next = list[i + 1],
            fresh = !prev || new Date(prev.at).toDateString() !== new Date(m.at).toDateString(),
            first = fresh || prev.who !== m.who || m.at - prev.at > BREAK || !!prev.system || m.id === newAt,
            last = !next || next.who !== m.who || next.at - m.at > BREAK || !!next.system || next.id === newAt;
          const row = m.system ? (
            <p key={m.id} className="sys">
              {m.system}
            </p>
          ) : (
            <MsgRow key={m.id} m={m} first={first} last={last} fresh={fresh} names={names} g={g} />
          );
          return m.id === newAt ? (
            <div key={'n' + m.id} className="newwrap">
              <p className="newline">
                <span>{t('msg.new')}</span>
              </p>
              {row}
            </div>
          ) : (
            row
          );
        })}
      </div>
      {below > 0 && (
        <button
          className="tobottom"
          aria-label={t('msg.tobottom')}
          onClick={() => {
            stuck.current = true;
            setBelow(0);
            r.current?.scrollTo({ top: r.current.scrollHeight, behavior: 'smooth' });
          }}
        >
          <I n="dn" s={18} />
          <small className="num">{below}</small>
        </button>
      )}
    </div>
  );
}

/** Above a conversation: what is pinned there, newest first; a click shows it, the next click the one before. */
export function Pins() {
  const cv = useContext(ConvCtx),
    t = useT(),
    [i, setI] = useState(0);
  const l = (cv?.list ?? []).filter(m => m.o?.pin && !m.o.gone).sort((a, b) => b.o!.pin! - a.o!.pin!);
  if (!l.length) return null;
  const m = l[i % l.length];
  return (
    <button
      className="pinbar"
      onClick={() => {
        jump(m.id);
        setI(i + 1);
      }}
    >
      <I n="pin" s={16} />
      <span className="txt">
        <b>
          {app.nameOf(m.who)}
          {l.length > 1 && (
            <small className="num">
              {' '}
              · {(i % l.length) + 1}/{l.length}
            </small>
          )}
        </b>
        <span dir="auto">{snippet(m, t)}</span>
      </span>
    </button>
  );
}
/** Searching one conversation, in the words as written and as translated for me: a word in my language finds messages written in another. */
export function Search() {
  const cv = useContext(ConvCtx),
    t = useT(),
    [i, setI] = useState(0);
  if (!cv || cv.find === undefined) return null;
  const found = cv.list.filter(m => hits(m, cv.find!)),
    go = (k: number) => {
      if (!found.length) return;
      const n = (i + k + found.length) % found.length;
      setI(n);
      jump(found[found.length - 1 - n].id);
    };
  return (
    <div className="searchbar">
      <I n="search" s={18} />
      <input
        autoFocus
        value={cv.find}
        placeholder={t('msg.search')}
        aria-label={t('msg.search')}
        onChange={e => {
          cv.setFind(e.target.value);
          setI(-1);
        }}
        onKeyDown={e => {
          if (e.key === 'Enter') go(e.shiftKey ? -1 : 1);
          if (e.key === 'Escape') cv.setFind(undefined);
        }}
      />
      {!!cv.find.trim() && (
        <small className="num">{found.length ? `${Math.max(0, i) + 1}/${found.length}` : '0'}</small>
      )}
      <IconBtn n="up" label={t('prev')} onClick={() => go(1)} disabled={!found.length} />
      <IconBtn n="dn" label={t('next')} onClick={() => go(-1)} disabled={!found.length} />
      <IconBtn n="x" label={t('close')} onClick={() => cv.setFind(undefined)} />
    </div>
  );
}
/** Several messages chosen: copied or passed on together. */
function Chosen() {
  const cv = useContext(ConvCtx)!,
    t = useT(),
    l = cv.list.filter(m => cv.sel!.includes(m.id));
  return (
    <div className="selbar">
      <IconBtn n="x" label={t('close')} onClick={() => cv.setSel(undefined)} />
      <b className="num">{t('msg.chosen', { a: l.length })}</b>
      <span className="grow" />
      <button
        className="btn soft"
        disabled={!l.length}
        onClick={() => {
          const text = l.map(m => `${app.nameOf(m.who)}: ${outOf(m) ?? (wordsOf(m) || snippet(m, t))}`).join('\n');
          void navigator.clipboard.writeText(text).then(() => app.toast('copied'));
          cv.setSel(undefined);
        }}
      >
        <I n="copy" s={17} />
        {t('msg.copy')}
      </button>
      <button
        className="btn main"
        disabled={!l.length}
        onClick={() => {
          cv.setForward(l.filter(m => !m.x?.q));
          cv.setSel(undefined);
        }}
      >
        <I n="forward" s={17} />
        {t('msg.forward')}
      </button>
    </div>
  );
}
/** Where chosen messages go: a friend or a group, found by name. */
export function ForwardDialog() {
  const cv = useContext(ConvCtx),
    s = useApp(),
    t = useT(),
    [q, setQ] = useState('');
  if (!cv?.forward) return null;
  const x = q.trim().toLowerCase(),
    to: { w: Where; name: string; el: ReactNode }[] = [
      ...s.friends
        .filter(f => f.state === 'friend')
        .map(f => ({ w: { k: 'd' as const, pk: f.pk }, name: app.nameOf(f.pk), el: <Face p={f} size={30} /> })),
      ...s.groups.map(g => ({
        w: { k: 'g' as const, secret: g.secret, ch: '' },
        name: g.name,
        el: <GroupPic g={g} size={30} />,
      })),
    ].filter(c => !x || c.name.toLowerCase().includes(x));
  const l = cv.forward;
  return (
    <Dialog title={t('msg.forward')} onClose={() => cv.setForward(undefined)}>
      <input
        className="fwdq"
        autoFocus
        value={q}
        onChange={e => setQ(e.target.value)}
        placeholder={t('search')}
        aria-label={t('search')}
      />
      <div className="pick fwd">
        {to.map(c => (
          <button
            key={placeKey(c.w)}
            className="item"
            onClick={() => {
              cv.setForward(undefined);
              void app
                .forward(
                  c.w,
                  l.map(m => ({ text: wordsOf(m), p: m.p, f: m.f, who: m.who, g: cv.g?.secret })),
                )
                .then(() => app.toast('msg.fwd.done'));
            }}
          >
            {c.el}
            <span>{c.name}</span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}
/** A question with options, in a group. */
export function PollDialog({ w, close }: { w: Where; close: () => void }) {
  const t = useT(),
    [q, setQ] = useState(''),
    [o, setO] = useState(['', '']),
    [many, setMany] = useState(false),
    opts = o.map(x => x.trim()).filter(Boolean);
  return (
    <Dialog title={t('poll.new')} onClose={close}>
      <form
        className="pollform"
        onSubmit={e => {
          e.preventDefault();
          if (!q.trim() || opts.length < 2) return;
          app.sendTo(w, `📊 ${q.trim()}\n${opts.map((x, i) => `${i + 1}. ${x}`).join('\n')}`, {
            x: { q: { t: q.trim(), o: opts, ...(many ? { m: 1 as const } : {}) } },
          });
          close();
        }}
      >
        <input
          autoFocus
          value={q}
          maxLength={300}
          onChange={e => setQ(e.target.value)}
          placeholder={t('poll.q')}
          aria-label={t('poll.q')}
        />
        {o.map((x, i) => (
          <input
            key={i}
            value={x}
            maxLength={100}
            placeholder={t('poll.opt', { a: i + 1 })}
            aria-label={t('poll.opt', { a: i + 1 })}
            onChange={e => {
              const n = o.map((y, j) => (j === i ? e.target.value : y));
              // one empty field at the end, always
              while (n.length < 10 && n.at(-1)!.trim()) n.push('');
              setO(n);
            }}
          />
        ))}
        <Switch label={t('poll.multi')} on={many} set={setMany} />
        <button className="btn main" disabled={!q.trim() || opts.length < 2}>
          {t('poll.send')}
        </button>
      </form>
    </Dialog>
  );
}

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
/** What was being written when a conversation was left: still there when it is opened again, also after a restart. */
const draft = {
  get: (k?: string) => (k && localStorage['draft:' + k]) || '',
  set: (k: string | undefined, v: string) => {
    if (!k) return;
    if (v.trim()) localStorage['draft:' + k] = v;
    else delete localStorage['draft:' + k];
  },
};
type Member = { pk: string; name: string };
type Held = { f: File; url?: string };
export function Composer({
  label,
  send,
  auto,
  picture,
  file: sendFile,
  place,
  members,
  voice,
}: {
  label: string;
  send: (s: string, x?: Extra) => void;
  auto?: boolean;
  /** where pictures can go: groups and their channels */ picture?: (b: Uint8Array, x?: Extra) => void;
  /** where files can go (0.6.1); pictures go as pictures where they can */ file?: (
    f: File,
    text?: string,
    x?: Extra,
  ) => Promise<void>;
  /** where the others learn that I am writing, and where I see that they are */ place?: Where;
  /** who can be mentioned with @ */ members?: Member[];
  /** voice messages can go here */ voice?: boolean;
}) {
  const t = useT(),
    cv = useContext(ConvCtx),
    w = cv?.w,
    k = place && placeKey(place),
    [v, set] = useState(() => draft.get(k)),
    [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [at, setAt] = useState<{ q: string; i: number }>(),
    /** pasted or dropped, sent only with the next Enter or the send button */
    [held, setHeld] = useState<Held[]>([]),
    named = useRef(new Map<string, string>()),
    r = useRef<HTMLTextAreaElement>(null),
    file = useRef<HTMLInputElement>(null);
  const rec = useRecorder((b, sec) => {
    if (!b || !sendFile) return;
    setBusy(true);
    void app
      .transcribe(b)
      .then(words =>
        sendFile(
          new File(
            [b],
            `voice-${new Date().toISOString().slice(0, 19).replace(/\D/g, '')}.${b.type.includes('ogg') ? 'ogg' : b.type.includes('mp4') ? 'm4a' : 'webm'}`,
            {
              type: b.type,
            },
          ),
          words,
          { v: Math.max(1, Math.round(sec)), ...answer() },
        ),
      )
      .finally(() => {
        setBusy(false);
        cv?.setReply(undefined);
      });
  });
  const answer = (): Extra => {
    const q = cv?.reply;
    return q?.id ? { r: q.id } : q ? { qt: { w: q.who, t: q.text.slice(0, 300) } } : {};
  };
  const put = async (f: File | undefined | null, x: Extra = answer()) => {
    if (!f || busy) return;
    // a picture that moves (GIF, animated WebP, APNG) goes as it is, where files can go; still pictures are made smaller where pictures go; anything
    // else as a file
    const head =
        f.type.startsWith('image/') || !f.type ? new Uint8Array(await f.slice(0, 512 << 10).arrayBuffer()) : undefined,
      moving = !!head && animated(head) && !!sendFile;
    // a picture whose file does not say what it is (.apng often) is shown as one all the same
    if (head && !f.type && pictureType(head).startsWith('image/'))
      f = new File([f], f.name, { type: pictureType(head) });
    if (!picture || !f.type.startsWith('image/') || moving) {
      if (!sendFile) return;
      setBusy(true);
      return sendFile(f, '', x).finally(() => {
        setBusy(false);
        cv?.setReply(undefined);
      });
    }
    setBusy(true);
    try {
      const b = await chatPicture(f);
      if (b) picture(b, x);
      // a browser that cannot make WebP (Safari) sends the picture as a file instead
      else if (sendFile) await sendFile(f, '', x);
      else app.toast('pic.cant');
    } catch {
      app.toast('pic.bad');
    } finally {
      setBusy(false);
    }
  };
  const hold = (l: File[]) =>
    setHeld(h =>
      [...h, ...l.map(f => ({ f, url: f.type.startsWith('image/') ? URL.createObjectURL(f) : undefined }))].slice(
        0,
        10,
      ),
    );
  const unhold = (l: Held[]) => l.forEach(x => x.url && URL.revokeObjectURL(x.url));
  // files cannot wait in another conversation, nor after it was left
  const heldNow = useRef(held);
  heldNow.current = held;
  useEffect(
    () => () => {
      unhold(heldNow.current);
      setHeld([]);
    },
    [k],
  );
  useEffect(() => {
    const e = r.current;
    if (!e) return;
    e.style.height = '0';
    e.style.height = Math.min(160, e.scrollHeight) + 'px';
  }, [v]);
  useEffect(() => {
    set(draft.get(k));
    return () => void (place && app.typing(place, false));
  }, [k]);
  // correcting: the words to correct come into the composer
  useEffect(() => {
    if (!cv?.edit) return;
    set(wordsOf(cv.edit));
    setTimeout(() => {
      const e = r.current;
      e?.focus();
      e?.setSelectionRange(e.value.length, e.value.length);
    });
  }, [cv?.edit?.id]);
  useEffect(() => void (cv?.reply && r.current?.focus()), [cv?.reply]);
  const change = (x: string) => {
    set(x);
    if (!cv?.edit) draft.set(k, x);
  };
  const found =
    at && members
      ? [{ pk: 'all', name: t('mention.all') }, ...members.filter(m => m.pk !== app.state.me.pk)]
          .filter(m => m.name.toLowerCase().includes(at.q.toLowerCase()))
          .slice(0, 7)
      : [];
  const mention = (m: Member) => {
    const e = r.current!,
      a = e.selectionStart,
      before = v.slice(0, a).replace(/@([^\s@]{0,24})$/, '@' + m.name + ' ');
    named.current.set(m.name, m.pk);
    change(before + v.slice(a));
    setAt(undefined);
    setTimeout(() => {
      e.focus();
      e.setSelectionRange(before.length, before.length);
    });
  };
  const go = () => {
    const text = v.trim(),
      files = cv?.edit ? [] : held;
    if (!text && !files.length) return;
    if (cv?.edit && w) {
      if (text !== wordsOf(cv.edit)) app.act(w, cv.edit.id, 'e', text.slice(0, 4000));
      cv.setEdit(undefined);
      set(draft.get(k));
      return;
    }
    if (place) app.typing(place, 'sent');
    const said = [...named.current].filter(([n]) => text.includes('@' + n)).map(([, pk]) => pk),
      x: Extra = { ...answer(), ...(said.length ? { at: [...new Set(said)] } : {}) },
      words = v;
    named.current.clear();
    cv?.setReply(undefined);
    change('');
    r.current?.focus();
    if (!files.length) return send(words, Object.keys(x).length ? x : undefined);
    // what waited goes first, the words after it; the answer goes with the words, or with the first file when there are none
    setHeld([]);
    const first = text ? {} : answer();
    void (async () => {
      for (const [i, h] of files.entries()) await put(h.f, i ? {} : first);
      unhold(files);
      if (text) send(words, Object.keys(x).length ? x : undefined);
    })();
  };
  if (cv?.sel) return <Chosen />;
  const canVoice = voice && !!sendFile && !v.trim() && !cv?.edit && !held.length;
  return (
    <form
      className="composer"
      onSubmit={e => {
        e.preventDefault();
        go();
      }}
      onDragOver={e => (picture || sendFile) && [...e.dataTransfer.types].includes('Files') && e.preventDefault()}
      onDrop={e => {
        const l = [...e.dataTransfer.files].filter(x => sendFile || x.type.startsWith('image/'));
        if (!(picture || sendFile) || !l.length || cv?.edit) return;
        e.preventDefault();
        hold(l);
        r.current?.focus();
      }}
    >
      {place && <Typing p={place} />}
      {(cv?.reply || cv?.edit) && (
        <div className="replybar">
          <I n={cv.edit ? 'pen' : 'reply'} s={16} />
          <span className="txt">
            <b>{cv.edit ? t('msg.editing') : t('msg.replyto', { a: app.nameOf(cv.reply!.who) })}</b>
            <span dir="auto">{cv.edit ? snippet(cv.edit, t) : cv.reply!.text}</span>
          </span>
          <IconBtn
            n="x"
            s={16}
            label={t('cancel')}
            onClick={() => {
              if (cv.edit) {
                cv.setEdit(undefined);
                set(draft.get(k));
              }
              cv.setReply(undefined);
            }}
          />
        </div>
      )}
      {!!held.length && !cv?.edit && (
        <div className="queued">
          {held.map((h, i) => (
            <span key={h.url ?? h.f.name + i} className={'one' + (h.url ? ' pic' : '')} title={h.f.name}>
              {h.url ? (
                <img src={h.url} alt="" />
              ) : (
                <>
                  <I n="file" s={18} />
                  <span>{h.f.name || t('file.send')}</span>
                </>
              )}
              <IconBtn
                n="x"
                s={14}
                label={t('remove')}
                onClick={() => {
                  unhold([h]);
                  setHeld(held.filter(x => x !== h));
                  r.current?.focus();
                }}
              />
            </span>
          ))}
        </div>
      )}
      {!!found.length && (
        <div className="mentions" role="listbox">
          {found.map((m, i) => (
            <button
              type="button"
              key={m.pk}
              role="option"
              aria-selected={i === at!.i % found.length}
              className={i === at!.i % found.length ? 'on' : ''}
              onMouseDown={e => {
                e.preventDefault();
                mention(m);
              }}
            >
              {m.pk === 'all' ? <I n="people" s={18} /> : <Face p={app.look(m.pk)} size={22} />}
              <span>{m.name}</span>
            </button>
          ))}
        </div>
      )}
      <div className="row">
        {rec.on ? (
          <div className="recbar">
            <IconBtn n="x" label={t('cancel')} onClick={() => rec.stop(false)} />
            <span className="dot" />
            <span className="num">{rec.clock}</span>
            <span className="grow" />
            <button
              type="button"
              className="icon solid"
              aria-label={t('send')}
              title={t('send')}
              onClick={() => rec.stop(true)}
            >
              <I n="send" />
            </button>
          </div>
        ) : (
          <>
            <div className="anchor">
              <IconBtn n="smile" label={t('emoji')} on={open} onClick={() => setOpen(!open)} />
              <Pop open={open} close={() => setOpen(false)} kind="emoji up">
                <EmojiPanel
                  pick={e => {
                    const x = r.current!,
                      a = x.selectionStart,
                      b = x.selectionEnd;
                    change(v.slice(0, a) + e + v.slice(b));
                    x.focus();
                  }}
                  sticker={
                    w && (sendFile || w.k === 'g')
                      ? (st: Sticker) => {
                          setOpen(false);
                          app.sendSticker(w, st);
                        }
                      : undefined
                  }
                />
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
                  multiple={!!sendFile}
                  accept={sendFile ? undefined : 'image/*'}
                  hidden
                  onChange={e => {
                    const l = [...(e.target.files ?? [])];
                    e.target.value = '';
                    void (async () => {
                      for (const f of l.slice(0, 10)) await put(f);
                    })();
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
                if (!(picture || sendFile) || !f || cv?.edit) return;
                e.preventDefault();
                hold([f]);
              }}
              maxLength={4000}
              dir="auto"
              value={v}
              placeholder={busy ? t('sending') : label}
              aria-label={label}
              onChange={e => {
                change(e.target.value);
                if (place && !cv?.edit) app.typing(place, !!e.target.value.trim());
                const m = members && /(?:^|\s)@([^\s@]{0,24})$/.exec(e.target.value.slice(0, e.target.selectionStart));
                setAt(m ? { q: m[1], i: 0 } : undefined);
              }}
              onKeyDown={e => {
                if (found.length && at) {
                  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                    e.preventDefault();
                    return setAt({ ...at, i: at.i + (e.key === 'ArrowDown' ? 1 : found.length - 1) });
                  }
                  if (e.key === 'Enter' || e.key === 'Tab') {
                    e.preventDefault();
                    return mention(found[at.i % found.length]);
                  }
                  if (e.key === 'Escape') return setAt(undefined);
                }
                if (e.key === 'Escape' && (cv?.reply || cv?.edit)) {
                  if (cv.edit) set(draft.get(k));
                  cv.setEdit(undefined);
                  cv.setReply(undefined);
                }
                // the arrow up in an empty composer corrects my last message
                if (e.key === 'ArrowUp' && !v && cv?.w && !cv.edit) {
                  const m = [...cv.list].reverse().find(x => x.who === app.state.me.pk && !x.system);
                  if (m && mayEdit(m)) {
                    e.preventDefault();
                    cv.setEdit(m);
                  }
                }
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  go();
                }
              }}
            />
            {canVoice ? (
              <IconBtn n="mic" label={t('vmsg.rec')} on={busy} disabled={busy} onClick={() => void rec.start()} />
            ) : (
              <button
                className="icon solid"
                aria-label={t('send')}
                title={t('send')}
                disabled={!v.trim() && !(held.length && !cv?.edit)}
              >
                <I n={cv?.edit ? 'check' : 'send'} />
              </button>
            )}
          </>
        )}
      </div>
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
    on = app.online(f.pk),
    mates = f.state === 'friend',
    w: Where = { k: 'd', pk: f.pk },
    list = withActs<Msg>(
      w,
      (s.dms[f.pk] ?? []).map(m => ({
        ...m,
        who: m.mine ? s.me.pk : f.pk,
        sending: m.state === 'sending' || (m.state === 'stored' ? ('stored' as const) : false),
      })),
    ),
    cv = useConv(mates ? w : undefined, list);
  return (
    <ConvProvider value={cv}>
      <div className="split">
        <section className="chat">
          <header className="top">
            <Back />
            <button className="item who" onClick={panel.toggle}>
              <Face p={f} size={40} dot={dotOf(f)} mark={{ lang: f.hears[0], from: f.from }} />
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
            <IconBtn
              n="search"
              label={t('msg.search')}
              on={cv.find !== undefined}
              onClick={() => cv.setFind(cv.find === undefined ? '' : undefined)}
            />
            <IconBtn n="side" label={t('p.title')} on={panel.open} onClick={panel.toggle} />
          </header>
          <Search />
          <Pins />
          <Messages
            uid={f.pk}
            list={list}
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
              send={(x, e) => app.sendDm(f.pk, x, undefined, undefined, e)}
              file={(x, text, e) => app.sendFile(w, x, text, undefined, false, e)}
              place={w}
              voice
              auto
            />
          )}
        </section>
        {panel.open && <FriendPanel f={f} close={panel.close} />}
        <ForwardDialog />
      </div>
    </ConvProvider>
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
  poll,
}: {
  g: Group;
  ch: string;
  panel: { open: boolean; toggle: () => void };
  children?: ReactNode;
  /** a poll can be started here */ poll?: () => void;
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
      <GroupMenu m={m} g={g} ch={ch} open={d => (d === 'poll' ? poll?.() : setDlg(d as GroupDlg))} poll={!!poll} />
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
    w: Where = { k: 'g', secret: g.secret, ch: c.id },
    list = withActs(w, app.messagesOf(g.secret, c.id)),
    cv = useConv(w, list, g),
    [poll, setPoll] = useState(false),
    about = c.about || (c.id === '' ? place.about : ''),
    held = place.hush.includes(s.me.pk);
  // somebody who came by a link is in the voice room before the group's channels have reached them: the call, not an empty chat
  if (ch && s.call && !app.channel(g, ch) && app.inRoom(g.secret, ch))
    return <CallView key={s.call.secret} c={s.call} ask={ask} group={{ g, ch }} />;
  if (inside && s.call) return <CallView key={s.call.secret} c={s.call} ask={ask} group={{ g, ch: c.id }} />;
  return (
    <ConvProvider value={cv}>
      <div className="split">
        <section className="chat">
          <GroupHead g={g} ch={c.id} panel={panel} poll={() => setPoll(true)}>
            <IconBtn
              n="search"
              label={t('msg.search')}
              on={cv.find !== undefined}
              onClick={() => cv.setFind(cv.find === undefined ? '' : undefined)}
            />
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
          <Search />
          <Pins />
          <Messages
            key={ch}
            names
            g={g}
            uid={spot(g.secret, c.id || undefined)}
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
              send={(x, e) => void app.sendGroup(g.secret, x, c.id, undefined, undefined, e)}
              picture={(b, x) => void app.sendGroup(g.secret, '', c.id, b, undefined, x?.r ? { r: x.r } : undefined)}
              file={(x, text, e) => app.sendFile(w, x, text, undefined, false, e)}
              place={w}
              members={g.members.map(m => ({ pk: m.pk, name: app.nameOf(m.pk) }))}
              voice
              auto
            />
          )}
        </section>
        {aside}
        <ForwardDialog />
        {poll && <PollDialog w={w} close={() => setPoll(false)} />}
      </div>
    </ConvProvider>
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
