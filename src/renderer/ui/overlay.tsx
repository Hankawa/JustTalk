import { useEffect, useMemo, useState } from 'react';
import { app, type State } from '../app.ts';
import { jt } from '../engine-client.ts';
import { defaultOverlay, Tail, type Overlay, type Panel } from '../../shared/overlay.ts';
import { I, Range, Seg, Switch, useApp, useT } from './common.tsx';

const prefs = () => app.state.set.overlay ?? defaultOverlay;
function put(change: Partial<Overlay>) {
  app.setSetting({ overlay: { ...prefs(), ...change } });
}
function toggle() {
  if (app.state.call) put({ on: !prefs().on });
}
const keys = 'Ctrl + Shift + F9';

// Mounted above all views so leaving the channel view or minimising does not stop captions.
export function useOverlay(s: State) {
  const api = jt.overlay,
    c = s.call,
    p = s.set.overlay ?? defaultOverlay;
  const title = useT()('cc');
  const tail = useMemo(() => new Tail(), [c?.since, p.on]);
  const [feedback, notify] = useState(0);
  const lines = p.on ? c?.lines : undefined;
  const g = p.on && c?.group ? app.group(c.group) : undefined;
  const hush = g && p.on ? app.place(g).hush : undefined;
  useEffect(() => {
    if (!api || !c) return;
    let active = true;
    const off = api.toggle(() => {
      if (app.state.call) {
        notify(Date.now() + 1400);
        toggle();
      }
    });
    void api.shortcut(true).then(ok => {
      if (!ok && active) app.toast('cc.busy');
    });
    return () => {
      active = false;
      off();
      void api.shortcut(false);
      api.show(null);
    };
  }, [!!c, api]);
  useEffect(() => {
    if (!api || !c) return;
    if (!p.on && feedback <= Date.now()) {
      api.show(null);
      return;
    }
    let timer: ReturnType<typeof setTimeout>;
    let playing = app.mixer.playingLines();
    function paint() {
      clearTimeout(timer);
      const now = Date.now();
      const { rows, wake } = tail.update(
        lines ?? [],
        p,
        now,
        id => (id === s.me.pk || app.blocked(id) || hush?.includes(id) ? undefined : app.look(id)),
        playing,
      );
      if (!rows.length && feedback > now) {
        api!.show({
          style: p,
          look: s.set.captions,
          rows: [{ main: (p.on ? '✓ ' : '× ') + title, name: '', hue: 0, sub: '' }],
        });
        timer = setTimeout(paint, feedback - now);
        return;
      }
      api!.show(p.on ? { style: p, look: s.set.captions, rows } : null);
      if (isFinite(wake)) timer = setTimeout(paint, Math.max(1, wake - now));
    }
    paint();
    const watch =
      p.on &&
      setInterval(() => {
        const current = app.mixer.playingLines();
        if (current.size !== playing.size || [...current].some(k => !playing.has(k))) {
          playing = current;
          paint();
        }
      }, 100);
    return () => {
      clearTimeout(timer);
      if (watch) clearInterval(watch);
    };
  }, [api, title, tail, feedback, c?.since, lines, p, s.set.captions, s.me.pk, s.set.blocked, hush?.join()]);
}

export function OverlayButton() {
  const t = useT(),
    on = useApp().set.overlay?.on ?? false;
  return (
    <button
      className={'ctl captions' + (on ? ' on' : '')}
      aria-pressed={on}
      aria-label={t('cc.short')}
      title={t(on ? 'cc.hide' : 'cc.show') + ' · ' + keys}
      onClick={toggle}
    >
      <I n="cc" s={22} />
      <span>{t('cc.short')}</span>
    </button>
  );
}

export function OverlaySettings() {
  const s = useApp(),
    p = s.set.overlay ?? defaultOverlay,
    t = useT(),
    [screens, setScreens] = useState<Panel[]>([]),
    [preview, test] = useState(false);
  useEffect(() => {
    void jt.overlay?.displays().then(setScreens);
  }, []);
  useEffect(() => {
    if (!preview || !p.on || s.call) return;
    const sample = t('cc.sample'),
      other = s.set.ui === 'en' ? '准备好了吗？' : 'Ready to go?';
    jt.overlay?.show({
      style: p,
      look: s.set.captions,
      rows: [
        {
          name: p.names ? 'Mika' : '',
          hue: 176,
          main: p.mode === 'source' ? other : sample,
          sub: p.mode === 'both' ? other : '',
        },
      ],
    });
  }, [p, preview, !!s.call, t('cc.sample'), s.set.captions]);
  useEffect(() => {
    if (s.call || !p.on) test(false);
    if (preview && !s.call && p.on) return () => jt.overlay?.show(null);
  }, [!!s.call, p.on, preview]);

  const sampleButton = !s.call && (
    <button type="button" className="btn soft" onClick={() => test(!preview)}>
      <I n={preview ? 'stop' : 'eye'} s={17} />
      {t(preview ? 'cc.stop' : 'cc.preview')}
    </button>
  );
  return (
    <>
      <hr />
      <Switch label={t('cc')} hint={t('cc.d') + ' · ' + keys} on={p.on} set={on => put({ on })} />
      <Switch
        label={t('cc.protect')}
        hint={t('cc.protect.d')}
        on={p.protect !== false}
        set={protect => put({ protect })}
      />
      {p.on && (
        <>
          {screens.length > 1 ? (
            <div className="field">
              <span>{t('cc.screen')}</span>
              <div className="pair">
                <select
                  aria-label={t('cc.screen')}
                  value={p.display ?? ''}
                  onChange={e => put({ display: e.target.value ? Number(e.target.value) : undefined })}
                >
                  <option value="">JustChat</option>
                  {screens.map((d, i) => (
                    <option key={d.id} value={d.id}>
                      {i + 1} · {d.label}
                    </option>
                  ))}
                </select>
                {sampleButton}
              </div>
            </div>
          ) : (
            sampleButton
          )}
          <Seg
            label={t('captions')}
            v={p.mode}
            set={mode => put({ mode })}
            o={[
              ['target', t('cc.target')],
              ['both', t('cc.both')],
              ['source', t('cc.source')],
            ]}
          />
          <Switch label={t('cc.name')} on={p.names} set={names => put({ names })} />
          <label className="row">
            <b>{t('cc.color')}</b>
            <input type="color" value={p.color} onChange={e => put({ color: e.target.value })} />
          </label>
          <Range
            label={t('cc.size')}
            v={p.size}
            min={16}
            max={48}
            step={1}
            format={n => n + ' px'}
            set={size => put({ size })}
          />
          <Range label={t('cc.shade')} v={p.shade / 100} set={v => put({ shade: Math.round(v * 100) })} />
          <Range label={t('cc.x')} v={p.x / 100} set={v => put({ x: Math.round(v * 100) })} />
          <Range label={t('cc.y')} v={p.y / 100} set={v => put({ y: Math.round(v * 100) })} />
        </>
      )}
    </>
  );
}
