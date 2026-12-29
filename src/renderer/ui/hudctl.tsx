// The in-game overlay as the main window sees it (shared/hud.ts): it sends what the overlay windows draw, keeps the hotkey only while a call
// is on, does what the interactive layer asks, and offers the settings (settings → overlay).
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { app, type State } from '../app.ts';
import { jt } from '../engine-client.ts';
import { defaultOverlay, type Panel } from '../../shared/overlay.ts';
import {
  accelerator,
  defaultHud,
  HUD_KEY,
  normalHud,
  type Hud,
  type HudAct,
  type HudFrame,
  type HudMsg,
  type HudPerson,
} from '../../shared/hud.ts';
import { I, Range, Seg, Switch, useApp, useT } from './common.tsx';
import { Face } from './face.tsx';
import { typedOf } from './call.tsx';

const hudOf = () => normalHud(app.state.set.hud);
// "preview and arrange" in settings, outside calls: invented people and lines, nothing is sent anywhere
let preview = false;
const watchers = new Set<() => void>();
export function setPreview(v: boolean) {
  if (preview === v) return;
  preview = v;
  for (const f of watchers) f();
}
const usePreview = () =>
  useSyncExternalStore(
    f => (watchers.add(f), () => watchers.delete(f)),
    () => preview,
  );
const putHud = (p: Partial<Hud>) => app.setSetting({ hud: normalHud({ ...hudOf(), ...p }) });
const FACE = { s: 26, m: 34, l: 46 } as const;
/** The texts the overlay windows show, in the interface language. */
const TEXTS = [
  'hud.voice',
  'hud.chat',
  'hud.cc',
  'hud.cc.d',
  'hud.mute',
  'hud.unmute',
  'hud.aloud',
  'hud.aloud.off',
  'hud.open',
  'hud.leave',
  'hud.back',
  'hud.hint',
  'hud.ph',
  'hud.held',
  'hud.send',
  'hud.nochat',
  'hud.opacity',
  'hud.pinned',
  'hud.unpinned',
];

// Faces as the overlay windows get them: markup the Face component made, read from a hidden part of the page after React drew it
// (HudFaces). Not react-dom/server: the browser version shares this file and must not carry a second renderer.
const PREVIEW = {
  a: { pk: 'a'.repeat(64), name: 'Mika', hue: 176, face: 7 },
  b: { pk: 'b'.repeat(64), name: 'Leo', hue: 32, face: 23 },
};
const faceHtml = new Map<string, string>();
let faceVer = 0;
const faceSubs = new Set<() => void>();
const useFaceVer = () =>
  useSyncExternalStore(
    f => (faceSubs.add(f), () => faceSubs.delete(f)),
    () => faceVer,
  );
const faceMarkup = (id: string, size: number) => faceHtml.get(id + ':' + size) ?? '';
/** Draws, hidden, the faces the overlay needs; only while the overlay is on in a call or in its preview. */
export function HudFaces() {
  const s = useApp(),
    h = normalHud(s.set.hud),
    pv = usePreview(),
    box = useRef<HTMLDivElement>(null),
    on = !!jt.hud && h.on && (!!s.call || pv),
    size = FACE[h.voice.size];
  useEffect(() => {
    let changed = false;
    for (const el of box.current?.querySelectorAll<HTMLElement>('[data-face]') ?? []) {
      const k = el.dataset.face!,
        html = el.innerHTML;
      if (faceHtml.get(k) !== html) {
        faceHtml.set(k, html);
        changed = true;
      }
    }
    if (faceHtml.size > 400) faceHtml.clear();
    if (changed) {
      faceVer++;
      for (const f of faceSubs) f();
    }
  });
  if (!on) return null;
  const ids = [...(s.call?.people.filter(p => !p.helper).map(p => p.id) ?? []), s.me.pk];
  return (
    <div hidden aria-hidden="true" ref={box}>
      {ids.map(id => (
        <span key={id} data-face={id + ':' + size}>
          <Face p={{ ...app.look(id), pk: id }} size={size} mine={id === s.me.pk} />
        </span>
      ))}
      {pv &&
        !s.call &&
        [PREVIEW.a, PREVIEW.b].map(p => (
          <span key={p.pk} data-face={p.pk + ':' + size}>
            <Face p={p} size={size} />
          </span>
        ))}
    </div>
  );
}

/** Mounted above all views, like the caption window: leaving the call view or minimising does not stop it. */
export function useHud(s: State) {
  const api = jt.hud,
    c = s.call,
    h = normalHud(s.set.hud),
    pv = usePreview(),
    fv = useFaceVer(),
    active = !!api && h.on && (!!c || pv),
    t = useT(),
    [meTalking, setMeTalking] = useState(false),
    [open, setOpen] = useState(false),
    // the overlay windows have something to clear only after a frame went out; nothing is sent otherwise (also not while closing)
    sent = useRef(false);
  // the hotkey belongs to the call; the main process holds it only while it can do something (a game in front, the layer open)
  useEffect(() => {
    if (!active) return;
    void api!.shortcut(h.key);
    return () => void api!.shortcut(null);
  }, [active, h.key]);
  useEffect(() => api?.busy(() => app.toast('hud.busy', 'bad')), [api]);
  useEffect(
    () =>
      api?.open(o => {
        setOpen(o);
        if (!o) setPreview(false);
      }),
    [api],
  );
  // my own voice, for the ring around my face
  useEffect(() => {
    if (!active) return;
    const i = setInterval(() => {
      const v = !app.state.call?.muted && app.mixer.micLevel() > 0.06;
      setMeTalking(x => (x === v ? x : v));
    }, 150);
    return () => clearInterval(i);
  }, [active]);
  // what the interactive layer asks for
  useEffect(() => {
    if (!api) return;
    return api.acts(raw => {
      const a = raw as HudAct,
        call = app.state.call;
      if (a.k === 'hud' && a.hud && typeof a.hud === 'object') return putHud(a.hud);
      if (a.k === 'ccMove')
        return app.setSetting({ overlay: { ...(app.state.set.overlay ?? defaultOverlay), x: a.x, y: a.y } });
      if (!call) return;
      const cc = app.state.set.overlay ?? defaultOverlay;
      if (a.k === 'mute' && !app.state.set.ptt) app.setMuted(!call.muted);
      else if (a.k === 'aloud') app.setSetting({ aloud: !app.state.set.aloud });
      else if (a.k === 'cc') app.setSetting({ overlay: { ...cc, on: !cc.on } });
      else if (a.k === 'leave') app.hangup();
      else if (a.k === 'send' && typeof a.text === 'string' && a.text.trim())
        app.sendChat(a.text.trim().slice(0, 4000));
    });
  }, [api]);
  const g = c?.group ? app.group(c.group) : undefined;
  const typed = useMemo(() => (c ? typedOf(c, g, t) : []), [c, g, t]);
  useEffect(() => {
    if (!api) return;
    if (!active) {
      if (sent.current) api.frame(null);
      sent.current = false;
      return;
    }
    sent.current = true;
    if (!c) {
      api.frame(sample(h, s, t));
      return;
    }
    const me = s.me.pk,
      size = FACE[h.voice.size],
      hush = g ? app.place(g).hush : [];
    const people: HudPerson[] = [
      ...c.people
        .filter(p => !p.helper && !app.blocked(p.id))
        .map(p => ({
          id: p.id,
          name: app.nameOf(p.id),
          hue: app.look(p.id).hue,
          face: faceMarkup(p.id, size),
          talking: !!p.talking && !p.muted,
          muted: !!p.muted,
        })),
      {
        id: me,
        name: s.me.name || t('you'),
        hue: s.me.hue,
        face: faceMarkup(me, size),
        talking: meTalking,
        muted: !!c.muted,
        me: true,
      },
    ];
    const chat: HudMsg[] = typed
      .filter(m => !m.system && !m.o?.gone && !app.blocked(m.who))
      .slice(-50)
      .map(m => {
        const mine = m.who === me,
          written = m.o?.edit?.text ?? m.text,
          text = (m.out ?? written)?.trim() || (m.p ? t('hud.picture') : m.f ? t('hud.file') : '');
        return {
          key: m.id,
          name: mine ? t('you') : app.nameOf(m.who),
          hue: app.look(m.who).hue,
          text,
          sub: m.out && m.out.trim() !== written.trim() ? written : undefined,
          at: m.at,
          mine,
        };
      })
      .filter(m => m.text);
    const cc = s.set.overlay ?? defaultOverlay;
    const captions = c.lines
      .filter(
        l =>
          l.who !== me &&
          !l.gone &&
          !l.nonverbal &&
          !hush.includes(l.who) &&
          (l.out || l.text) &&
          Date.now() - l.at < 15000,
      )
      .slice(-2)
      .map(l => ({ name: app.nameOf(l.who), hue: app.look(l.who).hue, text: (l.out ?? l.text).trim() }));
    const frame: HudFrame = {
      hud: h,
      call: {
        name: g ? g.name : c.name,
        muted: !!c.muted,
        aloud: s.set.aloud,
        cc: cc.on,
        ptt: s.set.ptt,
        canWrite: !(g && app.place(g).hush.includes(me)),
      },
      people,
      chat,
      captions,
      cc: { on: cc.on, x: cc.x, y: cc.y, size: cc.size },
      look: s.set.captions,
      t: Object.fromEntries(TEXTS.map(k => [k, t(k, { a: '{a}' })])), // the overlay fills {a} itself
      lang: s.set.ui,
      protect: cc.protect !== false,
      now: Date.now(),
    };
    api.frame(frame);
  }, [
    api,
    active,
    c,
    typed,
    s.set.hud,
    s.set.overlay,
    s.set.aloud,
    s.set.ptt,
    s.set.captions,
    s.set.ui,
    s.set.blocked,
    meTalking,
    t,
    pv,
    fv,
  ]);
  useEffect(
    () => () => {
      if (sent.current) api?.frame(null);
    },
    [api],
  );
  return open;
}

/** The preview: invented people and lines in the interface language, so positions can be set before a game. */
function sample(h: Hud, s: State, t: (k: string, v?: any) => string): HudFrame {
  const size = FACE[h.voice.size],
    cc = s.set.overlay ?? defaultOverlay,
    now = Date.now(),
    other = s.set.ui === 'en' ? '准备好了吗？' : 'Ready to go?',
    a = PREVIEW.a.pk,
    b = PREVIEW.b.pk;
  return {
    hud: h,
    call: { name: t('hud.preview'), muted: false, aloud: s.set.aloud, cc: cc.on, ptt: false, canWrite: false },
    people: [
      { id: a, name: 'Mika', hue: 176, face: faceMarkup(a, size), talking: true, muted: false },
      { id: b, name: 'Leo', hue: 32, face: faceMarkup(b, size), talking: false, muted: true },
      {
        id: s.me.pk,
        name: s.me.name || t('you'),
        hue: s.me.hue,
        face: faceMarkup(s.me.pk, size),
        talking: false,
        muted: false,
        me: true,
      },
    ],
    chat: [
      { key: '1', name: 'Mika', hue: 176, text: t('cc.sample'), sub: other, at: now - 4000 },
      { key: '2', name: 'Leo', hue: 32, text: t('hud.sample'), at: now - 1000 },
    ],
    captions: [{ name: 'Mika', hue: 176, text: t('cc.sample') }],
    cc: { on: cc.on, x: cc.x, y: cc.y, size: cc.size },
    look: s.set.captions,
    t: Object.fromEntries(TEXTS.map(k => [k, t(k, { a: '{a}' })])), // the overlay fills {a} itself
    lang: s.set.ui,
    protect: cc.protect !== false,
    now,
  };
}

// ---- settings → overlay ------------------------------------------------------------------------------------------------------
const showKey = (k: string) => k.replace('Control', 'Ctrl').replace(/\+/g, ' + ');

function HotkeyField({ value, set }: { value: string; set: (k: string) => void }) {
  const t = useT(),
    [rec, setRec] = useState(false),
    btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!rec) return;
    const down = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') return setRec(false);
      const a = accelerator(e);
      if (a) {
        set(a);
        setRec(false);
      }
    };
    addEventListener('keydown', down, true);
    return () => removeEventListener('keydown', down, true);
  }, [rec]);
  return (
    <div className="field">
      <span>{t('hud.key')}</span>
      <div className="pair">
        <button
          ref={btn}
          type="button"
          className={'btn soft keycap' + (rec ? ' on' : '')}
          onClick={() => setRec(!rec)}
          onBlur={() => setRec(false)}
        >
          {rec ? t('hud.key.press') : showKey(value)}
        </button>
        {value !== HUD_KEY && (
          <button type="button" className="btn text" onClick={() => set(HUD_KEY)}>
            {t('captions.reset')}
          </button>
        )}
      </div>
    </div>
  );
}

export function HudSettings() {
  const s = useApp(),
    t = useT(),
    h = normalHud(s.set.hud),
    [screens, setScreens] = useState<Panel[]>([]);
  useEffect(() => {
    void jt.overlay?.displays().then(setScreens);
  }, []);
  const v = h.voice,
    c = h.chat;
  return (
    <>
      <p className="sub">{t('hud.d')}</p>
      <Switch label={t('hud.on')} hint={t('hud.on.d')} on={h.on} set={on => putHud({ on })} />
      {h.on && (
        <>
          <div className="row">
            <span className="sub">{t(s.call ? 'hud.arrange.d' : 'hud.preview.d')}</span>
            <button
              type="button"
              className="btn soft"
              onClick={() => {
                if (!s.call) setPreview(true);
                setTimeout(() => jt.hud?.toggle(), s.call ? 0 : 250);
              }}
            >
              <I n="pad" s={17} />
              {t('hud.arrange')}
            </button>
          </div>
          <Seg
            label={t('hud.when')}
            v={h.when}
            set={when => putHud({ when })}
            o={[
              ['game', t('hud.when.game')],
              ['always', t('hud.when.always')],
            ]}
          />
          <HotkeyField value={h.key} set={key => putHud({ key })} />
          <p className="sub">{t('hud.key.d')}</p>
          {screens.length > 1 && (
            <div className="field">
              <span>{t('cc.screen')}</span>
              <select
                aria-label={t('cc.screen')}
                value={h.display ?? ''}
                onChange={e => putHud({ display: e.target.value ? Number(e.target.value) : undefined })}
              >
                <option value="">{t('hud.screen.main')}</option>
                {screens.map((d, i) => (
                  <option key={d.id} value={d.id}>
                    {i + 1} · {d.label}
                  </option>
                ))}
              </select>
            </div>
          )}
          <hr />
          <h3>{t('hud.voice')}</h3>
          <Switch label={t('hud.pin')} on={v.on} set={on => putHud({ voice: { ...v, on } })} />
          {v.on && (
            <>
              <Seg
                label={t('hud.who')}
                v={v.show}
                set={show => putHud({ voice: { ...v, show } })}
                o={[
                  ['always', t('hud.who.all')],
                  ['speaking', t('hud.who.speaking')],
                ]}
              />
              <Seg
                label={t('hud.names')}
                v={v.names}
                set={names => putHud({ voice: { ...v, names } })}
                o={[
                  ['always', t('hud.names.always')],
                  ['speaking', t('hud.names.speaking')],
                  ['never', t('hud.names.never')],
                ]}
              />
              <Seg
                label={t('hud.size')}
                v={v.size}
                set={size => putHud({ voice: { ...v, size } })}
                o={[
                  ['s', t('hud.size.s')],
                  ['m', t('hud.size.m')],
                  ['l', t('hud.size.l')],
                ]}
              />
              <Range
                label={t('hud.opacity')}
                v={v.opacity}
                min={0.2}
                max={1}
                step={0.05}
                format={n => Math.round(n * 100) + '%'}
                set={opacity => putHud({ voice: { ...v, opacity } })}
              />
            </>
          )}
          <hr />
          <h3>{t('hud.chat')}</h3>
          <Switch label={t('hud.pin')} hint={t('hud.chat.d')} on={c.on} set={on => putHud({ chat: { ...c, on } })} />
          {c.on && (
            <>
              <Seg
                label={t('hud.show')}
                v={c.show}
                set={show => putHud({ chat: { ...c, show } })}
                o={[
                  ['new', t('hud.show.new')],
                  ['always', t('hud.show.always')],
                ]}
              />
              <Range
                label={t('hud.opacity')}
                v={c.opacity}
                min={0.2}
                max={1}
                step={0.05}
                format={n => Math.round(n * 100) + '%'}
                set={opacity => putHud({ chat: { ...c, opacity } })}
              />
            </>
          )}
          <hr />
          <h3>{t('hud.cc')}</h3>
          <p className="sub">{t('hud.cc.where')}</p>
          <div className="row">
            <span />
            <button
              type="button"
              className="btn soft"
              onClick={() =>
                putHud({
                  voice: { ...v, x: defaultHud.voice.x, y: defaultHud.voice.y },
                  chat: {
                    ...c,
                    x: defaultHud.chat.x,
                    y: defaultHud.chat.y,
                    w: defaultHud.chat.w,
                    h: defaultHud.chat.h,
                  },
                })
              }
            >
              <I n="undo" s={17} />
              {t('hud.reset')}
            </button>
          </div>
        </>
      )}
    </>
  );
}
