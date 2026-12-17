// Cuts a recorded take (promo/record.mjs) into the promotional video: the full version with sound and the short silent one for the README.
// Every frame shows the windows as they were at that moment of the call, and the sound is what was said and what each listener's program played,
// at the times it happened. Cuts remove waiting between scenes, never time inside a translation.
//   node --experimental-strip-types promo/compose.mjs [--take=t3] [--only=full|short] [--fps=30]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const arg = (n, d) => process.argv.find(a => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? d,
  ROOT = path.resolve(import.meta.dirname, '..'),
  LAB = path.join(ROOT, '.lab'),
  TAKE = path.join(LAB, 'promo', 'takes', arg('take', 't3')),
  FPS = +arg('fps', 30),
  only = arg('only', ''),
  take = JSON.parse(fs.readFileSync(path.join(TAKE, 'take.json'), 'utf8')),
  { LINES, TYPED, PEOPLE } = await import('./script.ts');
const who = Object.fromEntries(PEOPLE.map(p => [p.id, p])),
  pkOf = take.people,
  t0 = take.log.find(x => x.what === 'filming').at,
  at = s => t0 + s * 1000,
  said = LINES.map((_, i) => take.log.find(x => x.what === 'said' && x.line === i)),
  mark = w => take.log.find(x => x.what === w)?.at;
const colour = id => `oklch(70% 0.15 ${who[id].hue})`,
  LANGNAME = { zh: '中文', ja: '日本語', ko: '한국어' },
  ENG = { zh: 'Chinese', ja: 'Japanese', ko: 'Korean' };

// ---- the windows: their frames, and what each of them played
const win = {};
for (const id of ['lin', 'haruto', 'jiwoo']) {
  const f = JSON.parse(fs.readFileSync(path.join(TAKE, id, 'frames.json'), 'utf8'));
  win[id] = { times: f.times, sound: f.sound, dir: path.join(TAKE, id) };
}
const frameAt = (id, t) => {
  const w = win[id];
  let lo = 0,
    hi = w.times.length - 1;
  if (t <= w.times[0]) return pathToFileURL(path.join(w.dir, '0.jpg')).href;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (w.times[m] <= t) lo = m;
    else hi = m - 1;
  }
  return pathToFileURL(path.join(w.dir, `${lo}.jpg`)).href;
};
const RATE = 48000,
  decode = f => {
    const b = execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], {
      maxBuffer: 1 << 30,
    });
    return new Float32Array(b.buffer, b.byteOffset, b.length / 4);
  };
for (const id in win) win[id].pcm = decode(path.join(win[id].dir, 'sound.webm'));
// when a listener's translated voice of a line starts and ends: where its program played something after the line began
const env = (id, t) => {
  const w = win[id],
    i = Math.floor(((t - w.sound) / 1000) * RATE);
  let q = 0;
  for (let k = Math.max(0, i); k < Math.min(w.pcm.length, i + RATE / 20); k++) q += w.pcm[k] ** 2;
  return Math.sqrt(q / (RATE / 20));
};
const dub = (listener, line) => {
  const from = said[line].from,
    until = said[line + 1]?.from ?? from + 14000;
  let on, off;
  for (let t = from; t < until; t += 50)
    if (env(listener, t) > 0.01) {
      on ??= t;
      off = t + 50;
    }
  return on ? { on, off } : undefined;
};
// what the listener's program showed for a line: the translation, as it was on screen
const shown = (listener, line, T = Infinity) => {
  const pk = pkOf[LINES[line].who],
    from = said[line].from - 500,
    until = said[line + 1]?.from ?? from + 15000,
    parts = take.lines[listener].filter(l => l.who === pk && l.at >= from && l.at < until && l.out).map(l => l.out),
    d = dub(listener, line);
  if (!d || T === Infinity) return parts.join(' ');
  const k = 1 + Math.floor((parts.length - 1) * clamp((T - d.on) / Math.max(1, d.off - d.on - 600)));
  return parts.slice(0, k).join(' ');
};

// ---- small helpers for motion
const clamp = x => Math.max(0, Math.min(1, x)),
  ease = x => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2),
  fade = (t, a, b, d = 0.35) => ease(clamp((t - a) / d)) * (b === undefined ? 1 : 1 - ease(clamp((t - b) / d)));
const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const wave = (c, live, t) =>
  `<span class="wave" style="--c:${c}">${[0, 1, 2, 3, 4]
    .map(i => `<i style="height:${live ? 6 + 16 * Math.abs(Math.sin(t * 9 + i * 1.3)) : 6}px"></i>`)
    .join('')}</span>`;
const chip = (id, extra = '') =>
  `<span class="chip"><span class="dot" style="--c:${colour(id)}"></span>${esc(who[id].name)}<small>${LANGNAME[who[id].lang]}${extra}</small></span>`;
const caption = (o, t) => `<div class="cap" style="width:${o.w}px">
  <div class="who"><span class="dot" style="--c:${o.c}"></span>${o.head}${o.live !== undefined ? ' ' + wave(o.c, o.live, t) : ''}</div>
  <div class="said">${esc(o.text)}</div>${o.en ? `<div class="en">${esc(o.en)}</div>` : ''}</div>`;

// ---- scenes. Each: how long, which moment of the call it starts at (or none), and what is on screen at time t of the scene.
const DESK = { w: 880, h: Math.round((880 * 1003) / 1602) };
const PH = { h: 900 },
  phoneW = Math.round(((PH.h - 32) * 1179) / 1977) + 32;
/** what is said and heard in a stretch of the call, as captions under two windows */
function talk(t, T, spots, big = false) {
  const out = [];
  for (const [i, l] of LINES.entries()) {
    const s = said[i];
    if (!s || T < s.from - 300) continue;
    const next = said[i + 1]?.from ?? Infinity;
    if (T > next - 250) continue;
    const sp = spots[l.who];
    if (sp) {
      const o = fade(T / 1000, s.from / 1000 - 0.25);
      out.push({
        key: 'cap-s' + i,
        x: sp.x,
        y: sp.y,
        o,
        dy: (1 - o) * 14,
        z: 5,
        html: caption(
          {
            w: sp.w,
            c: colour(l.who),
            head: `${esc(who[l.who].name)} · ${ENG[who[l.who].lang]}`,
            text: l.text,
            en: '“' + l.en + '”',
            live: T >= s.from && T <= s.to,
          },
          t,
        ),
      });
    }
    for (const [lid, spot] of Object.entries(spots)) {
      if (lid === l.who || !spot.hears) continue;
      const d = dub(lid, i);
      if (!d || T < d.on - 150) continue;
      const o = fade(T / 1000, d.on / 1000 - 0.15);
      out.push({
        key: 'cap-h' + i + lid,
        x: spot.x,
        y: spot.y,
        o,
        dy: (1 - o) * 14,
        z: 5,
        html: caption(
          {
            w: spot.w,
            c: colour(lid),
            head: `${esc(who[lid].name)} hears it in ${ENG[who[lid].lang]} · in ${esc(who[l.who].name)}'s voice`,
            text: shown(lid, i, T) || '…',
            live: T >= d.on && T <= d.off,
          },
          t,
        ),
      });
    }
  }
  return out;
}
const ringOf = (id, T) => {
  for (const [i, l] of LINES.entries()) {
    const s = said[i];
    if (!s) continue;
    if (l.who === id && T >= s.from && T <= s.to) return colour(id);
    for (const lid of ['lin', 'haruto', 'jiwoo'])
      if (lid === id && lid !== l.who) {
        const d = dub(lid, i);
        if (d && T >= d.on && T <= d.off) return colour(id);
      }
  }
  return undefined;
};
const head = (key, x, y, w, title, small, o = 1) => ({
  key,
  x,
  y,
  w,
  o,
  z: 4,
  html: `<div class="head">${title}${small ? `<small>${small}</small>` : ''}</div>`,
});
const phone = (T, x, y, o = 1, ring) => ({
  key: 'phone',
  kind: 'phone',
  x,
  y,
  w: phoneW,
  h: PH.h,
  src: frameAt('jiwoo', T),
  o,
  ring,
});
const desk = (key, id, T, x, y, w, o = 1) => ({
  key,
  kind: 'win',
  x,
  y,
  w,
  h: Math.round((w * 1003) / 1602),
  src: frameAt(id, T),
  o,
  ring: ringOf(id, T),
});

function title(t, d, short) {
  const o = fade(t, 0.1, d - 0.45, 0.45);
  return [
    {
      key: 'title',
      x: 0,
      y: 330,
      w: 1920,
      o,
      dy: (1 - o) * 20,
      html: `<div class="title"><img src="${pathToFileURL(path.join(ROOT, 'resources', 'logo.svg')).href}"><h1>JustChat</h1><p>${
        short ? 'Talk in your language. Hear theirs.' : 'Talk in your language. Hear theirs — in their own voice.'
      }</p></div>`,
    },
  ];
}
function duo(t, T, d, big) {
  const o = fade(t, 0, d - 0.3, 0.3);
  return [
    { ...desk('w-lin', 'lin', T, 60, 132, DESK.w), o },
    { ...desk('w-haruto', 'haruto', T, 980, 132, DESK.w), o },
    { key: 'c-lin', x: 60, y: 62, o, html: chip('lin', ' · has JustChat with AI models') },
    { key: 'c-haruto', x: 980, y: 62, o, html: chip('haruto', ' · JustChat, no AI models') },
    ...talk(
      t,
      T,
      { lin: { x: 60, y: 724, w: DESK.w, hears: true }, haruto: { x: 980, y: 724, w: DESK.w, hears: true } },
      big,
    ).map(l => ({
      ...l,
      o: (l.o ?? 1) * o,
    })),
  ];
}
function joining(t, T, d, short) {
  const o = fade(t, 0, d - 0.3, 0.3),
    steps = [
      [mark('link opened'), 'Opens the link'],
      [mark('link opened') + 1800, 'Types a name'],
      [mark('jiwoo in'), 'Is in the voice channel'],
    ];
  return [
    head(
      'h-join',
      150,
      260,
      900,
      'A new friend joins<br>from a link.',
      short
        ? 'Nothing to install, no account, no models.'
        : 'Nothing to install, no account, no AI models.<br>지우 opens the link on her phone and types her name.',
      o,
    ),
    ...steps.map(([s, label], i) => {
      const so = fade(T / 1000, s / 1000) * o;
      return {
        key: 'step' + i,
        x: 150,
        y: 560 + i * 78,
        o: so,
        dx: (1 - so) * -20,
        html: `<span class="chip"><span class="dot" style="--c:${colour('jiwoo')}"></span>${label}</span>`,
      };
    }),
    phone(T, 1220, 90, o),
  ];
}
// where the labels are in the recorded frames, to point at them (measured on the take's frames)
const LABEL = { phone: { x: 735, y: 560, w: 420, h: 150 }, desk: { x: 900, y: 315, w: 240, h: 46 } };
function sharing(t, T, d) {
  const o = fade(t, 0, d - 0.3, 0.3),
    k = (PH.h - 32) / 1977,
    px = 1220 + 16,
    py = 90 + 16,
    b = LABEL.phone;
  return [
    head(
      'h-share',
      150,
      300,
      900,
      'Her phone has<br>no AI models.',
      '小林’s computer translates for everyone in the call — and the call says whose computer it is.',
      o,
    ),
    phone(T, 1220, 90, o),
    {
      key: 'box',
      x: px + b.x * k - 8,
      y: py + b.y * k - 8,
      w: b.w * k + 16,
      h: b.h * k + 16,
      o: o * fade(t, 0.5),
      z: 6,
      html: '<div class="box" style="width:100%;height:100%;box-sizing:border-box"></div>',
    },
  ];
}
function deskPhone(t, T, d, id, extra = [], captions = true) {
  const o = fade(t, 0, d - 0.3, 0.3),
    w = 1040;
  return [
    { ...desk('w-' + id, id, T, 70, 120, w), o },
    {
      key: 'c-' + id,
      x: 70,
      y: 50,
      o,
      html: chip(id, id === 'lin' ? ' · translates for everyone' : ' · no AI models'),
    },
    { key: 'c-jiwoo', x: 1220, y: 30, o, html: chip('jiwoo', ' · phone, no app') },
    { ...phone(T, 1220, 100, o, ringOf('jiwoo', T)), h: PH.h - 20 },
    ...(captions
      ? talk(t, T, { [id]: { x: 70, y: 800, w: 500, hears: true }, jiwoo: { x: 600, y: 800, w: 510, hears: true } })
      : []
    ).map(l => ({
      ...l,
      o: (l.o ?? 1) * o,
    })),
    ...extra.map(l => ({ ...l, o: (l.o ?? 1) * o })),
  ];
}
function typed(t, T, d) {
  const typedAt = mark('typed');
  return deskPhone(
    t,
    T,
    d,
    'lin',
    [
      head(
        'h-typed',
        70,
        830,
        1060,
        'Typed messages are translated too.',
        `“${esc(TYPED.text)}” — ${esc(TYPED.en)}`,
        fade(T / 1000, typedAt / 1000 + 0.6),
      ),
    ],
    false,
  );
}
function features(t, T, d) {
  const o = fade(t, 0, d - 0.3, 0.3),
    z = 1 + 0.03 * (t / d);
  return [
    { ...desk('w-lin-f', 'lin', T, 70, 170, 1160), o, s: z, origin: 'left top', ring: undefined },
    head('h-f', 1330, 170, 540, 'A complete chat app.', '', o),
    {
      key: 'list',
      x: 1330,
      y: 300,
      o,
      html: `<div class="list">${[
        'Friends & direct messages',
        'Groups, text & voice channels',
        'Screen sharing',
        'Windows app & any browser',
        'Messages wait for offline friends',
      ]
        .map((x, i) => `<div style="opacity:${fade(t, 0.2 + i * 0.25)}"><span>●</span>${x}</div>`)
        .join('')}</div>`,
    },
  ];
}
function end(t, d, short) {
  const o = fade(t, 0.05, d + 1);
  return [
    {
      key: 'end',
      x: 0,
      y: short ? 300 : 250,
      w: 1920,
      o,
      html: `<div class="title"><img src="${pathToFileURL(path.join(ROOT, 'resources', 'logo.svg')).href}"><h1>JustChat</h1>
        <p>${short ? 'Translation runs on the computers in your call.' : 'Translation runs on the computers in your call — yours or a friend’s.<br>No account. Free and open source.'}</p>
        <p class="url" style="margin-top:34px">justchat.party</p></div>`,
    },
    {
      key: 'foot',
      x: 0,
      y: 1010,
      w: 1920,
      o,
      html: `<div class="foot" style="text-align:center">Characters and voices in this video are synthetic. Speech recognition, translation and dubbing ran live on one PC.</div>`,
    },
  ];
}

// ---- the two versions, cut at the moments of the take
const span = (from, to) => ({ from, d: +((to - from) / 1000).toFixed(2) }),
  dubEnd = (l, i) => dub(l, i)?.off ?? said[i].to + 3000,
  scene = (o, f) => ({ ...o, f: (t, T) => f(t, T, o.d) });
const FULL = [
  { d: 3.6, f: t => title(t, 3.6) },
  scene(span(said[0].from - 900, dubEnd('haruto', 2) + 900), (t, T, d) => duo(t, T, d)),
  scene(span(mark('link opened') - 500, mark('jiwoo in') + 2200), (t, T, d) => joining(t, T, d)),
  scene({ from: mark('jiwoo in') + 2000, d: 4.4, still: true }, (t, T, d) => sharing(t, T, d)),
  scene(span(said[3].from - 700, dubEnd('lin', 3) + 900), (t, T, d) => deskPhone(t, T, d, 'lin')),
  scene(span(said[4].from - 600, dubEnd('jiwoo', 4) + 900), (t, T, d) => deskPhone(t, T, d, 'haruto')),
  scene(span(said[5].from - 600, dubEnd('jiwoo', 5) + 1100), (t, T, d) => deskPhone(t, T, d, 'lin')),
  scene(span(mark('typed') - 600, mark('typed') + 5800), (t, T, d) => typed(t, T, d)),
  scene({ from: mark('typed') + 6000, d: 4.8, still: true }, (t, T, d) => features(t, T, d)),
  { d: 6.0, f: t => end(t, 6.0) },
];
const SHORT = [
  { d: 2.2, f: t => title(t, 2.2, true) },
  scene(span(said[0].from - 700, dubEnd('haruto', 0) + 900), (t, T, d) => duo(t, T, d, true)),
  scene(span(mark('link opened') + 400, mark('jiwoo in') + 700), (t, T, d) => joining(t, T, d, true)),
  scene({ from: mark('jiwoo in') + 2000, d: 3.0, still: true }, (t, T, d) => sharing(t, T, d)),
  { d: 2.8, f: t => end(t, 2.8, true) },
];

async function make(name, cuts, sound) {
  const out = path.join(LAB, 'promo', `${name}.mp4`),
    total = cuts.reduce((n, c) => n + c.d, 0),
    frames = Math.round(total * FPS);
  // the sound: originals from the speakers' microphones and what the listeners' programs played, where they happened
  let audio;
  if (sound) {
    const mix = new Float32Array(Math.ceil(total * RATE)),
      add = (pcm, srcStart, dstStart, n, g = 1) => {
        for (let k = 0; k < n; k++) {
          const v = pcm[srcStart + k];
          if (v !== undefined && dstStart + k < mix.length && dstStart + k >= 0) mix[dstStart + k] += v * g;
        }
      };
    let pos = 0;
    for (const c of cuts) {
      if (c.from && !c.still) {
        for (const [i, l] of LINES.entries()) {
          const sd = said[i];
          if (!sd || sd.from < c.from || sd.from > c.from + c.d * 1000) continue;
          const clip = decode(path.join(LAB, 'promo', `${l.who}-${i + 1}.wav`));
          add(
            clip,
            0,
            Math.round((pos + (sd.from - c.from) / 1000) * RATE),
            Math.min(clip.length, Math.round(((c.from + c.d * 1000 - sd.from) / 1000) * RATE)),
          );
          // the listener shown in this scene whose translation is heard
          for (const lid of c.hear?.[i] ?? []) {
            const d = dub(lid, i);
            if (!d) continue;
            const w = win[lid],
              a = d.on - 120,
              b = Math.min(d.off + 300, c.from + c.d * 1000);
            add(
              w.pcm,
              Math.round(((a - w.sound) / 1000) * RATE),
              Math.round((pos + (a - c.from) / 1000) * RATE),
              Math.round(((b - a) / 1000) * RATE),
            );
          }
        }
      }
      pos += c.d;
    }
    // a quiet bed of four slow chords, made here (no music of anybody else), stepping back whenever somebody speaks
    {
      const chords = [
          [130.81, 164.81, 196.0, 246.94],
          [110.0, 130.81, 164.81, 246.94],
          [87.31, 220.0, 261.63, 329.63],
          [98.0, 246.94, 293.66, 329.63],
        ],
        bar = 4.8,
        n = mix.length,
        speech = new Float32Array(n);
      let e = 0;
      for (let k = 0; k < n; k++) {
        e = Math.max(Math.abs(mix[k]), e * 0.99993);
        speech[k] = e;
      }
      for (let k = n - 2; k >= 0; k--) speech[k] = Math.max(speech[k], speech[k + 1] * 0.99995);
      for (let k = 0; k < n; k++) {
        const t = k / RATE,
          i = Math.floor(t / bar),
          f = (t % bar) / bar,
          voice = c =>
            c.reduce(
              (v, hz, j) =>
                v +
                Math.sin(2 * Math.PI * hz * t + j) * 0.6 +
                Math.sin(2 * Math.PI * hz * 1.003 * t) * 0.25 +
                Math.sin(2 * Math.PI * hz * 2 * t + j * 2) * 0.12,
              0,
            ) / c.length,
          x =
            f < 0.2
              ? voice(chords[(i + 3) % 4]) * (1 - f / 0.2) + voice(chords[i % 4]) * (f / 0.2)
              : voice(chords[i % 4]),
          duck = 1 - 0.8 * Math.min(1, speech[k] / 0.06),
          edge = Math.min(1, t / 1.5, (n / RATE - t) / 2.5);
        mix[k] += x * 0.035 * duck * Math.max(0, edge);
      }
    }
    let peak = 0;
    for (const v of mix) peak = Math.max(peak, Math.abs(v));
    const g = peak > 0.9 ? 0.9 / peak : 1,
      wav = Buffer.alloc(44 + mix.length * 2);
    wav.write('RIFF', 0);
    wav.writeUInt32LE(36 + mix.length * 2, 4);
    wav.write('WAVEfmt ', 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(RATE, 24);
    wav.writeUInt32LE(RATE * 2, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write('data', 36);
    wav.writeUInt32LE(mix.length * 2, 40);
    for (let k = 0; k < mix.length; k++)
      wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, mix[k] * g)) * 32767), 44 + k * 2);
    audio = path.join(LAB, 'promo', `${name}.wav`);
    fs.writeFileSync(audio, wav);
  }
  const ff = spawn(
    'ffmpeg',
    [
      '-y',
      '-v',
      'error',
      '-f',
      'image2pipe',
      '-framerate',
      String(FPS),
      '-c:v',
      'mjpeg',
      '-i',
      '-',
      ...(audio ? ['-i', audio] : []),
      '-c:v',
      'libx264',
      '-preset',
      'slow',
      '-crf',
      sound ? '18' : '23',
      '-pix_fmt',
      'yuv420p',
      ...(sound ? [] : ['-vf', 'scale=1600:900:flags=lanczos']),
      '-movflags',
      '+faststart',
      ...(audio ? ['-c:a', 'aac', '-b:a', '192k', '-shortest'] : ['-an']),
      out,
    ],
    { stdio: ['pipe', 'inherit', 'inherit'] },
  );
  const browser = await chromium.launch({ channel: 'msedge' }),
    page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.goto(pathToFileURL(path.join(ROOT, 'promo', 'stage.html')).href);
  for (let n = 0; n < frames; n++) {
    let t = n / FPS,
      c = cuts[0];
    for (c of cuts) {
      if (t < c.d) break;
      t -= c.d;
    }
    const T = c.from ? c.from + (c.still ? 0 : t * 1000) : 0;
    await page.evaluate(scene => window.render(scene), c.f(t, T));
    const jpg = await page.screenshot({ type: 'jpeg', quality: 94 });
    if (!ff.stdin.write(jpg)) await new Promise(ok => ff.stdin.once('drain', ok));
    if (n % (FPS * 5) === 0) console.log(name, (n / FPS).toFixed(0) + ' s of ' + total.toFixed(0));
  }
  ff.stdin.end();
  await new Promise(ok => ff.on('close', ok));
  await browser.close();
  console.log(name, out, (fs.statSync(out).size / 1048576).toFixed(1) + ' MB');
}
// which listener's translation is heard in each scene, per line (the one on screen)
FULL[1].hear = { 0: ['haruto'], 1: ['lin'], 2: ['haruto'] };
FULL[4].hear = { 3: ['lin'] };
FULL[5].hear = { 4: ['jiwoo'] };
FULL[6].hear = { 5: ['jiwoo'] };
// --stills=4,12,33: single frames of the full version, to look at the layout
if (arg('stills')) {
  const browser = await chromium.launch({ channel: 'msedge' }),
    page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.goto(pathToFileURL(path.join(ROOT, 'promo', 'stage.html')).href);
  for (const v of arg('stills').split(',').map(Number)) {
    let t = v,
      c = FULL[0];
    for (c of FULL) {
      if (t < c.d) break;
      t -= c.d;
    }
    const T = c.from ? c.from + (c.still ? 0 : t * 1000) : 0;
    await page.evaluate(scene => window.render(scene), c.f(t, T));
    await page.screenshot({ path: path.join(LAB, 'promo', `still-${v}.png`) });
  }
  await browser.close();
  process.exit(0);
}
if (only !== 'short') await make('JustChat-promo', FULL, true);
if (only !== 'full') await make('JustChat-promo-short', SHORT, false);
process.exit(0);
