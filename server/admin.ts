// For the operator only: how the service is used and how the machine is (usage.ts), and, when there is one, what the paid service costs and
// the switch to turn it off. Exists only when ADMIN_TOKEN is set.
import { createHash, timingSafeEqual } from 'node:crypto';
import type http from 'node:http';
import type { Gateway } from './cloud/gateway.ts';
import { limiter, log } from './util.ts';

const need = (g?: Gateway) => {
  if (!g) throw new Error('no paid service');
  return g;
};
const PAGE = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>JustChat service</title>
<style>:root{color-scheme:light dark;font:15px/1.5 system-ui}body{max-width:1200px;margin:auto;padding:20px}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}td,th{text-align:left;padding:5px 10px 5px 0;border-bottom:1px solid #8883}section{margin:26px 0}input{font:inherit;padding:5px 8px;width:9em}button{font:inherit;padding:5px 12px}.big{font-size:26px;font-weight:650}.row{display:flex;gap:26px;flex-wrap:wrap;align-items:end}.scroll{overflow-x:auto}small{opacity:.7}</style>
<body><h1>JustChat service</h1><div id="app"><form id="in"><label>Token <input type="password" id="token" autocomplete="current-password"></label> <button>Open</button> <span id="err"></span></form></div><script type="module" src="./admin.js"></script></html>`;
const SCRIPT = `const $=(t,p={},...c)=>{const e=Object.assign(document.createElement(t),p);e.append(...c);return e},at=document.getElementById('app');
let token=sessionStorage.adminToken??'';
const call=async(path,body)=>{const r=await fetch('./admin/'+path,{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body??{})});if(!r.ok)throw Error(r.status===401?'Wrong token':'Error '+r.status);return r.json()};
const usd=n=>'$'+n.toFixed(n<1?4:2);
const table=(head,rows)=>$('div',{className:'scroll'},$('table',{},$('tr',{},...head.map(h=>$('th',{textContent:h}))),...rows.map(r=>$('tr',{},...r.map(c=>c instanceof Node?$('td',{},c):$('td',{textContent:c}))))));
const act=(label,f)=>{const b=$('button',{textContent:label});b.onclick=async()=>{b.disabled=true;try{await f()}catch(e){alert(e.message)}await show()};return b};
async function show(){const s=await call('stats');const u=s.usage,c=s.cloud;
const num=n=>n==null?'–':n.toLocaleString(),mb=n=>n==null?'–':(n/1048576).toFixed(0)+' MB',gb=n=>n==null?'–':(n/1073741824).toFixed(1)+' GB',dur=n=>{const d=Math.floor(n/86400),h=Math.floor(n%86400/3600);return d?d+' d '+h+' h':h+' h '+Math.floor(n%3600/60)+' min'};
const big=(v,l)=>$('div',{},$('div',{className:'big',textContent:v}),l);
const parts=[];
if(u){const p=u.people,v=u.server,d=u.days.slice().reverse(),S=(u.since||'').slice(0,10),old=x=>!!S&&x.d<=S,nd=d.filter(x=>!old(x));
parts.push(
$('section',{},$('h2',{textContent:'People'}),$('div',{className:'row'},big(num(p.today),'today'),big(num(p.week),'last 7 days'),big(num(p.month),'last 30 days'),big(num(p.back),'came back this week'),big(num(p.ever),'ever'),big(num(p.desktop),'desktop, 30 days'),big(num(p.web),'web only, 30 days'),big(num(p.saidWeek)+' / '+num(p.said),'sent something, 7 / 30 days'),big(num(p.clean),'new since '+(S||'–'))),
 $('p',{},$('small',{textContent:'An identity is one installed program or one browser, not one person: a private window, another browser or cleared site data makes another; somebody who only opened the page once is one too. “Sent something”: called, wrote or asked to be a friend at least once; only opening the page sends nothing (counted since '+(S||'–')+'). It is counted by a keyed hash with its first and last day. Programs under test and pages served from a computer of one’s own are left out since '+(S||'–')+'; identities first seen up to that day include them and cannot be told apart. Desktop programs are where translation comes from; who translates for whom happens between devices and is not visible to the server.'}))),
(()=>{const t=k=>d.reduce((a,x)=>a+(x[k]||0),0),R=[t('rate.3'),t('rate.2'),t('rate.1')],n=R[0]+R[1]+R[2],pc=x=>n?Math.round(100*x/n)+'%':'–',w=d.slice(-7),tw=k=>w.reduce((a,x)=>a+(x[k]||0),0),nw=tw('rate.1')+tw('rate.2')+tw('rate.3');
return $('section',{},$('h2',{textContent:'How calls were, last 30 days'}),$('div',{className:'row'},big(pc(R[0]),'good ('+num(R[0])+')'),big(pc(R[1]),'fine ('+num(R[1])+')'),big(pc(R[2]),'poor ('+num(R[2])+')'),big(num(n),'ratings'),big(t('call')?Math.round(100*n/t('call'))+'%':'–','of calls rated'),big(nw?Math.round(100*tw('rate.3')/nw)+'% / '+Math.round(100*tw('rate.1')/nw)+'%':'–','good / poor, last 7 days')),
 $('p',{},$('small',{textContent:'Chosen by people after a call, voluntarily; skipping sends nothing. Counted per day, without identity or call. Browsers: '+[3,2,1].map(r=>num(t('rate.web.'+r))).join(' / ')+' (good / fine / poor).'}))) })(),
(()=>{const t=k=>d.reduce((a,x)=>a+(x[k]||0),0),tn=k=>nd.reduce((a,x)=>a+(x[k]||0),0),h=m=>m<60?m+' min':(m/60).toFixed(1)+' h',L=Object.keys(d.reduce((a,x)=>Object.assign(a,x),{})).filter(k=>k.startsWith('lang.')).map(k=>[k.slice(5),t(k)]).sort((a,b)=>b[1]-a[1]);
return $('section',{},$('h2',{textContent:'Calls, last 30 days'}),$('div',{className:'row'},big(num(t('call')),'reports of ended calls'),big('≈ '+num(Math.round(t('call.two')/2+t('call.group')/3)),'calls'),big(h(tn('call.min')),'talked (person-minutes)'),big(num(t('call.group')),'with 3 or more'),big(num(t('call.mixed')),'in several languages'),big(num(t('call.web')),'ended in a browser'),big(h(tn('call.helped.min')),'translated by another computer'),big(h(tn('call.served.min')),'translating for others (person-minutes)')),
 $('p',{},$('small',{textContent:'Sent by each program when a call ends, so a call of two is reported twice; programs that use no public server of ours send nothing. Minutes, people, languages, shared compute; no identity, no names, no words. Minutes count from the day after '+(S||'–')+': before, every minute figure was a count of reports. Languages: '+(L.map(([l,n])=>l+' '+n).join(', ')||'–')}))) })(),
$('section',{},$('h2',{textContent:'Days'}),table(['day','active','web','desktop','sent something','new','call reports','minutes','rated good / fine / poor','helped min','places','letters kept','letters taken','pushes','visits','downloads','update checks','relay access','peak connections','tests left out'],d.map(x=>[old(x)?x.d+' *':x.d,num(x.active),num(x['active.web']),num(x['active.desktop']),old(x)?'–':num(x['active.said']),num(x.new),num(x.call),old(x)?'–':num(x['call.min']),(x['rate.3']||x['rate.2']||x['rate.1'])?[3,2,1].map(r=>x['rate.'+r]||0).join(' / '):'–',old(x)?'–':num(x['call.helped.min']),num(x.places),num(x['mail.kept']),num(x['mail.taken']),num(x['push.sent'])+(x['push.failed']?' ('+x['push.failed']+' failed)':''),num(x.visits),num(x.download),num(x['update.check']),num(x.ice),num(x.peak),num(x.uncounted)])),
 $('p',{},$('small',{textContent:'* Counted before the present rules ('+(S?S+' '+(u.since||'').slice(11,16)+' UTC':'–')+'): people include programs under test and pages on developers’ computers, a restart of the service split the day’s people (active is at least the new ones), and minutes were not recorded. "Tests left out": connections not counted as people since then.'}))),
$('section',{},$('h2',{textContent:'Server'}),$('div',{className:'row'},big(num(v.connections),'connected now'),big(dur(v.up),'running for'),big(mb(v.rss),'memory of the service'),big(v.load.map(x=>x.toFixed(2)).join(' '),'load 1/5/15 min'),big(gb(v.mem.free)+' / '+gb(v.mem.total),'memory free'),big(v.disk?gb(v.disk.free)+' / '+gb(v.disk.total):'–','disk free'),big(v.cert==null||v.cert<0?'?':v.cert+' d','certificate valid'),big(v.backup??'none','last backup'),big(num(v.mail),'letters waiting'),big(num(v.push),'browsers with push'))),
$('section',{},$('h2',{textContent:'Language knowledge'}),u.lexicon?table(['file','entries','size','made'],u.lexicon.files.map(f=>[f.id,num(f.n),(f.size/1024).toFixed(0)+' KB',(f.made||'').slice(0,16).replace('T',' ')])):$('p',{textContent:'Not collected yet (justtalk-lexicon.timer).'}),
 $('p',{},$('small',{textContent:'Downloads today: lists '+num(d[0]?.['lexicon-index'])+', files '+num(d[0]?.lexicon)})))) }
else parts.push($('p',{textContent:'Counting is off (USAGE=off or no DATA_DIR).'}));
const k=s.curator;if(k){const f=v=>'$'+(+v).toFixed(3),inp=(v)=>$('input',{type:'number',min:0,step:'0.05',value:v}),dy=inp(k.limits.day),mo=inp(k.limits.month),ds=Object.entries(k.days).sort().reverse().slice(0,30);
parts.push($('section',{},$('h2',{textContent:'Knowledge curator (DeepSeek)'}),$('div',{className:'row'},big(f(k.spent.day),'today'),big(f(k.spent.month),'this month')),
 $('div',{className:'row'},$('label',{},'limit per day $ ',dy),$('label',{},'per month $ ',mo),act('Save',()=>call('curator',{day:+dy.value,month:+mo.value}))),
 table(['day','dollars','calls','searches','tokens'],ds.map(([d,x])=>[d,f(x.usd),x.calls,x.searches,num(x.tokens)])),
 $('p',{},$('small',{textContent:'Only public words and pages go to DeepSeek. Calls stop for the day or month when a limit is reached; 0 stops them.'}))))}
if(c){const lim=k=>{const i=$('input',{type:'number',min:0,step:'0.01',value:c.limits[k]});i.onchange=()=>call('limit',{k,v:+i.value}).then(show);return i};
const label=$('input',{placeholder:'for whom'}),amount=$('input',{type:'number',value:1,min:0,step:'0.1'}),uses=$('input',{type:'number',value:1,min:1});
const K=s.supporters;if(K)parts.push($('section',{},$('h2',{textContent:'Supporters (Ko-fi)'}),$('div',{className:'row'},big(K.supporters,'with a badge'),big(K.unclaimed,'gifts not linked to anybody')),table(['month','currency','amount','gifts'],K.months.map(m=>[m.month,m.currency,m.amount.toFixed(2),m.gifts])),$('p',{},$('small',{textContent:'Kept: when, how much, which currency, a hash of the transaction number, and the identity once claimed. Never names, e-mail or messages. Whatever goes into the community cloud is set above as "added (donations)".'}))));
const P=c.pool,pin=(k,v)=>{const i=$('input',{type:'number',min:0,step:'1',value:v});i.onchange=()=>call('pool',{[k]:+i.value}).then(show);return i};
parts.push($('h2',{textContent:'Cloud service'}),
$('section',{},$('h3',{textContent:'Community pool, this month'}),P?$('div',{className:'row'},big(usd(P.billed),'billed by the provider'+(P.billedAt?' ('+new Date(P.billedAt).toLocaleTimeString()+')':'')),big(Math.round(P.left*100)+' %','left for everybody'),big(usd(P.dayLimit),'may be spent today'),act(P.open?'Open to everybody: close (codes only)':'Codes only: open to everybody',()=>call('pool',{open:!P.open})),$('label',{},'free credits $ ',pin('free',P.free)),$('label',{},'added (donations) $ ',pin('extra',P.extra))):$('div',{className:'row'},$('label',{},'free credits $ ',pin('free',0)),$('label',{},'added (donations) $ ',pin('extra',0))),
 $('p',{},$('small',{textContent:'With a pool open to everybody, nobody needs a code (closed: only people with a code), up to the limit per person and day; what is left is spread over the days left. The provider bill is read every 5 minutes. The hard stop against charges is the spend limit in the provider dashboard (Modal: $0).'}))),
$('section',{className:'row'},big(usd(c.today),'today'),big(usd(c.month),'this month'),big(c.open,'connected'),big(c.errors,'provider errors'),act(c.on?'Turn the service off':'Turn the service on',()=>call('on',{on:!c.on}))),
$('section',{},$('h3',{textContent:'Limits in dollars'}),$('div',{className:'row'},$('label',{},'per day ',lim('day')),$('label',{},'per month ',lim('month')),$('label',{},'per person and day ',lim('personDay')))),
$('section',{},$('h3',{textContent:'What it was spent on'}),table(['stage','model','dollars','seconds or tokens','calls'],c.models.map(m=>[m.stage,m.model,usd(m.usd),Math.round(m.units),m.calls]))),
$('section',{},$('h3',{textContent:'Days'}),table(['day','dollars','calls'],c.days.map(d=>[d.day,usd(d.usd),d.calls]).reverse())),
$('section',{},$('h3',{textContent:'Invitation codes'}),$('div',{className:'row'},label,$('label',{},'dollars each ',amount),$('label',{},'people ',uses),act('Create',()=>call('code',{label:label.value,usd:+amount.value,uses:+uses.value}))),table(['code','for','dollars','left','until'],c.codes.map(x=>[x.code,x.label,usd(x.usd),x.left,new Date(x.until).toLocaleDateString()]))),
$('section',{},$('h3',{textContent:'People'}),table(['','key','spent','of',''],c.people.map(p=>[p.label,p.pk.slice(0,12)+'…',usd(p.spent),usd(p.usd),act(p.blocked?'Allow':'Block',()=>call('block',{pk:p.pk,yes:!p.blocked}))]))))}
at.replaceChildren(...parts)}
document.getElementById('in').onsubmit=async e=>{e.preventDefault();token=document.getElementById('token').value.trim().replace(/^ADMIN_TOKEN=/,'');if(/[^\x21-\x7e]/.test(token)){document.getElementById('err').textContent='Paste only the token: the part after ADMIN_TOKEN=';return}try{await show();sessionStorage.adminToken=token}catch(x){document.getElementById('err').textContent=x.message}};
if(token)show().catch(()=>{sessionStorage.removeItem('adminToken')});`;

export function admin(
  token: string,
  o: {
    gateway?: Gateway;
    usage: () => unknown;
    /** the knowledge collector's language model (lexicon/deepseek.ts): what it spent, and its limits */
    curator?: { report: () => unknown; limit: (l: { day: number; month: number }) => void };
    /** gifts on Ko-fi, never who gave them (supporters.ts) */ supporters?: () => unknown;
  },
) {
  const g = o.gateway;
  const hash = (s: string) => createHash('sha256').update(s).digest(),
    want = hash(token),
    tries = limiter(10, 600e3),
    failed = new Set<string>();
  const api: Record<string, (b: any) => unknown> = {
    stats: () => ({
      usage: o.usage(),
      ...(o.curator ? { curator: o.curator.report() } : {}),
      ...(o.supporters ? { supporters: o.supporters() } : {}),
      ...(g ? { cloud: { ...g.purse.report(), open: g.open, errors: g.stats.errors } } : {}),
    }),
    on: b => need(g).purse.set('on', b.on ? '1' : '0'),
    limit: b => {
      if (!['day', 'month', 'personDay'].includes(b.k) || !(Number(b.v) >= 0)) throw new Error('limit');
      need(g).purse.set('limit.' + b.k, String(Number(b.v)));
    },
    code: b => {
      const usd = Number(b.usd),
        uses = Math.floor(Number(b.uses));
      if (!(usd > 0 && usd <= 100) || !(uses >= 1 && uses <= 500)) throw new Error('code');
      return { code: need(g).purse.makeCode(String(b.label ?? '').slice(0, 60), usd, uses) };
    },
    block: b => need(g).purse.block(String(b.pk), !!b.yes),
    pool: b => {
      if (typeof b.open === 'boolean') need(g).purse.set('pool.open', b.open ? '1' : '0');
      for (const k of ['free', 'extra'])
        if (b[k] !== undefined) {
          if (!(Number(b[k]) >= 0 && Number(b[k]) <= 10000)) throw new Error('pool');
          need(g).purse.set('pool.' + k, String(Number(b[k])));
        }
    },
    curator: b => {
      if (!o.curator || !(Number(b.day) >= 0) || !(Number(b.month) >= 0)) throw new Error('curator');
      o.curator.limit({ day: Number(b.day), month: Number(b.month) });
    },
  };
  return async (q: http.IncomingMessage, r: http.ServerResponse, p: string, address: string): Promise<boolean> => {
    const head = {
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
        'content-security-policy':
          "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'",
      },
      give = (code: number, type: string, body: string) => {
        r.writeHead(code, { ...head, 'content-type': type });
        r.end(body);
        return true;
      };
    if (p === '/admin') return give(200, 'text/html; charset=utf-8', PAGE);
    if (p === '/admin.js') return give(200, 'text/javascript; charset=utf-8', SCRIPT);
    const what = p.match(/^\/admin\/([a-z]+)$/)?.[1];
    if (!what || q.method !== 'POST') return false;
    if (failed.has(address) && !tries(address)) return give(429, 'text/plain', 'Too many attempts');
    if (!timingSafeEqual(hash(String(q.headers.authorization ?? '').replace(/^Bearer /, '')), want)) {
      failed.add(address);
      log('admin-refused');
      return give(401, 'text/plain', 'No');
    }
    failed.delete(address);
    const f = api[what];
    if (!f) return give(404, 'text/plain', 'Unknown');
    let body = '';
    for await (const c of q) if ((body += c).length > 5000) return give(413, 'text/plain', 'Too long');
    try {
      const out = f(JSON.parse(body || '{}'));
      if (what !== 'stats') log('admin', { what });
      return give(200, 'application/json', JSON.stringify(out ?? { ok: true }));
    } catch {
      return give(400, 'text/plain', 'Bad request');
    }
  };
}
