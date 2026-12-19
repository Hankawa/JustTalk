// Feedback to the developer (0.6.1): one box to say what happened, one button. The message goes to Hankawa as a direct message and he becomes a
// friend, so the conversation can go on there. "Attach diagnostics" is ticked: then what the diagnostics kept goes along (renderer/diag.ts), the call
// that just ended or recent ones, whole, in the background after the words; the line above the button says what that is, from which calls, how
// much and who receives it, and pressing Send is the consent. Unticked, only the words go (0.6.2). A second tick, off unless the person allowed it
// in Settings, also lets this report be used to improve JustChat (research and training, 0.6.3). Nothing goes before Send.
import { useEffect, useState } from 'react';
import { app, type FeedbackKind } from '../app.ts';
import type { CallScope, DiagKind } from '../diag.ts';
import { Dialog, I, Spin, useApp, useT } from './common.tsx';

type Sum = Awaited<ReturnType<typeof app.diagSummary>>;
const KINDS: DiagKind[] = ['logs', 'lines', 'audio'];
const has = (s: Sum | undefined, k: DiagKind) =>
  !!s && (k === 'logs' ? s.logs > 0 : k === 'lines' ? s.calls > 0 : s.audioSec > 0);
const size = (n: number) =>
  n >= 1e6 ? Math.max(1, Math.round(n / 1e6)) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB';

/** `call`: about the call that just ended (after rating it), with what was kept of that call only. */
export function FeedbackDialog({
  close,
  call,
}: {
  close: () => void;
  call?: CallScope & { place: string; r?: number };
}) {
  const st0 = useApp(),
    t = useT(),
    [text, setText] = useState(''),
    [attach, setAttach] = useState(true),
    [study, setStudy] = useState(st0.set.study),
    [sum, setSum] = useState<Sum>(),
    [to, setTo] = useState<string | null | undefined>(null),
    [st, setSt] = useState<'form' | 'sending' | 'done' | 'failed'>('form');
  useEffect(() => {
    void app
      .diagSummary(call)
      .then(setSum)
      .catch(() => setSum({ logs: 0, calls: 0, audioSec: 0, bytes: 0, list: [] }));
    void app.developer().then(pk => setTo(pk));
  }, []);
  const ui = st0.set.ui,
    kinds = attach ? KINDS.filter(k => has(sum, k)) : [],
    when = (at: number) =>
      new Date(at).toLocaleString(ui, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
    list = new Intl.ListFormat(ui, { type: 'conjunction' }),
    calls = (sum?.list ?? []).map(c => [c.place, c.at && when(c.at)].filter(Boolean).join(' · ')),
    kind: FeedbackKind = call?.r === 1 ? 'bug' : 'note';
  const send = async () => {
    setSt('sending');
    const r = await app.sendFeedback(kind, text, kinds.length > 0, call, study).catch(() => 'failed' as const);
    setSt(r === 'ok' ? 'done' : 'failed');
  };
  if (st === 'done')
    return (
      <Dialog title={t('fb.title')} onClose={close}>
        <div className="stack">
          <p className="good">
            <I n="check" s={18} />
            {t(kinds.length ? 'fb.sent.files' : 'fb.sent')}
          </p>
          <div className="acts end">
            {to && (
              <button
                className="btn soft"
                onClick={() => {
                  app.go({ k: 'dm', pk: to });
                  close();
                }}
              >
                {t('fb.open')}
              </button>
            )}
            <button className="btn main" onClick={close}>
              {t('done')}
            </button>
          </div>
        </div>
      </Dialog>
    );
  return (
    <Dialog title={t('fb.title')} onClose={close}>
      <form
        className="stack feedback"
        onSubmit={e => {
          e.preventDefault();
          if (text.trim() && to && sum && st !== 'sending') void send();
        }}
      >
        {call && <p className="sub">{t('fb.call', { a: call.place || when(call.since) })}</p>}
        <textarea
          rows={5}
          maxLength={4000}
          dir="auto"
          autoFocus
          value={text}
          placeholder={t(call ? 'fb.ph.call' : 'fb.ph')}
          aria-label={t('fb.title')}
          onChange={e => setText(e.target.value)}
        />
        <label className="row check fbattach">
          <input type="checkbox" checked={attach} onChange={e => setAttach(e.target.checked)} />
          <span>{t('fb.attach')}</span>
        </label>
        {attach && (
          <label className="row check fbattach">
            <input type="checkbox" checked={study} onChange={e => setStudy(e.target.checked)} />
            <span>{t('fb.study')}</span>
          </label>
        )}
        {to === undefined ? (
          <p className="warn">{t('fb.off')}</p>
        ) : (
          <div className="note fbgoes">
            <p>
              {t('fb.goes', {
                a: list.format([t('fb.msg'), ...kinds.map(k => t(`fb.${k}.s`))]),
              })}
            </p>
            {!!kinds.length && !!calls.length && (
              <small>
                {t('fb.which', {
                  a: list.format(
                    calls.length > 4 ? [...calls.slice(0, 3), t('fb.more', { n: calls.length - 3 })] : calls,
                  ),
                })}
              </small>
            )}
            {!!kinds.length && !!sum && <small>{t('fb.size', { a: size(sum.bytes + sum.logs) })}</small>}
            {kinds.includes('audio') && <small>{t('fb.voices')}</small>}
          </div>
        )}
        {st === 'failed' && <p className="warn">{t('fb.failed')}</p>}
        <div className="acts end">
          <button type="button" className="btn soft" onClick={close}>
            {t('cancel')}
          </button>
          <button className="btn main" disabled={!text.trim() || !to || !sum || st === 'sending'}>
            {st === 'sending' ? <Spin /> : <I n="send" s={16} />}
            {t('fb.send')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
