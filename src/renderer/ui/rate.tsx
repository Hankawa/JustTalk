// After a call with somebody: "How was this call?", three answers and a way out (0.6.1). A quiet strip, not a dialog: leaving the call, going
// elsewhere or doing nothing all work as before, and it goes away by itself. Only the chosen answer is counted on our server (app.rateCall). After
// an answer, the person may tell the developer more about this call (ui/feedback.tsx).
import { useEffect, useState } from 'react';
import { FeedbackDialog } from './feedback.tsx';
import { app } from '../app.ts';
import { I, IconBtn, useApp, useT } from './common.tsx';

const GONE_MS = 3 * 60e3;
/** the call the person wants to say more about, handed to the form that opens next */
let told: typeof app.state.rate;
export function RateStrip({ ask }: { ask: (d: string) => void }) {
  const s = useApp(),
    t = useT(),
    r = s.rate;
  useEffect(() => {
    if (!r) return;
    const k = setTimeout(() => app.dropRate(), GONE_MS);
    return () => clearTimeout(k);
  }, [r?.since, r?.r]);
  if (!r || s.call) return null;
  return (
    <div className="strip rate" role="status">
      <I n="headset" s={18} />
      {r.r ? (
        <>
          <span className="txt">{t(r.r === 1 ? 'rate.sorry' : 'rate.thanks')}</span>
          <button
            className="btn soft"
            onClick={() => {
              told = r;
              ask('feedback:call');
              app.dropRate();
            }}
          >
            {t('rate.tell')}
          </button>
        </>
      ) : (
        <>
          <span className="txt">{t('rate.q')}</span>
          <span className="rates" role="group" aria-label={t('rate.q')}>
            {([1, 2, 3] as const).map(n => (
              <button key={n} className="btn soft" onClick={() => app.rateCall(n)}>
                {t('rate.' + n)}
              </button>
            ))}
          </span>
        </>
      )}
      <IconBtn n="x" s={16} label={t(r.r ? 'close' : 'rate.skip')} onClick={() => app.dropRate()} />
    </div>
  );
}
/** Feedback about the call that was just rated: what the strip knew, kept while the form is open. */
export function CallFeedback({ close }: { close: () => void }) {
  const [call] = useState(() => told);
  return <FeedbackDialog close={close} call={call} />;
}
