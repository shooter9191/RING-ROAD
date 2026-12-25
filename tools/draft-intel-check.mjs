import assert from 'node:assert/strict';
import { POOL } from '../js/data/players.js';
import { draftIntel } from '../js/sim/draft-intel.js';
import { makeFreeAgents } from '../js/data/rookies.js';
import { newRun, simulateStandings } from '../js/state.js';
import { initLeague, seedContracts, runOffseason, startNextSeason, DYNASTY_MAX_SEASONS } from '../js/dynasty.js';
import { ensureDraftClasses } from '../js/sim/draft-classes.js';

const run = newRun({ seed: 18326 });
run.seasonNo = 8;
run.system = 'twin-towers';
seedContracts(run);
assert.deepEqual(Object.keys(run.draftClasses), ['9', '10'], '开局先锁两届完整名单');
assert.ok(Object.values(run.draftClasses).every((roster) => roster.length === 40));
assert.equal(new Set(Object.values(run.draftClasses).flat().map(p => p.cn)).size, 80, '跨届名字不重');
const locked = structuredClone(run.draftClasses);
const before = structuredClone(run);
const view = draftIntel(run);
assert.deepEqual(draftIntel(run), view, '同局反复打开保持一致');
assert.deepEqual(run, before, '查看不动存档和虚拟姓名池');
assert.deepEqual(view.map((y) => y.year), [9, 10]);
assert.ok(view[0].prospects.length >= 3);
assert.ok(view[1].prospects.length <= 2);
for (const y of view) for (const p of y.prospects) {
  assert.deepEqual(Object.keys(p).sort(), ['age', 'cue', 'name', 'position', 'real']);
  assert.ok(locked[y.year].some((a) => a.cn === p.name && a.age === p.age));
}
const restored = JSON.parse(JSON.stringify(run));
assert.deepEqual(draftIntel(restored), view);
const reserved = new Set(Object.values(locked).flat().map(p => p.cn));
assert.ok(makeFreeAgents(restored, 10).every(p => !reserved.has(p.cn)), '同期自由球员不能抢走锁定名字');
restored.season.standings = simulateStandings(restored);
for (const pick of restored.league.picks.filter(p => p.year === 9)) pick.owner = 'me';
const off = runOffseason(restored);
assert.deepEqual(off.rookies, locked[9], '实际使用整届原数据，不换名、不重掷能力或头像');
assert.notStrictEqual(off.rookies, restored.draftClasses[9], '选秀操作只碰副本');
off.rookies[0].r.off = 1;
assert.deepEqual(restored.draftClasses[9], locked[9]);

const next = startNextSeason(restored);
assert.deepEqual(Object.keys(next.draftClasses), ['10', '11']);
assert.deepEqual(next.draftClasses[10], locked[10], '跨季不改第二届，仅补一届');
let last = next;
for (let year = last.seasonNo + 1; year <= DYNASTY_MAX_SEASONS; year++) {
  if (year === DYNASTY_MAX_SEASONS) {
    // The calendar-only fixture previously entered S15 with zero signed players.
    last.roster = POOL.slice(-8).map(p => ({ ...p, price: p.salary, contract: 2 }));
    last.phase = 'offseason'; last.offseason = { seasonNo: year - 1, expiring: [] };
  }
  last = startNextSeason(last);
  assert.equal(last.seasonNo, year);
}
assert.deepEqual(last.draftClasses, {});
assert.deepEqual(draftIntel(last), []);

const old = newRun({ seed: 1042 });
old.seasonNo = 7;
old.phase = 'offseason';
initLeague(old);
old.offseason = { draft: { year: 8, log: [], complete: false }, rookies: [{ id: 'old-in-progress' }] };
assert.equal(ensureDraftClasses(old, DYNASTY_MAX_SEASONS), true);
assert.deepEqual(old.offseason.rookies, [{ id: 'old-in-progress' }], '已开选秀的旧档不重抽');
assert.deepEqual(Object.keys(old.draftClasses), ['9', '10']);
assert.equal(ensureDraftClasses(old, DYNASTY_MAX_SEASONS), false, '重复迁移不写第二次');
assert.deepEqual(draftIntel(old).map(y => y.year), [9, 10]);
for (const key of ['weekly', 'daily', 'chain-cap']) {
  const period = newRun({ seed: 111 });
  if (key === 'chain-cap') period.challenge = { id: key };
  else period.period = { type: key };
  seedContracts(period);
  assert.equal(period.draftClasses, undefined);
  assert.deepEqual(draftIntel(period), []);
}
console.log('✓ 两届锁定、读档同池、跨季只追加、旧档保留、公开字段、排除种子赛和挑战');
