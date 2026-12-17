// Runs native/capture beside the program and hands its pictures to the window. A process of its own, because 60 pictures a second are up to 190 MB/s,
// which must hold up neither the window nor the engine. It exists only while something is shown.
import { spawn } from 'node:child_process';
import type { MessagePortMain } from 'electron';

const HEAD = 32,
  /** pictures under way to the window; more would only be late */ AHEAD = 2;
process.parentPort.once('message', e => {
  const { exe, args } = e.data as { exe: string; args: string[] },
    port = e.ports[0] as MessagePortMain,
    p = spawn(exe, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }),
    head = Buffer.alloc(HEAD);
  let at = 0,
    way = 0,
    why = '',
    pic: { w: number; h: number; sw: number; sh: number; t: number; data: Uint8Array } | undefined;
  const stop = () => {
    p.stdin.end();
    setTimeout(() => process.exit(0), 600);
    setTimeout(() => p.kill(), 300);
  };
  p.stdout.on('data', (d: Buffer) => {
    for (let i = 0; i < d.length;) {
      if (!pic) {
        const n = Math.min(HEAD - at, d.length - i);
        d.copy(head, at, i, i + n);
        at += n;
        i += n;
        if (at < HEAD) return;
        const w = head.readUInt32LE(4),
          h = head.readUInt32LE(8);
        if (head.toString('latin1', 0, 4) !== 'JTCF' || w > 4096 || h > 4096) return p.kill();
        pic = {
          w,
          h,
          sw: head.readUInt32LE(12),
          sh: head.readUInt32LE(16),
          t: head.readDoubleLE(24),
          data: new Uint8Array((w * h * 3) / 2),
        };
        at = 0;
      }
      const n = Math.min(pic.data.length - at, d.length - i);
      pic.data.set(d.subarray(i, i + n), at);
      at += n;
      i += n;
      if (at < pic.data.length) return;
      port.postMessage(pic);
      pic = undefined;
      at = 0;
      // the program waits while nobody reads, and then goes on with the newest picture
      if (++way >= AHEAD) p.stdout.pause();
    }
  });
  p.stderr.on('data', d => (why += String(d).slice(0, 300)));
  p.on('error', x => port.postMessage({ end: -1, why: String(x) }));
  p.on('exit', c => {
    port.postMessage({ end: c ?? -1, why });
    setTimeout(() => process.exit(0), 300);
  });
  port.on('message', m => {
    if (m.data === 'got') {
      way--;
      p.stdout.resume();
    } else if (Array.isArray(m.data)) p.stdin.write(m.data.map(Number).join(' ') + '\n');
  });
  port.on('close', stop);
  port.start();
});
