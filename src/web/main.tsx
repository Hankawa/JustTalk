// Entry of the browser version. One tab at a time: two tabs with the same identity would throw each other out of calls.
import './bridge.ts';
import './web.css';
import { createRoot } from 'react-dom/client';
import { makeT, UI_LANGS } from '../renderer/i18n.ts';

const LOCK = 'justtalk';
function hold(steal: boolean): Promise<boolean> {
  return new Promise(ok => {
    navigator.locks
      .request(LOCK, steal ? { steal: true } : { ifAvailable: true }, lock => {
        ok(!!lock);
        return lock ? new Promise(() => {}) : undefined; // until the tab is closed
      })
      .catch(() => location.reload()); // another tab took over
  });
}
async function begin(steal = false) {
  if (!(await hold(steal))) return elsewhere();
  await import('../renderer/ui.tsx');
}
function elsewhere() {
  const ui = UI_LANGS.find(([c]) => navigator.language.toLowerCase().startsWith(c))?.[0] ?? 'en',
    t = makeT(ui);
  document.documentElement.lang = ui;
  document.documentElement.dataset.theme = 'system';
  const at = document.getElementById('root')!;
  at.replaceChildren();
  const host = at.appendChild(document.createElement('div'));
  host.style.display = 'contents';
  createRoot(host).render(
    <main className="boot elsewhere">
      <img src="./logo.svg" alt="" width={72} height={72} />
      <h1>{t('web.tab')}</h1>
      <button
        className="btn main"
        onClick={() => {
          host.remove();
          void begin(true);
        }}
      >
        {t('web.tab.here')}
      </button>
    </main>,
  );
}
document.documentElement.classList.add('web');
if (
  !window.isSecureContext ||
  !navigator.mediaDevices ||
  !window.RTCPeerConnection ||
  !navigator.locks ||
  !window.AudioWorkletNode
)
  document.getElementById('root')!.textContent = makeT('en')('web.old');
else void begin();
