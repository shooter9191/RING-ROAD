// 终场记账的纯数据验收。真实触达按钮、配额/旧标签/后台与刷新另见 final-whistle-browser。
import assert from 'node:assert/strict';
import { newRun, autoLineup, buildSchedule, saveState, loadState, clearSave } from '../js/state.js';
import { POOL } from '../js/data/players.js';
import { seedContracts } from '../js/dynasty.js';
import { ensureSocial } from '../js/sim/social.js';
import { findTeam } from '../js/data/teams.js';
import { teamProfile } from '../js/sim/ratings.js';
import { quickPlayoffGame, settlePlayoffFinal, currentSeries } from '../js/screens/bracket.js';
import { hasFinalAttempt, finalAttemptSnapshot, attemptTime } from '../js/sim/final-attempt.js';
import { recordGameRecap } from '../js/sim/game-recaps.js';
const entries = new Map(); globalThis.document = { querySelector: () => null };
globalThis.localStorage = { getItem: k => entries.get(k) ?? null, setItem: (k,v) => entries.set(k,String(v)),
  removeItem: k=>entries.delete(k), key: i=>[...entries.keys()][i] ?? null, get length(){return entries.size;} };
for (const round of [0,1,2]) for (const won of [false,true]) {
  clearSave();
  const run = newRun({seed:8271});
  run.system='twin-towers'; run.roster=structuredClone(POOL.slice(0,8)); autoLineup(run); seedContracts(run); buildSchedule(run);
  run.phase='playoffs'; run.roster.at(-1).injury=2;
  ensureSocial(run).buffs.team={kind:'off',games:1,off:4};
  const needs=round===2?4:3, oppId=run.season.games[0].oppId;
  const mine={a:'me',b:oppId,seedA:1,seedB:8,w:{a:won?needs-1:0,b:won?0:needs-1},done:false};
  const second={a:'ch2017',b:'ch1996',seedA:4,seedB:5,w:{a:0,b:0},done:false};
  run.bracket={round,champion:null,rounds:[0,1,2].map(i=>({name:'测试',bestOf:i===2?7:5,series:i===round?(i===2?[mine]:[mine,second]):[]}))};
  const info=currentSeries(run),g=quickPlayoffGame(run,findTeam(oppId),info,teamProfile(run));
  // 固定胜负边界；比分、伤病与局数的真实端到端另用未改分的浏览器常规赛验证。
  g.score={us:won?110:98,them:won?98:110};
  const summary=settlePlayoffFinal(run,g,info); assert.ok(summary?.recapId);
  assert.equal(run.gameRecaps.length,1); assert.equal(run.stats.team.games,1);
  assert.equal(run.social.buffs.team,null); assert.equal(run.roster.at(-1).injury,1);
  assert.equal(won?mine.w.a:mine.w.b,needs);
  assert.equal(run.phase,won && round<2?'playoffs':'result');
  assert.equal(run.bracket.round,won?Math.min(round+1,2):round);
  if(won && round<2){assert.ok(second.done);assert.equal(run.rewardPending,true);assert.ok(currentSeries(run));}
  if(!won){assert.equal(run.eliminated,true);assert.equal(run.champion,false);assert.equal(run.rewardPending,false);}
  if(won&&round===2){assert.equal(run.champion,true);assert.equal(run.bracket.champion,'me');assert.equal(run.rewardPending,false);}
  const before=structuredClone(run);
  assert.equal(settlePlayoffFinal(run,g,info),null);assert.deepEqual(run,before);
  assert.ok(saveState(run)); const recovered=loadState(); assert.deepEqual(recovered.bracket,run.bracket);
  assert.equal(recovered.phase,run.phase);assert.equal(recovered.stats.team.games,1);
  assert.deepEqual(recovered.gameRecaps,run.gameRecaps);
}
const run={team:{abbr:'SEA'}},team={abbr:'NYK',color:'#112244'};
const game={q:5,home:true,rosters:{us:[{id:'x',cn:'测试后卫',num:7}],them:[{id:'y',cn:'实际封盖者'}]},
  lastAttempt:{q:5,clock:1.3,side:'us',by:'x',kind:'miss',attempt:3,blocked:true,blocker:'y',score:{us:100,them:101}},
  score:{us:100,them:103}};
const fact=finalAttemptSnapshot(game,run,team);
assert.ok(hasFinalAttempt(fact));assert.equal(attemptTime(fact),'加时 1 · 0:02');
assert.equal(fact.blocked,true);assert.deepEqual(fact.score,{us:100,them:101});assert.equal(fact.defender.cn,'实际封盖者');
game.rosters.us[0].cn='交易后改名';game.lastAttempt.score.them=103;
assert.equal(fact.player.cn,'测试后卫');assert.equal(fact.score.them,101);
assert.deepEqual(JSON.parse(JSON.stringify(fact)),fact);
for (const bad of [{kind:'ft'},{side:'foo'},{by:'missing'},{q:0},{clock:-1},{score:null},{attempt:null}]) {
  assert.equal(finalAttemptSnapshot({...game,lastAttempt:{...game.lastAttempt,...bad}},run,team),null);
}
const old={us:94,them:90,win:true}, legacy=recordGameRecap({},'old',old,{score:old});
assert.equal(legacy.finalAttempt,undefined); assert.equal(hasFinalAttempt(legacy.finalAttempt),false);
console.log('✓ 首/次/总决赛胜负、晋级树奖励与夺冠/出局同账持久化；防重、伤病、增益、投后比分、加时与不伪造旧档');
