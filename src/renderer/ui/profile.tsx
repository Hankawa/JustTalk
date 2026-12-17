// Who somebody is: editing my own profile, choosing a picture, and the panel that shows a friend.
import { useEffect, useRef, useState, type PointerEvent as Ptr } from 'react';
import { app, type Friend } from '../app.ts';
import { LANG, LANGS, type Lang } from '../../shared/langs.ts';
import { MAX_BYTES, PICTURE_SIZE } from '../../net/pictures.ts';
import { OWN_WORDS } from '../../net/wire.ts';
import { Dialog, I, IconBtn, Range, Sure, useApp, useT } from './common.tsx';
import { Face, FACES, faceOf, GroupPic, hue } from './face.tsx';
import { Background } from './background.tsx';
import { dotOf, statusOf } from './sidebar.tsx';

export const HUES = [12, 38, 70, 110, 150, 185, 215, 250, 285, 325];

/** Best quality that still travels lightly. Drawing to a canvas also drops everything hidden in the file, such as where a photo was taken. */
async function encode(c: HTMLCanvasElement): Promise<Uint8Array | undefined> {
  for (const q of [0.9, 0.82, 0.74, 0.64, 0.52, 0.4, 0.28, 0.15]) {
    const b = await new Promise<Blob | null>(r => c.toBlob(r, 'image/webp', q));
    if (b && b.type !== 'image/webp') return undefined; // Safari writes no WebP, and nothing else is accepted by others
    if (b && b.size <= MAX_BYTES) return new Uint8Array(await b.arrayBuffer());
  }
  return undefined;
}
export function Crop({
  file,
  square,
  done,
  close,
}: {
  file: File;
  square?: boolean;
  done: (b: Uint8Array) => void;
  close: () => void;
}) {
  const t = useT(),
    [img, setImg] = useState<ImageBitmap>(),
    [bad, setBad] = useState(false),
    [zoom, setZoom] = useState(0),
    [at, setAt] = useState({ x: 0.5, y: 0.5 }),
    view = useRef<HTMLCanvasElement>(null),
    drag = useRef<{ x: number; y: number; at: { x: number; y: number } }>(undefined);
  useEffect(() => {
    createImageBitmap(file).then(setImg, () => setBad(true));
  }, [file]);
  const side = img ? Math.min(img.width, img.height) / (1 + zoom * 3) : 1;
  const clamp = (p: { x: number; y: number }, s = side) => {
    if (!img) return p;
    const hx = s / img.width / 2,
      hy = s / img.height / 2;
    return { x: Math.min(1 - hx, Math.max(hx, p.x)), y: Math.min(1 - hy, Math.max(hy, p.y)) };
  };
  const draw = (c: HTMLCanvasElement) => {
    if (!img) return;
    const g = c.getContext('2d')!,
      p = clamp(at);
    g.imageSmoothingQuality = 'high';
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, p.x * img.width - side / 2, p.y * img.height - side / 2, side, side, 0, 0, c.width, c.height);
  };
  useEffect(() => {
    if (view.current) draw(view.current);
  });
  const move = (e: Ptr) => {
    const d = drag.current;
    if (!d || !img) return;
    const k = side / view.current!.clientWidth;
    setAt(clamp({ x: d.at.x - ((e.clientX - d.x) * k) / img.width, y: d.at.y - ((e.clientY - d.y) * k) / img.height }));
  };
  const save = async () => {
    const c = document.createElement('canvas');
    c.width = c.height = PICTURE_SIZE;
    draw(c);
    const b = await encode(c);
    if (!b) return setBad(true);
    done(b);
    close();
  };
  return (
    <Dialog title={t('pic.adjust')} onClose={close}>
      {bad ? (
        <p className="warn">{t('pic.bad')}</p>
      ) : (
        <div className="crop">
          <div
            className={'cropview' + (square ? ' square' : '')}
            onPointerDown={e => {
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = { x: e.clientX, y: e.clientY, at: clamp(at) };
            }}
            onPointerMove={move}
            onPointerUp={() => (drag.current = undefined)}
            onWheel={e => setZoom(z => Math.min(1, Math.max(0, z - e.deltaY / 1500)))}
          >
            <canvas ref={view} width={520} height={520} />
            <i />
          </div>
          <Range label={t('pic.zoom')} v={zoom} set={setZoom} />
        </div>
      )}
      <div className="acts end">
        <button className="btn soft" onClick={close}>
          {t('cancel')}
        </button>
        <button className="btn main" disabled={!img || bad} onClick={() => void save()}>
          {t('save')}
        </button>
      </div>
    </Dialog>
  );
}
/** Hands over a file chosen in the system dialog, dropped, or pasted. */
export function usePictureFile(square: boolean, done: (b: Uint8Array) => void) {
  const [file, setFile] = useState<File>(),
    input = useRef<HTMLInputElement>(null);
  const take = (f?: File | null) => {
    if (f?.type.startsWith('image/')) setFile(f);
  };
  return {
    choose: () => input.current?.click(),
    drop: {
      onDragOver: (e: React.DragEvent) => e.preventDefault(),
      onDrop: (e: React.DragEvent) => {
        e.preventDefault();
        take(e.dataTransfer.files[0]);
      },
    },
    ui: (
      <>
        <input
          ref={input}
          type="file"
          accept="image/*"
          hidden
          onChange={e => {
            take(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        {file && <Crop file={file} square={square} done={done} close={() => setFile(undefined)} />}
      </>
    ),
  };
}

export function PictureEditor({ size = 112 }: { size?: number }) {
  const s = useApp(),
    t = useT(),
    f = usePictureFile(false, b => app.setPicture(b));
  return (
    <div className="picedit" {...f.drop}>
      <button type="button" className="facebtn" aria-label={t('pic.upload')} onClick={f.choose}>
        <Face p={s.me} size={size} />
        <span>
          <I n="camera" s={18} />
        </span>
      </button>
      <div className="stack">
        <span className="acts">
          <button type="button" className="btn soft" onClick={f.choose}>
            {t('pic.upload')}
          </button>
          {s.me.av ? (
            <button type="button" className="btn text" onClick={() => app.setPicture(undefined)}>
              {t('pic.remove')}
            </button>
          ) : (
            <button
              type="button"
              className="btn text"
              onClick={() => app.setProfile({ face: (faceOf(s.me.pk, s.me.face) + 7) % FACES })}
            >
              <I n="dice" s={17} />
              {t('pic.shuffle')}
            </button>
          )}
        </span>
        <div className="hues" role="radiogroup" aria-label={t('pic.color')}>
          {HUES.map(h => (
            <button
              type="button"
              key={h}
              role="radio"
              style={hue(h)}
              aria-label={`${t('pic.color')} ${h}`}
              aria-checked={Math.abs(s.me.hue - h) < 12}
              onClick={() => app.setProfile({ hue: h })}
            />
          ))}
        </div>
      </div>
      {f.ui}
    </div>
  );
}

const list = (v: string, n = 5) =>
  v
    .split(/[,，、;；]/)
    .map(x => x.trim().slice(0, 24))
    .filter(Boolean)
    .slice(0, n);
export function LangChips({ on, set, not }: { on: Lang[]; set: (l: Lang[]) => void; not?: Lang }) {
  return (
    <div className="chips">
      {LANGS.filter(l => l.code !== not).map(l => (
        <button
          type="button"
          key={l.code}
          aria-pressed={on.includes(l.code)}
          lang={l.code}
          className={'chip ' + (on.includes(l.code) ? 'on' : '')}
          onClick={() => set(on.includes(l.code) ? on.filter(x => x !== l.code) : [...on, l.code])}
        >
          {l.native}
        </button>
      ))}
    </div>
  );
}
export function ProfileEditor() {
  const s = useApp(),
    t = useT();
  return (
    <div className="stack">
      <PictureEditor />
      <label className="field">
        <span>{t('p.name')}</span>
        <input
          maxLength={24}
          value={s.me.name}
          onChange={e => app.setProfile({ name: e.target.value })}
          onBlur={() => {
            if (!s.me.name.trim()) app.setProfile({ name: 'JustChat' });
          }}
        />
      </label>
      <label className="field">
        <span>{t('p.bio')}</span>
        <textarea rows={2} maxLength={160} value={s.me.bio} onChange={e => app.setProfile({ bio: e.target.value })} />
      </label>
      <label className="field">
        <span>{t('p.aka')}</span>
        <input
          maxLength={120}
          defaultValue={s.me.aka.join(', ')}
          placeholder={t('p.aka.ph')}
          onBlur={e => app.setProfile({ aka: list(e.target.value) })}
        />
        <small>{t('p.aka.d')}</small>
      </label>
      <label className="field">
        <span>{t('p.words')}</span>
        <input
          key={s.me.words.join()}
          maxLength={500}
          defaultValue={s.me.words.join(', ')}
          placeholder={t('p.words.ph')}
          onBlur={e => {
            const words = list(e.target.value, OWN_WORDS);
            if (words.join() !== s.me.words.join()) app.setProfile({ words });
          }}
        />
        <small>{t('p.words.d', { n: OWN_WORDS })}</small>
      </label>
      <div className="field">
        <span>{t('p.learning')}</span>
        <LangChips on={s.me.learning} set={learning => app.setProfile({ learning })} not={s.me.hears[0]} />
      </div>
    </div>
  );
}

export const Langs = ({ l }: { l: Lang[] }) => <>{l.map(x => LANG[x].native).join(', ')}</>;

/** Beside a conversation: everything about this friend, and what only I can see. */
export function FriendPanel({ f, close }: { f: Friend; close: () => void }) {
  const s = useApp(),
    t = useT(),
    shared = s.groups.filter(g => g.members.some(m => m.pk === f.pk)),
    [bio, setBio] = useState<string>();
  useEffect(() => {
    let on = true;
    setBio(undefined);
    if (f.bio) void app.read(f.bio).then(x => on && setBio(x));
    return () => {
      on = false;
    };
  }, [f.bio, s.engine?.translate, s.me.hears[0]]);
  return (
    <aside className="panel">
      <IconBtn n="x" label={t('close')} kind="shut" onClick={close} />
      <div className="who" style={hue(f.hue)}>
        <Face p={f} size={104} dot={dotOf(f)} />
        <h2>{app.nameOf(f.pk)}</h2>
        {f.note && <small>{f.name}</small>}
        <small>{statusOf(f, t)}</small>
      </div>
      {f.bio && (
        <p className="bio">
          {bio ?? f.bio}
          {bio && <small>{f.bio}</small>}
        </p>
      )}
      <dl>
        {!!f.hears.length && (
          <>
            <dt>{t('p.hears')}</dt>
            <dd>
              <Langs l={f.hears} />
            </dd>
          </>
        )}
        {!!f.learning?.length && (
          <>
            <dt>{t('p.learning')}</dt>
            <dd>
              <Langs l={f.learning} />
            </dd>
          </>
        )}
      </dl>
      {!!shared.length && (
        <>
          <h3>{t('p.shared')}</h3>
          <div className="mini">
            {shared.map(g => (
              <button key={g.secret} onClick={() => app.go({ k: 'group', secret: g.secret })}>
                <GroupPic g={g} size={28} />
                <span>{g.name}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {f.state === 'friend' && (
        <>
          <label className="field">
            <span>{t('p.note')}</span>
            <input
              key={f.pk}
              maxLength={32}
              defaultValue={f.note}
              placeholder={f.name}
              onBlur={e => app.setNote(f.pk, e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
            />
            <small>{t('p.note.d')}</small>
          </label>
          <h3>{t('bg')}</h3>
          <Background key={f.pk} scope={{ kind: 'friend', id: f.pk }} />
        </>
      )}
      <Sure label={t('f.remove')} sure={t('f.removesure')} act={() => app.removeFriend(f.pk)} />
    </aside>
  );
}
