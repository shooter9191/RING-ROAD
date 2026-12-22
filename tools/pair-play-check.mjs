// 手动双人挡拆：验证实际出手 / 助攻 / 走位、同种子快进、换人和历史默认行为。
import assert from 'node:assert/strict';
import { ALL_BY_ID, ALL_PLAYERS } from '../js/data/player-editions.js';
import { findTeam } from '../js/data/teams.js';
import { newRun } from '../js/state.js';
import { createGame, simulate, nextQuarter, makeOpponent, onCourtOf, substitute } from '../js/sim/engine.js';
import { teamProfile } from '../js/sim/ratings.js';
import { configurePair, pairStyle, readPair } from '../js/sim/pair-play.js';
import { PLAY_BOOK } from '../js/ui/playbook.js';

const nash = 'p106', amare = 'p117', dirk = 'p103';
assert.equal(pairStyle(ALL_BY_ID[amare]), 'roll');
assert.equal(pairStyle(ALL_BY_ID[dirk]), 'pop');
assert.equal(pairStyle({ traits: ['防守铁闸'], r: { play: 99 } }), 'roll');

function setup(seed = 43, partner = amare) {
  const run = newRun({ seed });
  run.system = 'system';
  const rest = partner === amare ? dirk : amare;
  const starters = [nash, 'p109', 'p128', partner, 'p075'];
  const bench = [rest, 'p047', 'p048'];
  run.lineup = { starters, bench };
  run.roster = [...starters, ...bench].map(id => ALL_BY_ID[id]);
  const profile = teamProfile(run);
  const opponent = makeOpponent(findTeam('bos86'), ALL_PLAYERS.filter(p => !run.roster.some(u => u.id === p.id)), seed + 47);
  return createGame({ run, profile, opponent, seed });
}

const result = g => ({ score: g.score, box: g.box, quarters: g.quarters, lastAttempt: g.lastAttempt });
for (const [partner, style, pts] of [[amare, 'roll', 2], [dirk, 'pop', 3]]) {
  const taken = [];
  for (let seed = 25; seed < 38; seed++) {
    const live = setup(seed, partner);
    const skip = setup(seed, partner);
    assert.ok(configurePair(live, nash, partner));
    configurePair(skip, nash, partner);
    const all = [];
    while (live.stage === 'playing') {
      simulate(live, { maxPossessions: 1, stopAtClutch: false });
      all.push(...live.courtEvents.filter(e => e.pair));
    }
    simulate(skip, { stopAtClutch: false });
    assert.deepEqual(result(live), result(skip), '逐回合与跳过本节比分/数据/最后一球一致');
    assert.deepEqual(all, skip.courtEvents.filter(e => e.pair), '快进仍会真实执行已叫挡拆');
    assert.ok(all.length >= 4 && all.length <= 9, '只占部分球权，不会每球执行');
    for (const e of all) {
      assert.equal(e.side, 'us');
      assert.equal(e.pair.style, style);
      assert.equal(e.seq.handler, nash);
      assert.ok(e.seq.steps.some(b => b.type === 'screen' && b.by === partner && b.for === nash));
      if (e.kind === 'to') {
        assert.equal(e.by, nash);
        continue;
      }
      assert.equal(e.by, partner);
      const shot = e.seq.steps.find(s => s.type === 'shot');
      assert.equal(shot.pts, pts);
      assert.equal(PLAY_BOOK[e.seq.play].finish[pts][0] > 100, pts === 3, '外弹在外线、顺下在内线');
      if (e.kind === 'make') {
        assert.equal(e.pts, pts);
        assert.equal(e.passerId, nash);
        taken.push(e);
      }
      if (e.kind === 'miss') assert.equal(e.attempt, pts);
    }
    nextQuarter(live);
    assert.equal(live.pairCall, null, '新一节不自动带入');
  }
  assert.ok(taken.length >= 10, '实际产生足够配合进球');
}
const g = setup();
assert.equal(configurePair(g, nash, nash), null);
assert.equal(configurePair(g, nash, dirk), null, '不能选板凳球员');
configurePair(g, nash, amare);
assert.equal(readPair(g, 'them', onCourtOf(g, 'them')), null, '配合不作用于对方');
g.clutch = {};
assert.equal(readPair(g, 'us', onCourtOf(g, 'us')), null, '关键球决定优先');
g.clutch = null;
assert.ok(substitute(g, 'us', amare, dirk));
assert.equal(readPair(g, 'us', onCourtOf(g, 'us')), null, '搭档离场立即停用');
assert.ok(substitute(g, 'us', dirk, amare));
assert.ok(readPair(g, 'us', onCourtOf(g, 'us')), '搭档归场同一节可恢复');
const cancelled = setup(), baseline = setup();
configurePair(cancelled, nash, amare);
configurePair(cancelled, '', '');
simulate(cancelled, { stopAtClutch: false });
simulate(baseline, { stopAtClutch: false });
assert.deepEqual(result(cancelled), result(baseline), '未调用或临场取消不消费比赛随机数');
assert.equal(baseline.courtEvents.some(e => e.pair), false);
console.log('✓ 双人挡拆：顺下/外弹的实际出手与助攻；逐回合/跳过等价；换人/关键球/取消/跨节行为');
