import assert from 'node:assert/strict';
import { newRun, autoLineup, buildSchedule, reserveSaveSlot, saveState, loadState } from '../js/state.js';
import { POOL } from '../js/data/players.js';
import { seedContracts, prepareGameLineup, tickInjuries } from '../js/dynasty.js';
import { findTeam } from '../js/data/teams.js';
import { teamProfile } from '../js/sim/ratings.js';
import { createGame, simulateFull, substitute, autoSubs, makeOpponent } from '../js/sim/engine.js';
import { activePool } from '../js/dynasty.js';
import { oppSeed } from '../js/state.js';
import { settleGame } from '../js/sim/settle-game.js';
import * as bracket from '../js/screens/bracket.js';
const { currentSeries, quickPlayoffGame, playoffOpponent, playoffGameSeed, settleQuickPlayoffGame } = bracket;

function fixture() {
  const run = newRun({ seed: 23 });
  run.seasonNo = 2;
  run.system = 'twin-towers';
  run.roster = POOL.slice(0, 8).map(p => ({ ...p, r: { ...p.r } }));
  seedContracts(run);
  autoLineup(run);
  buildSchedule(run);
  run.phase = 'playoffs';
  run.season.idx = 10;
  run.bracket = { round: 0, champion: null, rounds: [
    { name: '首轮', bestOf: 5, series: [{ a: 'me', b: 'ch2017', seedA: 1, seedB: 2, w: { a: 0, b: 0 }, done: false }] },
  ] };
  return run;
}
function player(run, id) { return run.roster.find(p => p.id === id); }
function gameOf(run) {
  const info = currentSeries(run);
  const team = findTeam(info.oppId);
  return createGame({ run, profile: teamProfile(run), opponent: playoffOpponent(run, team), home: info.home, seed: playoffGameSeed(run, info) });
}
const checks = [];
function check(name, fn) {
  try { fn(); console.log('✓ ' + name); }
  catch (error) { checks.push(name); console.error('✗ ' + name + ': ' + error.message); }
}
check('季后赛临场、快模同一套健康首发；休养伤员全场 DNP、愈合且不改存档首发', () => {
  const run = fixture();
  const p = player(run, run.lineup.starters[0]);
  p.injury = 2; p.playHurt = false;
  const lineup = structuredClone(run.lineup);
  const live = gameOf(run);
  assert.equal(live.onCourt.us.includes(p.id), false, '临场首发不得包括可替换的休养伤员');
  const info = currentSeries(run);
  const g = quickPlayoffGame(run, findTeam(info.oppId), info, teamProfile(run));
  assert.equal(g.box[p.id].sec, 0);
  assert.deepEqual(g.rosters.us.map(x => x.id), live.rosters.us.map(x => x.id));
  assert.deepEqual(run.lineup, lineup);
  const summary = settleQuickPlayoffGame(run, g, info);
  assert.ok(summary);
  assert.equal(p.injury, 1);
});
check('常规赛休养伤员替下后不会被自动轮换换回，实际健康替补可被换上', () => {
  const run = fixture();
  run.phase = 'season'; run.season.idx = 0;
  const first = player(run, run.lineup.starters[0]);
  const bench = player(run, run.lineup.bench[0]);
  first.injury = 2; first.playHurt = false;
  bench.injury = 2; bench.playHurt = false;
  const next = prepareGameLineup(run);
  assert.equal(next.subs.length,1);
  const sched = run.season.games[0], team = findTeam(sched.oppId);
  const g = createGame({run, profile:teamProfile(run), opponent:makeOpponent(team,activePool(run,team.id),oppSeed(run,0)), home:sched.home, seed:run.seed});
  const out = g.onCourt.us[0];
  g.state[out].stamina = 0.3;
  assert.equal(autoSubs(g,'us').length,1,'应该换上仅有的健康替补');
  assert.ok(!g.onCourt.us.includes(first.id) && !g.onCourt.us.includes(bench.id));
  simulateFull(g);
  assert.equal(g.box[first.id].sec,0);
  assert.equal(g.box[bench.id].sec,0);
  const summary = settleGame(run,g,sched);
  assert.ok(summary && run.season.idx===1);
  assert.equal(first.injury,1); assert.equal(bench.injury,1);
});
check('手动、自动轮换都不会换上休养伤员，且只能从本方名单换人', () => {
  const run = fixture();
  const bench = run.lineup.bench;
  for (const bid of bench) { const p = player(run,bid); p.injury = 2; p.playHurt = false; }
  const g = gameOf(run);
  const outId = g.onCourt.us[0];
  for (const id of g.onCourt.us) g.state[id].stamina = id === outId ? 0.3 : 0.9;
  assert.equal(substitute(g,'us',outId,bench[0]), false);
  assert.equal(substitute(g,'us',outId,g.onCourt.them[0]), false);
  assert.deepEqual(autoSubs(g,'us'),[]);
  simulateFull(g);
  assert.ok(bench.every(id => g.box[id].sec === 0));
});
check('愿意带伤上可首发/替补，按82%能力，实际打过才加伤停', () => {
  const run = fixture();
  const hurt = player(run, run.lineup.starters[0]); hurt.injury = 1; hurt.playHurt = true;
  const benchHurt = player(run,run.lineup.bench[0]); benchHurt.injury = 2; benchHurt.playHurt = true;
  const g = gameOf(run);
  assert.ok(g.onCourt.us.includes(hurt.id));
  assert.equal(g.rosters.us.find(p=>p.id===hurt.id).r.off, Math.round(hurt.r.off * .82 * 10) / 10);
  assert.ok(substitute(g,'us',g.onCourt.us[1],benchHurt.id));
  simulateFull(g);
  assert.ok(g.box[hurt.id].sec>0 && g.box[benchHurt.id].sec>0);
  tickInjuries(run,g.box);
  assert.equal(hurt.injury,2); assert.equal(benchHurt.injury,3);
  assert.equal(hurt.playHurt,false); assert.equal(benchHurt.playHurt,false);
  // 同意带伤打却实际上没上场，不能加重伤势。
  const noPlay = fixture();
  const p = player(noPlay,noPlay.lineup.bench[0]); p.injury = 2; p.playHurt = true;
  const x = gameOf(noPlay);
  assert.equal(x.box[p.id].sec,0);
  tickInjuries(noPlay,x.box);
  assert.equal(p.injury,1);
});
check('健康人手不足时仅以实际需要的伤员凑齐五人，其余休养，按真实出场结算', () => {
  const run = fixture();
  [...run.lineup.starters.slice(0,3), ...run.lineup.bench.slice(0,1)].forEach(id=>{
    const p = player(run,id); p.injury = 2; p.playHurt = false;
  });
  const hurt = run.roster.filter(p=>p.injury);
  prepareGameLineup(run);
  const g = gameOf(run);
  assert.equal(g.onCourt.us.length,5);
  assert.equal(g.onCourt.us.filter(id=>player(run,id).injury).length,1);
  simulateFull(g);
  assert.equal(hurt.filter(p=>g.box[p.id].sec>0).length,1);
  tickInjuries(run,g.box);
  for(const p of hurt) assert.equal(p.injury,g.box[p.id].sec>0?3:1);
});
check('季后赛赛前控件可主动带伤上/休养，存档选择同时用于临场和快模；缺人明确预警', () => {
  assert.equal(typeof bracket.playoffInjuryPanel,'function','季后赛必须有赛前伤病选择控件');
  // 轻量 DOM 测试真实按钮回调；不启动浏览器动画。
  class FakeNode {
    constructor() { this.children=[]; this.textContent=''; this.className=''; }
    append(...child) { this.children.push(...child); }
    setAttribute(k,v) { this[k]=String(v); }
    addEventListener(k,v) { this['on'+k]=v; }
  }
  const doc = globalThis.document;
  const store = globalThis.localStorage;
  const oldNode = globalThis.Node;
  const state = new Map();
  let failWrites = false;
  globalThis.Node=FakeNode;
  globalThis.document={createElement:()=>new FakeNode(),createTextNode:text=>Object.assign(new FakeNode(),{textContent:text}),querySelector:()=>null};
  globalThis.localStorage={getItem:k=>state.get(k)??null,setItem:(k,v)=>{ if (failWrites) throw new Error('quota'); state.set(k,String(v)); },removeItem:k=>state.delete(k)};
  try {
    const run=fixture();
    const p=player(run,run.lineup.starters[0]); p.injury=2;
    assert.ok(reserveSaveSlot(run)); assert.ok(saveState(run));
    let refresh=0;
    const pick=bracket.playoffInjuryPanel(run,()=>refresh++);
    const flatten=node=>[node,...node.children.flatMap(flatten)];
    const buttons=flatten(pick);
    const play=buttons.find(x=>x.textContent==='带伤上');
    assert.ok(play); play.onclick();
    assert.equal(refresh,1); assert.equal(p.playHurt,true);
    assert.equal(player(loadState(),p.id).playHurt,true);
    const info=currentSeries(run);
    assert.ok(gameOf(run).onCourt.us.includes(p.id));
    assert.ok(quickPlayoffGame(run,findTeam(info.oppId),info,teamProfile(run)).box[p.id].sec>0);
    // 再选休养；两条路径都不让他上场。
    flatten(bracket.playoffInjuryPanel(run,()=>refresh++)).find(x=>x.textContent==='休养').onclick();
    assert.equal(p.playHurt,false);
    assert.equal(refresh,2);
    assert.equal(player(loadState(),p.id).playHurt,false);
    assert.ok(!gameOf(run).onCourt.us.includes(p.id));
    assert.equal(quickPlayoffGame(run,findTeam(info.oppId),info,teamProfile(run)).box[p.id].sec,0);
    for (const id of run.lineup.bench) player(run,id).injury=1;
    assert.ok(flatten(bracket.playoffInjuryPanel(run,()=>{})).some(x=>/至少 1 名伤员.*应急/.test(x.textContent)));
    // 存档写入失败时，按钮不能把未持久化的选择冒充为已生效。
    failWrites=true;
    flatten(bracket.playoffInjuryPanel(run,()=>refresh++)).find(x=>x.textContent==='带伤上').onclick();
    assert.equal(p.playHurt,false); assert.equal(refresh,2);
    assert.equal(player(loadState(),p.id).playHurt,false);
  } finally {
    globalThis.document=doc; globalThis.localStorage=store; globalThis.Node=oldNode;
  }
});
if (checks.length) {
  console.error(checks.length + ' 个失败场景');
  process.exitCode=1;
}
