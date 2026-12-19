// Microphone, loudspeaker, and recording one's own voice: used both when setting up and in the settings.
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { app } from '../app.ts';
import { LANG, type Lang } from '../../shared/langs.ts';
import { I, Spin, useApp, useLevel, useT } from './common.tsx';
import { likely } from './langs.tsx';

const Meter = () => {
  const r = useLevel(() => app.mixer.micLevel());
  return (
    <div className="meter" ref={r} aria-hidden="true">
      {Array.from({ length: 32 }, (_, i) => (
        <i key={i} style={{ '--i': i } as CSSProperties} />
      ))}
    </div>
  );
};
export function Devices({ meter }: { meter?: boolean }) {
  const { set, call } = useApp(),
    t = useT(),
    [d, setD] = useState<MediaDeviceInfo[]>([]),
    [err, setErr] = useState('');
  useEffect(() => {
    const f = () => void navigator.mediaDevices.enumerateDevices().then(setD);
    f();
    navigator.mediaDevices.addEventListener('devicechange', f);
    return () => navigator.mediaDevices.removeEventListener('devicechange', f);
  }, []);
  useEffect(() => {
    if (!meter || call) return;
    let on = true;
    void app.mixer.openMic({ deviceId: set.mic, echo: set.echo, noise: set.noise, gain: set.micGain }).then(
      () => {
        if (!on) return app.mixer.closeMic();
        setErr('');
        void navigator.mediaDevices.enumerateDevices().then(setD);
      },
      e => setErr(e.name),
    );
    return () => {
      on = false;
      if (!app.state.call) app.mixer.closeMic();
    };
  }, [meter, set.mic, !!call]);
  const opts = (k: MediaDeviceKind) =>
    d
      .filter(x => x.kind === k && x.deviceId && x.deviceId !== 'default' && x.deviceId !== 'communications')
      .map(x => (
        <option key={x.deviceId} value={x.deviceId}>
          {x.label}
        </option>
      ));
  return (
    <div className="stack">
      <label className="field">
        <span>{t('mic')}</span>
        <select value={set.mic} onChange={e => app.setSetting({ mic: e.target.value })}>
          <option value="default">{t('sysdefault')}</option>
          {opts('audioinput')}
        </select>
      </label>
      {meter &&
        (err ? (
          <p className="warn">{t(err === 'NotAllowedError' ? 'mic.denied' : 'mic.none')}</p>
        ) : (
          <div className="stack tight">
            <Meter />
            <small className="sub">{t('mic.say')}</small>
          </div>
        ))}
      <label className="field">
        <span>{t('speaker')}</span>
        <span className="pair">
          <select
            hidden={!('setSinkId' in AudioContext.prototype)}
            value={set.spk}
            onChange={e => app.setSetting({ spk: e.target.value })}
          >
            <option value="default">{t('sysdefault')}</option>
            {opts('audiooutput')}
          </select>
          <button type="button" className="btn soft" onClick={() => app.mixer.chime('test')}>
            <I n="speak" s={17} />
            {t('speaker.test')}
          </button>
        </span>
      </label>
    </div>
  );
}

/** Reads a text aloud into the microphone and hands over the sound. Used where no engine runs on this device. */
export function Record({ done, failed }: { done: (x: Float32Array) => void; failed: (why: string) => void }) {
  const s = useApp(),
    t = useT(),
    lang = s.me.hears[0],
    [sec, setSec] = useState(0),
    buf = useRef<Float32Array[]>([]),
    on = useRef(true);
  const stop = () => {
    if (!on.current) return;
    on.current = false;
    const live = !!app.state.call,
      x = new Float32Array(buf.current.reduce((a, b) => a + b.length, 0));
    app.mixer.onMic = live ? p => app.ai.push('self', p) : () => {};
    if (!live) app.mixer.closeMic();
    let o = 0;
    for (const b of buf.current) {
      x.set(b, o);
      o += b.length;
    }
    done(x);
  };
  useEffect(() => {
    let timer: any;
    const open = app.state.call
      ? Promise.resolve()
      : app.mixer.openMic({ deviceId: s.set.mic, echo: false, noise: s.set.noise, gain: s.set.micGain });
    open.then(
      () => {
        const a = Date.now();
        app.mixer.onMic = p => {
          buf.current.push(p.slice());
        };
        timer = setInterval(() => {
          const n = (Date.now() - a) / 1000;
          setSec(n);
          if (n > 20) stop();
        }, 200);
      },
      e => failed(e.name === 'NotAllowedError' ? 'mic.denied' : 'mic.none'),
    );
    return () => {
      clearInterval(timer);
      if (!on.current) return;
      on.current = false;
      app.mixer.onMic = app.state.call ? p => app.ai.push('self', p) : () => {};
      if (!app.state.call) app.mixer.closeMic();
    };
  }, []);
  return (
    <div className="stack">
      <blockquote lang={lang} className="script rec">
        {LANG[lang].enrol}
      </blockquote>
      <Meter />
      <button className="btn main" disabled={sec < 8} onClick={stop}>
        {t('voice.stop')} <span className="num">{Math.floor(sec)} s</span>
      </button>
    </div>
  );
}

export function VoiceLab() {
  const s = useApp(),
    t = useT(),
    lang = s.me.hears[0],
    ready = s.engine?.speak === 'ready' && s.engine.hear === 'ready',
    [st, setSt] = useState<'idle' | 'rec' | 'work'>('idle'),
    [err, setErr] = useState(''),
    [sec, setSec] = useState(0),
    [heard, setHeard] = useState<Lang>(),
    buf = useRef<Float32Array[]>([]);
  const stop = async () => {
    setSt('work');
    const live = !!app.state.call;
    app.mixer.onMic = live ? x => app.ai.push('self', x) : () => {};
    if (!live) app.mixer.closeMic();
    const x = new Float32Array(buf.current.reduce((a, b) => a + b.length, 0));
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
    const a = Date.now(),
      i = setInterval(() => {
        const n = (Date.now() - a) / 1000;
        setSec(n);
        if (n > 24) void stop();
      }, 200);
    return () => clearInterval(i);
  }, [st]);
  if (!ready) return <p className="note">{t('voice.wait')}</p>;
  const play = async (l: Lang) => {
    setHeard(l);
    await app.previewVoice(l, LANG[l].sample).catch(() => app.toast('voice.cannot', 'bad'));
    setHeard(undefined);
  };
  return (
    <div className="stack">
      {(st !== 'idle' || !s.voice) && (
        <blockquote lang={lang} className={'script ' + st}>
          {LANG[lang].enrol}
        </blockquote>
      )}
      {st === 'rec' && <Meter />}
      {err && <p className="warn">{t(err)}</p>}
      {st === 'idle' && !s.voice && (
        <button className="btn main" onClick={() => void rec()}>
          <I n="mic" s={18} />
          {t('voice.rec')}
        </button>
      )}
      {st === 'rec' && (
        <button className="btn main" disabled={sec < 5} onClick={() => void stop()}>
          {t('voice.stop')} <span className="num">{Math.floor(sec)} s</span>
        </button>
      )}
      {st === 'work' && (
        <p className="busy">
          <Spin />
          {t('voice.work')}
        </p>
      )}
      {st === 'idle' && s.voice && (
        <>
          <p className="sub">{t('voice.try')}</p>
          <div className="chips">
            {/* my languages and the ones my friends most likely hear me in, not all of them */}
            {likely([...s.me.hears, ...s.me.learning], 6)
              .map(l => LANG[l])
              .filter(l => !l.world || s.engine?.world === 'ready')
              .map(({ code: l, native }) => (
                <button
                  key={l}
                  lang={l}
                  className={'chip ' + (heard === l ? 'on' : '')}
                  disabled={!!heard}
                  onClick={() => void play(l)}
                >
                  <I n="play" s={14} />
                  {native}
                </button>
              ))}
          </div>
          <div className="acts">
            <button className="btn soft" onClick={() => void rec()}>
              {t('voice.again')}
            </button>
            <button className="btn text bad" onClick={() => void app.deleteVoice()}>
              {t('voice.delete')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
