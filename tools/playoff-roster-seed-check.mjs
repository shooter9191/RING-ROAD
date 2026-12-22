import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newRun, autoLineup, oppSeed } from '../js/state.js';
import { POOL } from '../js/data/players.js';
import { findTeam } from '../js/data/teams.js';
import { initLeague, activePool, seedContracts } from '../js/dynasty.js';
import { makeOpponent } from '../js/sim/engine.js';
import { teamProfile } from '../js/sim/ratings.js';
import * as bracket from '../js/screens/bracket.js';

const makeRun = (seed) => {
  const run = newRun({ seed });
  run.system = 'twin-towers';
  run.roster = POOL.slice(0, 8).map(p => ({ ...p, r: { ...p.r } }));
  initLeague(run);
  seedContracts(run);
  autoLineup(run);
  run.phase = 'playoffs';
  return run;
};
const ids = players => players.map(p => p.sourceId ?? p.cn);
for (const [round, bestOf, teamId] of [[0, 5, 'ch2009'], [1, 5, 'ch2017'], [2, 7, 'ch1996']]) {
  const run = makeRun(18326 + round);
  run.bracket = { round };
  const team = findTeam(teamId);
  assert.ok(team, teamId);
  const live = makeOpponent(team, activePool(run, teamId), oppSeed(run, 0, true));
  const profile = teamProfile(run);
  for (let gameNo = 1; gameNo <= bestOf; gameNo++) {
    const state = gameNo % 2 ? run : JSON.parse(JSON.stringify(run));
    const home = [1, 2, 5, 7].includes(gameNo);
    const info = { gameNo, home, roundIndex: round, oppId: teamId };
    const game = bracket.quickPlayoffGame(state, team, info, profile);
    assert.deepEqual(ids(game.rosters.them), ids(live.players), `同一轮 G${gameNo} 必须和临场名单一致`);
    assert.equal(game.seed, bracket.playoffGameSeed(run, info), '逐场比赛种子由赛季/轮次/场次/对手派生');
    assert.equal(game.home, home, '不改变主客场');
  }
  assert.deepEqual(bracket.playoffOpponent(run, team), live, '保留原来的临场名单与能力');
}
const liveScreen = readFileSync(new URL('../js/screens/game.js', import.meta.url), 'utf8');
assert.match(liveScreen, /payload\.playoff\s*\?\s*playoffOpponent\(run, team\)\s*:\s*makeOpponent\(team, activePool\(run, team\.id\), oppSeed\(run, gIdx\)\)/);
assert.match(liveScreen, /payload\.playoff \? playoffGameSeed\(run, poInfo\)/, '临场季后赛必须用逐场种子，不能用常规赛固定下标');
// 回归：托管同一系列赛三场，种子与比分不得全同；同场重打结果一致。
{
  const run = makeRun(777);
  run.bracket = { round: 0 };
  const team = findTeam('ch2017');
  const profile = teamProfile(run);
  const games = [1, 2, 3].map((gameNo) => bracket.quickPlayoffGame(
    run, team, { gameNo, home: gameNo !== 3, roundIndex: 0, oppId: 'ch2017' }, profile));
  assert.equal(new Set(games.map((g) => g.seed)).size, 3, '系列赛每场种子不同');
  assert.ok(new Set(games.map((g) => `${g.score.us}-${g.score.them}`)).size > 1,
    `托管三场比分不得全同：${games.map((g) => `${g.score.us}-${g.score.them}`).join(' / ')}`);
  const replay = bracket.quickPlayoffGame(run, team, { gameNo: 1, home: true, roundIndex: 0, oppId: 'ch2017' }, profile);
  assert.deepEqual(replay.score, games[0].score, '同一存档重打同一场结果一致');
  const otherRound = bracket.playoffGameSeed(run, { gameNo: 1, roundIndex: 1, oppId: 'ch2017' });
  assert.notEqual(otherRound, games[0].seed, '不同轮次同场次种子不同');
}
console.log('✓ 季后赛 3 轮 / 17 场：同轮临场与快模名单一致，逐场种子不同、托管比分不全同、同场重打一致');
