// 不伪造比赛。沿用真实赛程、双方阵容、结算与存档；测试可手动放行一个场间。
import assert from 'node:assert/strict';
import { fastForwardResponsive, fastForwardSeason } from '../js/screens/season.js';
import { POOL } from '../js/data/players.js';
import { selectGoal } from '../js/sim/season-goals.js';
import { newRun, autoLineup, buildSchedule, saveState, loadState, pendingSaveFailure, SAVE_KEY } from '../js/state.js';

const data=new Map(), writes=[];let rejectAt=null;
globalThis.localStorage={getItem:k=>data.get(k)??null,setItem:(k,v)=>{
  if(k===SAVE_KEY){const idx=JSON.parse(v).slots[0]?.run.season.idx;if(idx===rejectAt)throw Error('quota');writes.push(idx);} data.set(k,String(v));
},removeItem:k=>data.delete(k)};
function fixture({seed=96653,year=1,stories=true}={}){
  data.clear();writes.length=0;rejectAt=null;
  const r=newRun({seed});r.phase='season';r.system='twin-towers';r.seasonNo=year;r.roster=structuredClone(POOL.slice(0,8));
  autoLineup(r);buildSchedule(r);assert.ok(selectGoal(r,'attack'));
  r.storyLog=stories?[1,4,7].map(idx=>({key:year+':'+idx,idx,seasonNo:year})):[];
  r.season.games[0].plan='pack-paint';r.season.games[2].plan='run-and-gun';assert.ok(saveState(r));writes.length=0;
  return r;
}
const drain = () => Promise.resolve();
let r=fixture();const baseline=fastForwardSeason(r);const sig=JSON.stringify([r.season,r.stats]);
r=fixture();let progress=[];
const result=await fastForwardResponsive(r,undefined,{yieldTurn:drain,progress:p=>{progress.push([p.played,p.total]);assert.equal(loadState().season.idx,p.played);}});
assert.deepEqual(result,baseline);assert.deepEqual(JSON.stringify([r.season,r.stats]),sig);assert.deepEqual(writes,[1,2,3,4,5]);
assert.deepEqual(progress,[[0,5],[1,5],[2,5],[3,5],[4,5]]);

r=fixture();let control=new AbortController();const phases=[];
const job=fastForwardResponsive(r,undefined,{signal:control.signal,yieldTurn:drain,progress:p=>{phases.push(p.played);if(p.played===2)control.abort()}});
assert.equal((await fastForwardResponsive(r)).stop,'busy');assert.equal(fastForwardSeason(r).stop,'busy');
assert.deepEqual(await job,{played:2,wins:r.season.record.w,losses:r.season.record.l,stop:'cancelled'});assert.deepEqual(writes,[1,2]);
assert.deepEqual(phases,[0,1,2]);assert.equal(loadState().season.idx,2);assert.equal(r.season.games[2].result,null);
assert.equal((await fastForwardResponsive(r,undefined,{yieldTurn:drain})).played,3,'续跑只能打剩余三场');

r=fixture();let here=true;const gone=await fastForwardResponsive(r,undefined,{isCurrent:()=>here,yieldTurn:drain,progress:p=>{if(p.played===1)here=false}});
assert.equal(gone.stop,'left');assert.deepEqual(writes,[1]);
r=fixture();const stale=await fastForwardResponsive(r,undefined,{yieldTurn:drain,progress:p=>{if(p.played===1)r.season.games[1]={...r.season.games[1]}}});
assert.equal(stale.stop,'stale');assert.deepEqual(writes,[1]);
r=fixture({stories:false});assert.equal((await fastForwardResponsive(r,undefined,{yieldTurn:drain})).stop,'story');assert.deepEqual(writes,[1]);
r=fixture({seed:5,year:2});const injury=await fastForwardResponsive(r,undefined,{yieldTurn:drain});assert.equal(injury.stop,'injury');
assert.ok(r.season.games[r.season.idx-1].injuryNote);assert.equal(r.season.games[r.season.idx].result,null);

r=fixture();rejectAt=2;const failure=await fastForwardResponsive(r,undefined,{yieldTurn:drain});
assert.equal(failure.stop,'save');assert.equal(failure.played,1);assert.deepEqual(writes,[1]);assert.equal(loadState().season.idx,1);
assert.equal(r.season.idx,2);assert.equal(r.season.games[2].result,null);assert.equal(pendingSaveFailure(r).reason,'storage');rejectAt=null;
assert.ok(saveState(r));assert.deepEqual(writes,[1,2]);assert.equal(loadState().stats.team.games,2,'重试不得重赛或继续整批');
r=fixture();const conflict=await fastForwardResponsive(r,undefined,{yieldTurn:drain,progress:p=>{if(p.played===1){const other=loadState();other.team.name='较新标签';assert.ok(saveState(other));}}});
assert.equal(conflict.stop,'save');assert.equal(conflict.played,1);assert.equal(pendingSaveFailure(r).reason,'conflict');
assert.equal(loadState().team.name,'较新标签');assert.equal(loadState().season.idx,1);assert.equal(r.season.idx,2);
console.log('✓ 快进：逐场持久化进度、场间取消/续跑/离页、重复点击、赛程替换、伤病/支线、配额与旧标签、同种子逐项等价');
