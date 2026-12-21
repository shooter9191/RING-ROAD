import assert from 'node:assert/strict';
import { newRun, simulateStandings } from '../js/state.js';
import { seasonTeams } from '../js/data/teams.js';
import { tradePickStandings, tradePickInfo } from '../js/ui/trade-pick-card.js';

const run = newRun({ seed: 424242 });
const original = seasonTeams(run)[0];
const buyer = seasonTeams(run)[1];
const pick = { id: '2-R1-' + original.id, year: 2, round: 1, orig: original.id, owner: 'me' };
const next = { id: '2-R2-' + original.id, year: 2, round: 2, orig: original.id, owner: buyer.id };
assert.equal(tradePickStandings(run).size, 0);
let info = tradePickInfo(run, pick, tradePickStandings(run));
assert.equal(info.title, '第 2 季选秀 · 首轮签');
assert.equal(info.origin, original.name);
assert.equal(info.owner, '你');
assert.equal(info.standing, null);
assert.equal(info.status, '未抽签');

run.season.idx = 5;
const before = structuredClone(run);
const standing = simulateStandings(run).find(r => r.id === original.id);
info = tradePickInfo(run, pick, tradePickStandings(run));
assert.deepEqual(info.standing, { w: standing.w, l: standing.l, rank: standing.seed, total: 16 });
assert.deepEqual(run, before, '读取交易信息不应改动赛程、签位或存档');
run.season.standings = [{ id: original.id, w: 9, l: 1, seed: 1 }, { id: buyer.id, w: 8, l: 2, seed: 2 }];
const live = tradePickStandings(run);
assert.deepEqual(tradePickInfo(run, next, live).standing, {w:9,l:1,rank:1,total:2});
assert.equal(tradePickInfo(run, next, live).owner, buyer.name);

run.phase = 'offseason';
const slots = [
  { round: 1, orig: buyer.id, owner: 'me', assetId: '2-R1-' + buyer.id },
  { round: 1, orig: original.id, owner: buyer.id, assetId: pick.id },
  { round: 2, orig: buyer.id, owner: 'me', assetId: '2-R2-' + buyer.id },
  { round: 2, orig: original.id, owner: 'me', assetId: next.id },
];
run.offseason = { step: 'trade', draft: { year: 2, slots, lotteryNight: { firsts: [
  { orig: buyer.id, owner: 'me', number: 1 }, { orig: original.id, owner: buyer.id, number: 2 },
  { orig: 'other1', owner: 'other1', number: 3 }, { orig: 'other2', owner: 'other2', number: 4 },
], revealed: 0 } } };
const actual = p => tradePickInfo(run, p, live).status;
assert.equal(actual(pick), '未抽签');
assert.equal(actual(next), '顺位未定');
run.offseason.draft.lotteryNight.revealed = 1;
assert.equal(actual(pick), '尚未揭晓', '揭晓第 4 顺位不能泄露第 2 顺位');
run.offseason.draft.lotteryNight.revealed = 3;
assert.equal(actual(pick), '第 2 顺位');
assert.equal(actual(next), '顺位未定');
run.offseason.draft.lotteryNight.revealed = 4;
run.offseason.draft.lotteryNight.skipped = true;
assert.equal(actual(next), '第 2 顺位（次轮）');
assert.equal(tradePickInfo(run, pick, live).owner, '你', '顺位公布不应把交易后的现持有者显示成旧持有者');
assert.equal(actual({ ...pick, year: 3 }), '未抽签');
delete run.offseason.draft.lotteryNight;
assert.equal(actual(pick), '未抽签', '旧流程先在季后交易页时不猜最终顺位');
run.offseason.step = 'draft';
assert.equal(actual(pick), '第 2 顺位');
console.log('✓ 签位卡：原属/最新持有、实际战绩和排名、无比赛提示、不泄露未揭晓顺位');
