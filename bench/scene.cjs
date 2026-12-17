// A window to share in tests: a scene that moves all the time, with the clock written into it as black and white squares, and a very high, very quiet tone
// together with a flash once a second. Whoever watches can tell from a picture how old it is, and whether sound and picture belong together.
//   electron bench/scene.cjs <GPU ms per frame> <frames per second> [width] [height]
// Prints one line of JSON per second: its own frame rate and frame times, which is what somebody playing would notice.
const { app, BrowserWindow, ipcMain } = require('electron');
const [work = 6, fps = 60, width = 1600, height = 900] = process.argv
  .slice(2)
  .filter(a => /^\d/.test(a))
  .map(Number);
app.setPath('userData', require('path').resolve('.lab/scene-data'));
for (const s of [
  'disable-gpu-vsync',
  'disable-frame-rate-limit',
  'disable-background-timer-throttling',
  'disable-renderer-backgrounding',
  'disable-backgrounding-occluded-windows',
])
  app.commandLine.appendSwitch(s);
app.commandLine.appendSwitch('force_high_performance_gpu');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
function run(work, fps) {
  const { ipcRenderer } = require('electron');
  const c = document.querySelector('canvas'),
    g = c.getContext('webgl2', { powerPreference: 'high-performance', antialias: false, desynchronized: true });
  c.width = innerWidth * devicePixelRatio;
  c.height = innerHeight * devicePixelRatio;
  const sh = (t, s) => {
    const x = g.createShader(t);
    g.shaderSource(x, s);
    g.compileShader(x);
    if (!g.getShaderParameter(x, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(x));
    return x;
  };
  const p = g.createProgram();
  g.attachShader(
    p,
    sh(
      g.VERTEX_SHADER,
      '#version 300 es\nvoid main(){vec2 v=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);gl_Position=vec4(v,0,1);}',
    ),
  );
  g.attachShader(
    p,
    sh(
      g.FRAGMENT_SHADER,
      `#version 300 es
precision highp float;uniform float t;uniform int loops;uniform int clock;uniform vec2 size;uniform float flash;out vec4 o;
void main(){vec2 q=gl_FragCoord.xy/size;
vec3 a=vec3(q*6.+vec2(t*.7,sin(t)),t*.3);for(int i=0;i<loops;i++){a=sin(a.yzx*1.7+a.zxy*2.3+float(i));}
vec3 col=.5+.35*cos(vec3(q.x*9.+t*2.,q.y*7.-t*1.5,q.x*5.+q.y*5.+t))+.1*a;
// 20 bits of the clock in the upper left, each square 1/40 of the width
vec2 s=vec2(q.x*40.,(1.-q.y)*40.*size.y/size.x);
if(s.y<2.&&s.x<22.){int i=int(s.x);col=vec3(i==0?1.:i==21?0.:float((clock>>(i-1))&1));}
if(flash>.5&&s.y>3.&&s.y<7.&&s.x<6.)col=vec3(1);else if(s.y>3.&&s.y<7.&&s.x<6.)col=vec3(0);
o=vec4(col,1);}`,
    ),
  );
  g.linkProgram(p);
  g.useProgram(p);
  g.bindVertexArray(g.createVertexArray());
  const u = n => g.getUniformLocation(p, n);
  g.uniform2f(u('size'), c.width, c.height);
  g.viewport(0, 0, c.width, c.height);
  const ac = new AudioContext(),
    osc = ac.createOscillator(),
    gain = ac.createGain();
  osc.frequency.value = 13000;
  gain.gain.value = 0;
  osc.connect(gain).connect(ac.destination);
  osc.start();
  let loops = 10;
  g.uniform1i(u('loops'), loops);
  const px = new Uint8Array(4),
    frame = () => {
      const now = Date.now();
      g.uniform1f(u('t'), (now % 1e6) / 1000);
      g.uniform1i(u('clock'), now % 1048576);
      g.uniform1f(u('flash'), now % 1000 < 120 ? 1 : 0);
      g.drawArrays(g.TRIANGLES, 0, 3);
      g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px); // waits for the card, as a game that keeps its frame rate does
    };
  // the tone is switched by the same clock as the flash
  setInterval(() => {
    const on = Date.now() % 1000 < 120 ? 0.006 : 0;
    if (gain.gain.value !== on) gain.gain.value = on;
  }, 4);
  void ac.resume();
  // find out how much work makes the wanted time per frame
  for (let i = 0; i < 12; i++) {
    const a = performance.now();
    for (let k = 0; k < 8; k++) frame();
    const ms = (performance.now() - a) / 8;
    loops = Math.max(1, Math.min(4000, Math.round(loops * Math.min(4, Math.max(0.3, work / ms)))));
    g.uniform1i(u('loops'), loops);
  }
  let times = [],
    last = performance.now(),
    next = last;
  const step = () => {
    const now = performance.now();
    if (now >= next) {
      frame();
      const end = performance.now();
      times.push(end - last);
      last = end;
      next = Math.max(next + 1000 / fps, end - 1000 / fps);
    }
    const left = next - performance.now();
    left > 5 ? setTimeout(step, left - 4) : channel.port2.postMessage(0);
  };
  const channel = new MessageChannel();
  channel.port1.onmessage = step;
  step();
  setInterval(() => {
    const s = times.slice().sort((a, b) => a - b);
    times = [];
    if (s.length)
      ipcRenderer.send('fps', {
        fps: s.length,
        ms: +s[s.length >> 1].toFixed(1),
        p99: +s[Math.floor(s.length * 0.99)].toFixed(1),
      });
  }, 1000);
}
app.whenReady().then(async () => {
  ipcMain.on('fps', (_e, d) => console.log(JSON.stringify(d)));
  const w = new BrowserWindow({
    width,
    height,
    useContentSize: true,
    frame: false, // the clock has to stay in the corner
    show: false,
    title: 'JustTalk test scene',
    autoHideMenuBar: true,
    webPreferences: { nodeIntegration: true, contextIsolation: false, backgroundThrottling: false },
  });
  await w.loadURL(
    'data:text/html,<title>JustTalk test scene</title><body style="margin:0;background:black;overflow:hidden"><canvas style="width:100vw;height:100vh;display:block"></canvas>',
  );
  w.showInactive();
  await w.webContents.executeJavaScript(`(${run})(${work},${fps})`);
  setTimeout(() => app.quit(), 20 * 60e3);
});
