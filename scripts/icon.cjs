// Renders resources/icon.png: four voices, one waveform.   npx electron scripts/icon.cjs
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const bars = [
  [12, 150, 176],
  [84, 262, 284],
  [228, 374, 224],
  [300, 486, 128],
]
  .map(
    ([h, x, len]) =>
      `<rect x="${x - 112}" y="${256 - len / 2}" width="64" height="${len}" rx="32" fill="oklch(78% .13 ${h})"/>`,
  )
  .join('');
app.disableHardwareAcceleration();
app.setPath('userData', path.join(require('os').tmpdir(), 'jt-icon'));
app.whenReady().then(async () => {
  const w = new BrowserWindow({
    width: 512,
    height: 512,
    show: false,
    frame: false,
    transparent: true,
    webPreferences: { offscreen: true },
  });
  await w.loadURL(
    'data:text/html,' +
      encodeURIComponent(
        `<body style="margin:0;background:transparent"><svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" rx="116" fill="#17262b"/><g transform="translate(18 0)">${bars}</g></svg>`,
      ),
  );
  await new Promise(r => setTimeout(r, 500));
  let i = await w.webContents.capturePage();
  if (i.getSize().width !== 512) i = i.resize({ width: 512, height: 512, quality: 'best' });
  fs.writeFileSync(path.join(__dirname, '../resources/icon.png'), i.toPNG());
  app.exit(0);
});
