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
