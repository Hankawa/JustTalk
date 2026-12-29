import { contextBridge, ipcRenderer } from 'electron';

// a MessagePort can only reach the page this way
ipcRenderer.on('engine-port', e => window.postMessage('jt:engine-port', '*', e.ports));

ipcRenderer.on('pictures-port', e => window.postMessage('jt:pictures-port', '*', e.ports));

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
  overlay: {
    show: (data: unknown) => ipcRenderer.send('cc:show', data),
    toggle: on('cc:toggle'),
    shortcut: call('cc:shortcut'),
    displays: call('cc:displays'),
  },
  hud: {
    frame: (data: unknown) => ipcRenderer.send('hud:frame', data),
    acts: on('hud:act'),
    shortcut: call('hud:shortcut'),
    open: on('hud:open'),
    toggle: () => ipcRenderer.send('hud:toggle'),
    busy: on('hud:busy'),
  },
  load: call('store:all'),
  save: call('store:set'),
  log: call('app:log'),
  pictures: call('pic:all'),
  savePicture: call('pic:save'),
  keepPictures: call('pic:keep'),
  research: { put: call('res:put') },
  blobs: {
    put: call('blob:put'),
    read: call('blob:read'),
    list: call('blob:list'),
    move: call('blob:move'),
    drop: call('blob:drop'),
    saveAs: call('blob:saveAs'),
  },
  records: {
    list: call('rec:list'),
    get: call('rec:get'),
    put: call('rec:put'),
    drop: call('rec:drop'),
  },
  info: call('app:info'),
  linkTaken: call('app:linkTaken'),
  openExternal: call('app:openExternal'),
  pickModel: call('app:pickModel'),
  pickModelsDir: call('app:pickModelsDir'),
  showFolder: call('app:showFolder'),
  inCall: call('app:inCall'),
  attention: call('app:attention'),
  focus: call('app:focus'),
  setBackground: call('app:background'),
  engineLink: call('engine:link'),
  setDevice: call('engine:device'),
  checkUpdate: call('update:check'),
  downloadUpdate: call('update:download'),
  installUpdate: call('update:install'),
  autoUpdate: call('update:auto'),
  reload: call('app:reload'),
  cardLoad: call('card:load'),
  cardPick: call('card:pick'),
  cardSave: call('card:save'),
  cardMake: call('card:make'),
  cardOpen: call('card:open'),
  cardApply: call('card:apply'),
  cardForget: call('card:forget'),
  cardRenew: call('card:renew'),
  screens: call('screens:list'),
  chooseScreen: call('screens:choose'),
  screenPictures: call('screens:pictures'),
  win: (a: string) => ipcRenderer.send('win', a),
  onLink: on('app:link'),
  onMax: on('win:max'),
  onHidden: on('win:hidden'),
  onDnd: on('app:dnd'),
  onCloseRequest: on('win:ask-close'),
  onUpdate: on('update'),
});
