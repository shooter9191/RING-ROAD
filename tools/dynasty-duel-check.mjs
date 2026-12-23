import assert from 'node:assert/strict';
import { newRun, autoLineup, buildSchedule } from '../js/state.js';
import { POOL } from '../js/data/players.js';
import { seasonToSeal, pastSeasonEntry, separateOpponentIds } from '../js/sim/dynasty-duel.js';
import { createGame, teamFromSnapshot, substitute, simulateFull } from '../js/sim/engine.js';
import { teamProfile } from '../js/sim/ratings.js';
import { finalAttemptSnapshot, replayAttemptOf } from '../js/sim/final-attempt.js';
import { seedContracts } from '../js/dynasty.js';
import { quickSim } from '../js/screens/season.js';
import { findTeam } from '../js/data/teams.js';
const r=newRun({seed:35});r.system='system';
r.roster=['p135','p132','p084','p101','p075','p106','p142','p118'].map(id=>({...structuredClone(POOL.find(p=>p.id===id)),price:12}));
r.roster[0].sourceId=r.roster[0].id;r.roster[0].id='past:0'; // 老档也可恰好以客队的前缀命名
autoLineup(r);buildSchedule(r);seedContracts(r);r.phase='season';
assert.equal(seasonToSeal(r),null);
for(const f of r.season.games)quickSim(r,findTeam(f.oppId),f);
r.phase='result';
r.sealedSeason=seasonToSeal(r);assert(r.sealedSeason);assert.deepEqual(r.sealedSeason.players.slice(0,5).map(p=>p.id),r.lineup.starters);
assert.equal(pastSeasonEntry(r),null);
r.seasonNo++;r.phase='season';
const frozen=JSON.stringify(r);
let last={us:0,them:0};
for(let seed=1;seed<=16;seed++){
 const entry=pastSeasonEntry(r),opp=separateOpponentIds(teamFromSnapshot(entry),r.roster);
 const g=createGame({run:structuredClone(r),profile:teamProfile(r),opponent:opp,home:true,seed});
 assert.equal(Object.keys(g.box).length,16);
 const theirFive=[...g.onCourt.them],out=g.onCourt.us[0],inId=g.rosters.us.find(p=>!g.onCourt.us.includes(p.id)).id;
 assert.ok(substitute(g,'us',out,inId));assert.deepEqual(g.onCourt.them,theirFive);assert(!g.onCourt.us.includes(out));
 simulateFull(g);
 for(const side of ['us','them']){
   assert.equal(g.rosters[side].reduce((n,p)=>n+g.box[p.id].pts,0),g.score[side]);
   for(const p of g.rosters[side])assert.equal(g.box[p.id].side,side);
 }
 const final=finalAttemptSnapshot(g,r,opp),shot=replayAttemptOf(g);
 assert.equal(final.player.id,shot.by);assert.equal(final.side,shot.side);
 assert(g.rosters[final.side].some(p=>p.id===final.player.id&&p.cn===final.player.cn));
 last[final.side]++;
}
assert(last.us>0&&last.them>0);assert.equal(JSON.stringify(r),frozen);
console.log('16 场同卡跨代：双方 16 个独立统计 ID、换人不串、积分相符、最后出手归属',last);
