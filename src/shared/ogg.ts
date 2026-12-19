// Opus packets in an Ogg file (RFC 7845), as ordinary players and ffmpeg read it. The packets come from the browser's own encoder (WebCodecs
// AudioEncoder); this only frames them. Used for the voices this computer synthesises, kept in diagnostics (renderer/diag.ts): raw PCM would be
// about 170 MB an hour per language, Opus at 24 kbit/s about 11.
const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n << 24;
    for (let k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1;
    t[n] = c >>> 0;
  }
  return t;
})();
/** The CRC of Ogg pages: polynomial 0x04c11db7, not reflected, starting at 0. */
export function oggCrc(b: Uint8Array): number {
  let c = 0;
  for (let i = 0; i < b.length; i++) c = ((c << 8) ^ TABLE[((c >>> 24) ^ b[i]) & 0xff]) >>> 0;
  return c >>> 0;
}
/** One page: `granule` is the position in 48 kHz samples after its last packet; -1 when no packet ends on it. */
export function oggPage(
  packets: Uint8Array[],
  o: { serial: number; seq: number; granule: number; first?: boolean; last?: boolean },
): Uint8Array {
  const lace: number[] = [];
  for (const p of packets) {
    let n = p.length;
    while (n >= 255) {
      lace.push(255);
      n -= 255;
    }
    lace.push(n);
  }
  if (lace.length > 255) throw new Error('too many packets for one page');
  const body = packets.reduce((s, p) => s + p.length, 0),
    page = new Uint8Array(27 + lace.length + body),
    v = new DataView(page.buffer);
  page.set([0x4f, 0x67, 0x67, 0x53]); // OggS
  page[5] = (o.first ? 2 : 0) | (o.last ? 4 : 0);
  const g = BigInt.asUintN(64, BigInt(o.granule));
  v.setBigUint64(6, g, true);
  v.setUint32(14, o.serial, true);
  v.setUint32(18, o.seq, true);
  page[26] = lace.length;
  page.set(lace, 27);
  let at = 27 + lace.length;
  for (const p of packets) {
    page.set(p, at);
    at += p.length;
  }
  v.setUint32(22, oggCrc(page), true);
  return page;
}
/** The two pages every Ogg Opus file begins with: OpusHead and OpusTags. */
export function opusHead(serial: number, rate: number, preSkip = 312): Uint8Array {
  const head = new Uint8Array(19),
    h = new DataView(head.buffer);
  head.set(new TextEncoder().encode('OpusHead'));
  head[8] = 1; // version
  head[9] = 1; // mono
  h.setUint16(10, preSkip, true);
  h.setUint32(12, rate, true);
  const vendor = new TextEncoder().encode('JustChat'),
    tags = new Uint8Array(8 + 4 + vendor.length + 4),
    t = new DataView(tags.buffer);
  tags.set(new TextEncoder().encode('OpusTags'));
  t.setUint32(8, vendor.length, true);
  tags.set(vendor, 12);
  const a = oggPage([head], { serial, seq: 0, granule: 0, first: true }),
    b = oggPage([tags], { serial, seq: 1, granule: 0 }),
    out = new Uint8Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
}
