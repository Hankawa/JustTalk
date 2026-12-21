import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { app, type State } from '../app.ts';
import { jt } from '../engine-client.ts';
import { defaultOverlay, Tail, type Overlay, type Panel } from '../../shared/overlay.ts';
import { Seg, Switch, useApp, useT } from './common.tsx';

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
    function paint() {
      const now = Date.now();
      const { rows, wake } = tail.update(lines ?? [], p, now, id =>
        id === s.me.pk || app.blocked(id) || hush?.includes(id) ? undefined : app.look(id),
      );
      if (!rows.length && feedback > now) {
        api!.show({ style: p, rows: [{ main: (p.on ? '✓ ' : '× ') + title, name: '', hue: 0, sub: '' }] });
        timer = setTimeout(paint, feedback - now);
        return;
      }
      api!.show(p.on ? { style: p, rows } : null);
      if (isFinite(wake)) timer = setTimeout(paint, Math.max(1, wake - now));
    }
    paint();
    return () => clearTimeout(timer);
  }, [api, title, tail, feedback, c?.since, lines, p, s.me.pk, s.set.blocked, hush?.join()]);
}

export function OverlayButton() {
  const t = useT(),
    on = useApp().set.overlay?.on ?? false;
  return (
    <button className="btn text" aria-pressed={on} title={keys} onClick={toggle}>
      {on ? '✓ ' : ''}
      {t('cc')}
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
      rows: [
        {
          name: p.names ? 'Mika' : '',
          hue: 176,
          main: p.mode === 'source' ? other : sample,
          sub: p.mode === 'both' ? other : '',
        },
      ],
    });
    return () => jt.overlay?.show(null);
  }, [p, preview, !!s.call, t('cc.sample')]);
  useEffect(() => {
    if (s.call || !p.on) test(false);
  }, [!!s.call, p.on]);
  const slider = (k: 'size' | 'shade' | 'x' | 'y', label: string) => (
    <label className="row range">
      <span>{label}</span>
      <input
        type="range"
        min={k === 'size' ? 16 : 0}
        max={k === 'size' ? 48 : 100}
        value={p[k]}
        style={{ '--v': (k === 'size' ? ((p.size - 16) * 100) / 32 : p[k]) + '%' } as CSSProperties}
        onChange={e => put({ [k]: Number(e.target.value) })}
      />
      <output>
        {p[k]}
        {k === 'size' ? 'px' : '%'}
      </output>
    </label>
  );
  return (
    <>
      <Switch label={t('cc')} hint={t('cc.d') + ' · ' + keys} on={p.on} set={on => put({ on })} />
      {p.on && (
        <div className="ccoptions">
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
          {slider('size', t('cc.size'))}
          <label className="row">
            <span>{t('cc.color')}</span>
            <input type="color" value={p.color} onChange={e => put({ color: e.target.value })} />
          </label>
          {slider('shade', t('cc.shade'))}
          {screens.length > 1 && (
            <label className="row">
              {t('cc.screen')}
              <select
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
            </label>
          )}
          {slider('x', t('cc.x'))}
          {slider('y', t('cc.y'))}
          {!s.call && (
            <button className="btn soft" aria-pressed={preview} onClick={() => test(!preview)}>
              {preview ? t('close') + ' · ' : ''}
              {t('cc.preview')}
            </button>
          )}
        </div>
      )}
    </>
  );
}
