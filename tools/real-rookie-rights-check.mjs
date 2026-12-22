import assert from 'node:assert/strict';
import { newRun, simulateStandings, autoLineup, oppSeed } from '../js/state.js';
import { initLeague, seedContracts, runOffseason, startNextSeason, activePool, signPlayer, release } from '../js/dynasty.js';
import { ALL_PLAYERS, editionsOf, personIdOf } from '../js/data/player-editions.js';
import { findTeam, seasonTeams } from '../js/data/teams.js';
import { makeOpponent } from '../js/sim/engine.js';
import { quickSim } from '../js/screens/season.js';
import { EDITION_HISTORY } from '../js/data/edition-history.js';
import { ensureLeagueRosters, evaluateTrade, executeTrade } from '../js/sim/trade-market.js';
import { advanceDraft } from '../js/sim/draft-assets.js';
import * as policy from '../js/sim/real-rookie-draft.js';

const card = ALL_PLAYERS.find(p => p.edition?.kind === 'rookie' && EDITION_HISTORY[p.id]?.[3] === 20 && p.overall >= 69 && p.overall <= 77);
const person = personIdOf(card);
function fixture(seed = 18326) {
  const run = newRun({seed});
  run.seasonNo = 8;
  run.system = 'twin-towers';
  initLeague(run);
  for (const p of ALL_PLAYERS) run.league.debut[p.id] = personIdOf(p) === person ? 9 : 1;
  run.season.standings = simulateStandings(run);
  seedContracts(run);
  for (const pick of run.league.picks) if (pick.year === 9) pick.owner = 'me';
  return run;
}
const run = fixture();
const off = runOffseason(run);
const pick = off.rookies.find(p => p.realRookie);
assert.ok(pick);
assert.equal(run.league.rookieRights?.[person], undefined, '锁档时不登记归属，被选走才登记');
assert.equal(signPlayer(run, editionsOf(person)[0]).ok, false, 'cannot bypass the draft through another edition');
const owner = off.draft.slots.find(s => s.orig !== 'me').orig;
// 归属以资产表为准（棋盘会同步回写），模拟全 AI 选秀要改资产归属。
for (const p of run.league.picks) if (p.year === off.draft.year) p.owner = owner;
// Leave the standard AI with a normal choice; keep looping until all picks consumed.
advanceDraft(run, off);
const recorded = off.draft.log.find(p => p.playerId === pick.id);
assert.ok(recorded, 'AI can choose a real prospect when the alternatives fit less well');
const saved = JSON.parse(JSON.stringify(run));
startNextSeason(saved);
const ai = ensureLeagueRosters(saved);
const allVersions = Object.entries(ai).flatMap(([id, roster]) => roster.filter(p => personIdOf(p) === person).map(p => [id,p]));
assert.equal(allVersions.length, 1, 'one edition exists on one team, including lazy reload');
assert.equal(allVersions[0][0], recorded.owner);
assert.equal(allVersions[0][1].age, pick.age);
assert.equal(allVersions[0][1].contract, 3);
assert.ok(!activePool(saved).some(p => personIdOf(p) === person), 'owned editions do not spawn via opponent fallback');
assert.ok(activePool(saved, recorded.owner).some(p => p.id === pick.id), 'drafted team can see its own roster entrant');
// 真实选择记录跨季后必须能在对方技术统计里找到，而不只是归属名单。
const matchup = structuredClone(saved);
matchup.roster = ALL_PLAYERS.filter(p => p.id === personIdOf(p) && personIdOf(p) !== person)
  .slice(0, 8).map(p => ({ ...p, price: 6 }));
autoLineup(matchup);
const fixtureGame = matchup.season.games[0];
const ownedTeam = findTeam(recorded.owner);
Object.assign(fixtureGame, { oppId: ownedTeam.id, oppName: ownedTeam.name });
const played = quickSim(matchup, ownedTeam, fixtureGame).g;
const opponentRookie = played.rosters.them.find(p => p.sourceId === pick.id);
assert.ok(opponentRookie, '实际选中后已在持有球队比赛名单竞争到板凳位置');
assert.ok(played.box[opponentRookie.id].sec > 0, '赛后技术统计有实际上场时间');
for (const team of seasonTeams(saved).filter(t => t.id !== recorded.owner)) {
  for (const idx of [0, 5]) assert.ok(!makeOpponent(team, activePool(saved, team.id), oppSeed(saved, idx))
    .players.some(p => p.personId === person), '不复制到其他球队');
}
console.log(`✓ AI 选中 ${pick.cn}，读档后下季对阵 ${ownedTeam.name} 实际上场 ${(played.box[opponentRookie.id].sec / 60).toFixed(2)} 分钟`);
const first = allVersions[0][1];
saved.season.standings = simulateStandings(saved);
runOffseason(saved);
const second = ensureLeagueRosters(saved)[recorded.owner].find(p => p.id === pick.id);
assert.equal(second.age, first.age+1);
assert.ok(second.overall > first.overall && second.overall <= first.overall + 2.15);
// 用普通合法报价换来 AI 选中的人：合同和年龄保留，归属随成交移动。
saved.roster = ALL_PLAYERS.filter(p => p.id === personIdOf(p) && personIdOf(p) !== person)
  .slice(0, 5).map(p => ({ ...p, r: { ...p.r }, price: 6, contract: 2, age: 23, overall: 96 }));
saved.cap = 100;
const offer = { teamId: recorded.owner, inIds: [pick.id], outIds: [saved.roster[0].id] };
const evaluation = evaluateTrade(saved, offer);
assert.ok(evaluation.ok && evaluation.accepted);
const trade = executeTrade(saved, offer);
assert.ok(trade.done);
assert.equal(trade.incoming[0].age, second.age);
assert.equal(trade.incoming[0].contract, second.contract);
assert.equal(saved.league.rookieRights[person].owner, 'me');
assert.ok(!Object.values(ensureLeagueRosters(saved)).flat().some(p => personIdOf(p) === person));
assert.deepEqual(policy.pickDraftCandidate( { owner, round: 1 }, [{ id: 'c', pos: 'C', age: 20, overall: 77, realRookie: true },{ id: 'g', pos: 'PG', age: 20, overall: 76 }], []), policy.pickDraftCandidate( { owner, round: 1 }, [{ id: 'g', pos: 'PG', age: 20, overall: 76 },{ id: 'c', pos: 'C', age: 20, overall: 77, realRookie: true }], []));
const mine = fixture();
const myPick = runOffseason(mine).rookies.find(p => p.realRookie);
assert.equal(signPlayer(mine, myPick, {rookie:true}).ok, true);
assert.equal(mine.league.rookieRights[person].owner,'me');
assert.equal(ensureLeagueRosters(mine) && Object.values(mine.league.aiRosters).flat().filter(p => personIdOf(p)===person).length,0);
release(mine,myPick.id);
assert.equal(mine.league.rookieRights[person].owner,'fa');
assert.equal(signPlayer(mine, editionsOf(person)[0]).ok,false);
const skipped = fixture();
const skippedPick = runOffseason(skipped).rookies.find(p => p.realRookie);
startNextSeason(skipped);
assert.equal(skipped.league.rookieRights[person].owner, 'fa');
assert.equal(skipped.league.rookieRights[person].player.id, skippedPick.id);
console.log('✓ 真人身份唯一、AI 持有人和年龄成长、选秀/自由市场签约限制，回合确定');
