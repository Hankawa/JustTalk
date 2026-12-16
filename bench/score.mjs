// Scoring for spontaneous speech. Fillers, erhua, punctuation and digit style do not change meaning, so they are not counted as errors.
const D = '零一二三四五六七八九';
const four = n => {
  let s = '',
    z = false;
  for (const [u, w] of [
    [1000, '千'],
    [100, '百'],
    [10, '十'],
    [1, ''],
  ]) {
    const d = Math.floor(n / u) % 10;
    if (d) {
      if (z && s) s += '零';
      z = false;
      s += D[d] + w;
    } else z = true;
  }
  return s;
};
export const zhNum = n =>
  n === 0
    ? '零'
    : (
        (n >= 1e8 ? four(Math.floor(n / 1e8)) + '亿' : '') +
        (Math.floor(n / 1e4) % 1e4 ? four(Math.floor(n / 1e4) % 1e4) + '万' : '') +
        four(n % 1e4)
      ).replace(/^一十/, '十');
export function units(s, lang) {
  s = s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/<\|[^|]*\|>/g, '')
    .replace(/\[[^\]]*\]/g, ' ');
  if (lang === 'zh')
    s = s
      .replace(/(\d+)\.(\d+)/g, (_, a, b) => zhNum(+a) + '点' + [...b].map(d => D[d]).join(''))
      .replace(/(\d+)%/g, (_, a) => '百分之' + zhNum(+a))
      .replace(/\d{4}(?=年)/g, m => [...m].map(d => D[d]).join(''))
      .replace(/\d+/g, m => (m.length > 8 ? [...m].map(d => D[d]).join('') : zhNum(+m)))
      .replace(/两/g, '二')
      .replace(/幺/g, '一')
      .replace(/(?<=[㐀-鿿])儿/g, '')
      .replace(/[嗯呃啊哦噢诶欸唉哎呀唔额哈嘛呢吧啦喽咯哟喔]/g, '')
      .replace(/[她它]/g, '他')
      .replace(/[地得]/g, '的')
      .replace(/哪/g, '那')
      .replace(/做/g, '作')
      .replace(/[妳]/g, '你');
  if (lang === 'ja') s = s.replace(/(えーと|えっと|ええと|あのー|えー|あー|うーん|うん|んー|まあ|まぁ)/g, '');
  s = s.replace(/'/g, '').replace(/[\p{P}\p{S}]/gu, ' ');
  return (
    s.match(/[a-z0-9\u00c0-\u024f\u1ea0-\u1ef9\u0400-\u04ff\u0300-\u036f]+|[\u0e00-\u0e7f]|[぀-ヿ㐀-鿿가-힯]/g) ?? []
  );
}
export function edit(a, b) {
  let p = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const c = [i];
    for (let j = 1; j <= b.length; j++)
      c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    p = c;
  }
  return p[b.length];
}
/** err: overall error rate; bad: share of utterances so wrong (> 30 %) that the meaning is likely lost; clean: share without any error. */
export function tally(rows) {
  let e = 0,
    n = 0,
    bad = 0,
    clean = 0;
  for (const r of rows) {
    const a = units(r.ref, r.lang),
      b = units(r.hyp, r.lang),
      d = edit(a, b);
    r.cer = d / Math.max(1, a.length);
    e += d;
    n += a.length;
    bad += r.cer > 0.3;
    clean += d === 0;
  }
  return {
    err: +((100 * e) / n).toFixed(1),
    bad: +((100 * bad) / rows.length).toFixed(0),
    clean: +((100 * clean) / rows.length).toFixed(0),
    n: rows.length,
  };
}
