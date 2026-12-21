// Channels and a shared screen for the galleries, without a network: the state the interface looks at, and a drawn picture instead of somebody's screen.
export const places = {
  zh: {
    about: '周末一起玩 VRChat 的朋友。新来的先打个招呼。',
    list: [
      ['text', '模型和换装', '聊模型、骨骼和换装，提问请附截图。'],
      ['text', '日语角', '一起练习日语，说错也没关系。'],
      ['voice', '打游戏', ''],
      ['voice', '安静挂机', '不用说话，来挂着就好。'],
    ],
  },
  en: {
    about: 'Friends who meet in VRChat at weekends. New here? Say hello.',
    list: [
      ['text', 'Avatars', 'Models, rigging and outfits. Add a screenshot to questions.'],
      ['text', 'Japanese corner', 'Practise Japanese together, mistakes are welcome.'],
      ['voice', 'Gaming', ''],
      ['voice', 'Quiet corner', 'No need to talk, just hang out.'],
    ],
  },
};
/** @param here person -> channel: who is in which voice channel */
export const channels = (p, secret, ui, here = {}) =>
  p.evaluate(
    ([secret, w, here]) => {
      const a = window.__jt,
        real = a.place.bind(a),
        made = {
          about: w.about,
          name: undefined,
          open: false,
          metaAt: 0,
          admins: [],
          hush: [],
          hushAt: 0,
          channels: w.list.map(([kind, name, about], i) => ({ id: 'chan' + i, kind, name, about, pos: i })),
        };
      a.place = g =>
        g.secret === secret
          ? { ...real(g), ...made, channels: [...real(g).channels.slice(0, 2), ...made.channels] }
          : real(g);
      a.mayManage = () => true;
      a.inVoice = (s, ch) =>
        Object.entries(here)
          .filter(([, c]) => s === secret && c === ch)
          .map(([pk]) => pk);
      a.up({});
    },
    [secret, places[ui === 'zh' ? 'zh' : 'en'], here],
  );
/** Somebody shows a game with sound, somebody else a document; the first is being watched. */
export const showing = (p, ids) =>
  p.evaluate(([one, two]) => {
    const a = window.__jt,
      c = document.createElement('canvas');
    c.width = 1280;
    c.height = 720;
    const g = c.getContext('2d'),
      draw = () => {
        const s = g.createLinearGradient(0, 0, 0, 720);
        s.addColorStop(0, '#27335c');
        s.addColorStop(1, '#d98b6a');
        g.fillStyle = s;
        g.fillRect(0, 0, 1280, 720);
        g.fillStyle = '#1c2440';
        for (let i = 0; i < 9; i++) g.fillRect(i * 150, 420 - ((i * 73) % 160), 120, 400);
        g.fillStyle = '#ffe3b0';
        g.beginPath();
        g.arc(930, 230 + Math.sin(performance.now() / 900) * 6, 60, 0, 7);
        g.fill();
        g.fillStyle = '#fff';
        g.font = '600 34px sans-serif';
        g.fillText('12 / 30', 1130, 680);
        requestAnimationFrame(draw);
      };
    draw();
    const stream = c.captureStream(30);
    a.screens = {
      streamOf: id => (id === one ? stream : null),
      size() {},
      tell() {},
      close() {},
      waiting() {},
      seen() {},
    };
    a.hearShow = () => {};
    a.up({
      call: {
        ...a.state.call,
        show: undefined,
        shows: [
          { id: one, kind: 'window', audio: true, watching: true, live: 'x', volume: 0.8 },
          { id: two, kind: 'screen', audio: false, watching: false, volume: 1 },
        ],
      },
    });
  }, ids);
/** A list to choose from that shows nobody's real windows. */
export const choosing = p =>
  p.evaluate(() => {
    const pic = (a, b) => {
      const c = Object.assign(document.createElement('canvas'), { width: 320, height: 200 }),
        g = c.getContext('2d'),
        s = g.createLinearGradient(0, 0, 320, 200);
      s.addColorStop(0, a);
      s.addColorStop(1, b);
      g.fillStyle = s;
      g.fillRect(0, 0, 320, 200);
      return c.toDataURL();
    };
    window.__jt.sources = async () =>
      [
        ['VRChat', '#4b3a7a', '#e08a6b'],
        ['Blender - outfit_v3_final_final.blend', '#3a3a3a', '#f0903a'],
        ['lantern-festival-notes.txt - Notepad', '#ffffff', '#dfe6f0'],
        ['Unity 6.3 - SampleScene', '#222831', '#4e8ea8'],
      ].map(([title, a, b], i) => ({ id: 'window:' + i + ':0', kind: 'window', title, picture: pic(a, b) }));
  });
/** I show a window; `peek`: and look at it myself (a drawn picture instead of the window). */
export const mine = (p, viewers, peek = false) =>
  p.evaluate(
    ([v, peek]) => {
      const a = window.__jt;
      if (peek) {
        const c = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 }),
          g = c.getContext('2d');
        g.fillStyle = '#3a3a3a';
        g.fillRect(0, 0, 1280, 720);
        g.fillStyle = '#2b2b2b';
        g.fillRect(0, 0, 1280, 40);
        g.fillRect(0, 40, 260, 680);
        g.fillStyle = '#f0903a';
        g.beginPath();
        g.arc(760, 380, 150, 0, 7);
        g.fill();
        a.screens = { ...a.screens, mine: { stream: c.captureStream(5) }, peek() {} };
      }
      a.up({
        call: {
          ...a.state.call,
          shows: [],
          show: { title: 'Blender', kind: 'window', audio: true, viewers: v, peek },
        },
      });
    },
    [viewers, peek],
  );
