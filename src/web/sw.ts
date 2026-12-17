// The service worker: it only shows pushes. It does not cache pages or touch requests, so the page works exactly as without it.
// A push carries a letter as the mailbox keeps it (server/push.ts). It is opened here with the key in this browser, so the notification can say
// who wrote and what; nobody on the way can read it. Settings, friends and the key come from the page's own IndexedDB (src/web/db.ts).
import { getConversationKey, decrypt } from 'nostr-tools/nip44';
import { verifyEvent } from 'nostr-tools/pure';
declare const self: any; // ServiceWorkerGlobalScope: its types clash with the DOM types of the page
/** 'n.msg' and 'n.call' of every language, filled in by scripts/build-web.mjs from the locales */
declare const SW_TEXTS: Record<string, { msg: string; call: string }>;

const hex = (h: string) => Uint8Array.from(h.match(/../g)!.map(x => parseInt(x, 16)));
function read(keys: string[]): Promise<Record<string, any>> {
  return new Promise(ok => {
    const r = indexedDB.open('justtalk');
    r.onerror = () => ok({});
    r.onsuccess = () => {
      try {
        const t = r.result.transaction('data', 'readonly'),
          o = t.objectStore('data'),
          out: Record<string, any> = {};
        for (const k of keys) {
          const g = o.get(k);
          g.onsuccess = () => (out[k] = g.result);
        }
        t.oncomplete = () => ok(out);
        t.onerror = () => ok({});
      } catch {
        ok({});
      }
    };
  });
}
async function show(d: any) {
  const db = await read(['sk', 'friends', 'settings', 'dnd']),
    T = SW_TEXTS[db.settings?.ui] ?? SW_TEXTS.en;
  let title = 'JustChat',
    body = T.msg,
    tag = 'jt',
    call = false;
  try {
    const sk = hex(db.sk),
      w = d.w,
      e = JSON.parse(decrypt(w.content, getConversationKey(sk, w.pubkey)));
    if (!verifyEvent(e)) throw 0;
    const m = JSON.parse(decrypt(e.content, getConversationKey(sk, e.pubkey))),
      f = (db.friends ?? []).find((x: any) => x.pk === e.pubkey);
    if (!f || f.state !== 'friend') return; // only friends' letters are opened by the page as well
    title = f.note || f.name || title;
    if (m.t === 'dm' && typeof m.text === 'string') {
      body = m.text.slice(0, 300);
      tag = 'dm:' + e.pubkey;
    } else if (m.t === 'ring') {
      body = T.call;
      tag = 'ring:' + e.pubkey;
      call = true;
      if (Date.now() / 1000 - e.created_at > 60) return; // a call long over
    } else return;
  } catch {
    /* too large to travel whole, or not for this browser any more: say only that something came */
  }
  if (db.dnd && !call) return;
  // the app is open and in front: it shows it itself (other pages of the site, such as the download page, do not count)
  const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true }),
    app = (u: string) => u.split(/[?#]/)[0] === self.registration.scope;
  if (open.some((c: any) => c.focused && app(c.url))) return;
  await self.registration.showNotification(title, {
    body,
    tag,
    icon: 'icon.png',
    badge: 'icon.png',
    data: { url: self.registration.scope },
    requireInteraction: call,
  });
}
self.addEventListener('push', (e: any) => {
  let d: any = {};
  try {
    d = e.data?.json() ?? {};
  } catch {
    /* empty */
  }
  e.waitUntil(show(d));
});
self.addEventListener('notificationclick', (e: any) => {
  e.notification.close();
  e.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const c = all.find((x: any) => x.url.split(/[?#]/)[0] === self.registration.scope);
      if (c) await c.focus();
      else await self.clients.openWindow(self.registration.scope);
    })(),
  );
});
self.addEventListener('install', () => void self.skipWaiting());
self.addEventListener('activate', (e: any) => e.waitUntil(self.clients.claim()));
