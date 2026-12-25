import assert from 'node:assert/strict';
import { POOL } from '../js/data/players.js';
import { rng, shuffle } from '../js/ui/dom.js';
import { buildSchedule, loadState, newRun, saveState } from '../js/state.js';
import { startNextSeason } from '../js/dynasty.js';
import { seasonTeams } from '../js/data/teams.js';
import { draftIntel } from '../js/sim/draft-intel.js';

const opps = (run) => run.season.games.map((g) => g.oppId);
const oldDraw = (run) => shuffle(rng((run.seed ^ 0x51ed2701 ^ (run.seasonNo * 2246822519)) >>> 0),
  seasonTeams(run)).slice(0, 10).map(({ id }) => id);

function checkCalendar(run) {
  assert.equal(opps(run).length, 10);
  assert.equal(new Set(opps(run)).size, 10);
  assert.equal(run.season.games.filter((g) => g.home).length, 5);
  assert.deepEqual(run.season.games.filter((g) => g.tradeAfter).map((g) => g.id), ['g5']);
  assert.deepEqual(run.season.games.filter((g) => g.b2b).map((g) => g.id), ['g6', 'g10']);
}
for (let seed = 1; seed <= 32; seed++) {
  const run = newRun({ seed });
  buildSchedule(run);
  assert.deepEqual(opps(run), oldDraw(run), '第一季延续原种子赛程');
  for (let season = 2; season <= 15; season++) {
    const previous = opps(run);
    if (season === 15) {
      run.roster = POOL.slice(-8).map(p => ({ ...p, price: p.salary, contract: 2 }));
      run.phase = 'offseason'; run.offseason = { seasonNo: 14, expiring: [] };
    }
    startNextSeason(run);
    assert.equal(run.seasonNo, season);
    checkCalendar(run);
    assert.equal(new Set([...previous, ...opps(run)]).size, 15, `种子 ${seed} 第 ${season} 季漏了上季没打的队`);
  }
}

const run = newRun({ seed: 16285 });
buildSchedule(run);
const previous = opps(run);
const noPriority = structuredClone(run);
startNextSeason(noPriority);
const [newRival, tradeRival, noiseRival] = previous.filter((id) => !opps(noPriority).includes(id));
assert.ok(newRival && tradeRival && noiseRival, '对照组必须原本排不到测试对手');
const publicRookie = { id: 'rotation-prospect', cn: '测试控卫', pos: 'PG', age: 20, overall: 78 };
run.draftClasses = { 2: [publicRookie] };
assert.ok(draftIntel(run)[0].prospects.some((p) => p.name === publicRookie.cn));
run.offseason = { draft: { year: 2, complete: true, log: [
  { owner: newRival, playerId: publicRookie.id, pickNo: 8 },
] } };
run.trades.history = [
  { seasonNo: 1, teamId: tradeRival, inPickIds: [`3-R1-${tradeRival}`] },
  { seasonNo: 1, teamId: noiseRival, inPickIds: [`2-R2-${noiseRival}`] },
];
const repeat = structuredClone(run);
startNextSeason(run);
startNextSeason(repeat);
assert.deepEqual(repeat.season.games, run.season.games, '同档重走换季不重抽');
assert.ok(opps(run).includes(newRival), '风向公开的新秀在谁手里，就优先排谁');
assert.ok(opps(run).includes(tradeRival), '首轮签交易对手优先排进新季');
assert.ok(!opps(run).includes(noiseRival), '普通次轮签不抢重点对阵');
const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k), setItem: (k, v) => mem.set(k, v) };
assert.ok(saveState(run));
assert.deepEqual(opps(loadState()), opps(run));
const old = newRun({ seed: 180, mode: 'free' });
old.singleSeason = true;
buildSchedule(old);
startNextSeason(old);
assert.deepEqual(opps(old), oldDraw(old), '非标准王朝不改签表');
console.log('32 个种子 × 14 次换季：两季覆盖 15 队；重点对阵、读档、10 场节奏通过。');
