import { contextBridge, ipcRenderer } from 'electron';
ipcRenderer.on('engine-port', e => window.postMessage('jt:engine-port', '*', e.ports)); // a MessagePort can only reach the page this way
const call =
  (c: string) =>
  (...a: unknown[]) =>
    ipcRenderer.invoke(c, ...a);
const on = (c: string) => (f: (d: any) => void) => {
  const h = (_e: unknown, d: any) => f(d);
  ipcRenderer.on(c, h);
  return () => ipcRenderer.off(c, h);
};
contextBridge.exposeInMainWorld('jt', {
  load: call('store:all'),
  save: call('store:set'),
  info: call('app:info'),
  linkTaken: call('app:linkTaken'),
  openExternal: call('app:openExternal'),
  pickModel: call('app:pickModel'),
  pickModelsDir: call('app:pickModelsDir'),
  showFolder: call('app:showFolder'),
  inCall: call('app:inCall'),
  attention: call('app:attention'),
  focus: call('app:focus'),
  engineLink: call('engine:link'),
  setDevice: call('engine:device'),
  win: (a: string) => ipcRenderer.send('win', a),
  onLink: on('app:link'),
  onMax: on('win:max'),
});
