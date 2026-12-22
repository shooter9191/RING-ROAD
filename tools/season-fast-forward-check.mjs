import { SAVE_KEY } from '../js/state.js';
import assert from 'node:assert/strict';
import * as screen from '../js/screens/season.js';
import { POOL } from '../js/data/players.js';
import { findTeam } from '../js/data/teams.js';
import { selectGoal } from '../js/sim/season-goals.js';
import { newRun, autoLineup, buildSchedule, saveState, loadState, pendingSaveFailure } from '../js/state.js';

const store = new Map();
const writes = [];
let rejectWrite = false;
globalThis.localStorage = {
  getItem: (k) => store.get(k) ?? null,
  setItem(k, v) {
    if (rejectWrite) throw new Error('存储已满');
    store.set(k, v);
    if (k === SAVE_KEY) writes.push(JSON.parse(v).slots[0].run.season.idx);
  },
};

function fixture({ seed = 96653, seasonNo = 1, goal = true } = {}) {
  const run = newRun({ seed });
  run.phase = 'season';
  run.system = 'twin-towers';
  run.seasonNo = seasonNo;
  run.roster = POOL.slice(0, 8).map((p) => ({ ...p }));
  autoLineup(run);
  buildSchedule(run);
  if (goal) assert.ok(selectGoal(run, 'attack'));
  // 支线抉择已选过，快进才可越过其位置；未选时的停点单独验。
  run.storyLog = [1, 4, 7].map((idx) => ({ key: `${seasonNo}:${idx}`, idx, seasonNo }));
  run.season.games[0].plan = 'pack-paint';
  run.season.games[2].plan = 'run-and-gun';
  return run;
}

assert.equal(typeof screen.fastForwardSeason, 'function', '常规赛快进需要可测的统一入口');
const run = fixture();
const manual = structuredClone(run);
const first = screen.fastForwardSeason(run, run.season.games[0]);
assert.equal(first.stop, 'trade');
assert.equal(first.played, 5);
assert.equal(first.wins + first.losses, 5);
assert.deepEqual(writes, [1, 2, 3, 4, 5]);
assert.ok(screen.canTrade(run));
for (let i = 0; i < 5; i++) {
  const f = manual.season.games[i];
  assert.ok(screen.quickSim(manual, findTeam(f.oppId), f).g);
}
assert.deepEqual(run.season, manual.season);
assert.deepEqual(run.stats, manual.stats);
const withoutClock = (a) => ({ ...a, moments: a.moments.map(({ at, ...m }) => m) });
assert.deepEqual(withoutClock(run.almanac), withoutClock(manual.almanac));
assert.equal(screen.fastForwardSeason(run, run.season.games[0]).played, 0, '过期按钮不能接着推进');
assert.equal(run.season.idx, 5);
const last = screen.fastForwardSeason(run, run.season.games[5]);
assert.equal(last.stop, 'finished');
assert.equal(last.played, 5);
assert.ok(['playoffs', 'result'].includes(run.phase));
assert.deepEqual(writes, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
for (let i = 5; i < 10; i++) {
  const f = manual.season.games[i];
  assert.ok(screen.quickSim(manual, findTeam(f.oppId), f).g);
}
assert.deepEqual(run.season, manual.season);
assert.equal(run.stats.team.games, 10);
assert.equal(screen.fastForwardSeason(run).played, 0);

store.clear();
const noTrades = fixture();
noTrades.trades.count = 3;
assert.equal(screen.fastForwardSeason(noTrades).played, 10, '无交易额度不驻停第 5 场');
const withoutGoal = fixture({ goal: false });
const original = structuredClone(withoutGoal);
assert.equal(screen.fastForwardSeason(withoutGoal).stop, 'goal');
assert.deepEqual(withoutGoal, original);
const weekly = fixture();
weekly.period = { type: 'weekly' };
assert.equal(screen.fastForwardSeason(weekly).played, 0);
const hurting = fixture({ seasonNo: 2 });
hurting.roster[0].injury = 1;
assert.equal(screen.fastForwardSeason(hurting).stop, 'injury');
assert.equal(hurting.season.idx, 0);
assert.equal(hurting.roster[0].injury, 1);

let observed;
for (let seed = 1; seed <= 30; seed++) {
  store.clear();
  const r = fixture({ seasonNo: 2, seed });
  const result = screen.fastForwardSeason(r);
  if (result.stop !== 'injury') continue;
  assert.ok(result.played > 0 && result.played <= 5);
  assert.ok(r.season.games[r.season.idx - 1].injuryNote);
  assert.equal(r.season.games[r.season.idx].result, null);
  assert.equal(screen.fastForwardSeason(r).played, 0, '伤停没有处理，不可重复快进');
  observed = seed;
  break;
}
assert.ok(observed, '回归必须实际遇到一次比赛后新增伤停');

store.clear();
const storyRun = fixture();
storyRun.storyLog = [];
const storyStop = screen.fastForwardSeason(storyRun);
assert.equal(storyStop.stop, 'story', '未选的支线抉择不能被快进跳过');
assert.equal(storyStop.played, 1);
assert.equal(storyRun.season.idx, 1);
storyRun.storyPending = { key: '1:1', id: 'x', idx: 1, seasonNo: 1 };
assert.equal(screen.fastForwardSeason(storyRun).played, 0, '支线待选时不能启动快进');
assert.equal(storyRun.season.idx, 1);

store.clear();
const full = fixture();
assert.equal(saveState(full), true);
rejectWrite = true;
const failed = screen.fastForwardSeason(full);
assert.equal(failed.stop, 'save');
assert.equal(failed.played, 0, '只报告已持久化的比赛，未写入的比赛不能算已完成');
assert.equal(failed.pending, 1);
assert.equal(full.season.idx, 1, '保留内存结果以便重试，无需重打');
assert.equal(loadState().season.idx, 0);
assert.equal(pendingSaveFailure(full).reason, 'storage');
assert.equal(screen.fastForwardSeason(full).stop, 'save', '不能在待保存时再推进下一场');
assert.equal(full.season.idx, 1);
rejectWrite = false;
assert.equal(saveState(full), true);
assert.equal(loadState().season.idx, 1);
assert.equal(loadState().stats.team.games, 1, '重试不会重复记账');
console.log(`✓ 赛程快进：窗口/季末/支线停点、逐场结算等价、种子 ${observed} 新伤暂停、目标与模式护栏、逐场存档和防重复`);
