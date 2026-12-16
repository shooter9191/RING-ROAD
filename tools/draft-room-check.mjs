import assert from 'node:assert/strict';
import { draftBudget } from '../js/sim/draft-budget.js';
import { newRun, dealHand, pickCard, reroll, MIN_PRICE, ROSTER_SIZE } from '../js/state.js';
import { CHALLENGE_BY_ID, applyChallenge } from '../js/data/challenges.js';
import { POOL } from '../js/data/players.js';
import { SYSTEMS } from '../js/data/systems.js';

const run = newRun({ seed: 321 });
run.system = 'twin-towers';
// 剩下分卫、小前、双塔、三名替补。档位预留与底薪硬限制分开。
const plan = draftBudget(run, 30);
assert.equal(plan.target, 20 + 12 + 20 + 20 + 3 * 4);
assert.equal(plan.reserve, 7 * MIN_PRICE);
assert.equal(plan.after, 110);
assert.equal(plan.average, 110 / 7);
assert.equal(draftBudget(run, plan.maxPrice).shortfall, 0);
assert.equal(draftBudget(run, plan.maxPrice + 0.5).shortfall, 0.5);

// 90 年代只有五位控卫。换牌失败后应能原样继续选秀。
const nineties = applyChallenge(newRun({ seed: 456 }), { ...CHALLENGE_BY_ID.weekly, era: '90s' });
dealHand(nineties, POOL);
const before = structuredClone(nineties);
assert.equal(reroll(nineties, POOL), false);
assert.deepEqual(nineties, before);
assert.ok(pickCard(nineties, POOL, 0).ok);

// 有候选时，读档和连续操作发出相同的一手，且只消耗一次换牌。
dealHand(run, POOL);
assert.ok(run.draft.hand.every((card) => card.clueResult === null));
run.draft.hand[0].clueVerified = true;
run.draft.hand[0].clueResult = 'fake';
assert.equal(JSON.parse(JSON.stringify(run)).draft.hand[0].clueResult, 'fake');
const restored = JSON.parse(JSON.stringify(run));
assert.ok(reroll(run, POOL));
assert.ok(reroll(restored, POOL));
assert.equal(run.draft.rerolls, 2);
assert.deepEqual(run.draft.hand, restored.draft.hand);
console.log('✓ 限定年代保留原手牌，正常换牌读档可复现');

// 逐张用实际签约校验预测。这里只取贵价可签卡，让低薪资空间也被覆盖。
let checked = 0, blocked = 0;
for (const system of SYSTEMS) {
  for (const id of ['standard', 'tight-cap', 'chain-nostar', 'era-90s']) {
    const game = applyChallenge(newRun({ seed: 327 }), CHALLENGE_BY_ID[id]);
    game.phase = 'draft';
    game.system = system.id;
    dealHand(game, POOL);
    for (let i = 0; i < ROSTER_SIZE; i++) {
      let pick = -1;
      const { hand } = game.draft;
      for (const [index, { price }] of hand.entries()) {
        const budget = draftBudget(game, price);
        const copy = structuredClone(game);
        const result = pickCard(copy, POOL, index);
        assert.equal(result.ok, budget.shortfall === 0);
        checked++;
        if (!result.ok) { blocked++; continue; }
        assert.equal(copy.cap, budget.after);
        assert.equal(ROSTER_SIZE - copy.roster.length, budget.remaining);
        if (!budget.remaining) assert.equal(budget.average, null);
        if (pick < 0 || price > hand[pick].price) pick = index;
      }
      assert.ok(pick >= 0);
      assert.ok(pickCard(game, POOL, pick).ok);
    }
    assert.equal(game.phase, 'lineup');
  }
}
assert.ok(blocked > 0);
console.log(`✓ 选秀预算与实际签约一致（${checked} 份报价，其中 ${blocked} 份超限）`);
