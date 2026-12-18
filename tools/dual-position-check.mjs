// 双位置回归：历史球员、青训、阵容、交易建议和比赛引擎不能各认一套位置。
import assert from 'node:assert/strict';
import { POOL } from '../js/data/players.js';
import { LEGEND_TEAMS } from '../js/data/league.js';
import { makeRookieClass, makeFreeAgents, makeWalkOn } from '../js/data/rookies.js';
import {
  POS_ORDER, positionsOf, posLabel, fitFactor, lineupAssessment, chemistryDetail,
  missingPositions, teamProfile,
} from '../js/sim/ratings.js';
import { recommendedSlot } from '../js/sim/market.js';
import { newRun, autoLineup } from '../js/state.js';
import { teamFromSnapshot, makeOpponent, createGame, simulateFull } from '../js/sim/engine.js';

const byName = (name) => POOL.find((p) => p.en === name);
const jordan = byName('Michael Jordan');
const rodman = byName('Dennis Rodman');
const adjacent = (p) => Math.abs(POS_ORDER.indexOf(p.pos) - POS_ORDER.indexOf(p.altPos)) === 1;

console.log('双位置数据');
{
  assert.equal(POOL.length, 202);
  assert.ok(POOL.every((p) => p.altPos && p.altPos !== p.pos), '每个历史球员都有不同第二位置');
  assert.ok(POOL.every((p) => positionsOf(p).length === 2), '每人恰好两个可打位置');
  assert.deepEqual(POOL.filter((p) => !adjacent(p)).map((p) => p.en).sort(),
    ['Amen Thompson', 'Luka Doncic', 'Magic Johnson'], '只有三位组织前锋是跨位双能，不是全场乱配');
  assert.equal(posLabel(jordan), 'SG/SF');
  assert.equal(posLabel(rodman), 'PF/SF');
  assert.equal(posLabel({ pos: 'C' }), 'C/PF', '旧档中锋自动补相邻第二位置');
  const oldJordan = { ...jordan };
  delete oldJordan.altPos;
  assert.deepEqual(positionsOf(oldJordan), ['SG', 'SF'], '旧档历史球员补当前榜单的专属副位置');
  assert.deepEqual(positionsOf({ pos: 'SG' }), ['SG', 'PG'], '旧档虚拟后卫也补相邻位置');
  console.log('  ✓ 202 位历史球员各有两个位置；乔丹 SG/SF、罗德曼 PF/SF');

  const run = newRun({ seed: 2026 });
  for (const group of [makeRookieClass(run, 40, []), makeFreeAgents(run, 12, []), [makeWalkOn(run, 'SF')]]) {
    assert.ok(group.length > 0);
    assert.ok(group.every((p) => p.altPos && p.altPos !== p.pos && adjacent(p)), '新秀与自由市场也有两个相邻位置');
    assert.ok(group.every((p) => positionsOf(p).length === 2));
  }
  console.log('  ✓ 新秀、自由市场自动生成相邻双位置');
}

console.log('位置契合与阵容');
{
  assert.equal(fitFactor(jordan, 'SG'), 1);
  assert.equal(fitFactor(jordan, 'SF'), 1, '第二位置与主位置一样全额');
  assert.ok(Math.abs(fitFactor(jordan, 'PF') - 0.8) < 1e-9, '双位置之外按主位置距离衰减');
  assert.ok(fitFactor(jordan, 'PF') < fitFactor(jordan, 'SF'));
  assert.ok(fitFactor(rodman, 'PF') === 1 && fitFactor(rodman, 'SF') === 1);

  const run = newRun({ seed: 77 });
  const names = ['Stephen Curry', 'Michael Jordan', 'Dennis Rodman', 'Tim Duncan', 'Nikola Jokic', 'Allen Iverson', 'Kevin Durant', 'Chris Bosh'];
  run.roster = names.map((name) => structuredClone(byName(name)));
  autoLineup(run);
  const check = lineupAssessment(run);
  assert.deepEqual(check.needs, [], '全员都在主位置或第二位置时没有缺口');
  assert.ok(check.slots.every((x) => x.fit === 1));
  assert.equal(posLabel(run.roster.find((p) => p.id === rodman.id)), 'PF/SF');
  assert.deepEqual(missingPositions(check.slots.map((x) => x.player)), []);
  const chem = chemistryDetail(run.roster, run.lineup);
  assert.ok(!chem.notes.some((n) => n.text.includes('位置重叠') || n.text.includes('缺少')), '双能位首发不扣重复或缺位置默契');

  const centers = POOL.filter((p) => p.pos === 'C' && p.altPos === 'PF').slice(0, 5);
  assert.equal(centers.length, 5);
  const badRun = { ...run, roster: centers, lineup: { starters: centers.map((p) => p.id), bench: [] } };
  const bad = lineupAssessment(badRun);
  assert.deepEqual(bad.needs, ['PG', 'SG', 'SF'], '五个中锋不能靠第二位置填成合法外线');
  assert.equal(bad.slots.find((x) => x.slot === 'PG').fit, 0.48);
  assert.equal(bad.slots.find((x) => x.slot === 'SG').fit, 0.64);
  assert.ok(chemistryDetail(centers, badRun.lineup).notes.some((n) => n.kind === 'bad' && n.text.includes('缺少')));
  console.log('  ✓ 主/副位置全额；乔丹打 SF、罗德曼打 PF 合法；五中锋仍明显掉契合');
}

console.log('交易建议与引擎');
{
  assert.equal(recommendedSlot(jordan, ['SF']), 'SF', '有 SF 缺口时推荐乔丹的副位置');
  assert.equal(recommendedSlot(byName('Stephen Curry'), ['SG']), 'SG');
  assert.equal(recommendedSlot(rodman, ['PF']), 'PF');

  const snap = teamFromSnapshot({ name: '双位置挑战队', players: POOL.slice(0, 5).map((p) => ({ ...p, altPos: p.altPos })) });
  assert.deepEqual(snap.players.slice(0, 5).map((p) => p.altPos), POOL.slice(0, 5).map((p) => p.altPos), '挑战快照带第二位置');
  const opp = makeOpponent(LEGEND_TEAMS[0], POOL, 31);
  assert.ok(opp.players.filter((p) => p.sourceId).every((p) => p.altPos && positionsOf(p).length === 2), '对手池保留第二位置');

  const run = newRun({ seed: 31 });
  const names = ['Stephen Curry', 'Michael Jordan', 'Dennis Rodman', 'Tim Duncan', 'Nikola Jokic', 'Allen Iverson', 'Kevin Durant', 'Chris Bosh'];
  run.roster = names.map((name) => structuredClone(byName(name)));
  autoLineup(run);
  const profile = teamProfile(run);
  const game = createGame({ run, profile, opponent: opp, home: true, seed: 777 });
  assert.equal(game.rosters.us.find((p) => p.id === jordan.id).altPos, 'SF');
  assert.equal(game.rosters.us.find((p) => p.id === rodman.id).altPos, 'SF');
  assert.ok(game.rosters.them.some((p) => p.altPos), '比赛双方都带第二位置');
  simulateFull(game);
  assert.ok(Number.isFinite(game.score.us) && Number.isFinite(game.score.them));
  console.log('  ✓ 交易建议会优先补第二位置；挑战、对手与整场模拟都保留 altPos');
}

console.log('双位置检查全部通过');
