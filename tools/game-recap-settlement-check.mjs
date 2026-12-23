import assert from 'node:assert/strict';
import * as S from '../js/sim/settle-game.js';
import { newRun, autoLineup, buildSchedule, oppSeed } from '../js/state.js';
import { POOL } from '../js/data/players.js';
import { findTeam } from '../js/data/teams.js';
import { teamProfile } from '../js/sim/ratings.js';
import { createGame, makeOpponent, simulateFull, winner } from '../js/sim/engine.js';
import { activePool, seedContracts } from '../js/dynasty.js';
import { PLAN_BY_ID } from '../js/data/scouting.js';

// 比分始终从玩家视角记录；不能把主队、客队或双方总分当成对手得分。
const core = { id: 'opponent-core', cn: '测试核心', r: { off: 99 } };
const lockStar = PLAN_BY_ID['lock-star'];
for (const [home, us, them, pts] of [[true, 112, 115, 18], [false, 115, 112, 18], [false, 2, 0, 0]]) {
  const match = { home, score: { us, them }, rosters: { them: [core] }, box: { [core.id]: { pts } } };
  const text = S.planImpactText(S.planImpactOf({ ...match, plan: lockStar }));
  assert.equal(text, `对手核心 测试核心 得 ${pts} 分，对手全队 ${them} 分`);
  for (const id of ['run-and-gun', 'slow-down']) {
    assert.equal(S.planImpactText(S.planImpactOf({ ...match, plan: PLAN_BY_ID[id] })), `两队合计 ${us + them} 分`);
  }
}
const legacy = { planId: lockStar.id, oppStarName: '测试核心', oppStarPts: 18, totalPts: 227 };
assert.equal(S.planImpactText(legacy), '对手核心 测试核心 得 18 分', '旧档的总分不能冒充对手得分');

assert.equal(typeof S.recordPlayoffRecap, 'function', '季后赛快速结算需要只读的新闻入口');
const run = newRun({ seed: 10109 });
run.system = 'twin-towers';
run.roster = POOL.slice(0, 8).map((p) => ({ ...p, r: { ...p.r } }));
autoLineup(run);
seedContracts(run);
buildSchedule(run);
const fixture = run.season.games[0];
const opponent = makeOpponent(findTeam(fixture.oppId), activePool(run, fixture.oppId), oppSeed(run, 0));
const game = createGame({ run, profile: teamProfile(run), opponent, home: fixture.home, seed: run.seed, plan: lockStar });
simulateFull(game);
const box = structuredClone(game.box);
assert.equal(S.settleGame(run, game, fixture).recapId, 's1-r1');
assert.equal(run.season.idx, 1);
assert.equal(S.settleGame(run, game, fixture), null, '不能重复正式结算');
assert.deepEqual(game.box, box);
const stats = JSON.stringify(run.stats);
const almanac = JSON.stringify(run.almanac);
const social = JSON.stringify(run.social);
const info = {roundIndex: 0, gameNo: 1, oppId: fixture.oppId, home: true};
const po = S.recordPlayoffRecap(run, game, info, winner(game) === 'us');
assert.equal(po?.id, 's1-p1-g1');
const clone = JSON.parse(JSON.stringify(run));
const impactText = S.planImpactText(clone.lastPlanImpact);
assert.ok(impactText.endsWith(`对手全队 ${game.score.them} 分`), '正式结算读档后仍显示对手这一边的比分');
assert.equal(S.planImpactText(po.planImpact), impactText, '季后赛的快模战报使用同一比分事实');
assert.equal(S.recordPlayoffRecap(clone, game, info, true)?.id, po.id);
assert.equal(JSON.stringify(clone.gameRecaps), JSON.stringify(run.gameRecaps), '重进比赛资讯不能重复发');
assert.equal(JSON.stringify(run.stats),stats,'快速季后赛的战报不另记统计');
assert.equal(JSON.stringify(run.almanac),almanac,'快速季后赛的战报不另写年鉴');
assert.equal(JSON.stringify(run.social),social,'自动战报无粉丝/贴数副作用');
assert.notEqual(S.recordPlayoffRecap(run, game, {...info,gameNo:2}, true)?.id, po.id);
console.log('✓ 正式结算与季后赛快速模拟写入唯一战报，不重记比赛或改球员数据');
