import assert from 'node:assert/strict';
import { newRun, autoLineup, buildSchedule, simulateStandings } from '../js/state.js';
import { POOL } from '../js/data/players.js';
import {
  seedContracts, runOffseason, recomputeCap, renewalPlan, resign, release,
  nextCap, signingPrice, signingQuote, signPlayer,
} from '../js/dynasty.js';
import { userDraftSlot, userPicksLeft } from '../js/sim/draft-assets.js';

const run = newRun({ seed: 2468 });
run.phase = 'season';
run.roster = structuredClone(POOL.slice(-8)).map(p => ({ ...p, price: p.salary }));
autoLineup(run);
buildSchedule(run);
seedContracts(run);
run.champion = true;
run.season.standings = simulateStandings(run);
const off = runOffseason(run);
const [prospect, locked, veteran] = run.roster;
run.roster.forEach((p, i) => { p.price = [1, 21, 32, 19, 18, 17, 16, 16][i]; });
prospect.overall = 59;
locked.locked = true;
recomputeCap(run);
assert.equal(run.cap, 0);

const rookie = off.rookies[0];
rookie.salary = 40;
const before = structuredClone(run);
const pick = userDraftSlot(off).assetId;
const leftPicks = userPicksLeft(off);
assert.equal(signingPrice(run, rookie, true), 26);
for (const cutId of [null, 'stale-player', locked.id, prospect.id]) {
  assert.equal(signPlayer(run, rookie, { rookie: true, cutId }).ok, false);
  assert.deepEqual(run, before, '无选择、锁定、目标消失或净薪资不足时整笔无效');
}
assert.equal(signingQuote(run, rookie, { rookie: true, cutId: veteran.id }).left, 6);
assert.deepEqual(run, before, '预览后取消，名单、权益、签位、税账等均不变');
const signed = signPlayer(run, rookie, { rookie: true, cutId: veteran.id });
assert.equal(signed.cut.id, veteran.id);
assert.equal(run.cap, 6);
assert.equal(run.roster.length, 8);
assert.ok(run.roster.some(p => p.id === prospect.id));
assert.ok(run.roster.some(p => p.id === locked.id));
assert.equal(userPicksLeft(off), leftPicks - 1);
assert.equal(run.league.picks.some(p => p.id === pick), false);
assert.equal(off.draft.log.filter(p => p.owner === 'me' && p.playerId === rookie.id).length, 1);
const after = structuredClone(run);
assert.equal(signPlayer(run, rookie, { rookie: true, cutId: prospect.id, overCap: true }).ok, false);
assert.deepEqual(run, after, '重复提交不被记成第二次选秀');

const fa = off.fa.find(p => !p.realRookie && !p.marketStar && !p.freshEntrant);
fa.salary = 48;
const faBefore = structuredClone(run);
const offer = { market: true, cutId: prospect.id };
assert.equal(signPlayer(run, fa, offer).ok, false);
assert.deepEqual(run, faBefore);
const quote = signingQuote(run, fa, { ...offer, overCap: true });
assert.ok(quote.ok);
assert.deepEqual(run, faBefore);
const actual = signPlayer(run, fa, { ...offer, overCap: true });
assert.equal(actual.cut.id, prospect.id);
assert.equal(run.cap, quote.left);
assert.equal(run.taxOwed, -quote.left);
assert.equal(off.fa.some(p => p.id === fa.id), false);
assert.equal(userPicksLeft(off), leftPicks - 1, '自由签约不消耗选秀权');
const faAfter = structuredClone(run);
assert.equal(signPlayer(run, fa, { ...offer, overCap: true }).ok, false);
assert.deepEqual(run, faAfter);

const legacy = structuredClone(before);
delete legacy.offseason.draft;
legacy.offseason.picksLeft = 1;
assert.ok(signPlayer(legacy, legacy.offseason.rookies[0], { rookie: true, cutId: veteran.id }).ok);
assert.equal(legacy.offseason.picksLeft, 0);
const noPick = structuredClone(legacy);
assert.equal(signPlayer(legacy, legacy.offseason.rookies[0], { rookie: true, cutId: locked.id, overCap: true }).ok, false);
assert.deepEqual(legacy, noPick);
const noCut = structuredClone(before);
noCut.roster.forEach(p => { p.locked = true; });
const allLocked = structuredClone(noCut);
assert.equal(signPlayer(noCut, noCut.offseason.rookies[0], { rookie: true, replace: true, overCap: true }).ok, false);
assert.deepEqual(noCut, allLocked, '自动模拟也不能裁锁定球员');

const ledger = structuredClone(before);
const [a, b] = ledger.roster;
const prices = [10, 12, 26, 24, 23, 18, 14, 11];
const terms = [0, 0, 1, 2, 3, 1, 2, 1];
ledger.seasonNo = 3;
ledger.roster.forEach((p, i) => { p.price = prices[i]; p.contract = terms[i]; });
ledger.offseason.expiring = [a.id, b.id];
a.resignPrice = 14;
b.resignPrice = 17;
recomputeCap(ledger);
assert.equal(ledger.cap, 2);
const financeBefore = structuredClone(ledger);
const all = renewalPlan(ledger, [a.id, b.id]);
assert.equal(all.left, -7);
assert.equal(all.nextLimit, 138.3);
assert.equal(all.taxLoss, 3.5);
assert.deepEqual(all.commitments, [
  { year: 4, signed: 116, proposed: 31 }, { year: 5, signed: 61, proposed: 31 }, { year: 6, signed: 23, proposed: 31 },
]);
const onlyA = renewalPlan(ledger, [a.id]);
assert.equal(onlyA.left, 10, '先放走 B 释放 12M，只留 A 只扣续约差价 4M');
assert.equal(onlyA.taxLoss, 0);
assert.deepEqual(ledger, financeBefore, '任意勾选/取消不改存档');
for (const [ids, plan] of [[[a.id], onlyA], [[a.id, b.id], all]]) {
  const real = structuredClone(ledger);
  for (const id of [...real.offseason.expiring]) if (!ids.includes(id)) release(real, id);
  for (const id of ids) assert.ok(resign(real, id, 3, { overCap: true }).ok);
  assert.equal(real.cap, plan.left);
  assert.equal(nextCap(real).limit, plan.nextLimit);
  for (const [i, c] of plan.commitments.entries()) {
    assert.equal(real.roster.filter(p => p.contract > i).reduce((n, p) => n + p.price, 0), c.signed + c.proposed);
  }
}
ledger.offseason.expiring = [a.id];
b.contract = 1;
assert.equal(renewalPlan(ledger, [a.id]).left, -2, '剩 2M，10→14 还差 2M');
ledger.baseCap = 128;
ledger.taxOwed = 35;
ledger.seasonNo = 14;
recomputeCap(ledger);
const capped = renewalPlan(ledger, [a.id]);
assert.equal(capped.commitments.length, 1);
assert.equal(capped.nextLimit, 128);
assert.equal(capped.taxLoss, 1.8, '即使历史税额很高也按最低工资帽显示实际扣减');
ledger.seasonNo = 15;
assert.deepEqual(renewalPlan(ledger, []).commitments, []);
console.log('✓ 满员自主裁员、锁定/取消/净薪资/超帽、自由市场及新旧签位防重；续约试算、未来三季承诺、下限与实际签约一致');
