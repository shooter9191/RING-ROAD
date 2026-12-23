import assert from 'node:assert/strict';
import {newRun,autoLineup,buildSchedule} from '../js/state.js';import {POOL} from '../js/data/players.js';import {findTeam,seasonTeams} from '../js/data/teams.js';
import {seedContracts,initLeague,recomputeCap} from '../js/dynasty.js';import {ensurePickAssets} from '../js/sim/draft-assets.js';import {quickSim} from '../js/screens/season.js';
import {enrollNewRosterSave,installRosterLedger,officialRoster,officialPayroll} from '../js/sim/ai-contract-ledger.js';import {enableOfficialCourtLab} from '../js/sim/official-court.js';
import {enableOfficialMarketLab,officialTransactions} from '../js/sim/official-market.js';import {enableOfficialTradeLab} from '../js/sim/official-trade.js';
import {ensureLeagueRosters,evaluateTrade,executeTrade,offerPlayers,tradeLineupPreview} from '../js/sim/trade-market.js';
function fresh(seed=424242){
 const r=newRun({seed});assert.ok(enrollNewRosterSave(r));r.phase='lineup';r.roster=structuredClone(POOL.slice(-8)).map(p=>({...p,price:p.salary}));initLeague(r);seedContracts(r);r.system='twin-towers';
 assert.ok(installRosterLedger(r,{boundary:'new'}).ok);assert.ok(enableOfficialMarketLab(r));assert.ok(enableOfficialCourtLab(r));assert.ok(enableOfficialTradeLab(r));
 autoLineup(r);buildSchedule(r);ensurePickAssets(r,3);r.phase='season';recomputeCap(r);
 for(let i=0;i<5;i++){const f=r.season.games[i];quickSim(r,findTeam(f.oppId),f);}return r;
}
const r=fresh(),all=seasonTeams(r);assert.deepEqual(Object.values(ensureLeagueRosters(r)).map(x=>x.length),Array(15).fill(8));assert.equal(r.league.aiRosters,undefined);
const fake=POOL[0];assert.deepEqual(offerPlayers(r,{fromId:all[0].id,getIds:[fake.id],getPlayer:fake},'get'),[]);
const assets=r.league.picks.filter(p=>p.owner==='me'&&p.year===2), paid=JSON.stringify(r);
let hit;
for(const t of all){for(const row of officialRoster(r,t.id))for(const p of r.roster){
 const proposal={teamId:t.id,outIds:[p.id],inIds:[row.cardId],outPickIds:assets.map(x=>x.id)};
 const ev=evaluateTrade(r,proposal);if(!hit&&ev.ok)hit={t,row,p,proposal,ev};
}if(hit)break;}
assert.ok(hit);assert.equal(JSON.stringify(r),paid);
const {t,row,p,proposal,ev}=hit;const old=officialPayroll(r,t.id),qagain=tradeLineupPreview(r,ev);assert.equal(JSON.stringify(r),paid);assert.ok(qagain);
const bad={...proposal,inIds:['NOT-OWNED']};assert.ok(!executeTrade(r,bad).done);assert.equal(JSON.stringify(r),paid);
const receipt=executeTrade(r,proposal);assert.ok(receipt.done,receipt.reasons);const moved=r.roster.find(x=>x.id===row.cardId);
assert.deepEqual([moved.price,moved.contract,moved.officialContract.start,moved.officialContract.end],[row.salary10/10,row.end-r.seasonNo+1,row.start,row.end]);
assert.equal(officialPayroll(r,t.id).salary10,old.salary10-row.salary10+Math.round(p.price*10));assert.equal(officialRoster(r,t.id).find(q=>q.cardId===p.id).player.injury,p.injury);
assert.ok(assets.every(x=>r.league.picks.find(y=>y.id===x.id).owner===t.id));assert.equal(r.league.aiRosters,undefined);
assert.equal(officialTransactions(r,1).filter(x=>x.kind==='trade').length,1);const after=JSON.stringify(r);assert.ok(!executeTrade(r,proposal).done);assert.equal(JSON.stringify(r),after);
console.log('✓ Real G5 bilateral transfer: both sides actual salary/years, draft assets, exact 8, detached valuation/preview, rejection zero writes, no legacy pool fallback.');
{
 const {reconcileTradeTeam,officialTradeRosterIssue}=await import('../js/sim/official-trade.js'),{release,signPlayer}=await import('../js/dynasty.js'),{makeWalkOn}=await import('../js/data/rookies.js');
 for(const dir of [1,-1]){
  const x=fresh(7),clubs=seasonTeams(x), xs=x.roster.slice(), past=JSON.stringify(x.league.officialCourtSeasons[1].rounds);
  const picks=x.league.picks.filter(q=>q.owner==='me'&&q.year===2).map(q=>q.id);
  let offer;
  seek:for(const club of clubs){
   const os=officialRoster(x,club.id);for(const a of xs)for(const b of os){
    const more=dir>0?os.filter(p=>p!==b):xs.filter(p=>p!==a);
    for(const c of more){
     const z={teamId:club.id,outIds:dir>0?[a.id]:[a.id,c.id],inIds:dir>0?[b.cardId,c.cardId]:[b.cardId],outPickIds:picks};
     const e=evaluateTrade(x,z);if(e.ok){offer=z;break seek;}
   }}
  }
  assert.ok(offer,'paired 1:2 and 2:1 must be possible on actual contracts');const done=executeTrade(x,offer);assert.ok(done.done);assert.equal(x.roster.length,8+dir);const f=x.season.games[5],nt=findTeam(f.oppId);
  assert.ok(officialTradeRosterIssue(x));const before=JSON.stringify(x);assert.equal(quickSim(x,nt,f).g,null);assert.equal(JSON.stringify(x),before);
  if(dir>0){release(x,done.incoming[0].id);}else{assert.ok(signPlayer(x,makeWalkOn(x,'SF')).ok);}
  const fix=reconcileTradeTeam(x,offer.teamId);assert.ok(fix.ok,JSON.stringify(fix));assert.equal(x.roster.length,8);assert.equal(officialRoster(x,offer.teamId).length,8);
  assert.equal(officialTradeRosterIssue(x),null);assert.equal(JSON.stringify(x.league.officialCourtSeasons[1].rounds),past);
  assert.ok(quickSim(x,nt,x.season.games[5]).g);console.log(dir>0?'1:2':'2:1',offer.teamId,fix.reason||'actual signed eight');
 }
}
// The old owner is an actual future opponent, not just a line in a trade receipt.
{
 const {runOffseason,startNextSeason,canStartSeason,release,signPlayer}=await import('../js/dynasty.js');
 const {playOfficialMarketRound}=await import('../js/sim/official-market.js'),{finishDraftOnDeparture}=await import('../js/sim/draft-assets.js');
 const {openingRosterIssues}=await import('../js/sim/ai-contract-ledger.js'),{makeWalkOn}=await import('../js/data/rookies.js');
 const {opponentAtLiveTipoff}=await import('../js/screens/game.js'),{buyoutCandidates}=await import('../js/screens/trade.js');
 const x=fresh(424242),clubs=seasonTeams(x),target=clubs.find(c=>c.id==='ch2019')||clubs[0],firstFive=JSON.stringify(x.league.officialCourtSeasons[1].rounds);
 // Work from real current assets; signed source must survive the end of season 1.
 let chosen;
 for(const t of [target,...clubs.filter(c=>c!==target)]){for(const ent of officialRoster(x,t.id).filter(q=>q.seat<5))for(const p of x.roster.filter(z=>z.contract>=2&&z.pos===ent.player.pos).sort((a,b)=>b.overall-a.overall)){
  const z={teamId:t.id,outIds:[p.id],inIds:[ent.cardId],outPickIds:x.league.picks.filter(q=>q.owner==='me'&&q.year===2).map(q=>q.id)};
  if(evaluateTrade(x,z).ok&&(!chosen||p.overall>chosen.p.overall)){chosen={t,p,ent,z};}
 }if(chosen)break;}
 assert.ok(chosen);const {t,p,ent,z}=chosen,disc=JSON.parse(JSON.stringify(x));assert.ok(enableOfficialMarketLab(disc));assert.ok(enableOfficialCourtLab(disc));assert.ok(enableOfficialTradeLab(disc));
 disc.social.buffs.trade={season:disc.seasonNo,discount:0.08,label:"流言回应"};
 const zero=JSON.stringify(disc),quote=evaluateTrade(disc,z);
 assert.equal(quote.ok,true,quote.reasons.join('；'));assert.equal(JSON.stringify(disc),zero);
 const full=ent.salary10,benefit=full-Math.round(full*92/100);
 assert.ok(benefit>0);assert.equal(quote.subsidy10,benefit);
 const baseRoom=quote.left;disc.scoutSpend=baseRoom;recomputeCap(disc);
 const exact=evaluateTrade(disc,z);assert.equal(exact.left,0);assert.ok(exact.ok);
 disc.scoutSpend+=0.1;const tooHigh=evaluateTrade(disc,z);assert.equal(tooHigh.left,-0.1);assert.equal(tooHigh.ok,false);
 disc.scoutSpend=baseRoom;recomputeCap(disc);
 const noWrite=JSON.stringify(disc);assert.ok(!executeTrade(disc,z,{persist:()=>false}).done);assert.equal(JSON.stringify(disc),noWrite);
 assert.equal(tradeLineupPreview(disc,exact).after.cap,0);assert.ok(executeTrade(disc,z).done);assert.equal(disc.cap,0);
 const asset=disc.roster.find(q=>q.id===ent.cardId);assert.deepEqual([asset.price,asset.contract],[full/10,ent.end-disc.seasonNo+1]);
 assert.equal(officialPayroll(disc,t.id).salary10,officialPayroll(x,t.id).salary10-full+Math.round(p.price*10));
 const {activeTradeSubsidy10,quoteTradeSubsidy}=await import('../js/sim/trade-subsidy.js');
 const restored=JSON.parse(JSON.stringify(disc));assert.equal(activeTradeSubsidy10(restored),benefit);
 // A broken received event never credits arbitrary money or consumes assets; normal old receipts need no subsidy field.
 for(const mutate of [log=>log.push(null),log=>log.push({kind:'trade',in:{}}),
   log=>{const a=log.find(e=>e.kind==='trade').in.find(a=>a.kind==='player');delete a.salary10;a.subsidy10=800;},
   log=>{const a=log.find(e=>e.kind==='trade').in.find(a=>a.kind==='player');a.subsidy10=a.salary10-1;},
   log=>{const a=log.find(e=>e.kind==='trade').in.find(a=>a.kind==='player');a.from='unknown';},
   log=>{delete log.find(e=>e.kind==='trade').subsidyRule;},
   log=>{const e=log.find(e=>e.kind==='trade');e.subsidyRule.ratePct=79;},
   log=>{const a=log.find(e=>e.kind==='trade').in.find(a=>a.kind==='player');a.salary10+=100;a.subsidy10=a.salary10-Math.round(a.salary10*92/100);}
 ]) {
   const bad=structuredClone(disc);enableOfficialMarketLab(bad);enableOfficialTradeLab(bad);
   mutate(bad.league.officialTransactions[1]);assert.equal(activeTradeSubsidy10(bad),0);
   assert.equal(recomputeCap(bad),-benefit/10);const snapshot=JSON.stringify(bad);
   assert.match(evaluateTrade(bad,z).reasons.join('/'),/回执异常/);assert.ok(!executeTrade(bad,z).done);
   assert.equal(JSON.stringify(bad),snapshot);
 }
 // Exercise an actual three-trade cycle, not just a fabricated duplicate receipt.
 const cycle=JSON.parse(noWrite);enableOfficialMarketLab(cycle);enableOfficialCourtLab(cycle);enableOfficialTradeLab(cycle);
 cycle.scoutSpend=0;recomputeCap(cycle);assert.ok(executeTrade(cycle,z).done);
 const cyclePicks=cycle.league.picks.filter(q=>q.owner==='me'&&q.year===3).map(q=>q.id);
 let cycleClosed=false;
 outer: for(const team of clubs){
   for(const other of officialRoster(cycle,team.id)){
     const sell={teamId:team.id,outIds:[asset.id],inIds:[other.cardId]};
     if(!evaluateTrade(cycle,sell).ok)continue;
     const d=JSON.parse(JSON.stringify(cycle));enableOfficialMarketLab(d);enableOfficialCourtLab(d);enableOfficialTradeLab(d);
     assert.ok(executeTrade(d,sell).done);
     for(const pay of d.roster){
       const buy={teamId:team.id,outIds:[pay.id],inIds:[asset.id],outPickIds:cyclePicks};
       const check=evaluateTrade(d,buy);if(!check.ok)continue;
       assert.equal(check.grant10,0);assert.ok(executeTrade(d,buy).done);
       assert.ok(d.roster.some(p=>p.id===asset.id));assert.equal(activeTradeSubsidy10(d,[asset]),0);
       assert.equal(officialTransactions(d,1).filter(e=>e.kind==='trade').length,3);
       console.log('✓ real trade-back',team.id,asset.id,'once per card even after transfer and return');cycleClosed=true;break outer;
     }
   }
 }
 assert.ok(cycleClosed,'find a legal real three-trade sequence');
 release(disc,asset.id);assert.equal(disc.cap,(full-benefit)/10);assert.equal(activeTradeSubsidy10(disc),0);
 assert.deepEqual(quoteTradeSubsidy(disc,[asset],[],[]).grants,[]);
 // Reacquiring the released card as a free agent is a new contract, not a second cap credit.
 assert.ok(signPlayer(disc,asset,{overCap:true}).ok);assert.equal(activeTradeSubsidy10(disc),0);
 assert.equal(officialTransactions(disc,1).filter(e=>e.kind==='trade').flatMap(e=>e.in).filter(q=>q.id===asset.id&&q.subsidy10>0).length,1);
 const summerTest=JSON.parse(noWrite);assert.ok(enableOfficialMarketLab(summerTest));assert.ok(enableOfficialCourtLab(summerTest));assert.ok(enableOfficialTradeLab(summerTest));
 assert.ok(executeTrade(summerTest,z).done);for(let i=5;i<10;i++){const f=summerTest.season.games[i];quickSim(summerTest,findTeam(f.oppId),f);}
 // Current-year taxable shortfall is settled BEFORE credit expires, independently of next-year eligibility.
 for(const over10 of [0,2]){
   const c=structuredClone(summerTest);enableOfficialMarketLab(c);enableOfficialCourtLab(c);enableOfficialTradeLab(c);c.phase='result';
   c.scoutSpend=0;c.taxOwed=0;
   // The boundary uses the actual acquired card and receipt; adjust the unrelated budget fixture, not a player's contract.
   const {capLimit}=await import('../js/sim/social.js');
   const gross=c.roster.reduce((n,p)=>n+Math.round(p.price*10),0);
   c.baseCap=(gross-benefit-over10+(!over10?5:0))/10-(capLimit(c)-c.baseCap);
   assert.equal(recomputeCap(c),over10?-0.2:0.5);assert.ok(runOffseason(c));
   assert.equal(activeTradeSubsidy10(c),0);
   const {nextCap}=await import('../js/dynasty.js');assert.equal(nextCap(c).tax,over10/10);
   assert.equal(nextCap({...c,taxOwed:2.3}).tax,2.3,'explicit uninsured tax still applies');
 }
 summerTest.phase='result';assert.ok(runOffseason(summerTest));assert.equal(activeTradeSubsidy10(summerTest),0);
 assert.deepEqual(quoteTradeSubsidy(summerTest,[asset],[],[]).grants,[]);
 console.log('✓ capped proposal at exact 0.0M, 0.1M-over rejected; unchanged contract and AI payroll; saved receipt, no duplicate on return, release and summer expiry');
 assert.ok(executeTrade(x,z).done);assert.equal(JSON.stringify(x.league.officialCourtSeasons[1].rounds),firstFive);
 const taken=new Set([...(x.roster||[]).map(q=>q.id),...clubs.flatMap(c=>officialRoster(x,c.id).map(q=>q.cardId))]);
 assert.ok(buyoutCandidates(x).every(q=>!taken.has(q.id)));
 for(let i=5;i<10;i++){const f=x.season.games[i];assert.ok(quickSim(x,findTeam(f.oppId),f).g);}
 x.phase='result';runOffseason(x);finishDraftOnDeparture(x);for(const q of [...x.roster])if(x.offseason.expiring.includes(q.id))release(x,q.id);
 while(x.roster.length<8)assert.ok(signPlayer(x,makeWalkOn(x,'SF')).ok);
 for(let n=1;openingRosterIssues(x,2).length&&n<=12;n++)assert.ok(playOfficialMarketRound(x,{round:n,pass:true}).ok);
 assert.ok(canStartSeason(x).ok);startNextSeason(x);
 assert.ok(x.season.games.some(g=>g.oppId===t.id),'traded team scheduled in S2');
 const d=JSON.parse(JSON.stringify(x));assert.ok(enableOfficialMarketLab(d));assert.ok(enableOfficialCourtLab(d));assert.ok(enableOfficialTradeLab(d));
 while(d.season.games[d.season.idx].oppId!==t.id){const f=d.season.games[d.season.idx];quickSim(d,findTeam(f.oppId),f);}
 const f=d.season.games[d.season.idx],live=opponentAtLiveTipoff(d,t,{},d.season.idx,null),fast=quickSim(d,t,f).g;
 assert.ok(live.players.some(q=>q.sourceId===p.id));assert.ok(!live.players.some(q=>q.sourceId===ent.cardId));assert.deepEqual(live.players.map(q=>q.sourceId),fast.rosters.them.map(q=>q.sourceId));
 assert.equal(officialRoster(d,t.id).find(q=>q.cardId===p.id).salary10,Math.round(p.price*10));assert.equal(JSON.stringify(d.league.officialCourtSeasons[1].rounds.slice(0,5)),firstFive);
 assert.ok(fast.box[live.players.find(q=>q.sourceId===p.id).id].sec>0);
 console.log('✓ S2 returns to actual traded club',t.id,p.id,'played',fast.box[live.players.find(q=>q.sourceId===p.id).id].sec,'seconds; resume/fast use identical actors; old rounds preserved.');
}
// Missing optional social state must not materialize on merely viewing/rejecting an offer.
{
 const r=fresh(73);delete r.social;const before=JSON.stringify(r),p={teamId:'ch1960',outIds:['absent'],inIds:['p154-veteran']};
 assert.equal(evaluateTrade(r,p).ok,false);assert.equal(JSON.stringify(r)===before,true,'quote wrote to missing social');assert.equal(executeTrade(r,p).done,false);assert.equal(JSON.stringify(r)===before,true);
 const owner=r.roster.find(q=>q.id==='p195');assert.equal(owner.contract,3);assert.deepEqual([owner.officialContract?.start,owner.officialContract?.term,owner.officialContract?.end],[1,3,3]);
}
// Actual rollover: p195's original S1 three-year agreement is transferred in S2, not recreated as a two-year deal.
{
 const {runOffseason,startNextSeason,canStartSeason,release,signPlayer}=await import('../js/dynasty.js');
 const {playOfficialMarketRound}=await import('../js/sim/official-market.js'),{finishDraftOnDeparture}=await import('../js/sim/draft-assets.js'),{openingRosterIssues}=await import('../js/sim/ai-contract-ledger.js'),{makeWalkOn}=await import('../js/data/rookies.js');
 const x=fresh(73),p=x.roster.find(q=>q.id==='p195'),original=structuredClone(p.officialContract);
 assert.deepEqual([original.start,original.term,original.end,original.salary10],[1,3,3,80]);
 while(x.season.idx<10){const f=x.season.games[x.season.idx];assert.ok(quickSim(x,findTeam(f.oppId),f).g);}
 x.phase='result';runOffseason(x);finishDraftOnDeparture(x);for(const q of [...x.roster])if(x.offseason.expiring.includes(q.id))release(x,q.id);
 while(x.roster.length<8)assert.ok(signPlayer(x,makeWalkOn(x,'SF')).ok);
 for(let n=1;openingRosterIssues(x,2).length&&n<=12;n++)assert.ok(playOfficialMarketRound(x,{round:n,pass:true}).ok);
 assert.ok(canStartSeason(x).ok);startNextSeason(x);
 while(x.season.idx<5){const f=x.season.games[x.season.idx];assert.ok(quickSim(x,findTeam(f.oppId),f).g);}
 assert.equal(x.roster.find(q=>q.id===p.id).contract,2);let offer;
 const ts=seasonTeams(x).sort((a,b)=>Number(b.id==='ch1987')-Number(a.id==='ch1987'));const picks=x.league.picks.filter(q=>q.owner==='me'&&q.year===3).map(q=>q.id);
 for(const t of ts){for(const q of officialRoster(x,t.id)){const z={teamId:t.id,outIds:[p.id],inIds:[q.cardId],outPickIds:picks};if(evaluateTrade(x,z).ok){offer=z;break;}}if(offer)break;}
 assert.ok(offer);assert.ok(executeTrade(x,offer).done);const row=officialRoster(x,offer.teamId).find(q=>q.cardId===p.id),evt=officialTransactions(x,2).filter(e=>e.kind==='trade').at(-1).out.find(a=>a.id===p.id);
 for(const a of [row,evt])assert.deepEqual([a.start,a.term,a.end,a.salary10],[1,3,3,80]);
 assert.deepEqual([evt.originalTerm,evt.remaining],[3,2]);
 console.log('✓ original 3yr/8M (2yr remaining) preserved in S2 to',offer.teamId,'including signed receipt.');
}
