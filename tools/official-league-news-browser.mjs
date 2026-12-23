// Run with FIXTURE_DIR pointing at real seed73 official-activation-career --contender output.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {newRun,autoLineup} from '../js/state.js';
import {POOL} from '../js/data/players.js';
import {initLeague,seedContracts} from '../js/dynasty.js';
import {requestOfficialRoster,enterOfficialSeason} from '../js/sim/official-activation.js';
const {chromium}=createRequire(import.meta.url)('playwright');
const r=newRun({seed:73});requestOfficialRoster(r);r.phase='lineup';r.system='twin-towers';
r.roster=structuredClone(POOL.slice(-8)).map(p=>({...p,price:p.salary}));initLeague(r);seedContracts(r);autoLineup(r);
const first=enterOfficialSeason(r).run,last=JSON.parse(readFileSync(process.env.FIXTURE_DIR+'/result15.json'));
const b=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||'/usr/bin/chromium'}),origin='http://localhost:5417';
try {for(const w of [390,1440]){
 const ctx=await b.newContext({viewport:{width:w,height:w===390?844:1000},isMobile:w===390,hasTouch:w===390});
 const api=[],errors=[];await ctx.route('**/*',async q=>{const u=new URL(q.request().url());if(u.origin!==origin)return q.abort();if(u.pathname.startsWith('/api/')){api.push(u.pathname);return q.fulfill({json:{top:[]}});}
 const base=new URL('../',import.meta.url),f=new URL('.'+(u.pathname==='/'?'/index.html':u.pathname),base);if(!f.href.startsWith(base.href))return q.abort();try{return await q.fulfill({body:readFileSync(f),contentType:f.pathname.endsWith('.js')?'text/javascript':f.pathname.endsWith('.css')?'text/css':f.pathname.endsWith('html')?'text/html':'application/octet-stream'});}catch{return q.abort();}});
 const p=await ctx.newPage();p.setDefaultTimeout(30000);p.on('pageerror',e=>errors.push(e.message));await p.goto(origin,{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>window.APP);
 const mount=(state,dest)=>p.evaluate(async({state,dest})=>{const s=await import('/js/state.js');localStorage.setItem('r2r.nick','记者');if(!s.saveState(state))throw Error('save fixture');APP.state=state;APP.go(dest,dest==='social'?{tab:'league-news'}:{});},{state,dest});
 await mount(first,'season');const snap=()=>p.evaluate(()=>[JSON.stringify(APP.state),Object.fromEntries(Object.entries(localStorage).filter(([k])=>/save|slot|record|dynast/i.test(k)))]);const firstData=await snap();api.length=0;
 await p.getByRole('button',{name:'看联盟实力前瞻'}).click();await p.getByRole('heading',{name:'联盟实力前瞻'}).waitFor();assert.equal(await p.locator('.ln-team').count(),15);
 if(w===390 && process.env.SHOT_DIR)await p.screenshot({animations:'disabled',path:process.env.SHOT_DIR+'/first-preview-390.png'});
 await p.locator('.ln-team summary').first().click();await p.getByText('首发五人',{exact:true}).first().waitFor();
 await p.getByText('其余 10 支球队',{exact:true}).click();assert.deepEqual(await snap(),firstData);assert.deepEqual(api,[]);
 await mount(last,'social');await p.getByRole('heading',{name:/第 15 季.*休赛期/}).waitFor();const archived=await snap();api.length=0;
 await p.getByLabel('选择夏窗').selectOption('2');await p.getByText('查看全部变动',{exact:false}).first().click();await p.getByText(/真人新秀/).first().waitFor();
 await p.getByText('逐队实力对照',{exact:true}).click();assert.ok(await p.getByText('本次夏窗没有已成交的 AI 队际交易。',{exact:true}).isVisible());
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);assert.deepEqual(await snap(),archived);assert.deepEqual(api,[]);assert.deepEqual(errors,[]);
 if(process.env.PEER_FIXTURE){
   const live=JSON.parse(readFileSync(process.env.PEER_FIXTURE));await mount(live,'season');
   await p.getByRole('button',{name:'看上个夏窗的联盟变动'}).waitFor();const prev=await snap();api.length=0;
   await p.getByRole('button',{name:'看上个夏窗的联盟变动'}).click();await p.getByRole('heading',{name:'第 2 季休赛期总报'}).waitFor();
   const actual=live.league.officialTransactions[2].filter(e=>e.kind==='ai-trade'),lead=p.locator('.ln-deck');assert.ok(actual.length>0);
   assert.ok((await lead.textContent()).includes(actual[0].out[0].cn));assert.ok((await lead.textContent()).includes(actual[0].in[0].cn));
   assert.ok(await p.getByText('本次夏窗共有 '+actual.length+' 笔已成交的 AI 队际交易。',{exact:true}).isVisible());
   if(w===390&&process.env.SHOT_DIR)await p.screenshot({animations:'disabled',path:process.env.SHOT_DIR+'/true-summer-390.png'});
   for(const e of actual)assert.ok((await p.locator('.ln-events').first().innerText()).includes(e.out[0].cn));
   assert.deepEqual(await snap(),prev);assert.deepEqual(api,[]);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
   console.log('✓ genuine peer producer → actual published headline:',await lead.textContent());
 }
 console.log('✓ real seed73 first-tipoff shortcut, 15-team lineup, completed summer, historical selector, no overflow/save/ranking calls',w);await ctx.close();
}}finally{await b.close();}
