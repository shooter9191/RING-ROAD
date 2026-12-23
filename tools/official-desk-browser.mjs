import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
const origin=new URL(process.env.LOCAL_GAME||'http://127.0.0.1:5503').origin;if(!['127.0.0.1','localhost'].includes(new URL(origin).hostname))throw Error('local test only');
const staticServer=process.env.LOCAL_GAME?null:(await import('node:http')).createServer(async(req,res)=>{
 const root=new URL('../',import.meta.url);try{const pathname=new URL(req.url,origin).pathname;const file=new URL('.'+(pathname==='/'?'/index.html':pathname),root);
 if(!file.href.startsWith(root.href))throw Error('path');const content=await (await import('node:fs/promises')).readFile(file);
 res.writeHead(200,{'Content-Type':file.pathname.endsWith('.js')?'text/javascript':file.pathname.endsWith('.css')?'text/css':file.pathname.endsWith('.html')?'text/html':'application/octet-stream'});res.end(content);
 }catch{res.writeHead(404);res.end();}});
if(staticServer)await new Promise((ok,no)=>staticServer.once('error',no).listen(Number(new URL(origin).port),'127.0.0.1',ok));
const b=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||'/usr/bin/chromium'});
const {readFileSync}=await import('node:fs'), root=process.env.DESK_FIXTURES;
if(!root)throw Error('先用 FIXTURE_DIR=临时目录 运行 official-activation-career.mjs');
async function start(width){
 const ctx=await b.newContext({viewport:{width,height:width===390?844:1000},isMobile:width===390,hasTouch:width===390});const errors=[],writes=[];
 ctx.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
 await ctx.route('**/*',route=>{const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();if(u.pathname.startsWith('/api/')){
  if(route.request().method()!=='GET')writes.push(u.pathname);return route.fulfill({json:{top:[],records:[]}});}
 return route.continue();});
 await ctx.addInitScript(()=>{if(!['localhost','127.0.0.1'].includes(location.hostname))return;localStorage.setItem('r2r.nick','测试经理');localStorage.setItem('r2r.onboarded','1');});
 const p=await ctx.newPage();p.setDefaultTimeout(18000);await p.goto(origin);await p.waitForFunction(()=>!!window.APP);
 return {ctx,p,errors,writes};
}
const btn=(p,s)=>p.getByRole('button',{name:s,exact:true});

async function dismissEvents(p){
 const modal=p.locator('#modalRoot.is-open');for(let n=0;n<4&&await modal.isVisible();n++){
  console.log('game event',await modal.locator('button').allTextContents());
  const b=modal.getByRole('button',{name:/先不发|知道了|稍后再选|跳过|先不|暂不|不接招/}).first();if(!await b.isVisible())throw Error('unexpected event '+await modal.innerText());await b.click();
 }
}
try{
 for(const [mode,width] of [['regular',390],['summer',390],['regular',1440],['stale',390]]){
 const {ctx,p,errors,writes}=await start(width),w=JSON.parse(readFileSync(root+'/'+(mode==='summer'?'summer':'regular')+'.json'));
 const {z,r,s}=w,summer=mode==='summer',screen=summer?'offseason':'trade';
 await p.evaluate(async({r,summer})=>{const st=await import('/js/state.js');r.revealDone=true;if(!st.saveState(r))throw Error('fixture');APP.state=r;APP.go(summer?'offseason':'season');},{r,summer});
 if(!summer)await dismissEvents(p);
 if(!summer)await p.getByRole('button',{name:/发起交易/}).first().click();
 const box=p.locator('#screen-'+screen),b=k=>box.locator('[data-trade-focus="'+k+'"]'),chips=()=>box.locator('.tr-quote-chip');
 const side=async k=>{const h=box.locator('.tr-side-toggle.'+k);if(await h.getAttribute('aria-expanded')!=='true')await h.click();};
 await b('team').selectOption(z.teamId);await side('in');
 assert.match(await b('fold-first').innerText(),/首发席 · 5/);assert.match(await b('fold-reserve').innerText(),/替补席 · 3/);await b('fold-reserve').click();
 const ids=await box.locator('.tr-asset[data-kind=in]').evaluateAll(ns=>ns.map(n=>n.dataset.id));
 const rows=r.league.contractLedger.teams[z.teamId].rows;assert.deepEqual(ids.sort(),rows.map(q=>q.cardId).sort());
 for(const q of rows){assert.match(await b('player:in:'+q.cardId).innerText(),new RegExp('剩 '+(q.end-(r.seasonNo+(summer?1:0))+1)+' 年'));} 
 await side('out');for(const id of z.outIds)await b('player:out:'+id).click();
 for(const id of z.outPickIds||[])await b('pick:out:'+id).click();
 await side('in');await b('star:'+z.inIds[0]).click();
 await b('team').selectOption(rows.length&&Object.keys(r.league.contractLedger.teams).find(id=>id!==z.teamId));
 await b('book:watch').click();const watched=await p.evaluate(async()=>({slot:APP.state.slotId,revision:APP.state.saveRevision,rows:APP.state.tradeWatch,persisted:(await import('/js/state.js')).loadState()?.tradeWatch,panel:document.querySelector('.tr-book-panel')?.textContent,toast:document.querySelector('#toast')?.textContent}));assert.ok(watched.rows?.some(x=>x.id===z.inIds[0]),JSON.stringify(watched));await b('target:'+z.inIds[0]).click();assert.equal(await b('team').inputValue(),z.teamId);
 for(const id of z.inIds.slice(1))await b('player:in:'+id).click();
 if(!summer){
   const add=box.locator('.tr-sweet-add');await add.click();const n=await chips().count();
   assert.equal(await p.evaluate(()=>APP.state.trades.count),0);await box.locator('.tr-sweet-undo').click();assert.equal(await chips().count(),n-1);await add.click();
   assert.match(await box.locator('.tr-signed-balance').innerText(),/净差不等于能成交/);
 }
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
 const proposal=summer?z:w.plus,expected=await p.evaluate(async z=>{const r=APP.state,pay=(await import('/js/sim/ai-contract-ledger.js')).officialPayroll(r,z.teamId),q=(await import('/js/sim/trade-market.js')).evaluateTrade(r,z);
  return [pay.salary10,pay.limit10-q.otherRoom10,pay.room10,q.otherRoom10,pay.limit10];},proposal);
 const ledger=box.getByRole('region',{name:'对方工资账'});assert.equal(await ledger.count(),1,'must show actual AI cap even on accepted quote');
 assert.deepEqual(await ledger.locator('data').evaluateAll(xs=>xs.map(x=>Number(x.value))),expected);
 const rendered=await ledger.innerText();for(const n of expected)assert.ok(rendered.includes((n/10).toFixed(1)),rendered);assert.ok(!/补贴/.test(rendered));
 const submit=box.getByRole('button',{name:/提交报价 · 成交后/});
 if(mode==='stale'){
   const other=await ctx.newPage();await other.goto(origin);await other.waitForFunction(()=>!!window.APP);
   const later=await other.evaluate(async()=>{const st=await import('/js/state.js'),x=st.loadState();x.testRevisionNote='latest';if(!st.saveState(x))throw Error('competing save');return JSON.stringify(st.loadState());});
   const before=await p.evaluate(()=>JSON.stringify(APP.state));await b('star:'+z.inIds[0]).click();await p.getByText(/关注未保存/).first().waitFor();assert.equal(await p.evaluate(()=>JSON.stringify(APP.state)),before);
   await submit.click();await p.getByText(/交易未保存/).first().waitFor();assert.equal(await p.evaluate(()=>JSON.stringify(APP.state)),before);
   assert.equal(await p.evaluate(async()=>JSON.stringify((await import('/js/state.js')).loadState())),later);
 }else{
   await submit.click();await b('book:history').click();const receipt=box.locator('details.tr-receipt');assert.equal(await receipt.count(),1);await receipt.locator('summary').click();assert.match(await receipt.innerText(),/合同|剩 .* 年/);
   const saved=await p.evaluate(async()=>{const x=(await import('/js/state.js')).loadState();return {team:x.league.contractLedger.teams,count:x.roster.length,receipts:Object.values(x.league.officialTransactions||{}).flat().filter(e=>e.kind==='trade')};});
   assert.equal(saved.receipts.length,1);assert.equal(saved.count,summer?9:8);assert.equal(saved.team[z.teamId].rows.length,summer?7:8);
   await b('book:watch').click();assert.match(await box.locator('.tr-book-panel').innerText(),/已加盟本队/);
   await p.reload();await p.locator('[data-act=resume]').click();await p.waitForFunction(()=>!!APP.state);
   await dismissEvents(p);
   if(!summer&&await p.evaluate(()=>APP.screen!=='trade'))await p.getByRole('button',{name:/发起交易/}).first().click();
   await b('book:history').click();assert.equal(await box.locator('details.tr-receipt').count(),1);
 }
 assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);await ctx.close();console.log('✓ real desk',mode,width);
 }
 {const {p,ctx,errors,writes}=await start(390);
  await p.evaluate(async()=>{const st=await import('/js/state.js'),{POOL}=await import('/js/data/players.js'),d=await import('/js/dynasty.js'),ss=await import('/js/screens/season.js'),{findTeam}=await import('/js/data/teams.js');
   const r=st.newRun({seed:424242});r.phase='season';r.system='twin-towers';r.revealDone=true;r.roster=structuredClone(POOL.slice(-8)).map(p=>({...p,price:p.salary}));d.initLeague(r);d.seedContracts(r);st.autoLineup(r);st.buildSchedule(r);
   for(let i=0;i<5;i++){const f=r.season.games[i];if(!ss.quickSim(r,findTeam(f.oppId),f).g)throw Error('G5');}
   if(!st.saveState(r))throw Error('fixture');APP.state=r;APP.go('trade');});
  await p.locator('#screen-trade .tr-side-toggle.in').click();
  assert.equal(await p.locator('#screen-trade .tr-desk-books,#screen-trade .tr-market-group,#screen-trade .tr-watch-star').count(),0);
  assert.ok(await p.locator('#screen-trade [data-kind=in].tr-asset').count()>8);assert.equal(await p.evaluate(()=>APP.state.officialDynasty),undefined);
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);await ctx.close();console.log('✓ legacy ordinary G5 desk retains original listing and no official UI');
 }
}finally{await b.close();if(staticServer)await new Promise(ok=>staticServer.close(ok));}
