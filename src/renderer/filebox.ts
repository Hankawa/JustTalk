// The files of this computer or browser (net/files.ts): what I sent and what I received, under their hash in `blobs('files')`.
// Kept while a message still mentions them; beyond the cap the oldest go first, and can be asked for again from whoever still has them.
import { jt } from './engine-client.ts';
import {
  DROP_DAYS,
  FileError,
  hashBlob,
  hashBytes,
  MAX_DROP,
  MAX_FILE,
  readFileRef,
  seal,
  unseal,
  type FileRef,
  type FileShare,
} from '../net/files.ts';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

const SLICE = 4 << 20;
const PIECE = 56 * 1024; // server/drop.ts
/** files kept at most, together: more on a desktop than in a browser, which may also be a phone */
export const FILES_CAP = (jt.web ? 600 : 3000) * 1024 * 1024;
/** what arrives by itself, without anybody opening it: small things, so that they stay readable when their sender is away */
export const AUTO_BYTES = 8 * 1024 * 1024;

export type FileProgress = number | 'failed' | 'up';
export interface FileBoxIo {
  share: FileShare;
  /** where files can wait on our server, if it may be asked at all: its base address */
  dropBase(): Promise<string | undefined>;
  changed(h: string, p: FileProgress | undefined): void;
}
export class FileBox {
  private io: FileBoxIo;
  private have = new Map<string, number>();
  private busy = new Map<string, Promise<boolean>>();
  constructor(io: FileBoxIo) {
    this.io = io;
  }
  async load() {
    for (const b of await jt.blobs.list('files').catch(() => []))
      if (/^[0-9a-f]{64}$/.test(b.name)) this.have.set(b.name, b.at);
      // pieces of a file that never finished, from an earlier start
      else if (b.name.endsWith('.part')) void jt.blobs.drop('files', [b.name]);
  }
  has(h: string) {
    return this.have.has(h);
  }
  /** A file the person chose, kept under its hash so that it can be handed out while the original moves or changes. */
  async add(f: Blob, name: string): Promise<FileRef> {
    if (f.size > MAX_FILE) throw new FileError('too-large');
    const h = await hashBlob(f);
    if (!this.have.has(h)) {
      for (let i = 0; i < f.size || i === 0; i += SLICE)
        await jt.blobs.put('files', h + '.part', new Uint8Array(await f.slice(i, i + SLICE).arrayBuffer()), i > 0);
      await jt.blobs.move('files', h + '.part', h);
      this.have.set(h, Date.now());
    }
    return readFileRef({ h, n: name, s: f.size, m: f.type || undefined })!;
  }
  /** Bytes made here (a bundle of diagnostics), kept like a chosen file. */
  addBytes(b: Uint8Array, name: string, type?: string) {
    return this.add(new Blob([b as Uint8Array<ArrayBuffer>], type ? { type } : {}), name);
  }
  read(h: string, a: number, b: number) {
    return this.have.has(h) ? jt.blobs.read('files', h, a, b) : Promise.resolve(undefined);
  }
  // ---- the server, for somebody who is offline ------------------------------------------------------------------------------------
  /** Puts the file, sealed, on our server; the key goes only into the message. */
  async upload(h: string): Promise<{ u: string; k: string } | undefined> {
    const base = await this.io.dropBase(),
      b = base && this.have.has(h) ? await jt.blobs.read('files', h) : undefined;
    if (!base || !b || b.length > MAX_DROP) return undefined;
    this.io.changed(h, 'up');
    try {
      const { data, key } = await seal(b),
        r = await fetch(`${base}api/drop?s=${data.length}`, { method: 'POST', signal: AbortSignal.timeout(15000) });
      if (!r.ok) return undefined;
      const { id, w } = await r.json(),
        n = Math.ceil(data.length / PIECE);
      let next = 0;
      const one = async () => {
        while (next < n) {
          const i = next++;
          for (let tries = 0; ; tries++) {
            const x = await fetch(`${base}api/drop/${id}/${i}`, {
              method: 'POST',
              headers: { 'x-drop': w, 'content-type': 'application/octet-stream' },
              body: data.subarray(i * PIECE, (i + 1) * PIECE) as Uint8Array<ArrayBuffer>,
              signal: AbortSignal.timeout(60000),
            }).catch(() => undefined);
            if (x?.ok) break;
            if (tries >= 3) throw new FileError('upload');
            await new Promise(r => setTimeout(r, 1000 * (tries + 1)));
          }
        }
      };
      await Promise.all([one(), one(), one(), one()]);
      return { u: id, k: key };
    } catch {
      return undefined;
    } finally {
      this.io.changed(h, undefined);
    }
  }
  private async download(f: FileRef): Promise<Uint8Array | undefined> {
    const base = await this.io.dropBase();
    if (!base || !f.u || !f.k) return undefined;
    const r = await fetch(`${base}api/drop/${f.u}`, { signal: AbortSignal.timeout(300_000) }).catch(() => undefined);
    if (!r?.ok) return undefined;
    try {
      return await unseal(new Uint8Array(await r.arrayBuffer()), f.k);
    } catch {
      return undefined;
    }
  }
  // ---- getting a file ---------------------------------------------------------------------------------------------------------------
  /** From whoever of `from` has it, directly; else from the server, where it waits or where one of them puts it. Once at a time per file. */
  get(f: FileRef, from: string[], proof?: string): Promise<boolean> {
    if (this.have.has(f.h)) return Promise.resolve(true);
    let p = this.busy.get(f.h);
    if (!p) {
      p = this.fetch(f, from, proof).finally(() => this.busy.delete(f.h));
      this.busy.set(f.h, p);
    }
    return p;
  }
  private async fetch(f: FileRef, from: string[], proof?: string): Promise<boolean> {
    this.io.changed(f.h, 0);
    // waiting on the server already: nobody has to be online
    const there = f.u ? await this.download(f) : undefined;
    if (there && (await this.keep(f, there))) return true;
    for (const who of from.slice(0, 4)) {
      const ac = new AbortController(),
        h = sha256.create();
      let got = 0,
        tick = 0;
      try {
        for await (const b of this.io.share.fetch(who, f, ac.signal, proof)) {
          await jt.blobs.put('files', f.h + '.part', b, got > 0);
          h.update(b);
          got += b.length;
          if (Date.now() - tick > 250) {
            tick = Date.now();
            this.io.changed(f.h, got / Math.max(1, f.s));
          }
        }
        if (got === f.s && bytesToHex(h.digest()) === f.h) {
          await jt.blobs.move('files', f.h + '.part', f.h);
          this.have.set(f.h, Date.now());
          this.io.changed(f.h, undefined);
          return true;
        }
      } catch (e) {
        ac.abort();
        // they have it but we cannot reach each other: they may put it on the server for us
        if (e instanceof FileError && e.message === 'no-link' && f.s <= MAX_DROP && (await this.io.dropBase())) {
          const r = await this.io.share.viaServer(who, f.h, proof);
          const b = r && (await this.download({ ...f, ...r }));
          if (b && (await this.keep(f, b))) return true;
        }
      }
      await jt.blobs.drop('files', [f.h + '.part']).catch(() => {});
    }
    this.io.changed(f.h, 'failed');
    return false;
  }
  private async keep(f: FileRef, b: Uint8Array) {
    if (b.length !== f.s || hashBytes(b) !== f.h) return false;
    await jt.blobs.put('files', f.h, b);
    this.have.set(f.h, Date.now());
    this.io.changed(f.h, undefined);
    return true;
  }
  /** To the person's own folder (desktop) or downloads (browser). */
  save(f: FileRef) {
    return jt.blobs.saveAs('files', f.h, f.n, f.m);
  }
  /** Files no message mentions go; then the oldest, while all of them are over the cap. */
  async sweep(used: Set<string>) {
    const all = await jt.blobs.list('files').catch(() => []),
      gone: string[] = [];
    let sum = 0;
    for (const b of all.sort((a, b) => b.at - a.at)) {
      const h = b.name.replace(/\.part$/, '');
      if (this.busy.has(h) || Date.now() - b.at < 600e3) continue; // just picked, its message not yet written
      if (!used.has(h) || b.name.endsWith('.part') || (sum += b.size) > FILES_CAP) gone.push(b.name);
    }
    if (!gone.length) return;
    for (const n of gone) this.have.delete(n);
    await jt.blobs.drop('files', gone);
  }
}
export { DROP_DAYS };
