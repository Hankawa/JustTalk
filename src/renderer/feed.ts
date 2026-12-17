// The picture of a window or screen as a track, made by native/capture instead of Chromium (docs/research/10-screens.md). Desktop program only.
import type { Bridge, Source } from './engine-client.ts';

export interface Feed {
  track: MediaStreamTrack;
  /** size of the window or screen itself */ readonly w: number;
  readonly h: number;
  /** The largest size anybody needs; 0 makes no pictures at all. */
  want(w: number, h: number, fps: number): void;
  close(): void;
}
const FIRST = 2500;
/** Nothing when it doesn't work on this computer; then Chromium does it. `ended`: the window was closed. */
export async function feedOf(jt: Bridge, src: Source, ended: () => void): Promise<Feed | undefined> {
  const Gen = (globalThis as any).MediaStreamTrackGenerator;
  if (!jt.screenPictures || !Gen) return undefined;
  const port = await new Promise<MessagePort | undefined>(ok => {
    const t = setTimeout(() => done(undefined), FIRST),
      done = (p?: MessagePort) => {
        clearTimeout(t);
        removeEventListener('message', f);
        ok(p);
      },
      f = (e: MessageEvent) => {
        if (e.source === window && e.data === 'jt:pictures-port') done(e.ports[0]);
      };
    addEventListener('message', f);
    void jt.screenPictures!(src.id).then(
      y => y || done(undefined),
      () => done(undefined),
    );
  });
  if (!port) return undefined;
  const track = new Gen({ kind: 'video' }) as MediaStreamTrack & { writable: WritableStream<VideoFrame> },
    out = track.writable.getWriter(),
    size = { w: 0, h: 0 };
  let live = true,
    first: (ok: boolean) => void;
  const seen = new Promise<boolean>(r => (first = r));
  port.onmessage = e => {
    const m = e.data;
    if (m.end !== undefined) {
      first(false);
      if (live) ended();
      return;
    }
    size.w = m.sw;
    size.h = m.sh;
    first(true);
    const f = new VideoFrame(m.data, {
      format: 'NV12',
      codedWidth: m.w,
      codedHeight: m.h,
      timestamp: Math.round(m.t * 1000),
      colorSpace: { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false },
    });
    void out.write(f).catch(() => f.close());
    port.postMessage('got');
  };
  const want = (w: number, h: number, fps: number) => port.postMessage([Math.ceil(w), Math.ceil(h), fps]),
    close = () => {
      live = false;
      port.close();
      track.stop();
      void out.close().catch(() => {});
    };
  want(320, 180, 10);
  if (!(await Promise.race([seen, new Promise<boolean>(r => setTimeout(() => r(false), FIRST))]))) {
    close();
    return undefined;
  }
  want(0, 0, 0);
  return {
    track,
    want,
    close,
    get w() {
      return size.w;
    },
    get h() {
      return size.h;
    },
  };
}
