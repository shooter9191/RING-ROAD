import assert from 'node:assert/strict';
import {newRun,autoLineup,buildSchedule,simulateStandings} from '../js/state.js';
import {initLeague,seedContracts} from '../js/dynasty.js';
import {POOL} from '../js/data/players.js';
import {findTeam,seasonTeams} from '../js/data/teams.js';
import {enrollNewRosterSave,installRosterLedger,officialRoster} from '../js/sim/ai-contract-ledger.js';
import {enableOfficialCourtLab,usesOfficialCourt,previewOfficialOpponent,lockOfficialOpponent,openingRosterSnapshot} from '../js/sim/official-court.js';
import {quickSim} from '../js/screens/season.js';
import {opponentAtLiveTipoff} from '../js/screens/game.js';
import {quickPlayoffGame} from '../js/screens/bracket.js';
import {teamProfile} from '../js/sim/ratings.js';
function fresh(seed=42) {
  const r=newRun({seed});assert.ok(enrollNewRosterSave(r)); r.phase='lineup';
  r.roster=structuredClone(POOL.slice(-8)).map(p=>({...p,price:p.salary}));
  initLeague(r);seedContracts(r);assert.ok(installRosterLedger(r,{boundary:'new'}).ok);autoLineup(r);buildSchedule(r);r.system='twin-towers';r.phase='season';return r;
}
for(const seed of [42,76,2026]){
  const r=fresh(seed), ordinary=structuredClone(r);assert.equal(usesOfficialCourt(r),false);
  for(const f of ['expanded15','rescue15'])assert.equal(enableOfficialCourtLab({...r,seasonFormat:f}),false);
  assert.ok(enableOfficialCourtLab(r));const game=r.season.games[0], team=findTeam(game.oppId), rows=officialRoster(r,team.id);
  const before=JSON.stringify(r); const peek=previewOfficialOpponent(r,team);
  assert.equal(JSON.stringify(r),before);assert.deepEqual(peek.players.map(p=>p.sourceId),rows.sort((a,b)=>a.seat-b.seat).map(p=>p.cardId));
  const lock=opponentAtLiveTipoff(r,team,{},0,null);assert.deepEqual(peek,lock);
  const opening=openingRosterSnapshot(r);assert.equal(opening.teams.length,15);assert.equal(opening.teams.find(t=>t.id===team.id).players.length,8);
  const clone=JSON.parse(JSON.stringify(r));assert.ok(enableOfficialCourtLab(clone));const played=quickSim(r,team,game).g;
  assert.deepEqual(played.rosters.them.map(p=>p.sourceId),lock.players.map(p=>p.sourceId));
  const repeated=quickSim(clone,team,clone.season.games[0]).g;assert.deepEqual(played.score,repeated.score);
  const facts=JSON.stringify(r.league.officialCourtSeasons[r.seasonNo||1].rounds[0]);const rowsBefore=simulateStandings(r), state=JSON.stringify(r);assert.deepEqual(simulateStandings(r),rowsBefore);assert.equal(JSON.stringify(r),state);
  assert.deepEqual(rowsBefore.map(t=>[t.w,t.l]),simulateStandings(clone).map(t=>[t.w,t.l]));assert.equal(r.league.officialCourtSeasons[r.seasonNo||1].rounds[0].matches.length,7);
  // Inject a completed, ownership-valid exchange into the ledger; its transaction API is phase 2C.
  const clubs=seasonTeams(r),teams=r.league.contractLedger.teams;let pair;
  for(const a of clubs)for(const b of clubs){if(a===b)continue;const at=teams[a.id],bt=teams[b.id];
    for(const first of at.rows){const other=bt.rows.find(x=>x.seat===first.seat&&x.salary10===first.salary10&&x.player.pos===first.player.pos);
      if(other&& !at.rows.some(y=>y.personId===other.personId)&&!bt.rows.some(y=>y.personId===first.personId)){pair={a,b,at,bt,first,other};break;}}
    if(pair)break;
  }
  assert.ok(pair);const {a,b,at,bt,first,other}=pair;
  at.rows[at.rows.indexOf(first)]={...other,teamId:a.id};bt.rows[bt.rows.indexOf(other)]={...first,teamId:b.id};
  assert.deepEqual(simulateStandings(r),rowsBefore);assert.equal(JSON.stringify(r.league.officialCourtSeasons[r.seasonNo||1].rounds[0]),facts);assert.deepEqual(openingRosterSnapshot(r),opening);
  assert.equal(previewOfficialOpponent(r,a).players.find(x=>x.id==='o'+other.seat).sourceId,other.cardId);
  const po={oppId:a.id,home:true,roundIndex:0,gameNo:1}, p=quickPlayoffGame(r,a,po,teamProfile(r));assert.deepEqual(p.rosters.them.map(x=>x.sourceId),previewOfficialOpponent(r,a).players.map(x=>x.sourceId));
  assert.deepEqual(opponentAtLiveTipoff(r,a,{playoff:true},0,po).players.map(x=>x.sourceId),p.rosters.them.map(x=>x.sourceId));
  const d=JSON.parse(JSON.stringify(r));assert.ok(enableOfficialCourtLab(d));d.league.officialCourtSeasons[1].rounds[0].matches[0].winner='invented';
  const dirty=JSON.stringify(d);assert.throws(()=>simulateStandings(d),/凭据/);assert.equal(JSON.stringify(d),dirty);
  const archived=openingRosterSnapshot(r,1);r.seasonNo=2;buildSchedule(r);assert.deepEqual(openingRosterSnapshot(r,1),archived);assert.equal(openingRosterSnapshot(r),null);
  assert.equal(ordinary.league.officialCourtSeasons,undefined);
}
console.log('✓ 3 seeds × official 8, regular quick/restore parity, real playoff quick, 7 immutable round outcomes, 15-club opening snapshot, future-only roster exchange; 15/rescue excluded.');
{
 const r=fresh(424242),g=r.season.games[0],team=findTeam(g.oppId),row=r.league.contractLedger.teams[team.id].rows.find(q=>q.cardId==='p164');
 assert.ok(row);row.player.realRookie=true;row.player.injury=1;(r.league.rookieRights||={})[row.personId]={owner:team.id,player:structuredClone(row.player)};
 assert.ok(enableOfficialCourtLab(r));const match=quickSim(r,team,g).g, id=match.rosters.them.find(p=>p.sourceId===row.cardId).id;
 assert.equal(match.box[id].sec,0);assert.equal(r.league.rookieRights[row.personId].player.injury,0);assert.equal(row.player.injury,0);
 assert.equal(previewOfficialOpponent(r,team).players.find(x=>x.sourceId===row.cardId).resting,false);
 assert.equal(lockOfficialOpponent(r,team,{regularIndex:0}).players.find(x=>x.sourceId===row.cardId).resting,true);
 const next=r.season.games[1],nt=findTeam(next.oppId);lockOfficialOpponent(r,nt,{regularIndex:1});
 for(const corrupt of [o=>o.players[0].sourceId='missing-player',o=>o.players[0].pos='ZZ',o=>o.players[1].id=o.players[0].id,o=>o.players[0].r.off=null]){
   const d=JSON.parse(JSON.stringify(r));assert.ok(enableOfficialCourtLab(d));corrupt(d.league.officialCourtSeasons[1].fixtures.r1.opponent);
   const before=JSON.stringify(d);assert.throws(()=>quickSim(d,nt,d.season.games[1]),/凭据/);assert.equal(JSON.stringify(d),before);
 }
}
console.log('✓ Seed 424242: 2019 Toronto p164 sits at injury 1, then returns without changing old DNP; corrupt frozen card/position/seat/rating fails before any writes.');
{
 const {regularGameSeed}=await import('../js/sim/regular-game-seed.js'),{createGame,simulate,simulateFull}=await import('../js/sim/engine.js');
 const {makeRegularBreak,resumeRegularBreak}=await import('../js/sim/regular-break.js'),{settleGame}=await import('../js/sim/settle-game.js');
 const r=fresh(424242),f=r.season.games[0],team=findTeam(f.oppId);assert.ok(enableOfficialCourtLab(r));
 const g=createGame({run:r,profile:teamProfile(r),opponent:opponentAtLiveTipoff(r,team,{},0,null),home:f.home,seed:regularGameSeed(r)});
 while(g.stage==='playing')simulate(g);r.regularBreak=makeRegularBreak(r,g);assert.ok(resumeRegularBreak(r));
 const d=JSON.parse(JSON.stringify(r));assert.ok(enableOfficialCourtLab(d));d.regularBreak.game.rosters.them[0].pos='C';d.regularBreak.game.rosters.them[0].r.off=88;
 const before=JSON.stringify(d);assert.equal(resumeRegularBreak(d),null);assert.equal(JSON.stringify(d),before);
 const broken=structuredClone(d.regularBreak.game);simulateFull(broken);assert.throws(()=>settleGame(d,broken,d.season.games[0]),/凭据/);assert.equal(JSON.stringify(d),before);
}
console.log('✓ An otherwise intact Q1 checkpoint with altered opposing position/rating cannot resume, be saved again or settle; original backup unchanged.');
{
 // Seed 73: use the actual unified opening and G7 bilateral trade. An injected 2-game
 // injury is a valid injury state (not a mocked transaction). Both teams get one game per round.
 const {requestOfficialRoster,enterOfficialSeason,officialHealth}=await import('../js/sim/official-activation.js');
 const {recomputeCap}=await import('../js/dynasty.js');
 const {evaluateTrade,executeTrade}=await import('../js/sim/trade-market.js');
 const {settleGame}=await import('../js/sim/settle-game.js');
 const {beginOfficialMarketYear}=await import('../js/sim/official-market.js');
 let r=newRun({seed:73,seasonFormat:'unified15'});assert.ok(requestOfficialRoster(r));r.phase='lineup';r.system='twin-towers';
 r.roster=structuredClone(POOL.slice(-8)).map(p=>({...p,price:p.salary}));
 autoLineup(r);initLeague(r);seedContracts(r);recomputeCap(r);r=enterOfficialSeason(r).run;
 for(let i=0;i<7;i++)assert.ok(quickSim(r,findTeam(r.season.games[i].oppId),r.season.games[i]).g);
 const team=findTeam('ch2021'),p=r.roster.find(p=>p.id==='p202'),picks=r.league.picks.filter(x=>x.owner==='me'&&x.year===2).map(x=>x.id);
 p.injury=2;p.playHurt=true;
 const offer=officialRoster(r,team.id).map(q=>({teamId:team.id,outIds:[p.id],inIds:[q.cardId],outPickIds:picks})).find(z=>evaluateTrade(r,z).ok);
 assert.ok(offer);assert.ok(executeTrade(r,offer).done);assert.equal(officialHealth(r),null);
 const officialPlayer=()=>r.league.contractLedger.teams[team.id].rows.find(q=>q.cardId===p.id).player;
 assert.equal(officialPlayer().injury,2);const oldFacts=JSON.stringify(r.league.officialCourtSeasons[1].rounds);
 const opening=JSON.stringify(r.league.officialCourtSeasons[1].opening);
 const f=r.season.games[7],g=quickSim(r,findTeam(f.oppId),f).g;assert.ok(g);
 assert.equal(officialPlayer().injury,1,'ordinary traded AI player must recover exactly once in the actual G8 round');
 assert.equal(officialPlayer().playHurt,false);
 assert.equal(settleGame(r,g,f),null);assert.equal(officialPlayer().injury,1,'re-settlement cannot recover twice');
 assert.equal(JSON.stringify(r.league.officialCourtSeasons[1].rounds.slice(0,7)),oldFacts);
 assert.equal(JSON.stringify(r.league.officialCourtSeasons[1].opening),opening);
 const f2=r.season.games[8];assert.ok(quickSim(r,findTeam(f2.oppId),f2).g);assert.equal(officialPlayer().injury,0);
 // An opponent injury in the playoff fixture must tick exactly once after actual settlement;
 // the locked kickoff still has the old injury and keeps the original replay.
 officialPlayer().injury=2;
 const po={roundIndex:0,gameNo:1,oppId:team.id,home:true,series:{a:'me',b:team.id,w:{a:0,b:0}},needs:3};
 const pg=quickPlayoffGame(r,team,po,teamProfile(r));const frozen=JSON.stringify(r.league.officialCourtSeasons[1].fixtures.p0g1);
 assert.ok(settleGame(r,pg,{playoff:true,oppId:team.id,home:true},{playoffInfo:po}));
 assert.equal(officialPlayer().injury,1);assert.equal(settleGame(r,pg,{playoff:true,oppId:team.id,home:true},{playoffInfo:po}),null);
 assert.equal(officialPlayer().injury,1);assert.equal(JSON.stringify(r.league.officialCourtSeasons[1].fixtures.p0g1),frozen);
 // Summer market boundary must not leave a stale medical flag on the AI contract or expired copy.
 const post=officialPlayer();post.playHurt=true;assert.ok(beginOfficialMarketYear(r).ok);
 const next=r.league.contractLedger.teams[team.id].rows.find(q=>q.cardId===p.id)?.player||r.league.contractLedger.released[p.id];
 assert.ok(next);assert.equal(next.injury,0);assert.equal(next.playHurt,false);
}
console.log('✓ Official normal-card trade injury: one tick per settled regular round, playoff game, no repeats, immutable prior evidence, cleared at summer boundary.');
{
 // Tracked rookie + ordinary roster injury in the same actual round: neither
 // may be counted twice, and the rookie medical copy stays in sync.
 const r=fresh(424242),fixture=r.season.games[0],team=findTeam(fixture.oppId);
 const rows=r.league.contractLedger.teams[team.id].rows;
 const rookie=rows.find(q=>q.cardId==='p164'),ordinary=rows.find(q=>q.cardId!=='p164');
 rookie.player.realRookie=true;rookie.player.injury=2;ordinary.player.injury=2;
 (r.league.rookieRights||={})[rookie.personId]={owner:team.id,player:structuredClone(rookie.player)};
 assert.ok(enableOfficialCourtLab(r));assert.ok(quickSim(r,team,fixture).g);
 assert.equal(rookie.player.injury,1);assert.equal(r.league.rookieRights[rookie.personId].player.injury,1);
 assert.equal(ordinary.player.injury,1);
}
console.log('✓ Tracked rookie and ordinary AI injury share one round without double decrement.');
