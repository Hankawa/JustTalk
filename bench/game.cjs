// A stand-in for a game: draws heavy frames through Direct3D 11 (Chromium's WebGL) and reports its own frame times.
//   electron bench/game.cjs <GPU ms per frame> <frames per second, 0 = as fast as possible>
// GAME_MB=6000 keeps that much graphics memory in use as well, as games do.
// Nothing is shown; frames go to a texture. End it by killing the process; it also ends by itself after 20 minutes. One JSON line per second: fps, median and 99th percentile frame time.
const { app, BrowserWindow, ipcMain } = require('electron');
const [work = 9, fps = 90] = process.argv.slice(-2).map(Number);
app.setPath('userData', require('path').resolve('.lab/game-data'));
for (const s of [
  'disable-gpu-vsync',
  'disable-frame-rate-limit',
  'disable-background-timer-throttling',
  'disable-renderer-backgrounding',
])
  app.commandLine.appendSwitch(s);
app.commandLine.appendSwitch('force_high_performance_gpu');
function run(work, fps) {
  const { ipcRenderer } = require('electron');
  const c = new OffscreenCanvas(1920, 1080),
    g = c.getContext('webgl2', { powerPreference: 'high-performance', antialias: false });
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
      '#version 300 es\nprecision highp float;uniform float t;out vec4 o;void main(){vec3 a=vec3(gl_FragCoord.xy*.001,t);for(int i=0;i<40;i++){a=sin(a.yzx*1.7+a.zxy*2.3+float(i));}o=vec4(a,1);}',
    ),
  );
  g.linkProgram(p);
  g.useProgram(p);
  g.bindVertexArray(g.createVertexArray());
  const tex = g.createTexture();
  g.bindTexture(g.TEXTURE_2D, tex);
  g.texStorage2D(g.TEXTURE_2D, 1, g.RGBA8, 1920, 1080);
  const fb = g.createFramebuffer();
  g.bindFramebuffer(g.FRAMEBUFFER, fb);
  g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, tex, 0);
  g.viewport(0, 0, 1920, 1080);
  // textures that stay in use: every frame writes into one of them
  const hold = [];
  g.getExtension('EXT_color_buffer_float');
  for (let i = 0; i < Math.round(+(process.env.GAME_MB || 0) / 256); i++) {
    const x = g.createTexture(),
      f = g.createFramebuffer();
    g.bindTexture(g.TEXTURE_2D, x);
    g.texStorage2D(g.TEXTURE_2D, 1, g.RGBA32F, 4096, 4096);
    g.bindFramebuffer(g.FRAMEBUFFER, f);
    g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, x, 0);
    g.clearColor(0.1, 0.2, 0.3, 1);
    g.clear(g.COLOR_BUFFER_BIT);
    hold.push(f);
  }
  let turn = 0;
  const touch = () => {
    if (!hold.length) return;
    g.bindFramebuffer(g.FRAMEBUFFER, hold[turn++ % hold.length]);
    g.enable(g.SCISSOR_TEST);
    g.scissor(0, 0, 64, 64);
    g.clear(g.COLOR_BUFFER_BIT);
    g.disable(g.SCISSOR_TEST);
    g.bindFramebuffer(g.FRAMEBUFFER, fb);
  };
  g.bindFramebuffer(g.FRAMEBUFFER, fb);
  const ch = new MessageChannel();
  let next = () => {};
  ch.port1.onmessage = () => next();
  const tick = () =>
    new Promise(r => {
      next = r;
      ch.port2.postMessage(0);
    });
  const u = g.getUniformLocation(p, 't');
  const draw = n => {
    for (let i = 0; i < n; i++) {
      g.uniform1f(u, performance.now() / 1000 + i);
      g.drawArrays(g.TRIANGLES, 0, 3);
    }
    const f = g.fenceSync(g.SYNC_GPU_COMMANDS_COMPLETE, 0);
    g.flush();
    return f;
  };
  const wait = async f => {
    while (g.getSyncParameter(f, g.SYNC_STATUS) !== g.SIGNALED) await tick();
    g.deleteSync(f);
  };
  (async () => {
    let n = 8;
    for (let k = 0; k < 14; k++) {
      const t = performance.now();
      for (let i = 0; i < 6; i++) await wait(draw(n));
      const ms = (performance.now() - t) / 6;
      n = Math.max(1, Math.round(n * Math.min(3, Math.max(0.4, work / ms))));
    }
    ipcRenderer.send('say', {
      calibrated: n,
      gpu: g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),
    });
    let times = [],
      last = performance.now(),
      sec = last,
      due = last;
    const q = [];
    for (;;) {
      if (fps) {
        while (performance.now() < due) await tick();
        due = Math.max(due + 1000 / fps, performance.now() - 1000 / fps);
      }
      touch();
      q.push(draw(n));
      if (q.length > 1) await wait(q.shift()); // two frames in flight, like a game
      const now = performance.now();
      times.push(now - last);
      last = now;
      if (now - sec > 1000) {
        const s = times.sort((a, b) => a - b);
        ipcRenderer.send('say', {
          fps: +((1000 * s.length) / (now - sec)).toFixed(1),
          med: +s[s.length >> 1].toFixed(2),
          p99: +s[Math.floor(s.length * 0.99)].toFixed(2),
        });
        times = [];
        sec = now;
      }
    }
  })().catch(e => ipcRenderer.send('say', { error: String(e) }));
}
ipcMain.on('say', (_e, m) => console.log(JSON.stringify(m)));
app.whenReady().then(() => {
  const w = new BrowserWindow({
    show: false,
    webPreferences: { nodeIntegration: true, contextIsolation: false, backgroundThrottling: false },
  });
  w.loadURL('data:text/html,').then(() =>
    w.webContents.executeJavaScript(`(${run})(${work},${fps})`).catch(e => console.log(String(e))),
  );
});
setTimeout(() => app.exit(0), 1200e3);
