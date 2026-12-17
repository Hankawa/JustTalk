// For the operator only: what the paid service costs, and the switch to turn it off. Exists only when ADMIN_TOKEN is set.
import { createHash, timingSafeEqual } from 'node:crypto';
import type http from 'node:http';
import type { Gateway } from './cloud/gateway.ts';
import { limiter, log } from './util.ts';

const PAGE = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>JustChat service</title>
<style>:root{color-scheme:light dark;font:15px/1.5 system-ui}body{max-width:960px;margin:auto;padding:20px}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}td,th{text-align:left;padding:5px 10px 5px 0;border-bottom:1px solid #8883}section{margin:26px 0}input{font:inherit;padding:5px 8px;width:9em}button{font:inherit;padding:5px 12px}.big{font-size:26px;font-weight:650}.row{display:flex;gap:26px;flex-wrap:wrap;align-items:end}.scroll{overflow-x:auto}small{opacity:.7}</style>
<body><h1>JustChat service</h1><div id="app"><form id="in"><label>Token <input type="password" id="token" autocomplete="current-password"></label> <button>Open</button> <span id="err"></span></form></div><script type="module" src="./admin.js"></script></html>`;
const SCRIPT = `const $=(t,p={},...c)=>{const e=Object.assign(document.createElement(t),p);e.append(...c);return e},at=document.getElementById('app');
let token=sessionStorage.adminToken??'';
const call=async(path,body)=>{const r=await fetch('./admin/'+path,{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body??{})});if(!r.ok)throw Error(r.status===401?'Wrong token':'Error '+r.status);return r.json()};
const usd=n=>'$'+n.toFixed(n<1?4:2);
const table=(head,rows)=>$('div',{className:'scroll'},$('table',{},$('tr',{},...head.map(h=>$('th',{textContent:h}))),...rows.map(r=>$('tr',{},...r.map(c=>c instanceof Node?$('td',{},c):$('td',{textContent:c}))))));
const act=(label,f)=>{const b=$('button',{textContent:label});b.onclick=async()=>{b.disabled=true;try{await f()}catch(e){alert(e.message)}await show()};return b};
async function show(){const s=await call('stats');
const lim=k=>{const i=$('input',{type:'number',min:0,step:'0.01',value:s.limits[k]});i.onchange=()=>call('limit',{k,v:+i.value}).then(show);return i};
const label=$('input',{placeholder:'for whom'}),amount=$('input',{type:'number',value:1,min:0,step:'0.1'}),uses=$('input',{type:'number',value:1,min:1});
at.replaceChildren(
$('section',{className:'row'},$('div',{},$('div',{className:'big',textContent:usd(s.today)}),'today'),$('div',{},$('div',{className:'big',textContent:usd(s.month)}),'this month'),$('div',{},$('div',{className:'big',textContent:s.open}),'connected'),$('div',{},$('div',{className:'big',textContent:s.errors}),'provider errors'),act(s.on?'Turn the service off':'Turn the service on',()=>call('on',{on:!s.on}))),
$('section',{},$('h2',{textContent:'Limits in dollars'}),$('div',{className:'row'},$('label',{},'per day ',lim('day')),$('label',{},'per month ',lim('month')),$('label',{},'per person and day ',lim('personDay')))),
$('section',{},$('h2',{textContent:'What it was spent on'}),table(['stage','model','dollars','seconds or tokens','calls'],s.models.map(m=>[m.stage,m.model,usd(m.usd),Math.round(m.units),m.calls]))),
$('section',{},$('h2',{textContent:'Days'}),table(['day','dollars','calls'],s.days.map(d=>[d.day,usd(d.usd),d.calls]).reverse())),
$('section',{},$('h2',{textContent:'Invitation codes'}),$('div',{className:'row'},label,$('label',{},'dollars each ',amount),$('label',{},'people ',uses),act('Create',()=>call('code',{label:label.value,usd:+amount.value,uses:+uses.value}))),table(['code','for','dollars','left','until'],s.codes.map(c=>[c.code,c.label,usd(c.usd),c.left,new Date(c.until).toLocaleDateString()]))),
$('section',{},$('h2',{textContent:'People'}),table(['','key','spent','of',''],s.people.map(p=>[p.label,p.pk.slice(0,12)+'…',usd(p.spent),usd(p.usd),act(p.blocked?'Allow':'Block',()=>call('block',{pk:p.pk,yes:!p.blocked}))]))))}
document.getElementById('in').onsubmit=async e=>{e.preventDefault();token=document.getElementById('token').value;try{await show();sessionStorage.adminToken=token}catch(x){document.getElementById('err').textContent=x.message}};
if(token)show().catch(()=>{sessionStorage.removeItem('adminToken')});`;

export function admin(token: string, g: Gateway) {
  const hash = (s: string) => createHash('sha256').update(s).digest(),
    want = hash(token),
    tries = limiter(10, 600e3),
    failed = new Set<string>();
  const api: Record<string, (b: any) => unknown> = {
    stats: () => ({ ...g.purse.report(), open: g.open, errors: g.stats.errors }),
    on: b => g.purse.set('on', b.on ? '1' : '0'),
    limit: b => {
      if (!['day', 'month', 'personDay'].includes(b.k) || !(Number(b.v) >= 0)) throw new Error('limit');
      g.purse.set('limit.' + b.k, String(Number(b.v)));
    },
    code: b => {
      const usd = Number(b.usd),
        uses = Math.floor(Number(b.uses));
      if (!(usd > 0 && usd <= 100) || !(uses >= 1 && uses <= 500)) throw new Error('code');
      return { code: g.purse.makeCode(String(b.label ?? '').slice(0, 60), usd, uses) };
    },
    block: b => g.purse.block(String(b.pk), !!b.yes),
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
