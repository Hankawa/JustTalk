import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { app, type Call, type Friend, type Group, type Person, type Settings, type State } from './app.ts';
import { jt } from './engine-client.ts';
import { makeT, UI_LANGS, type TFn, type UiLang } from './i18n.ts';
import { LANG, LANGS, type Lang } from '../shared/langs.ts';
import { filesFor, PACKS, packBytes, type PackId, type Stage } from '../shared/catalog.ts';
import { parseInvite } from '../net/crypto.ts';
import type { Line } from '../net/interpreter.ts';
import type { Word } from '../shared/types.ts';
import './styles.css';

const useApp = () => useSyncExternalStore(app.subscribe, app.get);
const GB = (n: number) => (n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : Math.max(0, Math.round(n / 1e6)) + ' MB');
const hue = (h: number) => ({ '--h': h }) as CSSProperties;
const P: Record<string, string> = {
  mic: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3ZM6 11a6 6 0 0 0 12 0M12 17v4',
  micoff: 'M4 4l16 16M9 6a3 3 0 0 1 6 0v4m0 3.5A3 3 0 0 1 9 11M6 11a6 6 0 0 0 9.5 4.9M18 11a6 6 0 0 1-.5 2.4M12 17v4',
  phone: 'M6 3h3l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v3a3 3 0 0 1-3 3A15 15 0 0 1 3 6a3 3 0 0 1 3-3Z',
  chat: 'M4 5h16v11H9l-5 4V5Z',
  gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm8 3 2-1.5-2-3.5-2.4.8a7 7 0 0 0-1.6-.9L15.500 4h-4l-.5 2.900a7 7 0 0 0-1.600.900L7 7 5 10.500 7 12l-2 1.500L7 17l2.400-.800a7 7 0 0 0 1.600.900l.500 2.900h4l.500-2.900a7 7 0 0 0 1.600-.900L20 17l2-3.500L20 12Z',
  plus: 'M12 5v14M5 12h14',
  userplus: 'M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM3 21a7 7 0 0 1 14 0M19 8v6M16 11h6',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  play: 'M7 5l12 7-12 7V5Z',
  back: 'M15 5l-7 7 7 7',
  x: 'M6 6l12 12M18 6 6 18',
  check: 'M5 12.500 10 17 19 7',
  link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
  speak: 'M4 9v6h4l5 4V5L8 9H4ZM16 9a4 4 0 0 1 0 6M18.500 6.500a8 8 0 0 1 0 11',
  cc: 'M3 6h18v12H3zM7 14h4M14 14h3M7 10.500h2M12 10.500h5',
  people:
    'M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7ZM2.500 20a6.500 6.500 0 0 1 13 0M16 4.500a3.500 3.500 0 0 1 0 6.300M18 14.500a6.500 6.500 0 0 1 3.500 5.500',
  note: 'M5 4h14v16H5zM8 9h8M8 13h8M8 17h4',
  pen: 'M4 20l1-4L16 5l3 3L8 19l-4 1Z',
  min: 'M5 12h14',
  max: 'M6 6h12v12H6z',
};
const I = ({ n, s = 18 }: { n: string; s?: number }) => (
  <svg
    width={s}
    height={s}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d={P[n]} />
  </svg>
);
const initial = (n: string) => [...(n.trim() || '?')][0]!.toUpperCase();
const Face = ({
  p,
  size = 36,
  dot,
}: {
  p: { name: string; hue: number };
  size?: number;
  dot?: 'on' | 'busy' | 'off';
}) => (
  <span className="face" style={{ ...hue(p.hue), width: size, height: size, fontSize: size * 0.42 }}>
    {initial(p.name)}
    {dot && <i className={'dot ' + dot} />}
  </span>
);
const Icon = ({
  n,
  label,
  onClick,
  on,
  kind = '',
  disabled,
}: {
  n: string;
  label: string;
  onClick: () => void;
  on?: boolean;
  kind?: string;
  disabled?: boolean;
}) => (
  <button
    className={`icon ${kind} ${on ? 'on' : ''}`}
    title={label}
    aria-label={label}
    aria-pressed={on}
    disabled={disabled}
    onClick={onClick}
  >
    <I n={n} />
  </button>
);
const CopyBtn = ({ text, label, t, kind = 'soft' }: { text: string; label: string; t: TFn; kind?: string }) => {
  const [ok, set] = useState(false);
  return (
    <button
      className={'btn ' + kind}
      onClick={() => {
        void navigator.clipboard.writeText(text);
        set(true);
        setTimeout(() => set(false), 1800);
      }}
    >
      <I n={ok ? 'check' : 'copy'} s={16} />
      {ok ? t('copied') : label}
    </button>
  );
};
const Switch = ({ on, set, label, hint }: { on: boolean; set: (b: boolean) => void; label: string; hint?: string }) => (
  <label className="row switch">
    <span>
      <b>{label}</b>
      {hint && <small>{hint}</small>}
    </span>
    <input type="checkbox" role="switch" checked={on} onChange={e => set(e.target.checked)} />
  </label>
);
const Range = ({
  v,
  set,
  label,
  hint,
  max = 1,
}: {
  v: number;
  set: (n: number) => void;
  label: string;
  hint?: string;
  max?: number;
}) => (
  <label className="row range">
    <span>
      <b>{label}</b>
      {hint && <small>{hint}</small>}
    </span>
    <input type="range" min={0} max={max} step={0.01} value={v} onChange={e => set(+e.target.value)} />
    <output>{Math.round(v * 100)}</output>
  </label>
);
function Dialog({ title, onClose, children, t }: { title: string; onClose: () => void; children: ReactNode; t: TFn }) {
  const r = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    r.current?.showModal();
  }, []);
  return (
    <dialog
      ref={r}
      onClose={onClose}
      onMouseDown={e => {
        if (e.target === r.current) r.current?.close();
      }}
    >
      <div className="dlg">
        <header>
          <h2>{title}</h2>
          <Icon n="x" label={t('close')} onClick={() => r.current?.close()} />
        </header>
        {children}
      </div>
    </dialog>
  );
}

// ---- shared pieces ------------------------------------------------------------------------------------------------------
function LangPick({ t, compact }: { t: TFn; compact?: boolean }) {
  const { me } = useApp(),
    first = me.hears[0];
  const choose = (l: Lang) => app.setProfile({ hears: [l, ...me.hears.slice(1).filter(x => x !== l)] }),
    also = (l: Lang) =>
      app.setProfile({ hears: me.hears.includes(l) ? me.hears.filter(x => x !== l) : [...me.hears, l] });
  return (
    <div className="langs">
      <div className="chips big" role="radiogroup" aria-label={t('hearin')}>
        {LANGS.map(l => (
          <button
            key={l.code}
            role="radio"
            aria-checked={first === l.code}
            lang={l.code}
            className={'chip ' + (first === l.code ? 'on' : '')}
            onClick={() => choose(l.code)}
          >
            {l.native}
          </button>
        ))}
      </div>
      <p className={compact ? 'sub' : 'sub gap'}>{t('ob.also')}</p>
      <div className="chips">
        {LANGS.filter(l => l.code !== first).map(l => (
          <button
            key={l.code}
            aria-pressed={me.hears.includes(l.code)}
            lang={l.code}
            className={'chip ' + (me.hears.includes(l.code) ? 'on' : '')}
            onClick={() => also(l.code)}
          >
            {l.native}
          </button>
        ))}
      </div>
    </div>
  );
}
function Devices({ t, meter }: { t: TFn; meter?: boolean }) {
  const { set, call } = useApp();
  const [d, setD] = useState<MediaDeviceInfo[]>([]),
    [err, setErr] = useState(''),
    bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const f = () => void navigator.mediaDevices.enumerateDevices().then(setD);
    f();
    navigator.mediaDevices.addEventListener('devicechange', f);
    return () => navigator.mediaDevices.removeEventListener('devicechange', f);
  }, []);
  useEffect(() => {
    if (!meter || call) return;
    let on = true,
      raf = 0;
    void app.mixer.openMic({ deviceId: set.mic, echo: set.echo, noise: set.noise, gain: set.micGain }).then(
      () => {
        if (!on) return app.mixer.closeMic();
        setErr('');
        void navigator.mediaDevices.enumerateDevices().then(setD);
      },
      e => setErr(e.name),
    );
    const tick = () => {
      bar.current?.style.setProperty('--lv', String(app.mixer.micLevel()));
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      on = false;
      cancelAnimationFrame(raf);
      if (!app.state.call) app.mixer.closeMic();
    };
  }, [meter, set.mic, !!call]);
  const opts = (k: MediaDeviceKind) =>
    d.filter(x => x.kind === k && x.deviceId && x.deviceId !== 'default' && x.deviceId !== 'communications');
  const ding = async () => {
    await app.mixer.ctx.resume();
    const x = new Float32Array(24000 * 1.1);
    for (const [f, at] of [
      [523, 0],
      [659, 0.16],
      [784, 0.32],
    ])
      for (let i = 0; i < 15000; i++) {
        const k = (i + at * 24000) | 0;
        if (k < x.length) x[k] += 0.16 * Math.sin((2 * Math.PI * f * i) / 24000) * Math.exp(-i / 4200);
      }
    app.mixer.playRaw('~test', x);
  };
  return (
    <div className="stack">
      <label className="field">
        <span>{t('mic')}</span>
        <select value={set.mic} onChange={e => app.setSetting({ mic: e.target.value })}>
          <option value="default">{t('sysdefault')}</option>
          {opts('audioinput').map(x => (
            <option key={x.deviceId} value={x.deviceId}>
              {x.label}
            </option>
          ))}
        </select>
      </label>
      {meter &&
        (err ? (
          <p className="warn">{t(err === 'NotAllowedError' ? 'mic.denied' : 'mic.none')}</p>
        ) : (
          <div className="meter" ref={bar}>
            <div className="bars">
              {Array.from({ length: 28 }, (_, i) => (
                <i key={i} style={{ '--i': i } as CSSProperties} />
              ))}
            </div>
            <small>{t('ob.say')}</small>
          </div>
        ))}
      <label className="field">
        <span>{t('speaker')}</span>
        <span className="pair">
          <select value={set.spk} onChange={e => app.setSetting({ spk: e.target.value })}>
            <option value="default">{t('sysdefault')}</option>
            {opts('audiooutput').map(x => (
              <option key={x.deviceId} value={x.deviceId}>
                {x.label}
              </option>
            ))}
          </select>
          <button className="btn soft" onClick={() => void ding()}>
            <I n="speak" s={16} />
            {t('ob.sound')}
          </button>
        </span>
      </label>
    </div>
  );
}
const dl = (s: State) => {
  const live = s.models.filter(m => m.status === 'downloading' || m.status === 'verifying');
  if (!live.length) return undefined;
  const set = s.models.filter(m => m.status !== 'missing');
  return {
    have: set.reduce((n, m) => n + m.have, 0),
    all: set.reduce((n, m) => n + m.bytes, 0),
    bps: live.reduce((n, m) => n + (m.bps ?? 0), 0),
    check: live.every(m => m.status === 'verifying'),
  };
};
function Download({ t, strip }: { t: TFn; strip?: boolean }) {
  const s = useApp(),
    d = dl(s);
  if (!d)
    return s.busy && strip ? (
      <div className="strip">
        <span className="spin" />
        {t(s.busy === 'probe' ? 'ai.testing' : 'dl.start')}
      </div>
    ) : null;
  const f = d.have / Math.max(1, d.all);
  return (
    <div className={strip ? 'strip' : 'dl'}>
      <span>{t(d.check ? 'dl.check' : 'dl.ing')}</span>
      <progress value={f} max={1} />
      <small>{t('dl.left', { a: GB(d.have), b: GB(d.all), c: GB(d.bps) })}</small>
      <button className="btn text" onClick={() => app.cancelDownloads()}>
        {t('cancel')}
      </button>
    </div>
  );
}
/** After an update that replaced the recogniser: nothing works until the new one is here, so say it plainly. */
function Upgrade({ t }: { t: TFn }) {
  const pack = usePack(t),
    n = filesFor(['hear'], app.lite).reduce((a, m) => a + m.bytes, 0);
  return (
    <div className="strip">
      <span>{pack.err || t('up.ear')}</span>
      <button className="btn main" onClick={() => void pack.go(app.stageReady('speak') ? 'full' : 'captions')}>
        {t('download')} {GB(n)}
      </button>
    </div>
  );
}
function usePack(t: TFn) {
  const [err, setErr] = useState('');
  const go = async (p: PackId) => {
    setErr('');
    try {
      await app.download(PACKS.find(x => x.id === p)!.stages);
    } catch (e) {
      const m = String((e as Error).message);
      if (m.includes('aborted')) return;
      setErr(m.includes('disk-full:') ? t('dl.disk', { a: m.split('disk-full:')[1] }) : t('dl.fail'));
    }
  };
  return { err, go };
}

// ---- names, words and background -------------------------------------------------------------------------------------------
type Scope = { kind: 'group' | 'friend' | 'room'; id: string };
/** "团子 = 小团, 饭团" -> the word and what else it is called or means. */
export const parseWord = (s: string): Word | undefined => {
  const [w, ...r] = s.split(/[=＝]/),
    aka = r
      .join('=')
      .split(/[,，、;；]/)
      .map(x => x.trim())
      .filter(Boolean)
      .slice(0, 5);
  return w.trim() ? { w: w.trim().slice(0, 40), aka } : undefined;
};
function Background({ scope, t }: { scope: Scope; t: TFn }) {
  const s = useApp(),
    b = app.loreFor(scope),
    [about, setAbout] = useState(b.about),
    [v, setV] = useState(''),
    dirty = useRef(false),
    f = scope.kind === 'friend' ? app.friend(scope.id) : undefined;
  useEffect(() => {
    if (!dirty.current) setAbout(b.about);
  }, [b.at]);
  const save = () => {
      if (dirty.current) {
        dirty.current = false;
        if (about.trim() !== b.about) app.setLore(scope, { about: about.trim() });
      }
    },
    ref = useRef(save);
  ref.current = save;
  useEffect(() => {
    const i = setTimeout(() => ref.current(), 900);
    return () => clearTimeout(i);
  }, [about]);
  useEffect(() => () => ref.current(), []);
  const add = () => {
    const w = parseWord(v);
    if (!w) return;
    app.setLore(scope, { words: [...b.words.filter(x => x.w !== w.w), w].slice(-80) });
    setV('');
  };
  void s;
  return (
    <div className="stack lore">
      <label className="field">
        <span>{t('bg.about')}</span>
        <textarea
          rows={4}
          maxLength={500}
          value={about}
          placeholder={t('bg.ph.' + scope.kind)}
          onChange={e => {
            dirty.current = true;
            setAbout(e.target.value);
          }}
          onBlur={save}
        />
      </label>
      <form
        className="stack"
        onSubmit={e => {
          e.preventDefault();
          add();
        }}
      >
        <label className="field">
          <span>{t('bg.words')}</span>
          <span className="pair">
            <input value={v} maxLength={160} placeholder={t('bg.wordph')} onChange={e => setV(e.target.value)} />
            <button className="btn soft" disabled={!v.trim()}>
              {t('add')}
            </button>
          </span>
        </label>
      </form>
      {!!b.words.length && (
        <ul className="words">
          {b.words.map(w => (
            <li key={w.w}>
              <button
                className="word"
                title={t('edit')}
                onClick={() => setV(w.w + (w.aka.length ? ' = ' + w.aka.join(', ') : ''))}
              >
                <b>{w.w}</b>
                {!!w.aka.length && <small>{w.aka.join(', ')}</small>}
              </button>
              <Icon
                n="x"
                label={t('remove') + ' ' + w.w}
                onClick={() => app.setLore(scope, { words: b.words.filter(x => x !== w) })}
              />
            </li>
          ))}
        </ul>
      )}
      <p className="sub">{t('bg.names')}</p>
      {f ? (
        <Switch
          label={t('bg.share', { a: f.name })}
          hint={t('bg.share.d')}
          on={!!f.share}
          set={x => app.setShare(f.pk, x)}
        />
      ) : (
        <p className="sub">{t('bg.scope.' + scope.kind)}</p>
      )}
    </div>
  );
}
const BgDialog = ({ scope, t, close }: { scope: Scope; t: TFn; close: () => void }) => (
  <Dialog title={t('bg')} t={t} onClose={close}>
    <p className="sub gapb">{t('bg.d')}</p>
    <Background scope={scope} t={t} />
  </Dialog>
);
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

// ---- voice recording ----------------------------------------------------------------------------------------------------
function VoiceLab({ t }: { t: TFn }) {
  const s = useApp(),
    lang = s.me.hears[0],
    ready = s.engine?.speak === 'ready' && s.engine.hear === 'ready';
  const [st, setSt] = useState<'idle' | 'rec' | 'work'>('idle'),
    [err, setErr] = useState(''),
    [sec, setSec] = useState(0),
    [heard, setHeard] = useState<Lang>();
  const buf = useRef<Float32Array[]>([]),
    bar = useRef<HTMLDivElement>(null);
  const stop = async () => {
    setSt('work');
    const live = !!app.state.call;
    app.mixer.onMic = live ? x => app.ai.push('self', x) : () => {};
    if (!live) app.mixer.closeMic();
    const n = buf.current.reduce((a, b) => a + b.length, 0),
      x = new Float32Array(n);
    let o = 0;
    for (const b of buf.current) {
      x.set(b, o);
      o += b.length;
    }
    buf.current = [];
    try {
      await app.enrol(x);
    } catch (e) {
      const m = String((e as Error).message);
      setErr(/^voice-/.test(m) ? m : 'voice-unclear');
    }
    setSt('idle');
  };
  const rec = async () => {
    setErr('');
    buf.current = [];
    setSec(0);
    try {
      if (!app.state.call)
        await app.mixer.openMic({ deviceId: s.set.mic, echo: false, noise: s.set.noise, gain: s.set.micGain });
    } catch (e) {
      setErr((e as Error).name === 'NotAllowedError' ? 'mic.denied' : 'mic.none');
      return;
    }
    app.mixer.onMic = x => {
      buf.current.push(x.slice());
    };
    setSt('rec');
  };
  useEffect(() => {
    if (st !== 'rec') return;
    const a = Date.now();
    const i = setInterval(() => {
      const n = (Date.now() - a) / 1000;
      setSec(n);
      if (n > 24) void stop();
    }, 200);
    let r = 0;
    const f = () => {
      bar.current?.style.setProperty('--lv', String(app.mixer.micLevel()));
      r = requestAnimationFrame(f);
    };
    f();
    return () => {
      clearInterval(i);
      cancelAnimationFrame(r);
    };
  }, [st]);
  if (!ready) return <p className="note">{t('voice.wait')}</p>;
  const play = async (l: Lang) => {
    setHeard(l);
    await app.previewVoice(l, LANG[l].sample).catch(() => {});
    setHeard(undefined);
  };
  return (
    <div className="stack">
      {(st !== 'idle' || !s.voice) && (
        <blockquote lang={lang} className={'script ' + st}>
          {LANG[lang].enrol}
        </blockquote>
      )}
      {st === 'rec' && (
        <div className="meter" ref={bar}>
          <div className="bars">
            {Array.from({ length: 28 }, (_, i) => (
              <i key={i} style={{ '--i': i } as CSSProperties} />
            ))}
          </div>
        </div>
      )}
      {err && <p className="warn">{t(err)}</p>}
      {st === 'idle' && !s.voice && (
        <button className="btn main" onClick={() => void rec()}>
          <I n="mic" s={16} />
          {t('voice.rec')}
        </button>
      )}
      {st === 'rec' && (
        <button className="btn main" disabled={sec < 5} onClick={() => void stop()}>
          {t('voice.stop')} <span className="num">{Math.floor(sec)}s</span>
        </button>
      )}
      {st === 'work' && (
        <p className="busy">
          <span className="spin" />
          {t('voice.work')}
        </p>
      )}
      {st === 'idle' && s.voice && (
        <>
          <p className="sub">{t('voice.ok')}</p>
          <div className="chips">
            {LANGS.map(({ code: l }) => (
              <button
                key={l}
                lang={l}
                className={'chip play ' + (heard === l ? 'on' : '')}
                disabled={!!heard}
                onClick={() => void play(l)}
              >
                <I n="play" s={14} />
                {LANG[l].native}
              </button>
            ))}
          </div>
          <div className="acts">
            <button className="btn soft" onClick={() => void rec()}>
              {t('voice.again')}
            </button>
            <button className="btn text bad" onClick={() => void app.deleteVoice()}>
              {t('v.delete')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

// ---- first run ----------------------------------------------------------------------------------------------------------
function Onboarding({ t }: { t: TFn }) {
  const s = useApp(),
    [step, setStep] = useState(0),
    pack = usePack(t);
  const ram = s.info?.ramGB ?? 16,
    gpu = s.engine?.gpus.find(g => !g.integrated && g.totalMB >= 3500),
    rec: PackId = gpu || ((s.info?.cores ?? 4) >= 12 && ram >= 12) ? 'full' : 'captions';
  const full = (['hear', 'translate', 'speak'] as const).every(g => app.stageReady(g));
  const [pick, setPick] = useState<PackId | 'none'>();
  const chosen = pick ?? rec,
    busy = !!dl(s);
  const steps = [
    <>
      <h1>{t('ob.hi')}</h1>
      <label className="field wide">
        <span>{t('ob.name')}</span>
        <input
          autoFocus
          maxLength={24}
          value={s.me.name}
          onChange={e => app.setProfile({ name: e.target.value })}
          onKeyDown={e => {
            if (e.key === 'Enter' && s.me.name.trim()) setStep(1);
          }}
        />
      </label>
      <p className="sub gap">{t('ob.color')}</p>
      <div className="hues">
        {Array.from({ length: 10 }, (_, i) => i * 36 + 12).map(h => (
          <button
            key={h}
            style={hue(h)}
            aria-label={`${t('ob.color')} ${h}`}
            aria-pressed={Math.abs(s.me.hue - h) < 18}
            onClick={() => app.setProfile({ hue: h })}
          >
            {initial(s.me.name)}
          </button>
        ))}
      </div>
    </>,
    <>
      <h1>{t('ob.lang')}</h1>
      <p className="lead">{t('ob.langsub')}</p>
      <LangPick t={t} />
    </>,
    <>
      <h1>{t('ob.audio')}</h1>
      <p className="lead">{t('ob.audiosub')}</p>
      <Devices t={t} meter />
    </>,
    <>
      <h1>{t('ob.ai')}</h1>
      <p className="lead">{t('ob.aisub')}</p>
      <p className="sub">{t('ob.mypc', { a: [gpu?.name ?? s.info?.cpu, ram + ' GB'].filter(Boolean).join(', ') })}</p>
      {full ? (
        <p className="good">
          <I n="check" />
          {t('ai.ready')}
        </p>
      ) : busy ? (
        <Download t={t} />
      ) : (
        <>
          <div className="packs" role="radiogroup">
            {[...PACKS.map(p => p.id), 'none' as const].map(id => {
              const p = PACKS.find(x => x.id === id);
              return (
                <button
                  key={id}
                  role="radio"
                  aria-checked={chosen === id}
                  className={chosen === id ? 'on' : ''}
                  onClick={() => setPick(id)}
                >
                  <b>
                    {t('pack.' + id)}
                    {id === rec && <em>{t('recommended')}</em>}
                  </b>
                  <span>{t(`pack.${id}.d`)}</span>
                  {p && <small>{t('need', { a: GB(packBytes(p, app.lite)), b: p.minRamGB })}</small>}
                </button>
              );
            })}
          </div>
          {pack.err && <p className="warn">{pack.err}</p>}
        </>
      )}
    </>,
    <>
      <h1>{t('ob.voice')}</h1>
      <p className="lead">{t('ob.voicesub')}</p>
      <VoiceLab t={t} />
      {busy && <Download t={t} />}
    </>,
  ];
  const go = () => {
    if (step === 3 && !full && !busy && chosen !== 'none') {
      void pack.go(chosen);
      setStep(4);
      return;
    }
    if (step === steps.length - 1) app.finishOnboarding();
    else setStep(step + 1);
  };
  return (
    <main className="ob">
      <aside>
        <Wave />
        <ol>
          {steps.map((_, i) => (
            <li key={i} className={i === step ? 'now' : i < step ? 'past' : ''} />
          ))}
        </ol>
      </aside>
      <section>
        <div className="body">{steps[step]}</div>
        <footer>
          {step > 0 ? (
            <button className="btn text" onClick={() => setStep(step - 1)}>
              {t('back')}
            </button>
          ) : (
            <UiLangSelect />
          )}
          <button className="btn main" disabled={step === 0 && !s.me.name.trim()} onClick={go}>
            {step === 3 && !full && !busy && chosen !== 'none'
              ? t('download')
              : step === steps.length - 1
                ? s.voice
                  ? t('done')
                  : t('later')
                : t('next')}
          </button>
        </footer>
      </section>
    </main>
  );
}
const UiLangSelect = () => {
  const { set } = useApp();
  return (
    <select
      className="uilang"
      aria-label="Language"
      value={set.ui}
      onChange={e => app.setSetting({ ui: e.target.value as UiLang })}
    >
      {UI_LANGS.map(([c, n]) => (
        <option key={c} value={c}>
          {n}
        </option>
      ))}
    </select>
  );
};
/** Four voices, four scripts, one phase: the idea of the product as an ornament. */
const Wave = () => (
  <div className="hello" aria-hidden="true">
    {[
      ['zh', '你好', 12],
      ['ja', 'こんにちは', 84],
      ['ko', '안녕', 228],
      ['en', 'Hello', 300],
    ].map(([l, w, h], i) => (
      <span key={l} lang={l as string} style={{ ...hue(h as number), '--d': i } as CSSProperties}>
        {w}
      </span>
    ))}
  </div>
);

// ---- home ---------------------------------------------------------------------------------------------------------------
type View = { k: 'home' } | { k: 'dm'; pk: string } | { k: 'group'; secret: string };
function Side({ t, view, go, ask }: { t: TFn; view: View; go: (v: View) => void; ask: (d: string) => void }) {
  const s = useApp(),
    inn = s.friends.filter(f => f.state === 'in'),
    rest = s.friends
      .filter(f => f.state !== 'in')
      .sort((a, b) => +app.online(b.pk) - +app.online(a.pk) || a.name.localeCompare(b.name));
  return (
    <nav className="side">
      <button className={'me ' + (view.k === 'home' ? 'on' : '')} onClick={() => go({ k: 'home' })}>
        <Face p={s.me} size={40} />
        <span>
          <b>{s.me.name}</b>
          <small>{t('hearsin', { a: LANG[s.me.hears[0]].native })}</small>
        </span>
      </button>
      <div className="list">
        {inn.map(f => (
          <div key={f.pk} className="req">
            <Face p={f} size={34} />
            <span>
              <b>{f.name || '…'}</b>
              <small>{t('wantsadd')}</small>
            </span>
            <Icon n="check" label={t('accept')} onClick={() => app.accept(f.pk)} />
            <Icon n="x" label={t('decline')} onClick={() => app.removeFriend(f.pk)} />
          </div>
        ))}
        <h3>
          {t('friends')}
          <Icon n="userplus" label={t('addfriend')} onClick={() => ask('friend')} />
        </h3>
        {!rest.length && <p className="hint">{t('nofriends')}</p>}
        {rest.map(f => (
          <button
            key={f.pk}
            className={'item ' + (view.k === 'dm' && view.pk === f.pk ? 'on' : '')}
            onClick={() => go({ k: 'dm', pk: f.pk })}
          >
            <Face
              p={f}
              size={34}
              dot={f.state === 'out' ? undefined : app.online(f.pk) ? (f.room ? 'busy' : 'on') : 'off'}
            />
            <span>
              <b>{f.name || t('pending')}</b>
              <small>{f.state === 'out' ? t('pending') : f.hears[0] && LANG[f.hears[0]].native}</small>
            </span>
            {!!s.unread[f.pk] && <em className="num">{s.unread[f.pk]}</em>}
          </button>
        ))}
        <h3>
          {t('groups')}
          <Icon n="plus" label={t('newgroup')} onClick={() => ask('group')} />
        </h3>
        {!s.groups.length && <p className="hint">{t('nogroups')}</p>}
        {s.groups.map(g => (
          <button
            key={g.secret}
            className={'item ' + (view.k === 'group' && view.secret === g.secret ? 'on' : '')}
            onClick={() => go({ k: 'group', secret: g.secret })}
          >
            <span className="gicon">
              <I n="people" />
            </span>
            <span>
              <b>{g.name}</b>
            </span>
          </button>
        ))}
      </div>
      <footer>
        <Icon n="gear" label={t('settings')} onClick={() => ask('settings')} />
        <Health t={t} onClick={() => ask('settings:ai')} />
      </footer>
    </nav>
  );
}
function Health({ t, onClick }: { t: TFn; onClick: () => void }) {
  const s = useApp(),
    off = !s.relays.some(r => r.up),
    e = s.engine;
  const v = e?.probe?.verdict,
    on = e?.hear === 'ready' && e.translate === 'ready';
  const k = off
    ? ['bad', t('sig.off')]
    : s.busy || dl(s)
      ? ['wait', t(dl(s) ? 'dl.ing' : 'ai.starting')]
      : !on
        ? ['idle', t('ai.missing')]
        : v === 'captions' || e?.speak !== 'ready'
          ? ['idle', t('pack.captions')]
          : ['good', t('ai.ready')];
  return (
    <button className="health" onClick={onClick}>
      <i className={k[0]} />
      <span>{t('set.ai')}</span>
      <small>{k[1]}</small>
    </button>
  );
}
function Home({ t, ask }: { t: TFn; ask: (d: string) => void }) {
  const s = useApp();
  return (
    <section className="home">
      <Wave />
      <h1>{t('home.t')}</h1>
      <p className="lead">{t('home.s')}</p>
      <div className="acts big">
        <button className="btn main" onClick={() => void app.newRoom(t('roomname', { a: s.me.name }))}>
          {t('newroom')}
        </button>
        <button className="btn soft" onClick={() => ask('join')}>
          {t('joinroom')}
        </button>
      </div>
      <div className="code">
        <span>
          <b>{t('mycode')}</b>
          <small>{t('mycode.d')}</small>
        </span>
        <code>
          {s.me.code.slice(0, 14)}…{s.me.code.slice(-6)}
        </code>
        <CopyBtn t={t} text={s.me.code} label={t('copy')} />
      </div>
    </section>
  );
}
function Bubble({
  m,
  t,
}: {
  m: { mine: boolean; text: string; out?: string; name?: string; hue?: number; state?: string };
  t: TFn;
}) {
  return (
    <div className={'bub ' + (m.mine ? 'mine' : '')} style={m.hue === undefined ? undefined : hue(m.hue)}>
      {m.name && !m.mine && <b>{m.name}</b>}
      <p>{m.out ?? m.text}</p>
      {m.out && <small>{m.text}</small>}
      {m.state === 'sending' && <small>{t('sending')}</small>}
    </div>
  );
}
function Composer({ t, label, send, auto }: { t: TFn; label: string; send: (s: string) => void; auto?: boolean }) {
  const [v, set] = useState('');
  return (
    <form
      className="composer"
      onSubmit={e => {
        e.preventDefault();
        if (v.trim()) {
          send(v);
          set('');
        }
      }}
    >
      <input value={v} autoFocus={auto} aria-label={label} placeholder={label} onChange={e => set(e.target.value)} />
      <button className="icon" aria-label={t('chat')} disabled={!v.trim()}>
        <I n="play" s={16} />
      </button>
    </form>
  );
}
function useStick(dep: unknown) {
  const r = useRef<HTMLDivElement>(null),
    stick = useRef(true);
  useEffect(() => {
    const e = r.current;
    if (e && stick.current) e.scrollTop = e.scrollHeight;
  }, [dep]);
  return {
    ref: r,
    onScroll: () => {
      const e = r.current!;
      stick.current = e.scrollHeight - e.scrollTop - e.clientHeight < 60;
    },
  };
}
function DmView({ f, t, back }: { f: Friend; t: TFn; back: () => void }) {
  const s = useApp(),
    l = s.dms[f.pk] ?? [],
    on = app.online(f.pk),
    stick = useStick(l),
    [sure, setSure] = useState(false),
    [bg, setBg] = useState(false);
  useEffect(() => {
    app.readDm(f.pk);
  }, [f.pk, l.length]);
  return (
    <section className="dm">
      <header>
        <Face p={f} size={40} dot={on ? (f.room ? 'busy' : 'on') : 'off'} />
        <span>
          <b>{f.name || t('pending')}</b>
          <small>
            {f.state === 'out'
              ? t('pending')
              : `${t(on ? (f.room ? 'incall' : 'online') : 'offline')}${f.hears[0] ? ', ' + t('hearsin', { a: LANG[f.hears[0]].native }) : ''}`}
          </small>
        </span>
        <button
          className="btn main"
          disabled={f.state !== 'friend' || !on || !!s.call}
          onClick={() => void app.callFriend(f.pk)}
        >
          <I n="phone" s={16} />
          {t('call')}
        </button>
        {f.state === 'friend' && <Icon n="note" label={t('bg')} onClick={() => setBg(true)} />}
        <button
          className="btn text bad"
          onClick={() => {
            if (sure) {
              app.removeFriend(f.pk);
              back();
            } else {
              setSure(true);
              setTimeout(() => setSure(false), 3500);
            }
          }}
        >
          {t(sure ? 'removesure' : 'remove')}
        </button>
      </header>
      <div className="msgs" {...stick}>
        {!l.length && <p className="empty">{t('dm.empty')}</p>}
        {l.map(m => (
          <Bubble key={m.id} m={m} t={t} />
        ))}
      </div>
      {f.state === 'friend' && (
        <Composer t={t} label={t('message', { a: f.name })} send={x => app.sendDm(f.pk, x)} auto />
      )}
      {bg && <BgDialog scope={{ kind: 'friend', id: f.pk }} t={t} close={() => setBg(false)} />}
    </section>
  );
}
function GroupView({ g, t, back }: { g: Group; t: TFn; back: () => void }) {
  const s = useApp(),
    [sel, setSel] = useState<string[]>([]),
    fr = s.friends.filter(f => f.state === 'friend');
  return (
    <section className="home left top">
      <span className="gicon xl">
        <I n="people" s={28} />
      </span>
      <h1>{g.name}</h1>
      <div className="acts big">
        <button className="btn main" onClick={() => void app.join(g.secret, g.name, 'group')}>
          {t('enter')}
        </button>
        <CopyBtn t={t} text={app.inviteLink(g.secret, g.name)} label={t('copyinvite')} />
      </div>
      <p className="sub">{t('invite.d')}</p>
      <h3>{t('bg')}</h3>
      <p className="sub">{t('bg.d')}</p>
      <Background scope={{ kind: 'group', id: g.secret }} t={t} />
      {!!fr.length && (
        <>
          <h3>{t('invitefriends')}</h3>
          <FriendPick fr={fr} sel={sel} set={setSel} />
          <button
            className="btn soft"
            disabled={!sel.length}
            onClick={() => {
              app.inviteToGroup(g, sel);
              setSel([]);
              app.toast('toast.invited');
            }}
          >
            {t('invitefriends')}
          </button>
        </>
      )}
      <button
        className="btn text bad"
        onClick={() => {
          app.leaveGroup(g.secret);
          back();
        }}
      >
        {t('leavegroup')}
      </button>
    </section>
  );
}
const FriendPick = ({ fr, sel, set }: { fr: Friend[]; sel: string[]; set: (s: string[]) => void }) => (
  <div className="pick">
    {fr.map(f => (
      <label key={f.pk} className={sel.includes(f.pk) ? 'on' : ''}>
        <input
          type="checkbox"
          checked={sel.includes(f.pk)}
          onChange={() => set(sel.includes(f.pk) ? sel.filter(x => x !== f.pk) : [...sel, f.pk])}
        />
        <Face p={f} size={26} />
        {f.name}
      </label>
    ))}
  </div>
);

// ---- the room -----------------------------------------------------------------------------------------------------------
function Seat({
  p,
  t,
  mine,
  muted,
}: {
  p: Person | { id: string; name: string; hue: number; hears: Lang[] };
  t: TFn;
  mine?: boolean;
  muted?: boolean;
}) {
  const r = useRef<HTMLDivElement>(null),
    [open, setOpen] = useState(false),
    q = p as Person;
  useEffect(() => {
    let f = 0,
      v = 0;
    const go = () => {
      const l = mine ? app.mixer.micLevel() : app.mixer.level(p.id);
      v += (l - v) * (l > v ? 0.5 : 0.12);
      r.current?.style.setProperty('--lv', v.toFixed(3));
      f = requestAnimationFrame(go);
    };
    go();
    return () => cancelAnimationFrame(f);
  }, [p.id, mine]);
  const st = q.stats?.state,
    spoken = q.speakingLang ?? p.hears[0],
    me = app.state.me.hears,
    foreign = !mine && spoken && !me.includes(spoken);
  const interp = !mine && q.ready && !q.caps.hear && !q.caps.translate;
  return (
    <div
      className={`seat ${mine ? 'mine' : ''} ${!mine && st !== 'direct' && st !== 'relayed' ? 'away' : ''}`}
      style={hue(p.hue)}
      ref={r}
    >
      <button
        className="orb"
        onClick={() => !mine && setOpen(!open)}
        aria-expanded={mine ? undefined : open}
        aria-label={p.name}
      >
        <i />
        <i />
        <span>{initial(p.name)}</span>
        {muted && (
          <em>
            <I n="micoff" s={14} />
          </em>
        )}
      </button>
      <b>{p.name}</b>
      {mine ? (
        <small>{t('hearsin', { a: LANG[p.hears[0]]?.native })}</small>
      ) : st === 'direct' || st === 'relayed' ? (
        <small>
          {spoken && <span lang={spoken}>{LANG[spoken].native}</span>}
          {foreign &&
            (q.plain ? (
              <> · {t('listen.plain')}</>
            ) : (
              <>
                <span className="to"> → </span>
                <span lang={me[0]}>{LANG[me[0]].native}</span>
              </>
            ))}
        </small>
      ) : (
        <small className={st === 'failed' ? 'badtxt' : ''}>{t('link.' + (st ?? 'connecting'))}</small>
      )}
      {open && !mine && (
        <div className="pop">
          {st === 'failed' && <p>{t('link.failed.d')}</p>}
          <Seg
            label={t('listen')}
            v={q.plain ? 'plain' : 'auto'}
            set={v => app.setPlain(p.id, v === 'plain')}
            o={[
              ['auto', t('listen.auto')],
              ['plain', t('listen.plain')],
            ]}
          />
          <Range label={t('volume')} v={q.volume} max={2} set={v => app.setVolume(p.id, v)} />
          <dl>
            <dt>{t('set.net')}</dt>
            <dd className="num">
              {t('link.' + (st ?? 'connecting'))}
              {q.stats?.rttMs !== undefined && `, ${q.stats.rttMs} ms`}
            </dd>
            <dt>{t('set.voice')}</dt>
            <dd>{t(q.voice ? 'ownvoice' : 'plainvoice')}</dd>
            {interp && (
              <>
                <dt>{t('set.ai')}</dt>
                <dd>{t('noai')}</dd>
              </>
            )}
          </dl>
        </div>
      )}
    </div>
  );
}
function LineRow({
  l,
  t,
  who,
  replay,
  first,
  mine,
  huh,
  learn,
}: {
  l: Line;
  t: TFn;
  who: { name: string; hue: number };
  replay: boolean;
  first: boolean;
  mine: boolean;
  huh?: string[];
  learn?: string;
}) {
  const main = l.out ?? l.text,
    waiting = l.state === 'translating' && !l.out,
    [edit, setEdit] = useState<string>();
  const ask = mine && !l.live && (l.unsure || !!huh);
  if (edit !== undefined)
    return (
      <form
        className={`line edit ${first ? 'first' : ''}`}
        style={hue(who.hue)}
        onSubmit={e => {
          e.preventDefault();
          app.fixLine(l.key, edit);
          setEdit(undefined);
        }}
      >
        {first && <b>{who.name}</b>}
        <span className="pair">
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
        </span>
      </form>
    );
  return (
    <div className={`line ${l.live ? 'live' : ''} ${first ? 'first' : ''} ${l.state ?? ''}`} style={hue(who.hue)}>
      {first && <b>{who.name}</b>}
      <p lang={l.out ? l.outLang : l.lang}>
        <Named text={main} />
        {l.state === 'speaking' && <I n="speak" s={15} />}
      </p>
      {l.out && (
        <small lang={l.lang}>
          <Named text={l.text} />
        </small>
      )}
      {!!l.fixed && <small>{t('fixed')}</small>}
      {!mine && l.unsure && !l.fixed && <small>{t('unsure')}</small>}
      {ask && (
        <small className="ask">
          {huh ? t('huh.them', { a: huh.join(', ') }) : t('unsure.me')}
          <button className="btn text" onClick={() => setEdit(l.text)}>
            <I n="pen" s={13} />
            {t('fix')}
          </button>
        </small>
      )}
      {mine && learn && (
        <small className="ask">
          <button className="btn text" onClick={() => app.learn(l.key)}>
            {t('learn', { a: learn })}
          </button>
        </small>
      )}
      {waiting && <small className="wait">{t('s.translating')}</small>}
      {(l.state === 'failed' || l.state === 'skipped') && (
        <small className={l.state === 'failed' ? 'badtxt' : ''}>{t('s.' + l.state)}</small>
      )}
      {!l.live && (
        <span className="again">
          {replay && (
            <button
              className="btn text"
              onClick={() => {
                if (!app.replay(l.who, l.uid)) app.toast('replay.gone');
              }}
            >
              <I n="play" s={13} />
              {t('replay')}
            </button>
          )}
          {mine && !l.nonverbal && !ask && (
            <button className="btn text" onClick={() => setEdit(l.text)}>
              <I n="pen" s={13} />
              {t('fix')}
            </button>
          )}
          {!mine && !l.nonverbal && (
            <button className="btn text" disabled={!!huh} onClick={() => app.huh(l)}>
              {t(huh ? 'huh.sent' : 'huh')}
            </button>
          )}
        </span>
      )}
    </div>
  );
}
function Room({ c, t, ask }: { c: Call; t: TFn; ask: (d: string) => void }) {
  const s = useApp(),
    [chat, setChat] = useState(false),
    [seen, setSeen] = useState(0),
    lines = useStick(c.lines),
    msgs = useStick(c.chat);
  const people = [...c.people].sort((a, b) => (a.id < b.id ? -1 : 1)),
    who = new Map<string, { name: string; hue: number }>([[s.me.pk, s.me], ...c.people.map(p => [p.id, p] as const)]);
  const real = c.chat.filter(m => !m.system && !m.mine).length;
  useEffect(() => {
    if (chat) setSeen(real);
  }, [chat, real]);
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
  return (
    <section className={'room ' + (chat ? 'withchat' : '')}>
      <header>
        <span>
          <b>{c.name}</b>
          <Clock at={c.since} />
        </span>
        <CopyBtn t={t} text={app.inviteLink(c.secret, c.name)} label={t('copyinvite')} />
        <Icon n="note" label={t('bg')} onClick={() => ask('bg')} />
        <Icon n="userplus" label={t('invitefriends')} onClick={() => ask('callinvite')} />
      </header>
      <div className="table">
        {people.slice(0, Math.floor(people.length / 2)).map(p => (
          <Seat key={p.id} p={p} t={t} muted={p.muted} />
        ))}
        <Seat p={{ id: s.me.pk, ...s.me }} t={t} mine muted={c.muted} />
        {people.slice(Math.floor(people.length / 2)).map(p => (
          <Seat key={p.id} p={p} t={t} muted={p.muted} />
        ))}
      </div>
      <div className="talk" {...lines}>
        {c.micError && (
          <p className="warn">
            {t(c.micError === 'NotAllowedError' ? 'mic.denied' : 'mic.none')}{' '}
            <button className="btn text" onClick={() => void app.mic()}>
              {t('retry')}
            </button>
          </p>
        )}
        {c.full && <p className="warn">{t('full')}</p>}
        {!c.people.length &&
          (c.ringing ? (
            <p className="empty ring">{t('ringing', { a: app.friend(c.ringing)?.name ?? '' })}</p>
          ) : (
            <p className="empty">{t('alone')}</p>
          ))}
        {!!c.people.length && !c.lines.length && <p className="empty">{t('l.empty')}</p>}
        {c.lines.map((l, i) => (
          <LineRow
            key={l.key}
            l={l}
            t={t}
            who={who.get(l.who) ?? { name: '…', hue: 0 }}
            replay={s.set.replay}
            first={c.lines[i - 1]?.who !== l.who}
            mine={l.who === s.me.pk}
            huh={c.huh[l.key]}
            learn={c.learn[l.key]}
          />
        ))}
      </div>
      {chat && (
        <aside className="chat">
          <div className="msgs" {...msgs}>
            {!c.chat.length && <p className="empty">{t('dm.empty')}</p>}
            {c.chat.map(m =>
              m.system ? (
                <p key={m.id} className="sys">
                  {t(m.text, { a: m.name })}
                </p>
              ) : (
                <Bubble key={m.id} m={m} t={t} />
              ),
            )}
          </div>
          <Composer t={t} label={t('chatph')} send={x => app.sendChat(x)} auto />
        </aside>
      )}
      <footer className="bar">
        <button
          className={'pill ' + (c.muted ? 'off' : '')}
          aria-pressed={c.muted}
          disabled={s.set.ptt}
          onClick={() => app.setMuted(!c.muted)}
        >
          <I n={c.muted ? 'micoff' : 'mic'} />
          {s.set.ptt ? t('pttHint') : t(c.muted ? 'unmute' : 'mute')}
        </button>
        <button className="pill" aria-pressed={s.set.aloud} onClick={() => app.setSetting({ aloud: !s.set.aloud })}>
          <I n={s.set.aloud ? 'speak' : 'cc'} />
          {t(s.set.aloud ? 'aloud' : 'aloudoff')}
        </button>
        <button className={'pill ' + (chat ? 'sel' : '')} aria-pressed={chat} onClick={() => setChat(!chat)}>
          <I n="chat" />
          {t('chat')}
          {!chat && real > seen && <em className="num">{real - seen}</em>}
        </button>
        <Icon n="gear" label={t('settings')} onClick={() => ask('settings:audio')} />
        <button className="pill leave" onClick={() => app.hangup()}>
          <I n="phone" />
          {t('hangup')}
        </button>
      </footer>
    </section>
  );
}
const Clock = ({ at }: { at: number }) => {
  const [, f] = useState(0);
  useEffect(() => {
    const i = setInterval(() => f(x => x + 1), 1000);
    return () => clearInterval(i);
  }, []);
  const n = Math.floor((Date.now() - at) / 1000);
  return (
    <small className="num">
      {Math.floor(n / 60)}:{String(n % 60).padStart(2, '0')}
    </small>
  );
};

// ---- dialogs ------------------------------------------------------------------------------------------------------------
function AddFriend({ t, close }: { t: TFn; close: () => void }) {
  const s = useApp(),
    [v, set] = useState(''),
    [r, setR] = useState<string>();
  return (
    <Dialog title={t('addfriend')} t={t} onClose={close}>
      <form
        className="stack"
        onSubmit={e => {
          e.preventDefault();
          const x = app.addFriend(v);
          setR(x);
          if (x === 'ok') set('');
        }}
      >
        <label className="field">
          <span>{t('pastecode')}</span>
          <span className="pair">
            <input
              autoFocus
              value={v}
              onChange={e => {
                set(e.target.value);
                setR(undefined);
              }}
              placeholder="jt1…"
              spellCheck={false}
            />
            <button className="btn main" disabled={!v.trim()}>
              {t('add')}
            </button>
          </span>
        </label>
        {r && <p className={r === 'ok' ? 'good' : 'warn'}>{t('add.' + r)}</p>}
      </form>
      <div className="code">
        <span>
          <b>{t('mycode')}</b>
          <small>{t('mycode.d')}</small>
        </span>
        <CopyBtn t={t} text={s.me.code} label={t('copy')} />
      </div>
    </Dialog>
  );
}
function JoinRoom({ t, close }: { t: TFn; close: () => void }) {
  const [v, set] = useState(''),
    [bad, setBad] = useState(false);
  return (
    <Dialog title={t('joinroom')} t={t} onClose={close}>
      <form
        className="stack"
        onSubmit={e => {
          e.preventDefault();
          const i = parseInvite(v);
          if (!i) return setBad(true);
          close();
          void app.join(i.secret, i.name || t('joinroom'), 'room');
        }}
      >
        <label className="field">
          <span>{t('pasteinvite')}</span>
          <span className="pair">
            <input
              autoFocus
              value={v}
              onChange={e => {
                set(e.target.value);
                setBad(false);
              }}
              placeholder="justtalk://join/…"
              spellCheck={false}
            />
            <button className="btn main" disabled={!v.trim()}>
              {t('join')}
            </button>
          </span>
        </label>
        {bad && <p className="warn">{t('invite.bad')}</p>}
        <p className="sub">{t('invited.d')}</p>
      </form>
    </Dialog>
  );
}
function NewGroup({ t, close, go }: { t: TFn; close: () => void; go: (v: View) => void }) {
  const s = useApp(),
    [v, set] = useState(''),
    [sel, setSel] = useState<string[]>([]),
    fr = s.friends.filter(f => f.state === 'friend');
  return (
    <Dialog title={t('newgroup')} t={t} onClose={close}>
      <form
        className="stack"
        onSubmit={e => {
          e.preventDefault();
          const g = app.createGroup(v, sel);
          close();
          go({ k: 'group', secret: g.secret });
        }}
      >
        <label className="field">
          <span>{t('groupname')}</span>
          <input autoFocus maxLength={32} value={v} onChange={e => set(e.target.value)} />
        </label>
        {!!fr.length && <FriendPick fr={fr} sel={sel} set={setSel} />}
        <button className="btn main" disabled={!v.trim()}>
          {t('create')}
        </button>
      </form>
    </Dialog>
  );
}
function CallInvite({ t, close }: { t: TFn; close: () => void }) {
  const s = useApp(),
    fr = s.friends.filter(f => f.state === 'friend' && app.online(f.pk) && !s.call?.people.some(p => p.id === f.pk));
  return (
    <Dialog title={t('invitefriends')} t={t} onClose={close}>
      <div className="stack">
        {!fr.length && <p className="sub">{t('nofriends')}</p>}
        {fr.map(f => (
          <div key={f.pk} className="row">
            <span className="who">
              <Face p={f} size={30} />
              {f.name}
            </span>
            <button className="btn soft" onClick={() => app.inviteToCall(f.pk)}>
              {t('call')}
            </button>
          </div>
        ))}
        {s.call && <CopyBtn t={t} text={app.inviteLink(s.call.secret, s.call.name)} label={t('copyinvite')} />}
        <p className="sub">{t('invite.d')}</p>
      </div>
    </Dialog>
  );
}
const Seg = <K extends string>({
  v,
  set,
  o,
  label,
}: {
  v: K;
  set: (k: K) => void;
  o: [K, string][];
  label: string;
}) => (
  <div className="row">
    <b>{label}</b>
    <div className="seg" role="radiogroup" aria-label={label}>
      {o.map(([k, n]) => (
        <button key={k} role="radio" aria-checked={v === k} className={v === k ? 'on' : ''} onClick={() => set(k)}>
          {n}
        </button>
      ))}
    </div>
  </div>
);
function SettingsView({ t, tab: first, close }: { t: TFn; tab: string; close: () => void }) {
  const s = useApp(),
    [tab, setTab] = useState(first),
    x = s.set,
    put = (p: Partial<Settings>) => app.setSetting(p),
    pack = usePack(t),
    [imp, setImp] = useState(''),
    [own, setOwn] = useState(x.relays.join('\n')),
    [turn, setTurn] = useState(x.turn);
  const e = s.engine,
    p = e?.probe;
  const st = (g: Stage) => {
    const ready = app.stageReady(g);
    const v = e?.[g];
    return !ready ? 'missing' : v === 'ready' ? 'ready' : v === 'failed' ? 'failed' : 'starting';
  };
  const missing = (['hear', 'translate', 'speak'] as Stage[]).filter(g => st(g) === 'missing');
  const late = p
    ? (((p.asrMs + p.mtMs + p.voiceFirstMs) * (e?.onGpu ? 0.5 : 1)) / 1000 + (e?.onGpu ? 0.42 : 0.52)).toFixed(1)
    : '';
  const tabs: Record<string, ReactNode> = {
    me: (
      <>
        <label className="field">
          <span>{t('ob.name')}</span>
          <input maxLength={24} value={s.me.name} onChange={v => app.setProfile({ name: v.target.value })} />
        </label>
        <label className="field">
          <span>{t('aka')}</span>
          <input
            maxLength={120}
            defaultValue={s.me.aka.join(', ')}
            placeholder={t('aka.ph')}
            onBlur={v =>
              app.setProfile({
                aka: v.target.value
                  .split(/[,，、;；]/)
                  .map(x => x.trim().slice(0, 24))
                  .filter(Boolean)
                  .slice(0, 5),
              })
            }
          />
          <small>{t('aka.d')}</small>
        </label>
        <div className="hues">
          {Array.from({ length: 10 }, (_, i) => i * 36 + 12).map(h => (
            <button
              key={h}
              style={hue(h)}
              aria-label={t('ob.color')}
              aria-pressed={Math.abs(s.me.hue - h) < 18}
              onClick={() => app.setProfile({ hue: h })}
            >
              {initial(s.me.name)}
            </button>
          ))}
        </div>
        <h3>{t('hearin')}</h3>
        <LangPick t={t} compact />
        <Seg
          label={t('tone')}
          v={x.tone}
          set={v => put({ tone: v })}
          o={[
            ['auto', t('tone.auto')],
            ['casual', t('tone.casual')],
            ['polite', t('tone.polite')],
          ]}
        />
        <div className="row">
          <b>{t('uilang')}</b>
          <UiLangSelect />
        </div>
        <Seg
          label={t('theme')}
          v={x.theme}
          set={v => put({ theme: v })}
          o={[
            ['system', t('theme.system')],
            ['light', t('theme.light')],
            ['dark', t('theme.dark')],
          ]}
        />
      </>
    ),
    voice: (
      <>
        <p className="lead">{t(s.voice ? 'v.have' : 'v.none')}</p>
        <p className="sub">{t('ob.voicesub')}</p>
        <VoiceLab t={t} />
        <h3>{t('v.who')}</h3>
        <div className="packs" role="radiogroup">
          {(['all', 'self', 'none'] as const).map(k => (
            <button
              key={k}
              role="radio"
              aria-checked={x.voiceShare === k}
              className={x.voiceShare === k ? 'on' : ''}
              onClick={() => put({ voiceShare: k })}
            >
              <b>{t(k === 'none' ? 'v.none2' : 'v.' + k)}</b>
              <span>{t(k === 'none' ? 'v.none2.d' : `v.${k}.d`)}</span>
            </button>
          ))}
        </div>
        <Switch label={t('v.call')} on={x.callVoice} set={v => put({ callVoice: v })} />
      </>
    ),
    audio: (
      <>
        <Devices t={t} meter={!s.call} />
        <Range label={t('micgain')} v={x.micGain} max={2} set={v => put({ micGain: v })} />
        <Range label={t('outvol')} v={x.volume} max={1.5} set={v => put({ volume: v })} />
        <Range label={t('bed')} hint={t('bed.d')} v={x.bed} max={0.6} set={v => put({ bed: v })} />
        <Switch label={t('spatial')} on={x.spatial} set={v => put({ spatial: v })} />
        <Switch label={t('echo')} on={x.echo} set={v => put({ echo: v })} />
        <Switch label={t('noise')} on={x.noise} set={v => put({ noise: v })} />
        <Switch label={t('ptt')} on={x.ptt} set={v => put({ ptt: v })} />
      </>
    ),
    ai: (
      <>
        <p className="lead">
          {s.busy ? (
            <span className="busy">
              <span className="spin" />
              {t(s.busy === 'probe' ? 'ai.testing' : 'ai.starting')}
            </span>
          ) : (
            t('verdict.' + (p?.verdict ?? 'none'), { a: late })
          )}
        </p>
        {p && p.verdict !== 'none' && !s.busy && (
          <p className="sub num">{t('ai.timing', { a: p.asrMs, b: p.mtMs, c: p.voiceFirstMs })}</p>
        )}
        <Download t={t} />
        {pack.err && <p className="warn">{pack.err}</p>}
        <ul className="stages">
          {(['hear', 'translate', 'speak'] as Stage[]).map(g => (
            <li key={g}>
              <span>
                <b>{t('st.' + g)}</b>
                <small>
                  {filesFor([g], app.lite)
                    .filter(m => !m.id.endsWith('-audio'))
                    .map(m => (
                      <a
                        key={m.id}
                        href="#"
                        title={m.license}
                        onClick={v => {
                          v.preventDefault();
                          jt.openExternal('https://' + m.source);
                        }}
                      >
                        {m.title}
                      </a>
                    ))}{' '}
                  {GB(filesFor([g], app.lite).reduce((n, m) => n + m.bytes, 0))}
                </small>
              </span>
              <em className={st(g)}>{t('ai.' + st(g))}</em>
              {st(g) !== 'missing' && !s.call && (
                <button className="btn text" onClick={() => void app.removeStage(g)}>
                  {t('remove')}
                </button>
              )}
            </li>
          ))}
        </ul>
        {!!e?.errors.length && <p className="warn">{e.errors[0]}</p>}
        <div className="acts">
          {!!missing.length && !dl(s) && (
            <>
              <button className="btn main" onClick={() => void pack.go('full')}>
                {t('pack.full')} {GB(filesFor(missing, app.lite).reduce((n, m) => n + m.bytes, 0))}
              </button>
              {missing.length > 1 && (
                <button className="btn soft" onClick={() => void pack.go('captions')}>
                  {t('pack.captions')}
                </button>
              )}
            </>
          )}
          {!missing.length && (
            <button className="btn soft" disabled={!!s.busy} onClick={() => void app.probe()}>
              {t('ai.test')}
            </button>
          )}
          <button
            className="btn soft"
            onClick={() => void app.importModels().then(r => r.of && setImp(t('ai.imported', { a: r.n, b: r.of })))}
          >
            {t('ai.import')}
          </button>
        </div>
        {imp && <p className="sub">{imp}</p>}
        <label className="field">
          <span>{t('ai.device')}</span>
          <select value={x.device} disabled={!!s.call} onChange={v => put({ device: v.target.value })}>
            <option value="auto">{t('ai.auto')}</option>
            {e?.gpus.map(g => (
              <option key={g.index} value={String(g.index)}>
                {g.name}
              </option>
            ))}
            <option value="cpu">{t('ai.cpu')}</option>
          </select>
        </label>
        <div className="row">
          <small className="path">{s.modelsDir}</small>
          <button className="btn text" onClick={() => jt.showFolder('models')}>
            {t('ai.open')}
          </button>
          <button className="btn text" disabled={!!s.call} onClick={() => void jt.pickModelsDir()}>
            {t('ai.folder')}
          </button>
        </div>
      </>
    ),
    net: (
      <>
        <h3>{t('n.signal')}</h3>
        <p className="sub">{t('n.signal.d')}</p>
        <ul className="relays">
          {s.relays.map(r => (
            <li key={r.url}>
              <i className={r.up ? 'good' : 'bad'} />
              {r.url.replace(/^wss?:\/\//, '')}
              <small className="num">{r.up && r.ms !== undefined ? r.ms + ' ms' : ''}</small>
            </li>
          ))}
        </ul>
        <Switch label={t('n.public')} on={x.publicRelays} set={v => put({ publicRelays: v })} />
        <label className="field">
          <span>{t('n.own')}</span>
          <textarea
            rows={2}
            value={own}
            placeholder="wss://…"
            spellCheck={false}
            onChange={v => setOwn(v.target.value)}
            onBlur={() => put({ relays: own.split(/\s+/).filter(u => /^wss?:\/\/\S+$/.test(u)) })}
          />
        </label>
        <h3>{t('n.turn')}</h3>
        <p className="sub">{t('n.turn.d')}</p>
        <form
          className="stack"
          onSubmit={v => {
            v.preventDefault();
            put({ turn });
          }}
        >
          <label className="field">
            <span>TURN</span>
            <input
              value={turn.url}
              placeholder="turn:example.com:3478"
              spellCheck={false}
              onChange={v => setTurn({ ...turn, url: v.target.value })}
            />
          </label>
          <div className="pair">
            <label className="field">
              <span>{t('n.user')}</span>
              <input value={turn.user} onChange={v => setTurn({ ...turn, user: v.target.value })} />
            </label>
            <label className="field">
              <span>{t('n.pass')}</span>
              <input type="password" value={turn.pass} onChange={v => setTurn({ ...turn, pass: v.target.value })} />
            </label>
          </div>
          <button className="btn soft" disabled={JSON.stringify(turn) === JSON.stringify(x.turn)}>
            {t('save')}
          </button>
        </form>
        {x.turn.url && <Switch label={t('n.only')} on={x.relayOnly} set={v => put({ relayOnly: v })} />}
      </>
    ),
    priv: (
      <>
        <dl className="priv">
          <dt>{t('p.local')}</dt>
          <dd>{t('p.local.d')}</dd>
          <dt>{t('p.peers')}</dt>
          <dd>{t('p.peers.d')}</dd>
          <dt>{t('p.ext')}</dt>
          <dd>{t('p.ext.d')}</dd>
        </dl>
        <Switch label={t('p.mem')} on={x.replay} set={v => put({ replay: v })} />
      </>
    ),
  };
  return (
    <Dialog title={t('settings')} t={t} onClose={close}>
      <div className="settings">
        <nav>
          {Object.keys(tabs).map(k => (
            <button key={k} className={k === tab ? 'on' : ''} onClick={() => setTab(k)}>
              {t('set.' + k)}
            </button>
          ))}
        </nav>
        <div className="pane stack">{tabs[tab]}</div>
      </div>
    </Dialog>
  );
}

// ---- shell --------------------------------------------------------------------------------------------------------------
function Root() {
  const s = useApp(),
    t = useMemo(() => makeT(s.set.ui), [s.set.ui]),
    [view, go] = useState<View>({ k: 'home' }),
    [dlg, ask] = useState<string>();
  useEffect(() => {
    void app.boot();
  }, []);
  useEffect(() => {
    document.documentElement.lang = s.set.ui;
    document.documentElement.dataset.theme = s.set.theme;
  }, [s.set.ui, s.set.theme]);
  useEffect(() => {
    if (!s.incoming) return;
    let stop = false;
    const ring = () => {
      if (stop) return;
      const x = new Float32Array(24000 * 1.2);
      for (const [f, at] of [
        [587, 0],
        [740, 0.22],
        [880, 0.44],
      ])
        for (let i = 0; i < 9000; i++)
          x[(at * 24000 + i) | 0] += 0.11 * Math.sin((2 * Math.PI * f * i) / 24000) * Math.exp(-i / 3000);
      app.mixer.playRaw('~ring', x);
    };
    void app.mixer.ctx.resume();
    ring();
    const i = setInterval(ring, 2200);
    return () => {
      stop = true;
      clearInterval(i);
      app.mixer.hush('~ring');
    };
  }, [!!s.incoming]);
  if (!s.booted) return <Bar title="" />;
  const f = view.k === 'dm' ? app.friend(view.pk) : undefined,
    g = view.k === 'group' ? s.groups.find(x => x.secret === view.secret) : undefined,
    caller = s.incoming && app.friend(s.incoming.from),
    close = () => ask(undefined);
  return (
    <>
      <Bar title={s.call ? s.call.name : ''} />
      {!s.onboarded ? (
        <Onboarding t={t} />
      ) : (
        <main className={'app ' + (s.call ? 'calling' : '')}>
          {!s.call && <Side t={t} view={view} go={go} ask={ask} />}
          <div className="stage">
            {s.call ? (
              <Room c={s.call} t={t} ask={ask} />
            ) : f ? (
              <DmView key={f.pk} f={f} t={t} back={() => go({ k: 'home' })} />
            ) : g ? (
              <GroupView key={g.secret} g={g} t={t} back={() => go({ k: 'home' })} />
            ) : (
              <Home t={t} ask={ask} />
            )}
            {!s.call && (app.outdated && !dl(s) ? <Upgrade t={t} /> : <Download t={t} strip />)}
          </div>
        </main>
      )}
      {dlg === 'friend' && <AddFriend t={t} close={close} />}
      {dlg === 'join' && <JoinRoom t={t} close={close} />}
      {dlg === 'group' && <NewGroup t={t} close={close} go={go} />}
      {dlg === 'bg' && s.call && <BgDialog scope={app.scope()!} t={t} close={close} />}
      {dlg === 'callinvite' && <CallInvite t={t} close={close} />}
      {dlg?.startsWith('settings') && <SettingsView t={t} tab={dlg.split(':')[1] ?? 'me'} close={close} />}
      {s.invite && s.onboarded && (
        <Dialog title={t('invited.t', { a: s.invite.name || t('joinroom') })} t={t} onClose={() => app.dismissInvite()}>
          <p className="sub">{t('invited.d')}</p>
          <div className="acts end">
            <button className="btn soft" onClick={() => app.dismissInvite()}>
              {t('cancel')}
            </button>
            <button
              className="btn main"
              onClick={() => void app.join(s.invite!.secret, s.invite!.name || t('joinroom'), 'room')}
            >
              {t('join')}
            </button>
          </div>
        </Dialog>
      )}
      {s.incoming && caller && (
        <div className="incoming" role="alertdialog" aria-label={t('ring.in', { a: caller.name })}>
          <Face p={caller} size={44} />
          <b>{t('ring.in', { a: caller.name })}</b>
          <button className="btn soft" onClick={() => app.answer(false)}>
            {t('decline')}
          </button>
          <button className="btn main" autoFocus onClick={() => app.answer(true)}>
            <I n="phone" s={16} />
            {t('answer')}
          </button>
        </div>
      )}
      {s.toast && (
        <div className={'toast ' + s.toast.kind} role="status">
          {t(s.toast.text)}
        </div>
      )}
    </>
  );
}
const Bar = ({ title }: { title: string }) => (
  <header className="titlebar">
    <span>JustTalk</span>
    <small>{title}</small>
    <div>
      <button aria-label="Minimize" onClick={() => jt.win('min')}>
        <I n="min" s={14} />
      </button>
      <button aria-label="Maximize" onClick={() => jt.win('max')}>
        <I n="max" s={13} />
      </button>
      <button aria-label="Close" className="x" onClick={() => jt.win('close')}>
        <I n="x" s={14} />
      </button>
    </div>
  </header>
);
(window as any).__jt = app;
createRoot(document.getElementById('root')!).render(<Root />);
