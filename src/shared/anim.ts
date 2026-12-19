// Is a picture moving? GIF, animated WebP and APNG are kept as they are when they move: drawing them anew would keep only the first frame. (0.6.6)

/** From the first bytes of the file (a few hundred KB are plenty). */
export function animated(b: Uint8Array): boolean {
  const at = (i: number, s: string) => [...s].every((c, j) => b[i + j] === c.charCodeAt(0));
  // GIF: more than one picture, each after a graphic control extension (21 F9 04) or an image descriptor
  if (at(0, 'GIF8')) {
    let n = 0;
    for (let i = 13; i < b.length - 3; i++)
      if (b[i] === 0x21 && b[i + 1] === 0xf9 && b[i + 2] === 0x04 && ++n > 1) return true;
    return false;
  }
  // WebP: the extended header says "animation", or an ANIM chunk is there
  if (at(0, 'RIFF') && at(8, 'WEBP')) {
    if (at(12, 'VP8X') && b[20] & 0x02) return true;
    for (let i = 12; i < Math.min(b.length - 4, 4096); i++) if (at(i, 'ANIM')) return true;
    return false;
  }
  // PNG: an acTL chunk before the first IDAT makes it APNG
  if (b[0] === 0x89 && at(1, 'PNG')) {
    for (let i = 8; i + 8 <= b.length;) {
      const len = (b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3];
      if (at(i + 4, 'acTL')) return true;
      if (at(i + 4, 'IDAT') || len < 0) return false;
      i += 12 + len;
    }
  }
  return false;
}
/** The type to give a moving picture whose file did not say (an .apng may come as image/png or as nothing). */
export function pictureType(b: Uint8Array, given = ''): string {
  if (given.startsWith('image/')) return given;
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif';
  if (b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png';
  return given;
}
