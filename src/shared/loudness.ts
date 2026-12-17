/** Is there sound, compared with how loud this person is and how noisy the room? The speech detector goes on saying "speech" for 180 ms after the last sound,
 *  and for a second in every tenth sentence. Nobody should wait for that. */
export class Loudness {
  private peak = 0;
  private floor = 0.01;
  of(f: Float32Array): boolean {
    let s = 0;
    for (let i = 0; i < f.length; i++) s += f[i] * f[i];
    const v = Math.sqrt(s / f.length);
    this.floor = v < this.floor ? v : Math.min(0.02, this.floor * 1.006 + 1e-6); // follows a fan within seconds
    this.peak = Math.max(v, this.peak * 0.985); // forgets a shout within two seconds
    if (this.peak < this.floor * 25) return true; // a soft voice in a noisy room: only the detector can tell
    return v > Math.max(this.peak * 0.05, 0.0012);
  }
}
