import assert from 'node:assert/strict';import {readFileSync,writeFileSync} from 'node:fs';
import {newRun,autoLineup,buildSchedule} from '../js/state.js';import {POOL} from '../js/data/players.js';import {seasonTeams,findTeam} from '../js/data/teams.js';
import {initLeague,seedContracts} from '../js/dynasty.js';import {quickSim} from '../js/screens/season.js';import {ensurePickAssets} from '../js/sim/draft-assets.js';
import {requestOfficialRoster,enterOfficialSeason} from '../js/sim/official-activation.js';
import {officialAssets} from '../js/sim/official-trade.js';import {officialRoster,officialPayroll,publicFreeAgents} from '../js/sim/ai-contract-ledger.js';
import {evaluateTrade,executeTrade,ownedPicks,ensureLeagueRosters} from '../js/sim/trade-market.js';import {newMarketView,officialGroups} from '../js/ui/trade-market-view.js';
import {setTradeWatch,tradeWatchlist,suggestTradeSweetener,applyTradeSweetener} from '../js/sim/trade-desk-tools.js';
import {officialDeskHistory,tradeJournal} from '../js/sim/trade-journal.js';
globalThis.document??={querySelector:()=>null};let r=newRun({seed:424242});assert.ok(requestOfficialRoster(r));r.phase='lineup';r.system='twin-towers';r.roster=structuredClone(POOL.slice(-8)).map(p=>({...p,price:p.salary}));initLeague(r);seedContracts(r);autoLineup(r);r=enterOfficialSeason(r).run;ensurePickAssets(r,3);for(let i=0;i<5;i++){let f=r.season.games[i];assert.ok(quickSim(r,findTeam(f.oppId),f).g);}
const clubs=seasonTeams(r),view=newMarketView(),bench=[];
for(const t of clubs){const actual=officialRoster(r,t.id),groups=officialGroups(officialAssets(r,t.id),view,p=>p.price,actual);
 assert.deepEqual(groups.first.map(p=>p.id).sort(),actual.filter(q=>q.seat<5).map(q=>q.cardId).sort());
 assert.deepEqual(groups.reserve.map(p=>p.id).sort(),actual.filter(q=>q.seat>=5).map(q=>q.cardId).sort());bench.push(...groups.reserve);}
const ghost=publicFreeAgents(r)[0];assert.ok(ghost);r.league.aiRosters={[clubs[0].id]:[ghost]};assert.equal(setTradeWatch(r,ghost.id,true),false);
let chosen;for(const t of clubs){for(const p of r.roster)for(const a of officialAssets(r,t.id)){const z={teamId:t.id,outIds:[p.id],inIds:[a.id]};const q=evaluateTrade(r,z);if(Math.abs(q.outValue-q.ask)>1.5)continue;const s=suggestTradeSweetener(r,z);if(s){chosen={z,s};break;}}if(chosen)break;}
assert.ok(chosen,'actual near-ask example');const {z,s}=chosen;const before=JSON.stringify(r),plus=applyTradeSweetener(r,z,s);assert.ok(plus);assert.equal(JSON.stringify(r),before);
const id=z.inIds[0];assert.ok(setTradeWatch(r,id,true));assert.deepEqual(tradeWatchlist(r).map(w=>[w.id,w.status,w.teamId]),[[id,'available',z.teamId]]);
const stale=structuredClone(r);if(s.kind==='pick')stale.league.picks.find(p=>p.id===s.id).owner='changed';else (s.side==='out'?stale.roster.find(p=>p.id===s.id):stale.league.contractLedger.teams[z.teamId].rows.find(q=>q.cardId===s.id).player).locked=true;
assert.equal(applyTradeSweetener(stale,z,s),null);
if(process.env.DESK_FIXTURES)writeFileSync(process.env.DESK_FIXTURES+'/regular.json',JSON.stringify({r:{...r,tradeWatch:[]},z,s,plus}));
const q=evaluateTrade(r,plus);assert.ok(q.ok&&q.accepted);
const theirBefore=officialPayroll(r,z.teamId);const unchanged=JSON.stringify(r);assert.ok(!executeTrade(r,plus,{persist:()=>false}).done);assert.equal(JSON.stringify(r),unchanged);
assert.ok(executeTrade(r,plus).done);assert.equal(officialPayroll(r,z.teamId).salary10,theirBefore.limit10-q.otherRoom10);assert.equal(officialPayroll(r,z.teamId).room10,q.otherRoom10);const e=r.league.officialTransactions[1].find(e=>e.kind==='trade');
assert.equal(tradeWatchlist(r)[0].status,'own');
// Compact journal entry from the real official transaction is not a UI legacy receipt.
const rawJournal=structuredClone(r.tradeJournal);assert.equal(rawJournal.length,1);
assert.equal(tradeJournal(r).length,0);assert.equal(officialDeskHistory(r).length,1);
assert.deepEqual(r.tradeJournal,rawJournal);
// Genuine previous-format receipt and genuine official receipt can coexist exactly once.
const legacy=newRun({seed:424242});legacy.phase='season';legacy.cap=140;
legacy.roster=POOL.slice(0,8).map(p=>({...p,age:25,contract:3,price:5}));
autoLineup(legacy);buildSchedule(legacy);legacy.season.idx=5;seedContracts(legacy);ensureLeagueRosters(legacy);ownedPicks(legacy,'me');
const prior={teamId:'ch2007',outIds:['p008'],inIds:['p128'],outPickIds:['2-R2-me']};
assert.ok(executeTrade(legacy,prior).done);assert.equal(tradeJournal(legacy).length,1);
r.tradeJournal.push(...legacy.tradeJournal,{schema:1,invented:true,balance:{accepted:true}});
assert.equal(tradeJournal(r).length,1);assert.equal(officialDeskHistory(r).length,1);
assert.deepEqual(tradeJournal(r)[0],tradeJournal(legacy)[0]);assert.deepEqual(r.tradeJournal[0],rawJournal[0]);
r.tradeJournal=[{invented:true}];const hist=officialDeskHistory(r);assert.equal(hist.length,1);assert.deepEqual(hist[0].in.map(a=>a.id),e.in.map(a=>a.id));assert.equal(hist[0].balance.ask,q.ask);assert.equal(e.balance.rawValue.ask,q.rawValue.ask);assert.ok(e.in.every(a=>Number.isFinite(a.value)));
r.league.officialTransactions[1].push({...e,kind:'ai-trade',from:'other'});assert.equal(officialDeskHistory(r).length,1);assert.equal(officialDeskHistory({...r,league:{...r.league,officialTransactions:{}}}).length,0);
console.log('✓ 15 real teams 5+3, no inventory ghost, exact watch, verified one-asset sweetener only, stale rejection and single genuine receipt',z,s.id);

if(process.env.D1_FIXTURES&&process.env.DESK_FIXTURES){
 const {enterOfficialSummer}=await import('../js/sim/official-activation.js');
 const {release,signPlayer}=await import('../js/dynasty.js'),{makeWalkOn}=await import('../js/data/rookies.js');
 const {finishDraftOnDeparture}=await import('../js/sim/draft-assets.js'),{openingRosterIssues}=await import('../js/sim/ai-contract-ledger.js');
 const {playOfficialMarketRound}=await import('../js/sim/official-market.js');
 const r=enterOfficialSummer(JSON.parse(readFileSync(process.env.D1_FIXTURES+'/result1.json'))).run;
 finishDraftOnDeparture(r);for(const p of [...r.roster])if(r.offseason.expiring.includes(p.id))release(r,p.id);
 while(r.roster.length<8)assert.ok(signPlayer(r,makeWalkOn(r,'PG')).ok);
 for(let n=1;openingRosterIssues(r,2).length&&n<16;n++)assert.ok(playOfficialMarketRound(r,{round:n,pass:true}).ok);
 const picks=ownedPicks(r,'me').filter(p=>p.year===3).map(p=>p.id);
 let z;seek:for(const t of seasonTeams(r))for(const a of r.roster)for(const u of officialAssets(r,t.id))for(const v of officialAssets(r,t.id).filter(x=>x.id!==u.id)){
 const h={teamId:t.id,outIds:[a.id],inIds:[u.id,v.id],outPickIds:picks};const q=evaluateTrade(r,h);if(q.ok&&q.accepted){z=h;break seek;}}
 assert.ok(z);r.offseason.step='trade';writeFileSync(process.env.DESK_FIXTURES+'/summer.json',JSON.stringify({r,z}));
}
