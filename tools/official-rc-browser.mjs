// Offline cross-PR acceptance: one real save, no injected results, receipts, or news.
// Only the initial seed/eight drafted cards are fixtures. No network/leaderboard writes.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
const {chromium}=createRequire(import.meta.url)('playwright');
const long=process.env.UNIFIED15==='1';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||'/usr/bin/chromium'});
const origin='http://localhost:5128',base=new URL('../',import.meta.url);
async function journey(seed){
 const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
 const errors=[],writes=[];await ctx.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());if(req.method()!=='GET')writes.push([req.method(),u.pathname]);if(u.origin!==origin)return route.abort();
  if(u.pathname.startsWith('/api/'))return route.fulfill({json:{records:[],top:[]}});
  const f=new URL('.'+(u.pathname==='/'?'/index.html':u.pathname),base);if(!f.href.startsWith(base.href))return route.abort();
  try{return await route.fulfill({body:readFileSync(f),contentType:f.pathname.endsWith('.js')?'text/javascript':f.pathname.endsWith('.css')?'text/css':f.pathname.endsWith('html')?'text/html':'application/octet-stream'});}catch{return route.abort();}
 });
 await ctx.addInitScript(()=>{localStorage.setItem('r2r.nick','测试经理');localStorage.setItem('r2r.onboarded','1');});
 const p=await ctx.newPage();p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(e.message));
 const btn=t=>p.getByRole('button',{name:t,exact:typeof t==='string'});
 async function dismiss(){for(let n=0;n<5 && await p.locator('#modalRoot.is-open').isVisible();n++){
  const a=p.locator('#modalRoot').getByRole('button',{name:/先不发|知道了|稍后再选|跳过|先不|暂不|不接招/}).first();
  if(!await a.isVisible())throw Error('unexpected modal: '+await p.locator('#modalRoot').innerText());await a.click();}}
 async function resume(){await p.reload();await p.locator('[data-act=resume]').click();await p.waitForFunction(()=>!!APP.state);await dismiss();}
 try{
  await p.goto(origin);await p.locator('[data-act=mode-standard]').click();await p.waitForFunction(()=>APP.state?.rosterLedgerEnrollment===1);
  await p.evaluate(async ({seed,long})=>{
   const s=await import('/js/state.js'),d=await import('/js/dynasty.js'),{POOL}=await import('/js/data/players.js'),a=await import('/js/sim/official-activation.js');
   const r=s.newRun({seed,...(long&&{seasonFormat:'unified15'})});if(!a.requestOfficialRoster(r))throw Error('opt-in failed');
   r.phase='lineup';r.system='twin-towers';r.roster=structuredClone(POOL.slice(-8)).map(x=>({...x,price:x.salary}));d.initLeague(r);d.seedContracts(r);s.autoLineup(r);
   const z=a.enterOfficialSeason(r);if(!z.ok)throw Error(z.reason);z.run.revealDone=true;if(!s.saveState(z.run))throw Error('fixture save');
   APP.state=z.run;APP.go('season');
  },{seed,long});
  await btn('看联盟实力前瞻').click();await p.getByRole('heading',{name:'联盟实力前瞻'}).waitFor();assert.equal(await p.locator('.ln-team').count(),15);await p.locator('.ln-team summary').first().click();await p.getByText('首发五人',{exact:true}).first().waitFor();
  const z=await p.evaluate(async()=>{
   const r=APP.state,s=await import('/js/state.js'),{findTeam,seasonTeams}=await import('/js/data/teams.js'),{quickSim}=await import('/js/screens/season.js'),l=await import('/js/sim/ai-contract-ledger.js'),m=await import('/js/sim/trade-market.js');
   for(let k=0;k<(r.seasonFormat==='unified15'?7:5);k++){const g=r.season.games[r.season.idx];if(!quickSim(r,findTeam(g.oppId),g).g)throw Error('regular sim');}
   if(!s.saveState(r))throw Error('G5 save');APP.go('season');
   const picks=m.ownedPicks(r,'me').filter(q=>q.year===2).map(q=>q.id);
   for(const t of seasonTeams(r)){const rows=l.officialRoster(r,t.id);for(const a of r.roster.filter(x=>!x.locked))for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length;j++){
     const z={teamId:t.id,outIds:[a.id],inIds:[rows[i].cardId,rows[j].cardId],outPickIds:picks};
     const q=m.evaluateTrade(r,z);if(q.ok&&q.accepted){const pay=l.officialPayroll(r,t.id);return {...z,pay:[pay.salary10,pay.limit10-q.otherRoom10,pay.room10,q.otherRoom10,pay.limit10]};}
   }}throw Error('no real accepted 1:2 quote');
  });
  await dismiss();await btn(/发起交易/).first().click();const box=p.locator('#screen-trade'),b=k=>box.locator('[data-trade-focus="'+k+'"]');
  const side=async k=>{const h=box.locator('.tr-side-toggle.'+k);if(await h.getAttribute('aria-expanded')!=='true')await h.click();};
  await b('team').selectOption(z.teamId);await side('out');for(const id of z.outIds)await b('player:out:'+id).click();for(const id of z.outPickIds)await b('pick:out:'+id).click();
  await side('in');await b('fold-reserve').click();for(const id of z.inIds)await b('player:in:'+id).click();
  const pay=box.getByRole('region',{name:'对方工资账'});assert.deepEqual(await pay.locator('data').evaluateAll(ns=>ns.map(x=>Number(x.value))),z.pay);
  await box.getByText(/交易后合同工资.*当季补贴.*实际占帽/).first().waitFor();
  await box.getByRole('button',{name:/提交报价 · 成交/}).click();await b('book:history').click();assert.equal(await box.locator('details.tr-receipt').count(),1);
  await resume();await p.evaluate(()=>APP.go('season'));const panel=p.getByRole('region',{name:'交易后名单调整'});await panel.waitFor();
  const before=await p.evaluate(id=>[APP.state.roster.length,APP.state.league.contractLedger.teams[id].rows.length],z.teamId);assert.deepEqual(before,[9,7]);
  await panel.getByRole('button',{name:/选择裁掉/}).last().click();await btn('确认裁掉').click();await panel.getByRole('button',{name:/处理对方名单/}).click();
  await btn('临场指挥').waitFor();await dismiss();
  await p.evaluate(async()=>{
   const r=APP.state,s=await import('/js/state.js'),ss=await import('/js/screens/season.js'),B=await import('/js/screens/bracket.js'),{findTeam}=await import('/js/data/teams.js'),{teamProfile}=await import('/js/sim/ratings.js');
   while(r.phase==='season'){const f=r.season.games[r.season.idx];if(!ss.quickSim(r,findTeam(f.oppId),f).g)throw Error('G6–10');}
   while(r.phase==='playoffs'){const i=B.currentSeries(r),g=B.quickPlayoffGame(r,findTeam(i.oppId),i,teamProfile(r));if(!B.settleQuickPlayoffGame(r,g,i))throw Error('playoff');if(r.rewardPending){B.simOthers(r);if(B.advanceRound(r)){r.champion=r.bracket.champion==='me';r.phase='result';break;}B.applyReward(r,'off');}}
   if(r.phase!=='result'||!s.saveState(r))throw Error('result save');APP.go('result');
  });
  await btn('进入休赛期').click();const waiver=btn('放弃并进入休赛期');if(await waiver.isVisible())await waiver.click();
  await p.waitForFunction(()=>APP.state?.phase==='offseason');
  await p.evaluate(async()=>{
   const r=APP.state,s=await import('/js/state.js'),d=await import('/js/dynasty.js'),{finishDraftOnDeparture}=await import('/js/sim/draft-assets.js'),{makeWalkOn}=await import('/js/data/rookies.js'),{openingRosterIssues}=await import('/js/sim/ai-contract-ledger.js'),{playOfficialMarketRound}=await import('/js/sim/official-market.js');
   finishDraftOnDeparture(r);for(const x of [...r.roster])if(r.offseason.expiring.includes(x.id))d.release(r,x.id);
   while(r.roster.length<8)if(!d.signPlayer(r,makeWalkOn(r,['PG','SG','SF','PF','C'][r.roster.length%5])).ok)throw Error('walk-on');
   for(let i=(r.offseason.publicRound||0)+1;openingRosterIssues(r,2).length&&i<=20;i++){const q=playOfficialMarketRound(r,{round:i,pass:true});if(!q.ok)throw Error(q.reason);}
   const gate=d.canStartSeason(r);if(!gate.ok)throw Error(gate.msg);if(!s.saveState(r))throw Error('summer save');APP.go('offseason');
  });
  await p.locator('button.off-step').filter({hasText:'开赛'}).click();await btn('开始第 2 季').click();
  const con=btn(/放弃本届 .* 签并开赛/);if(await con.isVisible())await con.click();await p.waitForFunction(()=>APP.state?.seasonNo===2);
  const receipts=()=>p.evaluate(async()=>{
    const r=APP.state,s=await import('/js/state.js'),j=await import('/js/sim/trade-journal.js'),x=s.loadState();
    if(!x||x.seasonNo!==2||j.officialDeskHistory(r).length!==1)throw Error('user journal mixed with peer trades or save drift');
    return (x.league.officialTransactions[2]||[]).filter(e=>e.kind==='ai-trade');
  });
  const events=await receipts();await resume();assert.deepEqual(await receipts(),events);
  await btn('看上个夏窗的联盟变动').click();await p.getByRole('heading',{name:'第 2 季休赛期总报'}).waitFor();
  if(events.length){const headline=await p.locator('.ln-deck').innerText(),rows=await p.locator('.ln-events').first().innerText();
   for(const e of events)for(const a of [...e.in,...e.out])assert.ok(rows.includes(a.cn),a.cn);
   for(const a of [...events[0].out,...events[0].in])assert.ok(headline.includes(a.cn),headline);
   console.log('✓ same real save',JSON.stringify({seed,uneven:z,inOut:before,peer:events.map(e=>[e.from,e.to,e.out[0].cn,e.in[0].cn]),headline}));
  }else{await p.getByText('本次夏窗没有已成交的 AI 队际交易。',{exact:true}).waitFor();console.log('✓ genuine quiet summer',seed);}
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);return events.length;
 }finally{await ctx.close();}
}
try{let deals=0;for(const seed of [73,19,42]){deals=await journey(seed);if(deals)break;}assert.ok(deals,'at least one real peer-trade headline required');}finally{await browser.close();}
