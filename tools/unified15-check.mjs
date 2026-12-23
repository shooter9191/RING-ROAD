import assert from 'node:assert/strict';
import {newRun,autoLineup,simulateStandings} from '../js/state.js';
import {POOL} from '../js/data/players.js';
import {initLeague,seedContracts} from '../js/dynasty.js';
import {requestOfficialRoster,enterOfficialSeason,officialHealth} from '../js/sim/official-activation.js';
import {regularSeasonLength,tradeWindowAfter,isExpandedSeason} from '../js/sim/season-format.js';
import {quickSim} from '../js/screens/season.js';
import {findTeam} from '../js/data/teams.js';
import {regularTradeWindow} from '../js/sim/market.js';
import {goalProgress,selectGoal} from '../js/sim/season-goals.js';
globalThis.document??={querySelector:()=>null};
const r=newRun({seed:73,seasonFormat:'unified15'});
assert.equal(regularSeasonLength(r),15);
assert.equal(isExpandedSeason(r),false);
assert.equal(tradeWindowAfter(r),7);
assert.ok(requestOfficialRoster(r));r.phase='lineup';r.system='twin-towers';
r.roster=structuredClone(POOL.slice(-8)).map(p=>({...p,price:p.salary}));initLeague(r);seedContracts(r);autoLineup(r);
const result=enterOfficialSeason(r);assert.ok(result.ok,result.reason);
let s=result.run;
assert.equal(s.season.games.length,15);
assert.equal(new Set(s.season.games.map(g=>g.oppId)).size,15);
assert.ok(selectGoal(s,'wins'));assert.equal(goalProgress(s.season).goal.target,6);
for(let i=0;i<15;i++){
 assert.equal(regularTradeWindow(s).inWindow,i>=7);
 const f=s.season.games[i];assert.ok(quickSim(s,findTeam(f.oppId),f).g);
 if(i<14)assert.equal(s.phase,'season');
 const rows=simulateStandings(s);assert.ok(rows.every(r=>r.w+r.l===i+1));
 const round=s.league.officialCourtSeasons[1].rounds.at(-1);
 assert.equal(round.matches.length,8);
 assert.equal(new Set(round.matches.flatMap(m=>[m.a,m.b])).size,16);
 s=JSON.parse(JSON.stringify(s));assert.equal(officialHealth(s),null);
}
const all=s.league.officialCourtSeasons[1].rounds.flatMap(r=>r.matches.map(m=>[m.a,m.b].sort().join('/')));
assert.equal(new Set(all).size,120);
console.log('15 real league rounds and 120 unique pairings');
const fake=structuredClone(s),receipt=fake.league.officialCourtSeasons[1].rounds[0].matches.find(m=>m.a==='me'||m.b==='me');
receipt.winner=receipt.winner===receipt.a?receipt.b:receipt.a;assert.notEqual(officialHealth(fake),null);
const duplicate=structuredClone(s);duplicate.season.games[14].oppId=duplicate.season.games[0].oppId;assert.notEqual(officialHealth(duplicate),null);
// Historical fixtures are separate from the new schedule. A real prior-ten season migrates only after the summer.
import {enterOfficialSummer} from '../js/sim/official-activation.js';
import {canStartSeason,startNextSeason,release,signPlayer} from '../js/dynasty.js';
import {finishDraftOnDeparture} from '../js/sim/draft-assets.js';
import {makeWalkOn} from '../js/data/rookies.js';
import {openingRosterIssues} from '../js/sim/ai-contract-ledger.js';
import {playOfficialMarketRound} from '../js/sim/official-market.js';
import {teamProfile} from '../js/sim/ratings.js';
import * as B from '../js/screens/bracket.js';
const old=newRun({seed:73});requestOfficialRoster(old);old.phase='lineup';old.system='twin-towers';old.roster=structuredClone(POOL.slice(-8)).map(p=>({...p,price:p.salary}));
initLeague(old);seedContracts(old);autoLineup(old);let v=enterOfficialSeason(old).run;
const finalize=r=>{
 while(r.phase==='season'){const f=r.season.games[r.season.idx];assert.ok(quickSim(r,findTeam(f.oppId),f).g);}
 while(r.phase==='playoffs'){const i=B.currentSeries(r),g=B.quickPlayoffGame(r,findTeam(i.oppId),i,teamProfile(r));assert.ok(B.settleQuickPlayoffGame(r,g,i));if(r.rewardPending){B.simOthers(r);if(B.advanceRound(r)){r.champion=r.bracket.champion==='me';r.phase='result';break;}B.applyReward(r,'off');}}
 assert.equal(r.phase,'result');
};
finalize(v);assert.equal(v.season.games.length,10);const book=JSON.stringify(v.league.officialCourtSeasons[1]);v=enterOfficialSummer(v).run;
finishDraftOnDeparture(v);for(const p of [...v.roster])if(v.offseason.expiring.includes(p.id))release(v,p.id);
while(v.roster.length<8)assert.ok(signPlayer(v,makeWalkOn(v,['PG','SG','SF','PF','C'][v.roster.length%5])).ok);
for(let n=(v.offseason.publicRound||0)+1;openingRosterIssues(v,2).length&&n<=20;n++)assert.ok(playOfficialMarketRound(v,{round:n,pass:true}).ok);
if(process.env.SUMMER_FIXTURE)(await import('node:fs')).writeFileSync(process.env.SUMMER_FIXTURE,JSON.stringify(v));
const picks=JSON.stringify(v.league.picks.filter(p=>p.year>2)),prior=JSON.stringify(v.history);
assert.equal(v.seasonFormat,undefined);assert.ok(canStartSeason(v).ok,canStartSeason(v).msg);
startNextSeason(v,{unifyFormat:true});assert.equal(v.seasonNo,2);assert.equal(v.season.games.length,15);
assert.equal(JSON.stringify(v.league.officialCourtSeasons[1]),book);assert.equal(JSON.stringify(v.history),prior);
for(const p of JSON.parse(picks)){const q=v.league.picks.find(x=>x.id===p.id);assert.equal(q.owner,p.owner);}
assert.deepEqual(v.seasonFormatHistory,[{fromSeason:1,format:'legacy10'},{fromSeason:2,format:'unified15'}]);
assert.equal(officialHealth(v),null);assert.equal(v.officialDynasty.competitionFormat,undefined);
console.log('old ten rounds, actual history/picks and new 15 schedule after real summer preserved');
