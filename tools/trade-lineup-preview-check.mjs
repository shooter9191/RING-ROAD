import assert from 'node:assert/strict';
import { newRun, autoLineup } from '../js/state.js';
import { lineupAssessment, gateProgress, teamProfile } from '../js/sim/ratings.js';
import { recomputeCap, seedContracts } from '../js/dynasty.js';
import { POOL } from '../js/data/players.js';
import { ensureLeagueRosters, evaluateTrade, executeTrade, ownedPicks, tradeLineupPreview } from '../js/sim/trade-market.js';

function fixture() {
  const run = newRun({ seed: 424242 });
  run.phase = 'season';
  run.season.idx = 5;
  run.system = 'twin-towers';
  run.roster = ['PG', 'SG', 'SF', 'PF', 'C'].map(pos => POOL.find(p => p.pos === pos))
    .map(p => ({ ...p, r: { ...p.r }, price: 9 }));
  autoLineup(run);
  seedContracts(run);
  recomputeCap(run);
  ensureLeagueRosters(run);
  return run;
}
const summarize = run => ({
  slots: lineupAssessment(run).slots.map(({ slot, player, fit }) => ({ slot, playerId: player?.id || null, fit })),
  needs: lineupAssessment(run).needs,
  gate: gateProgress(run),
  overall: teamProfile(run).overall,
  cap: run.cap,
  count: run.roster.length,
});
const strip = s => ({ ...s, slots: s.slots.map(({ slot, player, fit }) => ({ slot, playerId: player?.id || null, fit })) });
const run = fixture();
const teamId = Object.keys(run.league.aiRosters)[0];
const myPicks = ownedPicks(run, 'me');
const theirPicks = ownedPicks(run, teamId);
const first = myPicks.find(p => p.round === 1).id;
const second = theirPicks.find(p => p.round === 2).id;
let proposal, eval0;
for (const out of run.roster) {
  for (const incoming of run.league.aiRosters[teamId]) {
    const attempt = { teamId, outIds:[out.id], inIds:[incoming.id], outPickIds:[first], inPickIds:[second] };
    const check = evaluateTrade(run, attempt);
    if (check.ok && check.accepted && first !== second) {
      proposal = attempt;
      eval0 = check;
      break;
    }
  }
  if (proposal) break;
}
assert.ok(proposal, '应找到可实际成交的报价');

function verify(p, ev) {
  const original = structuredClone(run);
  const preview = tradeLineupPreview(run, ev);
  assert.deepEqual(run, original, '预览不能改任何现场状态');
  assert.deepEqual(strip(preview.before), summarize(original));
  const copy = structuredClone(run);
  assert.equal(executeTrade(copy, p).done, true);
  assert.deepEqual(strip(preview.after), summarize(copy), '首发、体系、缺口与实际成交结果完全一致');
  return { preview, copy };
}

const {preview} = verify(proposal, eval0);
assert.notDeepEqual(preview.before.slots, preview.after.slots);
assert.equal(preview.after.slots.length, 5);

const picksOnly = { teamId, outPickIds: [first], inPickIds: [second] };
const picksOnlyEval = evaluateTrade(run, picksOnly);
assert.ok(picksOnlyEval.ok && picksOnlyEval.accepted);
const pickResult = verify(picksOnly, picksOnlyEval);
assert.equal(pickResult.preview.after.cap, pickResult.preview.before.cap);
assert.deepEqual(pickResult.copy.roster, run.roster);

for (const p of [{ teamId }, { teamId, inIds: proposal.inIds }, { teamId, outIds: ['missing'], inIds: proposal.inIds }, { teamId: 'missing' }]) {
  assert.equal(tradeLineupPreview(run, evaluateTrade(run, p)), null, '未通过报价不可生成假成交首发');
}

console.log('✓ 交易预览：首发、缺口、体系、纸面能力及帽额与实际成交一致；纯签交易、非法报价、存档无副作用');
