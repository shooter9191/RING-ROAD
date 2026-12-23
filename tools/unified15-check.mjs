import assert from 'node:assert/strict';
import {newRun,autoLineup,simulateStandings,buildSchedule} from '../js/state.js';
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
import {enterOfficialSummer,mayMigrate} from '../js/sim/official-activation.js';
import {canStartSeason,startNextSeason,release,signPlayer,runOffseason} from '../js/dynasty.js';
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
// A real S2 draftee on the old ten-game schedule's bye team must heal on the
// new common 16-team round even when the user's actual opponent is another club.
import {seasonTeams} from '../js/data/teams.js';
import {settledLeagueRounds} from '../js/sim/league-life.js';
import {personIdOf} from '../js/data/player-editions.js';
import {setRookieRights,rookieRightsOf} from '../js/sim/real-rookie-draft.js';
const oldPlayed=new Set([...settledLeagueRounds(seasonTeams(v),1)][0].roundGames.flat());
const bye=seasonTeams(v).find(t=>!oldPlayed.has(t.id)&&t.id!==v.season.games[0].oppId);
assert.ok(bye);
const rows=Object.values(v.league.contractLedger.teams).flatMap(t=>t.rows);
const injured=v.league.contractLedger.teams[bye.id].rows.find(q=>q.seat>=5&&rows.filter(x=>x.personId===q.personId).length===1&&!v.roster.some(p=>personIdOf(p)===q.personId));
assert.ok(injured);
// Controlled medical fixture on an actual owned bench contract: register a real-rookie medical mirror.
injured.player.realRookie=true;injured.player.injury=2;setRookieRights(v,injured.player,bye.id);
const f=v.season.games[0];assert.ok(quickSim(v,findTeam(f.oppId),f).g);
assert.equal(rookieRightsOf(v,injured.player).player.injury,1);
assert.equal(v.league.contractLedger.teams[bye.id].rows.find(x=>x.cardId===injured.cardId).player.injury,1);
console.log('new league old-bye medical mirror heals exactly once',bye.id,injured.player.cn);

// Old ordinary account already in a settled summer: don't replay that summer or fabricate its ledger.
// At the next genuine fifteen-game result, it may explicitly adopt verified official contracts.
const l=newRun({seed:73});l.phase='lineup';l.system='twin-towers';l.roster=structuredClone(POOL.slice(-8)).map(p=>({...p,price:p.salary}));
initLeague(l);seedContracts(l);autoLineup(l);buildSchedule(l);l.phase='season';finalize(l);
assert.ok(runOffseason(l));finishDraftOnDeparture(l);
for(const p of [...l.roster])if(l.offseason.expiring.includes(p.id))release(l,p.id);
while(l.roster.length<8)assert.ok(signPlayer(l,makeWalkOn(l,['PG','SG','SF','PF','C'][l.roster.length%5])).ok);
assert.ok(canStartSeason(l).ok);startNextSeason(l,{unifyFormat:true});assert.equal(l.season.games.length,15);assert.ok(!l.league.contractLedger);
finalize(l);assert.equal(l.season.idx,15);assert.ok(mayMigrate(l));
const raw=JSON.stringify(l);let n=0;
assert.equal(enterOfficialSummer(l,{migrate:true,backup:()=>false}).ok,false);assert.equal(JSON.stringify(l),raw);
const bad=structuredClone(l);bad.season.games[14].result=null;assert.equal(mayMigrate(bad),false);assert.equal(enterOfficialSummer(bad,{migrate:true,backup:()=>++n}).ok,false);assert.equal(n,0);
const impossible=structuredClone(l);impossible.seasonFormatHistory[1].fromSeason=1;assert.equal(mayMigrate(impossible),false);
const adopted=enterOfficialSummer(l,{migrate:true,backup:t=>{assert.equal(t,raw);return true;}});
assert.ok(adopted.ok,adopted.reason);assert.equal(JSON.stringify(l),raw);assert.equal(adopted.run.league.officialSummers[3].before,null);
assert.equal(adopted.run.officialDynasty.competitionFormat,undefined);
console.log('old ordinary summer→mixed15→true next boundary can safely adopt, backup rejection leaves original untouched');
