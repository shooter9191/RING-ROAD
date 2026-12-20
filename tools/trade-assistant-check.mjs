// 交易助手回归：按需筛选、双方配平、不拿高星换低星、不互换同轮签，套用后走原交易终审。
import assert from 'node:assert/strict';
import { POOL } from '../js/data/players.js';
import { newRun, autoLineup, buildSchedule } from '../js/state.js';
import { seedContracts } from '../js/dynasty.js';
import { positionsOf } from '../js/sim/ratings.js';
import { playerTradeValue, spendTrade } from '../js/sim/market.js';
import {
  ensureLeagueRosters, evaluateTrade, executeTrade, ownedPicks, tradesLeft, AI_MARKUP,
} from '../js/sim/trade-market.js';
import { recommendTrades, MAX_ASSIST_OVERPAY } from '../js/sim/trade-assistant.js';

function fixture() {
  const r = newRun({ seed: 424242 });
  r.phase = 'season'; r.season.idx = 5; r.season.record = { w: 4, l: 1 }; r.cap = 140;
  const target80 = POOL.find((p) => p.overall >= 80 && p.overall < 81);
  r.roster = [target80, ...POOL.filter((p) => p.id !== target80.id).slice(0, 7)].map((p) => ({ ...p, price: p.salary }));
  autoLineup(r); buildSchedule(r); seedContracts(r); ensureLeagueRosters(r);
  return r;
}
const targetOf = (r, plan) => (r.league.aiRosters[plan.teamId] || []).find((p) => p.id === plan.targetId);
const roundsOf = (r, ids) => ids.map((id) => r.league.picks.find((p) => p.id === id)?.round).filter(Boolean);
function assertLegal(r, plan) {
  const target = targetOf(r, plan);
  assert.ok(target, '目标仍在对方名单');
  const ev = evaluateTrade(r, plan);
  assert.ok(ev.ok && ev.accepted, '推荐必须通过现有交易规则与 AI 估值');
  assert.equal(ev.outValue, plan.outValue);
  assert.equal(ev.inValue, plan.inValue);
  assert.ok(ev.outValue + 0.011 >= ev.inValue * AI_MARKUP, '出价足额，不能白拿（展示值四舍五入误差内）');
  assert.ok(ev.outValue <= ev.inValue * MAX_ASSIST_OVERPAY + 0.011, '配平溢价有上限');
  assert.ok(ev.left >= 0, '不能超帽');
  assert.ok(ev.outPlayers.length <= 3 && ev.inPlayers.length <= 3);
  assert.ok(ev.outPicks.length <= 3 && ev.inPicks.length <= 3);
  assert.equal(new Set([...ev.outPlayers, ...ev.inPlayers].map((p) => p.id)).size, ev.outPlayers.length + ev.inPlayers.length);
  const outRounds = roundsOf(r, plan.outPickIds), inRounds = roundsOf(r, plan.inPickIds);
  assert.ok(!outRounds.some((x) => inRounds.includes(x)), '不互换同轮签做无意义配平');
  return ev;
}

console.log('交易助手：按位置与能力筛选');
{
  const r = fixture();
  assert.deepEqual(recommendTrades(r, {}), [], '位置与能力值都未填时不乱推');
  assert.deepEqual(recommendTrades(r, { position: 'PF', minOverall: 99 }), [], '没有达标目标时返回空');
  const plans = recommendTrades(r, { position: 'PF', minOverall: 80 });
  assert.equal(plans.length, 3, '默认给三种取向的方案');
  assert.deepEqual(plans.map((p) => p.tag), ['最省筹码', '能力最高', '最年轻']);
  assert.deepEqual(recommendTrades(r, { position: 'PF', minOverall: 80 }), plans, '同一状态结果可复现');
  assert.equal(recommendTrades(r, { position: 'PF', minOverall: 80, limit: 1 }).length, 1);
  assert.equal(recommendTrades(r, { position: 'PF', minOverall: 80, limit: 2 }).length, 2);
  for (const plan of plans) {
    const target = targetOf(r, plan);
    assert.ok(positionsOf(target).includes('PF'), '目标能打大前');
    assert.ok(target.overall >= 80, '目标能力达标');
    const ev = assertLegal(r, plan);
    assert.ok(ev.outPlayers.every((p) => p.overall <= target.overall + 1e-9), '没锚定时不拿更高能力的球星换低星');
    assert.ok(ev.outPlayers.length + ev.outPicks.length > 0 && ev.inPlayers.length + ev.inPicks.length > 0);
  }
  assert.ok(plans.some((p) => p.inPickIds.length > 0), '能自动让对方贴选秀签配平');
  console.log('  ✓ PF 80+ 给三种方案；估值、工资帽、名单人数都走原终审');
}

console.log('交易助手：锚定我方球员与选秀签');
{
  const r = fixture();
  const low = r.roster.slice().sort((a, b) => playerTradeValue(a) - playerTradeValue(b))[0];
  // 时期卡真实年龄/身价修正后，80 档目标单换即可配平；锚定场景抬到 84 档，保留自动补资产覆盖。
  const anchored = recommendTrades(r, { position: 'PF', minOverall: 84, outIds: [low.id] });
  assert.ok(anchored.length >= 1 && anchored.length <= 3);
  for (const plan of anchored) {
    assert.ok(plan.outIds.includes(low.id), '已选球员固定在每个方案');
    assert.ok(positionsOf(targetOf(r, plan)).includes('PF') && targetOf(r, plan).overall >= 80);
    assertLegal(r, plan);
    assert.ok(plan.outIds.length + plan.outPickIds.length > 1 || plan.inPickIds.length > 0, '锚定筹码不够时有自动补的资产');
  }
  assert.ok(anchored.some((p) => p.outPickIds.length > 0), '能用我方首轮签或次轮签补差价');
  assert.ok(anchored.some((p) => p.inPickIds.length > 0), '必要时也会让对方加签');
  const first = ownedPicks(r, 'me').find((p) => p.round === 1);
  const viaPick = recommendTrades(r, { minOverall: 80, outPickIds: [first.id], limit: 2 });
  assert.equal(viaPick.length, 2);
  for (const plan of viaPick) {
    assert.ok(plan.outPickIds.includes(first.id), '已选秀签固定在方案里');
    assertLegal(r, plan);
  }
  console.log('  ✓ 锚定低价值球员：自动加签补差价；对手签也能配平；锚定选秀签保留');
}

console.log('交易助手：套用方案后成交并占次数');
{
  const r = fixture();
  const plans = recommendTrades(r, { position: 'PF', minOverall: 80 });
  const plan = plans[0];
  const ev = evaluateTrade(r, plan);
  const beforeIds = r.roster.map((p) => p.id);
  const beforePicks = ownedPicks(r, 'me').map((p) => p.id);
  // 与界面「套用方案」一致：只把方案的四组 id 原样填入自建报价，再交原提交按钮。
  const result = executeTrade(r, {
    teamId: plan.teamId, outIds: plan.outIds, inIds: plan.inIds, outPickIds: plan.outPickIds, inPickIds: plan.inPickIds,
  });
  assert.equal(result.done, true);
  assert.equal(r.trades.count, 1);
  assert.equal(tradesLeft(r), 2);
  assert.equal(r.roster.length, beforeIds.length - ev.outPlayers.length + ev.inPlayers.length);
  assert.ok(ev.inPlayers.every((p) => r.roster.some((x) => x.id === p.id)), '目标与对方配平球员入队');
  assert.ok(ev.outPlayers.every((p) => !r.roster.some((x) => x.id === p.id)), '送出的球员离队');
  assert.ok(ev.outPicks.every((p) => !ownedPicks(r, 'me').some((x) => x.id === p.id)), '送出的签换归属');
  assert.ok(ev.inPicks.every((p) => ownedPicks(r, 'me').some((x) => x.id === p.id)), '得到的签归玩家');
  assert.equal(ownedPicks(r, 'me').length, beforePicks.length - ev.outPicks.length + ev.inPicks.length);
  assert.equal(r.trades.history.length, 1);
  spendTrade(r, []); spendTrade(r, []);
  assert.equal(tradesLeft(r), 0);
  assert.deepEqual(recommendTrades(r, { position: 'C', minOverall: 70 }), [], '额度用尽后不出方案');
  console.log('  ✓ 方案可成交并记账；三次额度后助手不再推荐');
}
