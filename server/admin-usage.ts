// The part of the operator's page that shows how JustChat is used (usage.ts, activity.ts). It runs in the operator's browser: admin.ts puts its
// source into the page's script, so it may use nothing but its arguments and the browser's own objects.
//
// Layers: a few numbers that say how things stand, then one section per question (growth, community, calls, experience, compute), then the
// days. Every section says how much it covers. A number that would mislead (too few people, or not enough days yet) is shown as such.
/* eslint-disable @typescript-eslint/no-explicit-any */
type H = {
  $: (t: string, p?: any, ...c: any[]) => HTMLElement;
  big: (v: any, l: any) => HTMLElement;
  table: (head: string[], rows: any[][]) => HTMLElement;
  num: (n: any) => string;
  mb: (n: any) => string;
  gb: (n: any) => string;
  dur: (n: number) => string;
};
export function usageView(u: any, h: H): HTMLElement[] {
  const { $, big, table, num, mb, gb, dur } = h,
    p = u.people,
    v = u.server,
    c = u.calls,
    g = u.groups,
    d = u.days.slice().reverse(),
    S = (u.since || '').slice(0, 10),
    old = (x: any) => !!S && x.d <= S,
    nd = d.filter((x: any) => !old(x)),
    sum = (rows: any[], k: string) => rows.reduce((a, x) => a + (x[k] || 0), 0),
    hrs = (m: number) => (m < 60 ? Math.round(m) + ' min' : (m / 60).toFixed(1) + ' h'),
    pc = (a: number, b: number, min = 1) => (b >= min ? Math.round((100 * a) / b) + '%' : '–'),
    few = (a: number, b: number) => (b >= 10 ? Math.round((100 * a) / b) + '%' : b ? 'too few (' + b + ')' : '–'),
    small = (t: string) => $('p', {}, $('small', { textContent: t })),
    note = (kind: 'full' | 'partial' | 'none', t: string) =>
      $(
        'p',
        { className: 'cover ' + kind },
        $('b', {
          textContent: kind === 'full' ? 'Counted: ' : kind === 'partial' ? 'Partly seen: ' : 'Not available: ',
        }),
        t,
      ),
    sec = (title: string, ...kids: any[]) => $('section', {}, $('h2', { textContent: title }), ...kids),
    row = (...kids: any[]) => $('div', { className: 'row' }, ...kids),
    dist = (o: Record<string, number>, order?: string[]) => {
      const keys = order ?? Object.keys(o).sort((a, b) => o[b] - o[a]),
        tot = keys.reduce((a, k) => a + (o[k] || 0), 0);
      return (
        keys
          .map(k => k + ' ' + num(o[k] || 0) + (tot ? ' (' + Math.round((100 * (o[k] || 0)) / tot) + '%)' : ''))
          .join(' · ') || '–'
      );
    },
    LAT = ['<0.5 s', '0.5–1 s', '1–1.5 s', '1.5–2.5 s', '2.5–4 s', '≥4 s'],
    median = (lat: number[]) => {
      const tot = lat.reduce((a, x) => a + x, 0);
      let acc = 0;
      for (let i = 0; i < lat.length; i++) if ((acc += lat[i]) >= tot / 2 && tot) return LAT[i];
      return '–';
    },
    n = c.sum.n,
    pmin = n.min || 0,
    perHour = (k: string) => (pmin >= 60 ? ((60 * (n[k] || 0)) / pmin).toFixed(1) : '–'),
    R = (k: string) => sum(d, k),
    rated = R('rate.1') + R('rate.2') + R('rate.3'),
    w = d.slice(0, 7),
    rw = sum(w, 'rate.1') + sum(w, 'rate.2') + sum(w, 'rate.3'),
    co = p.cohort,
    ret = p.retention,
    retCell = (k: string) => few(ret[k].back, ret[k].n);
  // what differs between versions, over the last 30 days (counts of the day `v.<version>.<what>`)
  const vers: Record<string, Record<string, number>> = {};
  for (const x of d)
    for (const [k, val] of Object.entries(x))
      if (k.startsWith('v.')) {
        const m = k.match(/^v\.(\d+\.\d+\.\d+)\.(.+)$/);
        if (m) (vers[m[1]] ??= {})[m[2]] = ((vers[m[1]] ??= {})[m[2]] ?? 0) + (val as number);
      }
  const verRows = Object.entries(vers)
    .sort((a, b) => b[0].localeCompare(a[0], undefined, { numeric: true }))
    .map(([ver, x]) => {
      const lat = [0, 1, 2, 3, 4, 5].map(i => x['lat.' + i] || 0),
        r = (x['rate.1'] || 0) + (x['rate.2'] || 0) + (x['rate.3'] || 0);
      return [
        ver,
        num(p.versions[ver] || 0),
        hrs(x.min || 0),
        median(lat),
        pc(x.failed || 0, x.lines || 0, 20),
        pc(x.skipped || 0, x.lines || 0, 20),
        r ? pc(x['rate.3'] || 0, r, 5) + ' / ' + pc(x['rate.1'] || 0, r, 5) + ' (' + r + ')' : '–',
      ];
    });
  const cloudNo: Record<string, number> = {};
  for (const x of d)
    for (const [k, val] of Object.entries(x))
      if (k.startsWith('cloud.no.')) cloudNo[k.slice(9)] = (cloudNo[k.slice(9)] || 0) + (val as number);
  const modes = {
      local: n.local || 0,
      'another computer': n.helped || 0,
      'community cloud': n.cloud || 0,
      nobody: n.none || 0,
    },
    pairs = Object.entries(c.sum.pairs as Record<string, number>)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([k, x]) => k.replace('>', '→') + ' ' + num(x))
      .join(' · ');
  return [
    sec(
      'At a glance, last 30 days',
      row(
        big(num(p.tookWeek) + ' / ' + num(p.took), 'took part, 7 / 30 days'),
        big(num(p.today), 'identities today'),
        big(num(c.n), 'calls'),
        big(hrs(c.minutes), 'of calls'),
        big(num(c.independent), 'calls without you'),
        big(num(g.independent), 'groups without you, active'),
        big(rated ? pc(R('rate.3'), rated) : '–', 'rated good (' + rated + ')'),
        big(num(p.clean), 'new since ' + (S || '–')),
      ),
      small(
        '“Took part”: sent something (a message, a call, a friend request) or was in a call with somebody, listening only included. Your own identity is left out everywhere; calls and groups “without you” are those you were not in. Counting by the present rules began ' +
          (u.since || '–').slice(0, 16).replace('T', ' ') +
          ' UTC; earlier days are marked * and include tests.',
      ),
    ),
    sec(
      'Growth and coming back',
      note(
        'full',
        'identities that connect to justchat.party (every browser, desktop programs with public servers on). An identity is one person’s key on all their devices; a person with two keys is two, and a private window makes a new one.',
      ),
      row(
        big(num(co.took) + ' / ' + num(p.clean), 'new who took part'),
        big(num(co.onlyOpened), 'only opened the page'),
        big(num(co.calledWeek) + ' (' + pc(co.calledWeek, p.clean, 10) + ')', 'in a call within 7 days'),
        big(num(co.link) + ' (' + num(co.linkTook) + ')', 'came by a link (took part)'),
        big(num(co.webThenDesktop) + ' / ' + num(co.webFirst), 'started on the web, then desktop'),
      ),
      table(
        ['coming back', 'all new identities', 'who took part on their first day'],
        [
          ['the next day', retCell('d1'), retCell('d1.took')],
          ['on days 7–13', retCell('d7'), retCell('d7.took')],
          ['on days 30–44', retCell('d30'), retCell('d30.took')],
        ],
      ),
      small(
        'Only identities first seen after ' +
          (S || '–') +
          ', and only those whose window has passed; a share shows from 10 identities. “Took part on their first day” leaves out people who only looked.',
      ),
      row(
        big(num(p.web) + ' / ' + num(p.desktop), 'last seen on the web / desktop, 30 days'),
        big(num(p.both), 'used both (since 0.6.4)'),
        big(num(p.back), 'came back this week'),
        big(num(p.ever), 'identities ever'),
      ),
      small('Versions in use, 30 days: ' + (dist(p.versions) || '–')),
    ),
    sec(
      'Community',
      note(
        'partial',
        'groups are known once a member using our server did something in them (from 0.6.4); friendships when one of the two accepted in 0.6.4 or later. Nobody, no name and no member list is known.',
      ),
      row(
        big(num(g.made), 'groups made'),
        big(num(g.today) + ' / ' + num(g.week) + ' / ' + num(g.month), 'active today / 7 / 30 days'),
        big(num(g.independent), 'without you, 30 days'),
        big(num(g.independentBack), 'of them active on 2+ days'),
        big(num(R('friend')), 'new friendships, 30 days'),
        big(num(c.independentMixed), 'calls without you, several languages'),
      ),
      small('Members of active groups: ' + dist(g.size, ['2', '3-5', '6-10', '11-30', '31+'])),
    ),
    sec(
      'Calls',
      note(
        'partial',
        'a call is seen when at least one person in it uses our server (every browser does; desktop programs unless public servers are off), and lasted a minute with somebody. All its reports are one call.',
      ),
      row(
        big(num(c.n), 'calls'),
        big(hrs(c.minutes), 'call time'),
        big(hrs(pmin), 'participant time'),
        big(c.n ? hrs(c.minutes / c.n) : '–', 'average call'),
        big(num(c.mixed), 'in several languages'),
        big(p.called ? (c.reports / p.called).toFixed(1) : '–', 'calls per person in calls'),
        big(c.peak.people ? c.peak.people + ' in ' + c.peak.calls : '–', 'most at once (people in calls)'),
      ),
      small('Length: ' + dist(c.length, ['<2', '2-5', '5-15', '15-30', '30-60', '60+']) + ' (minutes)'),
      small('People: ' + dist(c.people, ['2', '3', '4-5', '6+'])),
      small('Languages in calls: ' + dist(c.langs)),
      small('Translated, by direction (lines): ' + (pairs || '–')),
      small(
        'Used in calls: typing ' +
          pc(c.features.text, c.n) +
          ', pictures ' +
          pc(c.features.pics, c.n) +
          ', files ' +
          pc(c.features.files, c.n) +
          ', screen ' +
          pc(c.features.screen, c.n) +
          ' of calls. Browsers only: ' +
          num(c.webOnly) +
          ' calls. Reports from programs before 0.6.4 (one per person, not merged): ' +
          num(sum(nd, 'call')) +
          '.',
      ),
      small(
        '“Call time” counts each call once; “participant time” adds up everybody’s minutes. “Calls per person” is reports over identities that were in a call.',
      ),
    ),
    sec(
      'Experience',
      note(
        'partial',
        'as the programs in calls saw it (0.6.4 and later); ratings are chosen after a call, voluntarily.',
      ),
      row(
        big(
          rated ? pc(R('rate.3'), rated) + ' / ' + pc(R('rate.1'), rated) : '–',
          'good / poor, 30 days (' + rated + ')',
        ),
        big(rw ? pc(sum(w, 'rate.3'), rw) + ' / ' + pc(sum(w, 'rate.1'), rw) : '–', 'good / poor, 7 days (' + rw + ')'),
        big(median(c.sum.lat), 'first sound, median'),
        big(pc(n.failed || 0, n.lines || 0, 20), 'lines without translation or voice'),
        big(pc(n.skipped || 0, n.lines || 0, 20), 'voice skipped, captions only'),
      ),
      row(
        big(perHour('huh'), '“didn’t get that” per hour'),
        big(perHour('fixes'), 'corrections per hour'),
        big(perHour('lost'), 'links lost per hour'),
        big(num(n.never || 0), 'links never up'),
        big(num(n.scrOk || 0) + ' / ' + num(n.scrFail || 0), 'screen shown / failed'),
      ),
      small(
        'First sound after the words were there, on the computer that made the voice: ' +
          LAT.map((l, i) => l + ' ' + num(c.sum.lat[i] || 0)).join(' · ') +
          '. Per hour: per participant-hour. Lines: lines of others that needed translating for somebody, as each listener saw them.',
      ),
      verRows.length
        ? table(
            [
              'version',
              'identities, 30 d',
              'participant time',
              'first sound, median',
              'lines failed',
              'voice skipped',
              'good / poor',
            ],
            verRows,
          )
        : small('Versions: not enough yet.'),
    ),
    sec(
      'Translation, where it runs',
      note(
        'partial',
        'participant-minutes of calls reported from 0.6.4; desktop programs that never reach our server are not seen.',
      ),
      small('Translated by, participant-minutes: ' + dist(modes)),
      row(
        big(pc(n.gpu || 0, n.local || 0), 'of own computers’ minutes on a graphics card'),
        big(hrs(n.weak || 0), 'by another, own computer too slow'),
        big(hrs(n.nomodel || 0), 'by another, own models missing'),
        big(hrs(n.served || 0), 'translating for others (person-min.)'),
      ),
      row(
        big(
          num(R('dl.ok')) + ' / ' + num(R('dl.fail')) + ' / ' + num(R('dl.disk')),
          'model downloads done / failed / disk full',
        ),
      ),
      small('The community cloud said no (people a day, by reason): ' + dist(cloudNo)),
    ),
    sec(
      'Days',
      table(
        [
          'day',
          'identities',
          'web',
          'desktop',
          'took part',
          'in a call',
          'new',
          'calls',
          'call time',
          'groups active',
          'rated good / fine / poor',
          'visits',
          'downloads',
          'update checks',
          'peak connections',
          'tests left out',
        ],
        d.map((x: any) => [
          old(x) ? x.d + ' *' : x.d,
          num(x.active),
          num(x['active.web']),
          num(x['active.desktop']),
          num(x['active.took'] ?? x['active.said']),
          num(x['active.call']),
          num(x.new),
          x.calls != null ? num(x.calls) : x.call ? num(x.call) + ' reports' : '–',
          x['calls.min'] != null ? hrs(x['calls.min']) : '–',
          num(x['groups.active']),
          x['rate.3'] || x['rate.2'] || x['rate.1'] ? [3, 2, 1].map(r => x['rate.' + r] || 0).join(' / ') : '–',
          num(x.visits),
          num(x.download),
          num(x['update.check']),
          num(x.peak),
          num(x.uncounted),
        ]),
      ),
      small(
        '* Counted before the present rules (' +
          (S ? S + ' ' + (u.since || '').slice(11, 16) + ' UTC' : '–') +
          '): people include programs under test and pages on developers’ computers, a restart split the day’s people (identities are at least the new ones), and minutes were not recorded; calls are reports, one per person. “Tests left out”: connections not counted since then.',
      ),
    ),
    sec(
      'Server',
      row(
        big(num(v.connections), 'connected now'),
        big(dur(v.up), 'running for'),
        big(mb(v.rss), 'memory of the service'),
        big(v.load.map((x: number) => x.toFixed(2)).join(' '), 'load 1/5/15 min'),
        big(gb(v.mem.free) + ' / ' + gb(v.mem.total), 'memory free'),
        big(v.disk ? gb(v.disk.free) + ' / ' + gb(v.disk.total) : '–', 'disk free'),
        big(v.cert == null || v.cert < 0 ? '?' : v.cert + ' d', 'certificate valid'),
        big(v.backup ?? 'none', 'last backup'),
        big(num(v.mail), 'letters waiting'),
        big(num(v.push), 'browsers with push'),
        big(num(v.keep ?? 0), 'accounts kept'),
      ),
    ),
    sec(
      'Language knowledge',
      u.lexicon
        ? table(
            ['file', 'entries', 'size', 'made'],
            u.lexicon.files.map((f: any) => [
              f.id,
              num(f.n),
              (f.size / 1024).toFixed(0) + ' KB',
              (f.made || '').slice(0, 16).replace('T', ' '),
            ]),
          )
        : $('p', { textContent: 'Not collected yet (justtalk-lexicon.timer).' }),
      small('Downloads today: lists ' + num(d[0]?.['lexicon-index']) + ', files ' + num(d[0]?.lexicon)),
    ),
  ];
}
