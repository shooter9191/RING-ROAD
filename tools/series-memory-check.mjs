import assert from 'node:assert/strict';
import { newRun, autoLineup, buildSchedule } from '../js/state.js';
import { POOL } from '../js/data/players.js';
import { findTeam } from '../js/data/teams.js';
import { PLAN_BY_ID } from '../js/data/scouting.js';
import { teamProfile } from '../js/sim/ratings.js';
import { createGame, simulateFull } from '../js/sim/engine.js';
import { playoffOpeningPlan, playoffPrepFor, savedPlayoffPlan, seriesMemory } from '../js/sim/series-memory.js';
import {
  currentSeries, playoffGameSeed, playoffOpponent, quickPlayoffGame, settleQuickPlayoffGame,
} from '../js/screens/bracket.js';

const run = newRun({ seed: 20261222 });
run.seasonNo = 2;
run.system = 'twin-towers';
run.roster = POOL.slice(0, 8).map(p => ({ ...p, r: { ...p.r } }));
autoLineup(run);
buildSchedule(run);
run.phase = 'playoffs';
run.bracket = {
  round: 0, champion: null,
  rounds: [{ name: '首轮', bestOf: 5, series: [{ a: 'me', b: 'ch2017', seedA: 1, seedB: 8, w: { a: 0, b: 0 }, done: false }] }],
};
const first = currentSeries(run);
const team = findTeam(first.oppId);
assert.equal(seriesMemory(run, first, team.name), null, '首战没有上场提醒');
assert.equal(playoffOpeningPlan('__proto__'), null);
assert.equal(playoffOpeningPlan('toString'), null);

const g1 = quickPlayoffGame(run, team, first, teamProfile(run), 'pack-paint');
assert.equal(g1.plan, PLAN_BY_ID['pack-paint']);
assert.ok(settleQuickPlayoffGame(run, g1, first));
const second = currentSeries(run);
const expected = { planId: 'pack-paint', text: `上场结束时用「放投守篮下」，对手三分 ${run.gameRecaps[0].planImpact.oppTpa} 投 ${run.gameRecaps[0].planImpact.oppTpm} 中。` };
assert.deepEqual(seriesMemory(run, second, team.name), expected);
const restored = JSON.parse(JSON.stringify(run));
assert.deepEqual(seriesMemory(restored, second, team.name), expected, '重新读档从战报还原同一条提醒');
assert.equal(seriesMemory(restored, { ...second, gameNo: 1, myW: 0, oppW: 0 }, team.name), null, '新一轮首场无提醒');
assert.equal(seriesMemory(restored, { ...second, roundIndex: 1 }, team.name), null, '不能借用上一轮');
assert.equal(seriesMemory({ ...restored, seasonNo: 3 }, second, team.name), null, '不能借用上个赛季');
assert.equal(seriesMemory(restored, second, '其他对手'), null, '不能借用其他对手');
assert.equal(seriesMemory({ ...restored, gameRecaps: [] }, second, team.name), null, '非完整旧档保持空态');

const alt = structuredClone(restored);
const last = alt.gameRecaps[0];
const [a, m] = [last.planImpact.oppTpa, last.planImpact.oppTpm];
last.planImpact = null;
last.oppPlan = { id: 'secret-plan' };
assert.deepEqual(seriesMemory(alt, second, team.name), { planId: null, text: `上场对手三分 ${a} 投 ${m} 中。` });
last.players.them = [{ tpa: a }];
assert.deepEqual(seriesMemory(alt, second, team.name), { planId: null, text: `上场比分 ${last.us}–${last.them}。` });
last.series.finished = true;
assert.equal(seriesMemory(alt, second, team.name), null, '前一轮最终场不能成为本场提醒');

assert.equal(savedPlayoffPlan(restored, second), null, '老档不预设部署');
restored.playoffPrep = playoffPrepFor(restored, second, 'pack-paint');
assert.equal(savedPlayoffPlan(JSON.parse(JSON.stringify(restored)), second), 'pack-paint', '同一场读档保留显式部署');
assert.equal(savedPlayoffPlan(restored, { ...second, gameNo: 3 }), null);
assert.equal(savedPlayoffPlan(restored, { ...second, roundIndex: 1 }), null);
assert.equal(savedPlayoffPlan(restored, { ...second, oppId: 'other' }), null);
assert.equal(savedPlayoffPlan({ ...restored, seasonNo: 3 }, second), null);
assert.equal(playoffPrepFor(restored, first, 'pack-paint')?.planId, 'pack-paint', 'G1没有前场提醒，但仍可主动部署');

const profile = teamProfile(restored);
const compare = (choice) => {
  const quick = quickPlayoffGame(restored, team, second, profile, choice);
  const live = createGame({ run: restored, profile, opponent: playoffOpponent(restored, team),
    home: second.home, seed: playoffGameSeed(restored, second), plan: playoffOpeningPlan(choice) });
  simulateFull(live);
  assert.deepEqual(quick.score, live.score, '手动部署时两条路径保持同种子结果');
  assert.deepEqual(quick.box, live.box);
  assert.equal(quick.plan, live.plan);
  return quick;
};
assert.equal(compare(null).plan, null, '无操作时不强绑上一场部署');
assert.equal(compare('pack-paint').plan, PLAN_BY_ID['pack-paint'], '可显式沿用');
assert.equal(compare('lock-star').plan, PLAN_BY_ID['lock-star'], '可改用另一部署');
console.log('✓ 系列赛前场提醒、读档与缺失防护、沿用/改部署、快模与临场同种子对照');
