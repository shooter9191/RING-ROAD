import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
const origin=new URL(process.env.LOCAL_GAME||'http://127.0.0.1:5499').origin;if(!['127.0.0.1','localhost'].includes(new URL(origin).hostname))throw Error('local test only');
const staticServer=process.env.LOCAL_GAME?null:(await import('node:http')).createServer(async(req,res)=>{
 const root=new URL('../',import.meta.url);try{const pathname=new URL(req.url,origin).pathname;const file=new URL('.'+(pathname==='/'?'/index.html':pathname),root);
 if(!file.href.startsWith(root.href))throw Error('path');const content=await (await import('node:fs/promises')).readFile(file);
 res.writeHead(200,{'Content-Type':file.pathname.endsWith('.js')?'text/javascript':file.pathname.endsWith('.css')?'text/css':file.pathname.endsWith('.html')?'text/html':'application/octet-stream'});res.end(content);
 }catch{res.writeHead(404);res.end();}});
if(staticServer)await new Promise((ok,no)=>staticServer.once('error',no).listen(Number(new URL(origin).port),'127.0.0.1',ok));
const b=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||'/usr/bin/chromium'});
async function setup(ctx,dir,seed){
 const p=await ctx.newPage();p.setDefaultTimeout(6000);await p.goto(origin);await p.waitForFunction(()=>!!window.APP);
 await p.evaluate(async({dir,seed})=>{
  const s=await import('/js/state.js'),dyn=await import('/js/dynasty.js'),{POOL}=await import('/js/data/players.js'),{findTeam,seasonTeams}=await import('/js/data/teams.js'),
  l=await import('/js/sim/ai-contract-ledger.js'),{enableOfficialCourtLab}=await import('/js/sim/official-court.js'),{enableOfficialMarketLab}=await import('/js/sim/official-market.js'),
  {enableOfficialTradeLab}=await import('/js/sim/official-trade.js'),{ensurePickAssets}=await import('/js/sim/draft-assets.js'),{quickSim}=await import('/js/screens/season.js'),
  {evaluateTrade}=await import('/js/sim/trade-market.js'),{tradeDraft}=await import('/js/ui/trade-workspace-state.js');
  const r=s.newRun({seed});l.enrollNewRosterSave(r);r.phase='lineup';r.roster=structuredClone(POOL.slice(-8)).map(p=>({...p,price:p.salary}));dyn.initLeague(r);dyn.seedContracts(r);r.system='twin-towers';
  if(!l.installRosterLedger(r,{boundary:'new'}).ok||!enableOfficialMarketLab(r)||!enableOfficialCourtLab(r)||!enableOfficialTradeLab(r))throw Error('lab');
  s.autoLineup(r);s.buildSchedule(r);ensurePickAssets(r,3);r.phase='season';dyn.recomputeCap(r);r.season.goal={id:'wins'};r.revealDone=true;
  for(let i=0;i<5;i++){const f=r.season.games[i];if(!quickSim(r,findTeam(f.oppId),f).g)throw Error('G5');}
  r.social.buffs.trade={season:r.seasonNo,discount:0.08,label:'流言回应'};
  const picks=r.league.picks.filter(q=>q.owner==='me'&&q.year===2).map(q=>q.id);
  let prop=seed===73&&dir===1?{teamId:'ch1960',outIds:['p195'],inIds:['p154-veteran','p015-veteran'],outPickIds:picks}:null;
  if(!prop)seek:for(const t of seasonTeams(r)){const rs=l.officialRoster(r,t.id);for(const a of r.roster)for(const u of rs)for(const v of dir===1?rs.filter(x=>x!==u):r.roster.filter(x=>x!==a)){
   const z={teamId:t.id,outIds:dir===1?[a.id]:[a.id,v.id],inIds:dir===1?[u.cardId,v.cardId]:[u.cardId],outPickIds:picks};if(evaluateTrade(r,z).ok){prop=z;break seek;}}}
  if(!prop||!evaluateTrade(r,prop).ok)throw Error('proposal');
  window.prop=prop;if(!s.saveState(r))throw Error('save');window.APP.state=r;Object.assign(tradeDraft(r,prop.teamId),prop);
  APP.go('trade');
 },{dir,seed});return p;
}
async function status(p){return p.evaluate(async()=>{const s=await import('/js/state.js'),x=APP.state,y=s.loadState(),id=prop.teamId;return {count:x.roster.length,stored:y.roster.length,idx:y.season.idx,receipt:y.league.officialTransactions?.[1]?.filter(e=>e.kind==='trade').length||0,ai:y.league.contractLedger.teams[id].rows.length,dex:localStorage.getItem('r2r.dex'),prior:JSON.stringify(y.league.officialCourtSeasons[1].rounds.slice(0,5))};});}
try {for(const test of [{dir:1,width:390},{dir:-1,width:1440},{dir:-1,width:390},{dir:1,width:1440},{dir:1,width:390,stale:true}]){
 const {dir,width,stale}=test,ctx=await b.newContext({viewport:{width,height:width===1440?1000:844},isMobile:width<800,hasTouch:width<800,reducedMotion:'reduce'});
 await ctx.route('**/*',r=>new URL(r.request().url()).origin!==origin?r.abort():new URL(r.request().url()).pathname.startsWith('/api/')?r.fulfill({json:{top:[],records:[]}}):r.continue());
 const errors=[];ctx.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
 const p=await setup(ctx,dir,dir===1?73:7);const submit=p.getByRole('button',{name:/提交报价 · 成交/});await submit.waitFor();
 if(stale){
  const p2=await ctx.newPage();await p2.goto(origin);await p2.evaluate(async()=>{const s=await import('/js/state.js'),r=s.loadState();(await import('/js/sim/official-market.js')).enableOfficialMarketLab(r);(await import('/js/sim/official-court.js')).enableOfficialCourtLab(r);(await import('/js/sim/official-trade.js')).enableOfficialTradeLab(r);const f=r.season.games[r.season.idx];if(!(await import('/js/screens/season.js')).quickSim(r,(await import('/js/data/teams.js')).findTeam(f.oppId),f).g||!s.saveState(r))throw Error('secondary save');});
  const before=await status(p),local=await p.evaluate(()=>JSON.stringify(APP.state));await submit.click();const after=await status(p);assert.equal(await p.evaluate(saved=>JSON.stringify(APP.state)===saved,local),true);assert.deepEqual(after,before);assert.equal(after.idx,6);await p.getByText(/交易未保存/).first().waitFor();
 }else{
  await p.getByText(/交易后合同工资.*当季补贴.*实际占帽/).first().waitFor();
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
  const before=await status(p);await submit.click();
  const credit=await p.evaluate(async()=>{const r=APP.state,rows=r.league.officialTransactions[r.seasonNo].find(e=>e.kind==='trade').in.filter(q=>q.kind==='player');
    if(!rows.every(q=>r.roster.find(p=>p.id===q.id)?.price===q.salary10/10))throw Error('contract price mismatch');
    return (await import('/js/sim/trade-subsidy.js')).activeTradeSubsidy10(r);});assert.ok(credit>0);
  assert.equal((await status(p)).stored,8+dir);await p.evaluate(()=>APP.go('season'));
  const panel=p.getByRole('region',{name:'交易后名单调整'});await panel.waitFor();
  assert.equal(await p.getByRole('button',{name:'临场指挥',exact:true}).count(),0);
  if(dir===1){await panel.getByRole('button',{name:/选择裁掉/}).last().click();await p.getByRole('button',{name:'确认裁掉',exact:true}).click();}
  else {await panel.getByRole('button',{name:'SF · 落选秀',exact:true}).click();}
  await panel.getByRole('button',{name:/处理对方名单/}).click();await p.getByRole('button',{name:'临场指挥',exact:true}).waitFor();
  const after=await status(p);assert.equal(after.count,8);assert.equal(after.stored,8);assert.equal(after.ai,8);assert.equal(after.receipt,1);assert.equal(after.prior,before.prior);
  const skip=p.getByRole('button',{name:'先不发了',exact:true});if(await skip.isVisible())await skip.click();
  if(test.width===390&&dir===1){
   // Advance the same traded roster, resolve actual draft/market, then set one independent fixture salary
   // to the cap boundary so the offseason UI is tested deterministically (not a natural balance sample).
   await p.evaluate(async()=>{
     const r=APP.state,dyn=await import('/js/dynasty.js'),{findTeam}=await import('/js/data/teams.js'),{quickSim}=await import('/js/screens/season.js');
     while(r.season.idx<10){const f=r.season.games[r.season.idx];if(!quickSim(r,findTeam(f.oppId),f).g)throw Error('could not finish season');}
     r.phase='result';if(!dyn.runOffseason(r))throw Error('offseason deadlock');
     if((await import('/js/sim/trade-subsidy.js')).activeTradeSubsidy10(r)!==0)throw Error('still credited');
     (await import('/js/sim/draft-assets.js')).finishDraftOnDeparture(r);
     for(const q of [...r.roster])if(r.offseason.expiring.includes(q.id))dyn.release(r,q.id);
     const {makeWalkOn}=await import('/js/data/rookies.js');while(r.roster.length<8){if(!dyn.signPlayer(r,makeWalkOn(r,'SF')).ok)throw Error('walk-on');}
     const {openingRosterIssues}=await import('/js/sim/ai-contract-ledger.js'),{playOfficialMarketRound}=await import('/js/sim/official-market.js');
     for(let n=1;openingRosterIssues(r,2).length&&n<=12;n++)if(!playOfficialMarketRound(r,{round:n,pass:true}).ok)throw Error('AI round');
     const q=r.roster.find(v=>v.price>0),total=r.roster.reduce((n,p)=>n+p.price,0);
     q.price=Math.round((dyn.nextCap(r).limit-total+q.price+1)*10)/10;q.officialContract.salary10=Math.round(q.price*10);
     dyn.recomputeCap(r);if(dyn.canStartSeason(r).code!=='official-cap')throw Error('missing boundary guard '+JSON.stringify(dyn.canStartSeason(r)));
     window.cutName=q.cn; r.offseason.step='ready';if(!(await import('/js/state.js')).saveState(r))throw Error('save');APP.go('offseason');
   });
   await p.getByRole('button',{name:'去调整新季工资'}).click();const correction=p.getByRole('region',{name:'调整新季工资'});
   await correction.getByRole('button',{name:new RegExp('选择裁掉 '+await p.evaluate(()=>cutName))}).click();await p.getByRole('button',{name:'确认裁掉',exact:true}).click();
   await p.getByRole('button',{name:'PG · 落选秀',exact:true}).click();
   assert.ok(await p.evaluate(async()=>{const r=APP.state;return r.roster.length===8&&(await import('/js/dynasty.js')).canStartSeason(r).ok;}));
   await p.evaluate(()=>{APP.state.offseason.step='ready';APP.go('offseason')});await p.getByRole('button',{name:'开始第 2 季'}).click();
   await p.waitForFunction(()=>APP.state.seasonNo===2&&APP.state.phase==='season');
   assert.equal(await p.evaluate(async()=>(await import('/js/sim/trade-subsidy.js')).activeTradeSubsidy10(APP.state)),0);
  }else{
   await p.getByRole('button',{name:'临场指挥',exact:true}).click();await p.waitForFunction(()=>!!window.__GAME__);
  }
 }
 assert.deepEqual(errors,[]);console.log('✓ actual trade submit and season UI',test);await ctx.close();
}}finally{await b.close();staticServer?.close();}
