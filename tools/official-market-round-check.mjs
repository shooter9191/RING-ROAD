import assert from 'node:assert/strict';
import {newRun,autoLineup,buildSchedule} from '../js/state.js';
import {initLeague,seedContracts,runOffseason,canStartSeason,startNextSeason,signPlayer,release} from '../js/dynasty.js';
import {finishDraftOnDeparture} from '../js/sim/draft-assets.js';
import {POOL} from '../js/data/players.js';import {makeWalkOn} from '../js/data/rookies.js';
import {seasonTeams,findTeam} from '../js/data/teams.js';
import {enrollNewRosterSave,installRosterLedger,officialRoster,openingRosterIssues} from '../js/sim/ai-contract-ledger.js';
import {enableOfficialCourtLab} from '../js/sim/official-court.js';import {quickSim} from '../js/screens/season.js';
import {enableOfficialMarketLab,playOfficialMarketRound,officialTransactions} from '../js/sim/official-market.js';
const r=newRun({seed:42});assert.ok(enrollNewRosterSave(r));r.phase='lineup';r.roster=structuredClone(POOL.slice(-8)).map(p=>({...p,price:p.salary}));
initLeague(r);seedContracts(r);assert.ok(installRosterLedger(r,{boundary:'new'}).ok);assert.ok(enableOfficialCourtLab(r));assert.ok(enableOfficialMarketLab(r));r.system='twin-towers';autoLineup(r);buildSchedule(r);r.phase='season';
for(const s of [1,2]){
 for(let i=0;i<10;i++){const f=r.season.games[i];const g=quickSim(r,findTeam(f.oppId),f).g;assert.ok(g);assert.equal(g.rosters.them.length,8);}
 // Qualification is immaterial to financial rollover. Preserve ten real regular game receipts; don't synthesize a playoff title.
 r.phase='result';assert.ok(runOffseason(r));finishDraftOnDeparture(r);assert.ok(r.offseason.draft.complete);
 for(const p of [...r.roster])if(r.offseason.expiring.includes(p.id))release(r,p.id);
 while(r.roster.length<8)assert.ok(signPlayer(r,makeWalkOn(r,'SF')).ok);
 const pending=Object.keys(r.league.contractLedger.pending);
 if(pending.length){const before=JSON.stringify(r);assert.ok(!canStartSeason(r).ok);startNextSeason(r);assert.equal(JSON.stringify(r),before);}
 let round=1;while(openingRosterIssues(r,s+1).length&&round<=16){
   const bad=JSON.stringify(r);assert.ok(!playOfficialMarketRound(r,{round,playerId:'nonexistent'}).ok);assert.equal(JSON.stringify(r),bad);
   const full=playOfficialMarketRound(r,{round,pass:true});assert.ok(full.ok,JSON.stringify(full));const unchanged=JSON.stringify(r);
   assert.ok(!playOfficialMarketRound(r,{round,pass:true}).ok);assert.equal(JSON.stringify(r),unchanged);round++;
 }
 assert.deepEqual(openingRosterIssues(r,s+1),[]);assert.ok(canStartSeason(r).ok);startNextSeason(r);assert.equal(r.seasonNo,s+1);
 assert.equal(r.league.officialCourtSeasons[s].rounds.length,10);for(const t of seasonTeams(r))assert.equal(officialRoster(r,t.id).length,8);
 console.log('season',s,'market rounds',round-1,'transactions',officialTransactions(r,s+1).length);
}
console.log('✓ 2 full ten-game seasons + real lotteries/drafts, 2 offseasons, fixed-order public FA rounds (one action per club), player pass/stale/no writes, 8 each at S3 opening.');
