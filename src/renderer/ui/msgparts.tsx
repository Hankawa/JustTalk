// What a message can hold besides words: pictures and videos to look at, voice messages, polls, reactions; the emoji and sticker panel; the
// picture viewer. (0.6.5)
import { useEffect, useRef, useState } from 'react';
import { app, fileLine, STICKER_BYTES, type Sticker, type Where } from '../app.ts';
import type { FileRef } from '../../net/files.ts';
import type { Extra, Outcome, Poll as PollData } from '../../net/acts.ts';
import { bytes, I, IconBtn, useApp, useT } from './common.tsx';
import { jt } from '../engine-client.ts';

/** A file shown in the window once it is here: undefined while it is not. */
export function useFileUrl(f: { h: string; m?: string } | undefined) {
  const s = useApp(),
    here = !!f && app.hasFile(f.h),
    [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!f || !here) return setUrl(undefined);
    let on = true;
    void app.fileUrl(f.h, f.m).then(u => on && setUrl(u));
    return () => {
      on = false;
    };
  }, [f?.h, here, s.files[f?.h ?? '']]);
  return url;
}
export const isImage = (f?: FileRef) => !!f?.m && /^image\/(?:a?png|jpe?g|gif|webp|avif|bmp)$/.test(f.m);
export const isVideo = (f?: FileRef) => !!f?.m && /^video\/(?:mp4|webm|ogg|quicktime)$/.test(f.m);
export const isAudio = (f?: FileRef) => !!f?.m && /^audio\//.test(f.m);

/** What a message is, as far as one line about it needs. */
export interface MsgLike {
  text: string;
  out?: string;
  outOf?: string;
  heard?: string;
  p?: string;
  f?: FileRef;
  x?: Extra;
  o?: Outcome;
}
/** The words as they are now: corrected if they were, without what only older versions need (a file's name, a poll's options). */
export function wordsOf(m: MsgLike) {
  if (m.o?.edit) return m.o.edit.text;
  if ((m.f && m.text === fileLine(m.f)) || m.x?.q) return '';
  return m.text || m.heard || '';
}
export const outOf = (m: MsgLike) =>
  m.o?.edit ? (m.outOf === m.o.edit.text ? m.out : undefined) : m.out !== m.heard ? m.out : undefined;
/** One line that stands for a message: in an answer, a pinned bar, a search result. */
export function snippet(m: MsgLike, t: (k: string) => string) {
  if (m.o?.gone) return t('msg.gone.short');
  const w = outOf(m) ?? wordsOf(m);
  if (m.x?.q) return '📊 ' + m.x.q.t;
  if (m.x?.v) return '🎤 ' + (w || t('vmsg'));
  if (m.x?.s) return t('sticker');
  if (m.p || isImage(m.f)) return (w ? w + ' ' : '') + '🖼';
  if (isVideo(m.f)) return '🎬 ' + w;
  if (m.f) return '📎 ' + m.f.n + (w ? ' ' + w : '');
  return w;
}
/** The messages of a conversation with what was done to them. */
export function withActs<M extends { id: string; o?: Outcome }>(w: Where, l: M[]): M[] {
  const o = app.outcomes(w);
  return o.size ? l.map(m => (o.has(m.id) ? { ...m, o: o.get(m.id) } : m)) : l;
}
// ---- looking at pictures ---------------------------------------------------------------------------------------------------
export interface Shot {
  key: string;
  url: string;
  name?: string;
}
let openViewer: ((l: Shot[], i: number) => void) | undefined;
/** Opens the pictures of a conversation, at this one. */
export const view = (l: Shot[], key: string) =>
  openViewer?.(
    l,
    Math.max(
      0,
      l.findIndex(x => x.key === key),
    ),
  );
/** One picture at a time, over everything: bigger with the wheel or a double click, moved by dragging, the next with the arrow keys. */
export function Viewer() {
  const t = useT(),
    [l, setL] = useState<Shot[]>([]),
    [i, setI] = useState(0),
    [z, setZ] = useState(1),
    [d, setD] = useState({ x: 0, y: 0 }),
    drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  openViewer = (l, i) => {
    setL(l);
    setI(i);
    setZ(1);
    setD({ x: 0, y: 0 });
  };
  const open = l.length > 0,
    go = (k: number) => {
      setI(x => Math.max(0, Math.min(l.length - 1, x + k)));
      setZ(1);
      setD({ x: 0, y: 0 });
    },
    close = () => setL([]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'ArrowRight') go(1);
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [open, l.length]);
  if (!open) return null;
  const x = l[Math.min(i, l.length - 1)];
  return (
    <div
      className="picview"
      role="dialog"
      aria-label={t('pic.open')}
      onClick={() => !drag.current?.moved && close()}
      onWheel={e => setZ(v => Math.max(1, Math.min(8, v * (e.deltaY < 0 ? 1.15 : 1 / 1.15))))}
    >
      <img
        src={x.url}
        alt=""
        draggable={false}
        style={{ transform: `translate(${d.x}px, ${d.y}px) scale(${z})`, cursor: z > 1 ? 'grab' : 'zoom-in' }}
        onClick={e => e.stopPropagation()}
        onDoubleClick={() => {
          setZ(z > 1 ? 1 : 2.5);
          setD({ x: 0, y: 0 });
        }}
        onPointerDown={e => {
          drag.current = { x: e.clientX - d.x, y: e.clientY - d.y, moved: false };
          (e.target as Element).setPointerCapture(e.pointerId);
        }}
        onPointerMove={e => {
          const g = drag.current;
          if (!g || z <= 1) return;
          g.moved = true;
          setD({ x: e.clientX - g.x, y: e.clientY - g.y });
        }}
        onPointerUp={() => setTimeout(() => (drag.current = null), 0)}
      />
      <div className="viewbar" onClick={e => e.stopPropagation()}>
        {l.length > 1 && (
          <>
            <IconBtn n="back" label={t('prev')} onClick={() => go(-1)} disabled={i === 0} />
            <small className="num">
              {i + 1} / {l.length}
            </small>
            <IconBtn n="next" label={t('next')} onClick={() => go(1)} disabled={i >= l.length - 1} />
          </>
        )}
        <a
          className="icon"
          href={x.url}
          download={x.name ?? 'picture'}
          aria-label={t('file.save')}
          title={t('file.save')}
        >
          <I n="down" />
        </a>
        <IconBtn n="x" label={t('close')} onClick={close} />
      </div>
    </div>
  );
}

// ---- pictures, videos and voice in a message ---------------------------------------------------------------------------------
/** A picture or video that came as a file: shown in the line once it is here, fetched on a click when it is big. */
export function Media({
  f,
  get,
  shots,
  small,
}: {
  f: FileRef;
  get: () => void;
  shots?: () => Shot[];
  /** a sticker */ small?: boolean;
}) {
  const s = useApp(),
    t = useT(),
    url = useFileUrl(f),
    p = s.files[f.h];
  if (!url)
    return (
      <button className={'media wait' + (small ? ' sticker' : '')} onClick={get} disabled={typeof p === 'number'}>
        <I n={isVideo(f) ? 'play' : 'image'} s={22} />
        <small className="num">
          {typeof p === 'number'
            ? `${Math.round(p * 100)}%`
            : p === 'failed'
              ? t('file.failed')
              : isVideo(f) || f.s > 2e6
                ? bytes(f.s)
                : t('pic.wait')}
        </small>
      </button>
    );
  if (isVideo(f)) return <video className="media" src={url} controls preload="metadata" />;
  return (
    <button
      className={'media' + (small ? ' sticker' : '')}
      aria-label={t('pic.open')}
      onClick={() => shots && view(shots(), f.h)}
    >
      <img src={url} alt="" draggable={false} />
    </button>
  );
}
const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
/** A voice message: play, where it is, how long. */
export function Voice({ f, sec, get }: { f: FileRef; sec: number; get: () => void }) {
  const t = useT(),
    url = useFileUrl(f),
    a = useRef<HTMLAudioElement>(null),
    [on, setOn] = useState(false),
    [at, setAt] = useState(0);
  return (
    <span className="voicemsg">
      <IconBtn
        n={on ? 'pause' : 'play'}
        label={t(on ? 'pause' : 'play')}
        kind="solid"
        onClick={() => {
          if (!url) return get();
          const e = a.current!;
          if (e.paused) void e.play();
          else e.pause();
        }}
      />
      <span
        className="track"
        onClick={e => {
          const e2 = a.current,
            r = (e.currentTarget as Element).getBoundingClientRect();
          if (e2 && sec) e2.currentTime = ((e.clientX - r.left) / r.width) * sec;
        }}
      >
        <span style={{ width: `${sec ? Math.min(100, (at / sec) * 100) : 0}%` }} />
      </span>
      <small className="num">{clock(on || at ? at : sec)}</small>
      {url && (
        <audio
          ref={a}
          src={url}
          preload="metadata"
          onPlay={() => setOn(true)}
          onPause={() => setOn(false)}
          onEnded={() => {
            setOn(false);
            setAt(0);
          }}
          onTimeUpdate={e => setAt(e.currentTarget.currentTime)}
        />
      )}
    </span>
  );
}

/** A poll: options with how many chose each; a click chooses, another click on the same one takes it back. */
export function PollCard({ q, o, id, w }: { q: PollData; o?: Outcome; id: string; w?: Where }) {
  const s = useApp(),
    t = useT(),
    me = s.me.pk,
    votes = o?.votes ?? {},
    mine = votes[me] ?? [],
    count = q.o.map((_, i) => Object.values(votes).filter(v => v.includes(i)).length),
    voters = Object.keys(votes).length;
  const pick = (i: number) => {
    if (!w) return;
    const next = mine.includes(i) ? mine.filter(x => x !== i) : q.m ? [...mine, i] : [i];
    app.act(w, id, 'v', next.sort().join(','));
  };
  return (
    <div className="poll">
      <b dir="auto">
        <I n="poll" s={16} />
        {q.t}
      </b>
      {q.o.map((x, i) => (
        <button
          key={i}
          className={'opt' + (mine.includes(i) ? ' on' : '')}
          disabled={!w}
          onClick={() => pick(i)}
          title={Object.entries(votes)
            .filter(([, v]) => v.includes(i))
            .map(([pk]) => app.nameOf(pk))
            .join(', ')}
        >
          <span className="fill" style={{ width: voters ? `${(count[i] / voters) * 100}%` : 0 }} />
          <span dir="auto">{x}</span>
          <small className="num">{count[i] || ''}</small>
        </button>
      ))}
      <small>{t(q.m ? 'poll.many' : 'poll.one', { a: voters })}</small>
    </div>
  );
}
/** Under a message: each reaction once, with how many; mine is marked and taken back with a click. */
export function Reactions({ o, mine, react }: { o?: Outcome; mine: string; react: (e: string) => void }) {
  if (!o?.reacts) return null;
  return (
    <span className="reacts">
      {Object.entries(o.reacts).map(([e, who]) => (
        <button
          key={e}
          className={who.includes(mine) ? 'on' : ''}
          title={who.map(pk => app.nameOf(pk)).join(', ')}
          onClick={() => react(who.includes(mine) ? '' : e)}
        >
          {e}
          {who.length > 1 && <small className="num">{who.length}</small>}
        </button>
      ))}
    </span>
  );
}

// ---- emoji and stickers -------------------------------------------------------------------------------------------------------
export const QUICK = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const ALL = [
  '😀😃😄😁😆😅🤣😂🙂🙃😉😊😇🥰😍🤩😘😗😚😋😛😜🤪😝🤗🤭🫢🤫🤔🫡🤐🤨😐😑😶🫥😏😒🙄😬😮‍💨🤥😌😔😪🤤😴😷🤒🤕🤢🤮🥵🥶🥴😵🤯🤠🥳🥸😎🤓🧐😕🫤😟🙁😮😯😲😳🥺🥹😦😧😨😰😥😢😭😱😖😣😞😓😩😫🥱😤😡😠🤬😈👿💀💩🤡👻👽🤖😺😸😹😻😼😽🙀😿😾',
  '👋🤚✋🖖👌🤌🤏✌️🤞🫰🤟🤘🤙👈👉👆👇☝️🫵👍👎✊👊🤛🤜👏🙌🫶👐🤲🤝🙏💪🫂👀🧠',
  '❤️🧡💛💚💙💜🖤🤍🤎💔❣️💕💞💓💗💖💘💝💯💢💥💫💦💨🕊️🔥✨🌟⭐🎉🎊🎈🎁🏆🥇🎮🎲🎵🎶🎤🎧📷📱💻⌚💡📚✏️📌📎✂️🔒🔑💰💸🧧',
  '🐶🐱🐭🐹🐰🦊🐻🐼🐨🐯🦁🐮🐷🐸🐵🙈🙉🙊🐔🐧🐦🐤🦆🦉🐺🐴🦄🐝🦋🐌🐞🐢🐍🐙🦀🐠🐬🐳🦈🐊🦒🐘🦔🌸🌹🌻🌷🌱🌲🍀🍁🍂🍄🌍🌙☀️🌈☁️❄️⛄🌊',
  '🍎🍊🍋🍌🍉🍇🍓🍑🍒🥭🍍🥝🍅🥑🌶️🌽🥕🍞🥐🧀🥚🍳🥓🍔🍟🍕🌭🌮🌯🥗🍜🍝🍣🍱🥟🍙🍚🍛🍤🍦🍰🎂🍮🍭🍬🍫🍿🍩🍪☕🍵🧋🍺🍻🥂🍷🥃🍸',
  '⚽🏀🏈⚾🎾🏐🏓🏸🥊⛳🏂🏊🚴🚗🚕🚌🚓🚑🚒✈️🚀🛸🚢⛵🏠🏫🏥🏰🗼🗽⛩️🎡🎢🏖️🏕️🗻🌋',
].map(r => [...new Intl.Segmenter().segment(r)].map(x => x.segment));
const recent = (): string[] => {
  try {
    return JSON.parse(localStorage.emojiRecent ?? '[]').slice(0, 16);
  } catch {
    return [];
  }
};
export function usedEmoji(e: string) {
  localStorage.emojiRecent = JSON.stringify([e, ...recent().filter(x => x !== e)].slice(0, 16));
}
/** Emoji and my stickers, in one panel. `sticker`: where stickers can go; none in a room that lives only as long as its call. */
export function EmojiPanel({ pick, sticker }: { pick: (e: string) => void; sticker?: (s: Sticker) => void }) {
  const s = useApp(),
    t = useT(),
    [tab, setTab] = useState<'e' | 's'>(() => (sticker && localStorage.emojiTab === 's' ? 's' : 'e')),
    file = useRef<HTMLInputElement>(null),
    r = recent();
  const to = (x: 'e' | 's') => {
    localStorage.emojiTab = x;
    setTab(x);
  };
  return (
    <div className="emojipanel">
      {sticker && (
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'e'} className={tab === 'e' ? 'on' : ''} onClick={() => to('e')}>
            <I n="smile" s={18} />
          </button>
          <button role="tab" aria-selected={tab === 's'} className={tab === 's' ? 'on' : ''} onClick={() => to('s')}>
            <I n="star" s={18} />
            {t('stickers')}
          </button>
        </div>
      )}
      {tab === 'e' || !sticker ? (
        <div className="grid">
          {[r, ...ALL].map((row, i) =>
            row.length ? (
              <div key={i} className="row">
                {row.map(e => (
                  <button
                    type="button"
                    key={e}
                    onClick={() => {
                      usedEmoji(e);
                      pick(e);
                    }}
                  >
                    {e}
                  </button>
                ))}
              </div>
            ) : null,
          )}
        </div>
      ) : (
        <div className="grid stickers">
          {s.stickers.map(x => (
            <StickerBtn key={x.h} x={x} send={() => sticker(x)} />
          ))}
          <button
            type="button"
            className="add"
            aria-label={t('stk.add')}
            title={t('stk.add')}
            onClick={() => file.current?.click()}
          >
            <I n="plus" s={22} />
          </button>
          {!s.stickers.length && <p className="sub">{t('stk.none')}</p>}
          <input
            ref={file}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={e => {
              void app.importStickers([...(e.target.files ?? [])]);
              e.target.value = '';
            }}
          />
        </div>
      )}
    </div>
  );
}
function StickerBtn({ x, send }: { x: Sticker; send: () => void }) {
  const t = useT(),
    url = useFileUrl(x);
  return (
    <button
      type="button"
      onClick={send}
      disabled={!url}
      onContextMenu={e => {
        e.preventDefault();
        if (confirm(t('stk.remove'))) app.removeSticker(x.h);
      }}
      title={t('stk.hint')}
    >
      {url ? <img src={url} alt="" draggable={false} /> : <I n="image" s={18} />}
    </button>
  );
}
export const stickerFits = (f?: FileRef) => isImage(f) && f!.s <= STICKER_BYTES;

// ---- recording a voice message ----------------------------------------------------------------------------------------------
const VOICE_MAX = 300;
/** Records from the microphone while asked to; `done` gets the recording and its length, or nothing when cancelled. */
export function useRecorder(done: (b: Blob | undefined, sec: number) => void) {
  const [since, setSince] = useState<number>(),
    [, tick] = useState(0),
    rec = useRef<MediaRecorder>(null),
    keep = useRef(true);
  useEffect(() => {
    if (!since) return;
    const k = setInterval(() => {
      tick(x => x + 1);
      if (Date.now() - since > VOICE_MAX * 1000) rec.current?.stop();
    }, 250);
    return () => clearInterval(k);
  }, [since]);
  useEffect(() => () => rec.current?.stop(), []);
  return {
    on: !!since,
    sec: since ? (Date.now() - since) / 1000 : 0,
    async start() {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
      } catch {
        return void app.toast('vmsg.nomic', 'bad');
      }
      const type = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find(x =>
          MediaRecorder.isTypeSupported(x),
        ),
        r = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : {}),
        parts: Blob[] = [],
        t0 = Date.now();
      keep.current = true;
      r.ondataavailable = e => e.data.size && parts.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach(x => x.stop());
        setSince(undefined);
        rec.current = null;
        const sec = (Date.now() - t0) / 1000;
        done(keep.current && sec >= 0.8 ? new Blob(parts, { type: r.mimeType.split(';')[0] }) : undefined, sec);
      };
      r.start(500);
      rec.current = r;
      setSince(t0);
    },
    stop(send: boolean) {
      keep.current = send;
      rec.current?.stop();
    },
    clock: since ? clock((Date.now() - since) / 1000) : '0:00',
  };
}

// ---- what was shared in a conversation ------------------------------------------------------------------------------------------
const LINKS = /https?:\/\/[^\s<>"'）)】」]+/g;
/** Beside a conversation: its latest pictures, files and links, each a click away. */
export function Shared({ list, g }: { list: (MsgLike & { id: string; who: string; at: number })[]; g?: string }) {
  const s = useApp(),
    t = useT(),
    live = list.filter(m => !m.o?.gone && !m.x?.s),
    pics = live
      .flatMap(m =>
        m.p && s.pics[m.p]
          ? [{ key: m.p, url: s.pics[m.p], name: 'picture.webp' }]
          : isImage(m.f) && app.urlNow(m.f!.h)
            ? [{ key: m.f!.h, url: app.urlNow(m.f!.h)!, name: m.f!.n }]
            : [],
      )
      .reverse(),
    files = live
      .filter(m => m.f && !isImage(m.f) && !m.x?.v)
      .reverse()
      .slice(0, 5),
    links = [...new Set(live.flatMap(m => wordsOf(m).match(LINKS) ?? []))].reverse().slice(0, 5);
  if (!pics.length && !files.length && !links.length) return null;
  return (
    <>
      <h3>{t('media.title')}</h3>
      {!!pics.length && (
        <div className="shared pics">
          {pics.slice(0, 9).map(x => (
            <button key={x.key} onClick={() => view(pics, x.key)} aria-label={t('pic.open')}>
              <img src={x.url} alt="" draggable={false} />
            </button>
          ))}
        </div>
      )}
      <div className="shared list">
        {files.map(m => (
          <button key={m.id} onClick={() => void app.saveFile(m.f!, m.who, g)}>
            <I n="file" s={16} />
            <span dir="auto">{m.f!.n}</span>
          </button>
        ))}
        {links.map(u => (
          <button key={u} onClick={() => jt.openExternal(u)}>
            <I n="link" s={16} />
            <span>{u.replace(/^https?:\/\/(www\.)?/, '')}</span>
          </button>
        ))}
      </div>
    </>
  );
}
