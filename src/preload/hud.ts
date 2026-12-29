import { contextBridge, ipcRenderer } from 'electron';
// The overlay windows (shared/hud.ts): frames in, size and the interactive layer's requests out. No app bridge, keys or files here.
const on = (c: string) => (fn: (x: unknown) => void) => {
  const h = (_: unknown, x: unknown) => fn(x);
  ipcRenderer.on(c, h);
  return () => ipcRenderer.off(c, h);
};
contextBridge.exposeInMainWorld('hud', {
  frame: on('frame'),
  act: (a: unknown) => ipcRenderer.send('hud:act', a),
  size: (w: number, h: number) => ipcRenderer.send('hud:size', { w, h }),
});
