import { ipcRenderer } from 'electron';
import type { Frame } from '../shared/overlay.ts';
import { captionFamily } from '../shared/captions.ts';
// No app bridge, HTML parsing, remote assets or transcript in this window.
ipcRenderer.on('paint', (_, { style: s, rows, look }: Frame) => {
  const b = document.body;
  b.style.fontSize = s.size + 'px';
  // the chosen caption font goes first, the window's own stack still covers what it lacks
  b.style.fontFamily = captionFamily(
    look,
    "'Segoe UI','Microsoft YaHei UI','Yu Gothic UI','Malgun Gothic','Leelawadee UI',sans-serif",
  );
  b.style.fontWeight = look?.bold ? '700' : '600';
  b.style.color = s.color;
  b.style.setProperty('--shade', s.shade + '%');
  b.style.setProperty('--top', String(s.y));
  b.replaceChildren(
    ...rows.map(row => {
      const box = document.createElement('section');
      function add(tag: string, text: string) {
        const el = document.createElement(tag);
        el.dir = 'auto';
        el.textContent = text;
        box.append(el);
        return el;
      }
      if (row.name) add('b', row.name).style.color = 'hsl(' + row.hue + ' 88% 81%)';
      add('div', row.main);
      if (row.sub) add('small', row.sub);
      return box;
    }),
  );
});
