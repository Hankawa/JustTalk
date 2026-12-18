// The community's month, read from the provider's own bill. Modal bills by calendar month (UTC), the same months the purse counts in; what
// its bill says was spent counts even where our own sums are lower (a card that stayed up waiting for the next sentence costs money too).
//
// The hard limit against unauthorised charges is not here but at Modal: the workspace's spend limit set to $0 in its dashboard, so that it
// stops before anything is charged beyond the free credits. This only keeps the service from getting there.
import { execFile } from 'node:child_process';
import { log } from '../util.ts';
import type { Purse } from './purse.ts';

export function watchBill(purse: Purse, e: NodeJS.ProcessEnv, everyMs = 5 * 60e3) {
  const cli = e.JT_MODAL_CLI;
  if (!cli) return () => {};
  const read = () =>
    execFile(
      cli,
      ['billing', 'summary', '--json'],
      { timeout: 60e3, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } },
      (err, out) => {
        try {
          if (err) throw err;
          const j = JSON.parse(out.slice(out.indexOf('{')));
          const usd = Number(j.metered_cost);
          if (!Number.isFinite(usd)) throw new Error('no metered_cost');
          purse.setOutside(usd);
        } catch (x) {
          log('bill', { error: String((x as Error).message).slice(0, 120) });
        }
      },
    );
  read();
  const t = setInterval(read, everyMs);
  t.unref();
  return () => clearInterval(t);
}
