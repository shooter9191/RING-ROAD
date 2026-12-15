// 赛季目标边界 + 两种比赛入口共用的记账路径。
import assert from 'node:assert/strict';
import { newRun, autoLineup, buildSchedule, simulateStandings } from '../js/state.js';
import { signPlayer, recomputeCap, startNextSeason, endDynasty } from '../js/dynasty.js';
import { POOL } from '../js/data/players.js';
import { findTeam } from '../js/data/teams.js';
import { shotLabel } from '../js/ui/final-shot.js';
import { quickSim } from '../js/screens/season.js';
import { settleGame } from '../js/sim/settle-game.js';
import { GOALS, selectGoal, goalProgress, claimTraining } from '../js/sim/season-goals.js';

{
  const run = newRun({ seed: 1800 });
  assert.equal(run.dynastyLimit, 15, '新王朝默认 15 季');
  run.seasonNo = 15;
  const old = structuredClone(run);
  delete old.dynastyLimit;
  startNextSeason(run);
  assert.equal(run.seasonNo, 15, '收官后不能误开第 16 季');
  assert.equal(endDynasty(run).seasons, 15);
  startNextSeason(old);
  assert.equal(old.seasonNo, 16, '无期限字段的老档继续原有赛程');
  const long = newRun({ seed: 1800, dynastyLimit: 50 });
  long.seasonNo = 49;
  startNextSeason(long);
  startNextSeason(long);
  assert.equal(long.seasonNo, 50, '长局可开第 50 季，但不能开第 51 季');
}
console.log('✓ 王朝默认 15 季，长期与旧档 50 季');

function team() {
  const run = newRun({ seed: 96653 });
  run.phase = 'season';
  run.system = 'system';
  run.roster = POOL.slice(0, 8).map((p) => ({ ...p }));
  autoLineup(run);
  buildSchedule(run);
  return run;
}

function play(run, us, them) {
  const g = { seed: 101, score: { us, them }, quarters: [{ us, them }] };
  return settleGame(run, g, run.season.games[run.season.idx]);
}

const shot = { kind: 'make', side: 'them', clock: 0, pts: 2 };
assert.equal(shotLabel(shot, { us: 115, them: 98 }), '追分命中');
assert.equal(shotLabel(shot, { us: 98, them: 99 }), '被绝杀');
assert.equal(shotLabel({ ...shot, clock: 20 }, { us: 98, them: 99 }), '对手制胜球');
assert.equal(shotLabel({ ...shot, side: 'us', pts: 3 }, { us: 101, them: 98 }), '绝杀');
assert.equal(shotLabel({ ...shot, kind: 'miss', attempt: 3 }, { us: 101, them: 98 }), '追平未果');
console.log('  ✓ 终场回放：追分、制胜、压哨绝杀与投失判定');

const full = team();
for (const p of full.roster) p.price = 17.5;
recomputeCap(full);
const beforeOffer = structuredClone(full);
const offer = { ...POOL[9], salary: 50 };
assert.equal(signPlayer(full, offer, { rookie: true, replace: true }).ok, false);
assert.deepEqual(full, beforeOffer);
assert.ok(signPlayer(full, { ...offer, salary: 20 }, { rookie: true, replace: true }).ok);
assert.equal(full.roster.length, 8);
assert.equal(full.cap, 4.5);
console.log('  ✓ 满员替换：失败不裁人，成功后只扣净薪资');

const old = team();
assert.ok(simulateStandings(old).every(t => !t.w && !t.l), '揭幕战前联盟应全为 0 胜 0 负');
play(old, 121, 90);
assert.equal(goalProgress(old.season), null);
assert.equal(selectGoal(old, 'wins'), false);

for (const goal of GOALS) {
  const run = team();
  const player = run.roster[0];
  const original = player.r;
  assert.ok(selectGoal(run, 'wins'));
  assert.equal(selectGoal(run, 'invalid'), false);
  assert.ok(selectGoal(run, goal.id));
  play(run, 119, 121);
  assert.equal(goalProgress(run.season).count, 0);
  assert.equal(selectGoal(run, 'defense'), false);
  assert.equal(claimTraining(run, player.id, 'def'), null);
  let last;
  for (let i = 0; i < goal.target; i++) last = play(run, 120, 105);
  assert.match(last.feedback, /达成/);
  assert.equal(claimTraining(run, player.id, 'invalid'), null);
  assert.equal(claimTraining(run, 'missing', 'def'), null);
  const skill = ['off', 'def', 'clutch'].find((k) => original[k] < 99);
  assert.ok(claimTraining(run, player.id, skill));
  assert.equal(player.r[skill], Math.min(99, original[skill] + goal.bonus));
  assert.notEqual(player.r, original);
  const restored = JSON.parse(JSON.stringify(run));
  assert.equal(claimTraining(restored, restored.roster[1].id, skill), null);
  assert.equal(goalProgress(restored.season).count, goal.target);
  buildSchedule(restored);
  assert.equal(goalProgress(restored.season), null);
}

const late = team();
selectGoal(late, 'defense');
for (let i = 0; i < 7; i++) play(late, 98, 106);
for (let i = 0; i < 3; i++) play(late, 106, 105);
assert.equal(late.phase, 'result');
assert.equal(goalProgress(late.season).count, 3);
late.roster[0].r = { ...late.roster[0].r, off: 98, def: 101 };
assert.equal(claimTraining(late, late.roster[0].id, 'def'), null);
assert.equal(claimTraining(late, late.roster[0].id, 'off').after, 99);

const sim = team();
selectGoal(sim, 'attack');
const manual = structuredClone(sim);
for (const game of sim.season.games) {
  const opp = findTeam(game.oppId);
  const { g } = quickSim(sim, opp, game);
  const fixture = manual.season.games[manual.season.idx];
  assert.ok(settleGame(manual, g, fixture));
  assert.equal(settleGame(manual, g, fixture), null);
  assert.equal(quickSim(sim, opp, game).g, null);
  assert.deepEqual(manual.season, sim.season);
  assert.deepEqual(manual.stats, sim.stats);
}
assert.equal(sim.stats.team.games, 10);
assert.equal(sim.stats.wins + sim.stats.losses, 10);
const before = structuredClone(sim.season);
settleGame(sim, { score: { us: 130, them: 90 }, quarters: [] }, { playoff: true });
assert.deepEqual(sim.season, before);
console.log('  ✓ 赛季目标：三档边界、旧档兼容、跨季重置、特训限领、末轮达成、临场与托管记账一致');
