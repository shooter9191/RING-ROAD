import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newRun, saveState, loadState } from '../js/state.js';
import * as bracket from '../js/screens/bracket.js';

globalThis.document = { querySelector: () => null };
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.get(k) || null, setItem: (k,v) => mem.set(k,v), removeItem:k=>mem.delete(k) };
function fixture(round, won = false, finished = false) {
  const run = newRun({seed: 123});
  run.phase = 'playoffs';
  run.bracket = {round, champion:null, rounds: [0,1,2].map((i) => ({name:['首轮','半决赛','总决赛'][i], bestOf:i===2?7:5, series:[]}))};
  const needs = round === 2 ? 4 : 3;
  run.bracket.rounds[round].series = [{a:'me',b:'ch2017',seedA:1,seedB:2,w:{a:won?needs-1+Number(finished):0,b:won?0:needs-1+Number(finished)},done:finished,winner:finished?(won?'me':'ch2017'):null}];
  run.gameRecaps = [{id:'keep',us:100,them:101}];
  return run;
}
for (const round of [0,1,2]) {
  // 新比赛：记录结果立即存盘，动画未开始。
  let run = fixture(round);
  assert.deepEqual(bracket.recordPlayoffGame(run,false),{ended:true,won:false});
  assert.equal(saveState(run),true);
  const saved = loadState();
  assert.equal(saved.phase,'result','出局结果必须先于动画持久化');
  assert.equal(saved.eliminated,true);
  assert.equal(saved.champion,false);
  assert.deepEqual(saved.gameRecaps,run.gameRecaps);
  assert.equal(bracket.recordPlayoffGame(saved,false).ended,false,'不能重记最后一场');

  // 旧档：已输但还停在 playoffs，或刷新已经错误推进下一轮。
  for(const advanced of [false,true]){
    run = fixture(round,false,true);
    if (advanced && round < 2) {
      run.bracket.round++;
      run.bracket.rounds[round+1].series=[{a:'ch2017',b:'ch1996',w:{a:0,b:0},done:false}];
    }
    if (round===2 && advanced){run.phase='result';run.bracket.champion='ch2017';run.champion=false;}
    assert.equal(bracket.repairPlayoffElimination(run),true);
    assert.equal(run.phase,'result');
    assert.equal(run.eliminated,true);
    assert.equal(run.bracket.round,round,'出局轮次不能被误推进');
    assert.deepEqual(run.gameRecaps,[{id:'keep',us:100,them:101}]);
    assert.equal(bracket.repairPlayoffElimination(run),false,'重复恢复必须幂等');
  }
  run=fixture(round,false,true);
  const nav=[];
  bracket.render({}, {state:run,go:s=>nav.push(s)});
  assert.deepEqual(nav,['result']);
  assert.equal(loadState().eliminated,true,'恢复后需存盘');

  // 赢球：不误判出局，保持现有晋级行为及奖励。
  run=fixture(round,true);
  assert.deepEqual(bracket.recordPlayoffGame(run,true),{ended:true,won:true});
  assert.equal(run.phase,'playoffs');
  assert.equal(run.rewardPending,true);
  assert.equal(bracket.repairPlayoffElimination(run),false);
}
const inProgress=fixture(0);assert.equal(bracket.repairPlayoffElimination(inProgress),false);
const off=fixture(0,false,true);off.phase='offseason';assert.equal(bracket.repairPlayoffElimination(off),false);
const main=readFileSync(new URL('../js/main.js',import.meta.url),'utf8');
assert.match(main,/repairPlayoffElimination\(s\).*saveState\(s\)/,'标题继续游戏也要修复旧总决赛结果档');
console.log('✓ 季后赛三轮出局先存档，旧坏档恢复/幂等，保留数据与晋级奖励');
