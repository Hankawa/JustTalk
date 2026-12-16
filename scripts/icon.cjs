// Renders resources/icon.png and resources/logo.svg: two speech bubbles in conversation, the front one with the face every JustTalk character has.
//   npx electron scripts/icon.cjs
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CORAL = '#ff8a63';
const MINT = '#5fd0b5';
const INK = '#2a1f3d';
// A bubble is a circle whose lower corner stays a corner; the app draws people the same way.
const bubble = (x, y, r, tail) => {
  const c = r * 0.18; // remaining roundness of the corner
  return tail === 'left'
    ? `M${x} ${y - r}a${r} ${r} 0 0 1 0 ${2 * r}h${-(r - c)}a${c} ${c} 0 0 1 ${-c} ${-c}v${-(r - c)}a${r} ${r} 0 0 1 ${r} ${-r}z`
    : `M${x} ${y - r}a${r} ${r} 0 0 0 0 ${2 * r}h${r - c}a${c} ${c} 0 0 0 ${c} ${-c}v${-(r - c)}a${r} ${r} 0 0 0 ${-r} ${-r}z`;
};
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<path d="${bubble(336, 196, 148, 'right')}" fill="${MINT}"/>
<path d="${bubble(206, 288, 190, 'left')}" fill="${CORAL}" stroke="#fff" stroke-width="20"/>
<g fill="${INK}"><circle cx="150" cy="262" r="26"/><circle cx="266" cy="262" r="26"/></g>
<path d="M160 344q48 50 96 0" fill="none" stroke="${INK}" stroke-width="26" stroke-linecap="round"/>
</svg>`;
fs.writeFileSync(path.join(__dirname, '../resources/logo.svg'), svg + '\n');

app.disableHardwareAcceleration();
app.setPath('userData', path.join(os.tmpdir(), 'jt-icon'));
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
        `<style>html,body{margin:0;background:transparent;overflow:hidden}svg{display:block;width:512px;height:512px}</style>${svg}`,
      ),
  );
  await new Promise(r => setTimeout(r, 500));
  let i = await w.webContents.capturePage();
  if (i.getSize().width !== 512) i = i.resize({ width: 512, height: 512, quality: 'best' });
  fs.writeFileSync(path.join(__dirname, '../resources/icon.png'), i.toPNG());
  app.exit(0);
});
