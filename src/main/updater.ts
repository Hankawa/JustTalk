// New versions come from R2 (models.justchat.party), where they arrive faster for most people, from mainland China too; when that fails, from
// https://justchat.party/download/direct/, everything from our own server (docs/research/22-china-downloads.md). Nothing is downloaded or installed
// unless the user asks for it.
//
// electron-builder publishes latest.yml next to the installer; it holds the version, the size and the SHA-512 of the installer. A download that does not
// match is thrown away. AI models are separate files in the user's data folder and are never part of an update.
import { app } from 'electron';
import electronUpdater from 'electron-updater';
import fs from 'node:fs';
import path from 'node:path';
import { versionCmp } from '../shared/compat.ts';
import type { UpdateState } from '../shared/update.ts';

const { autoUpdater } = electronUpdater;
const FIRST_CHECK = 20_000;
const EVERY = 6 * 3600_000;
/** where to look, in this order; a failure moves on to the next one for the rest of the run */
const FEEDS = ['https://models.justchat.party/download/', 'https://justchat.party/download/direct/'];

export class Updater {
  state: UpdateState = { state: 'idle' };
  private send: (s: UpdateState) => void;
  private timer?: NodeJS.Timeout;
  private quiet = true;
  private notes = '';
  private bytes = 0;
  private must = false;
  private feeds: string[];
  private feed = 0;
  /** [time, bytes] of the last progress reports */
  private speed: [number, number][] = [];
  /** `feed`: test rigs only, one address or several separated by commas. */
  constructor(send: (s: UpdateState) => void, feed?: string) {
    this.send = send;
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = false; // see `installOnQuit`: the AI servers must be gone first
    autoUpdater.disableWebInstaller = true;
    autoUpdater.logger = this.log();
    this.feeds = feed ? feed.split(',') : FEEDS;
    autoUpdater.setFeedURL({ provider: 'generic', url: this.feeds[0] });
    autoUpdater.on('update-available', i => {
      const notes = Array.isArray(i.releaseNotes) ? i.releaseNotes.map(n => n.note ?? '').join('\n') : i.releaseNotes;
      this.notes = (notes ?? '').slice(0, 20_000);
      this.bytes = i.files?.[0]?.size ?? 0;
      // written by scripts/dist.mjs: versions below this one cannot talk to current ones any more
      const oldest = (i as { vendor?: { oldest?: unknown } }).vendor?.oldest;
      this.must = typeof oldest === 'string' && versionCmp(app.getVersion(), oldest) < 0;
      this.set({ state: 'available', version: i.version, notes: this.notes, bytes: this.bytes, must: this.must });
    });
    autoUpdater.on('update-not-available', () => this.set({ state: 'current', at: Date.now() }));
    // A differential update copies most of the installer from the installed one and downloads only what changed: its progress counts only what it
    // downloads, in bursts, with an average since the start that sinks while blocks are copied. The speed shown is that of the last few seconds.
    autoUpdater.on('download-progress', p => {
      if (this.state.state !== 'downloading') return;
      const now = Date.now(),
        w = this.speed;
      w.push([now, p.transferred]);
      while (w.length > 2 && now - w[0][0] > 4000) w.shift();
      const [t0, b0] = w[0],
        bps = now - t0 >= 500 ? Math.max(0, ((p.transferred - b0) * 1000) / (now - t0)) : p.bytesPerSecond;
      this.set({
        ...this.state,
        percent: p.percent,
        bps: Math.round(bps) || 0,
        got: p.transferred,
        bytes: p.total || this.bytes,
      });
    });
    autoUpdater.on('update-downloaded', i =>
      this.set({ state: 'ready', version: i.version, notes: this.notes, must: this.must }),
    );
    // while checking or downloading, the promise says it too, after this event: there it may still go on at the next place
    autoUpdater.on('error', e => {
      if (this.state.state !== 'checking' && this.state.state !== 'downloading') this.failed(e);
    });
  }
  private log() {
    const write = (l: string) => (m?: unknown) => {
      try {
        const dir = path.join(app.getPath('userData'), 'logs');
        fs.mkdirSync(dir, { recursive: true });
        const f = path.join(dir, 'update.log');
        if (fs.existsSync(f) && fs.statSync(f).size > 200_000) fs.rmSync(f);
        fs.appendFileSync(f, `${new Date().toISOString()} ${l} ${String(m).slice(0, 600)}\n`);
      } catch {
        /* logging must never matter */
      }
    };
    return { info: write('info'), warn: write('warn'), error: write('error'), debug: () => {} };
  }
  private set(s: UpdateState) {
    this.state = s;
    this.send(s);
  }
  private failed(e: Error) {
    const was = this.state,
      m = String(e?.message ?? e);
    const reason = /sha512|checksum|mismatch/i.test(m)
      ? 'damaged'
      : /ENOSPC/.test(m)
        ? 'disk'
        : /ENOTFOUND|ETIMEDOUT|ECONN|EAI_AGAIN|ERR_(?:INTERNET|NAME|CONNECTION|TIMED|NETWORK|PROXY|EMPTY|ADDRESS|SSL|TUNNEL)|socket|timeout/i.test(
              m,
            )
          ? 'offline'
          : 'unavailable';
    // a routine check that fails is nobody's problem
    if (was.state === 'checking' && this.quiet) return this.set({ state: 'idle' });
    this.set({
      state: 'error',
      reason,
      at: Date.now(),
      ...(was.state === 'downloading' ? { version: was.version } : {}),
    });
  }
  async check(quiet = false) {
    if (['checking', 'downloading', 'ready'].includes(this.state.state)) return;
    if (quiet && this.state.state === 'available') return;
    if (!app.isPackaged && !autoUpdater.forceDevUpdateConfig) {
      if (!quiet) this.set({ state: 'error', reason: 'unavailable', at: Date.now() });
      return;
    }
    this.quiet = quiet;
    this.set({ state: 'checking' });
    await autoUpdater.checkForUpdates().catch(async e => {
      if (this.state.state !== 'checking') return;
      if (!this.nextFeed(e)) return this.failed(e);
      await autoUpdater.checkForUpdates().catch(e2 => {
        if (this.state.state === 'checking') this.failed(e2);
      });
    });
  }
  /** The next place to look, when the one in use did not answer or broke off. False when there is none left. */
  private nextFeed(e: unknown) {
    if (this.feed + 1 >= this.feeds.length) return false;
    this.log().warn(
      `${this.feeds[this.feed]} failed (${String((e as Error)?.message ?? e).slice(0, 200)}), trying ${this.feeds[this.feed + 1]}`,
    );
    autoUpdater.setFeedURL({ provider: 'generic', url: this.feeds[++this.feed] });
    return true;
  }
  auto(on: boolean) {
    clearTimeout(this.timer);
    if (!on) return;
    const next = (ms: number) => {
      this.timer = setTimeout(() => {
        void this.check(true);
        next(EVERY);
      }, ms);
    };
    next(FIRST_CHECK);
  }
  async download() {
    const s = this.state;
    if (s.state === 'error' && s.version) {
      // try the same version again after a broken download
      this.set({ state: 'idle' });
      await this.check();
    }
    if (this.state.state !== 'available') return;
    this.speed = [];
    this.set({ ...this.state, state: 'downloading', percent: 0, bps: 0, got: 0 });
    await autoUpdater.downloadUpdate().catch(async e => {
      if (this.state.state !== 'downloading') return;
      // a damaged file is no question of where it came from; anything else may go better from the other place
      if (/sha512|checksum|ENOSPC/i.test(String((e as Error)?.message ?? e)) || !this.nextFeed(e))
        return this.failed(e);
      const s = this.state;
      try {
        await autoUpdater.checkForUpdates();
        this.set({ ...s });
        await autoUpdater.downloadUpdate();
      } catch (e2) {
        const now: string = this.state.state; // the check in between may have set it to 'available'
        if (now === 'downloading' || now === 'available') this.failed(e2 as Error);
      }
    });
  }
  get ready() {
    return this.state.state === 'ready';
  }
  /** Runs the installer silently in the folder the app is in. Call only when the AI servers have ended. */
  install(reopen: boolean) {
    autoUpdater.quitAndInstall(true, reopen);
  }
}
