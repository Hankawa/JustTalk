// The places JustChat could be downloaded from (docs/research/22-china-downloads.md). Nothing is sent back to us: the person copies the result.
const MB = 8e6;
const SOURCES = [
  { id: 'justchat', name: 'justchat.party（现在）', url: '', range: true, cors: true },
  {
    id: 'modelscope',
    name: '魔搭 ModelScope',
    url: 'https://modelscope.cn/models/Qwen/Qwen2.5-0.5B-Instruct/resolve/master/tokenizer.json',
    cors: true,
  },
  {
    id: 'cnb',
    name: 'CNB（腾讯 cnb.cool）',
    url: 'https://cnb.cool/maikebuke/Tools/xcnb/-/releases/latest/download/xcnb-x86_64-unknown-linux-gnu',
    bytes: 8516912,
  },
  { id: 'cloudflare', name: 'Cloudflare（R2 同一网络）', url: 'https://speed.cloudflare.com/__down?bytes=8000000', cors: true },
];
const wait = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);
/** bytes and seconds of one download */
async function once(s, n) {
  const t0 = performance.now();
  if (s.cors) {
    const sep = s.url.includes('?') ? '&' : '?',
      u = s.range ? s.url : s.url + sep + 'jtspeed=' + Date.now() + n;
    const r = await fetch(u, { cache: 'no-store', headers: s.range ? { range: 'bytes=0-' + (MB - 1) } : {} });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const rd = r.body.getReader();
    let got = 0;
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      got += value.length;
    }
    return { bytes: got, sec: (performance.now() - t0) / 1000 };
  }
  // a host that refuses pages from elsewhere: fetched without asking to read it, timed by the browser when it has all arrived
  const seen = new Promise(ok => {
    const o = new PerformanceObserver(l => {
      for (const e of l.getEntries())
        if (e.name === s.url && e.startTime >= t0 - 5) {
          o.disconnect();
          ok(e.duration / 1000);
        }
    });
    o.observe({ type: 'resource', buffered: false });
  });
  performance.clearResourceTimings();
  await fetch(s.url, { mode: 'no-cors', cache: 'no-store' });
  return { bytes: s.bytes, sec: await seen };
}
const rows = document.getElementById('rows'),
  go = document.getElementById('go'),
  out = document.getElementById('out'),
  copy = document.getElementById('copy');
go.onclick = async () => {
  go.disabled = true;
  // the current installer, as installed programs find it
  if (!SOURCES[0].url)
    try {
      const y = await (await fetch('/download/latest.yml', { cache: 'no-store' })).text();
      SOURCES[0].url = '/download/' + /^\s*-?\s*url:\s*(\S+)/m.exec(y)[1];
    } catch {
      SOURCES[0].url = '/download/';
    }
  rows.innerHTML = '';
  const lines = [
    'JustChat speed ' + new Date().toISOString() + ' ' + Intl.DateTimeFormat().resolvedOptions().timeZone,
    navigator.connection?.effectiveType ? 'net ' + navigator.connection.effectiveType : '',
  ].filter(Boolean);
  for (const s of SOURCES) {
    const tr = rows.insertRow(),
      cells = [s.name, '…', '', '', ''].map(x => {
        const c = tr.insertCell();
        c.textContent = x;
        return c;
      }),
      speeds = [];
    for (let n = 0; n < 3; n++) {
      cells[n + 1].textContent = '…';
      try {
        const r = await wait(once(s, n), 90000),
          v = r.bytes / 1e6 / r.sec;
        speeds.push(v);
        cells[n + 1].textContent = v.toFixed(2) + ' MB/s';
      } catch (e) {
        cells[n + 1].textContent = e.message === 'timeout' ? '超时' : '失败';
        speeds.push(0);
      }
    }
    const m = [...speeds].sort((a, b) => a - b)[1];
    cells[4].textContent = m.toFixed(2) + ' MB/s';
    lines.push(s.id + ' ' + speeds.map(v => v.toFixed(2)).join(' ') + ' median ' + m.toFixed(2) + ' MB/s');
  }
  out.value = lines.join('\n');
  out.hidden = copy.hidden = false;
  document.getElementById('done').hidden = false;
  go.disabled = false;
};
copy.onclick = () => navigator.clipboard.writeText(out.value).then(() => (copy.textContent = '已复制 · Copied'));
