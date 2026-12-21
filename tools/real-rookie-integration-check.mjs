// 真实开局流程集成：锁档生成时注入真人，情报与选秀池同一份名单，归属只跟实际选秀走。
import assert from 'node:assert/strict';
import { newRun, simulateStandings } from '../js/state.js';
import { initLeague, seedContracts, runOffseason, startNextSeason, signPlayer, DYNASTY_MAX_SEASONS } from '../js/dynasty.js';
import { ensureDraftClasses } from '../js/sim/draft-classes.js';
import { draftIntel } from '../js/sim/draft-intel.js';
import { ALL_PLAYERS, personIdOf } from '../js/data/player-editions.js';
import { EDITION_HISTORY } from '../js/data/edition-history.js';

const candidate = ALL_PLAYERS.find((p) => p.edition?.kind === 'rookie' &&
  EDITION_HISTORY[p.id]?.[3] === 20 && p.overall >= 69 && p.overall <= 77);
const person = personIdOf(candidate);
function fixture() {
  const run = newRun({ seed: 18326 });
  run.seasonNo = 8;
  run.system = 'twin-towers';
  initLeague(run);
  for (const p of ALL_PLAYERS) run.league.debut[p.id] = personIdOf(p) === person ? 9 : 1;
  run.season.standings = simulateStandings(run);
  seedContracts(run);
  return run;
}

// 1. 锁档那一刻真人就在第 9 届名单里，情报逐人对得上且标了真人。
const run = fixture();
const locked9 = run.draftClasses[9];
assert.ok(locked9.some((p) => p.id === candidate.id && p.realRookie), '锁档生成时真人应已进池');
assert.equal(run.league.rookieRights?.[person], undefined, '锁档时不登记归属');
const intel = draftIntel(run);
const near = intel.find((y) => y.year === 9);
assert.ok(near.prospects.some((p) => p.name === candidate.cn && p.real === true), '社媒风向应露真人并标记');
for (const y of intel) {
  for (const p of y.prospects) {
    const inPool = run.draftClasses[y.year].find((a) => a.cn === p.name && a.age === p.age);
    assert.ok(inPool, '情报人物必须在实际选秀池里');
    assert.equal(p.real, !!inPool.realRookie, '真人标记与选秀池一致');
    assert.deepEqual(Object.keys(p).sort(), ['age', 'cue', 'name', 'position', 'real'], '情报不泄露成长/顺位');
  }
}
// 两届锁档身份不重复。
const lockedPersons = Object.values(run.draftClasses).flat().filter((p) => p.realRookie).map(personIdOf);
assert.equal(new Set(lockedPersons).size, lockedPersons.length, '跨届真人身份不重复');

// 2. 休赛期实际选秀池就是锁档名单（含真人），不是现生成的另一份。
for (const pick of run.league.picks) if (pick.year === 9) pick.owner = 'me';
const off = runOffseason(run);
assert.deepEqual(off.rookies, locked9, '选秀池与锁档名单逐人一致');
assert.ok(off.rookies.some((p) => p.id === candidate.id), '真人确实在选秀池');
assert.ok(!off.fa.some((p) => personIdOf(p) === person), '真人不在自由市场重复出现');

// 3. 旧档已锁届别不改：先锁一届无真人名单，迁移补锁只补新届别。
const old = fixture();
old.draftClasses = { 9: locked9.filter((p) => !p.realRookie) };
const oldLocked = structuredClone(old.draftClasses[9]);
ensureDraftClasses(old, DYNASTY_MAX_SEASONS);
assert.deepEqual(old.draftClasses[9], oldLocked, '已锁届别不改、不重抽');
assert.ok(Array.isArray(old.draftClasses[10]), '只补新生成的届别');

// 4. 未被选中的真人不被归属挡住：全队放弃签位走完选秀后，要么被 AI 选走登记，
//    要么落选进自由市场且能被签下；绝不出现「有归属但不在任何池子」。
const skipped = fixture();
runOffseason(skipped);
startNextSeason(skipped);
const right = skipped.league.rookieRights?.[person];
assert.ok(right, '选秀结束后真人应有明确去向');
if (right.owner === 'fa') {
  assert.equal(right.player.id, candidate.id);
  const signed = signPlayer(skipped, { ...right.player, salary: right.player.salary || 1 });
  assert.ok(signed.ok, '落选真人能被签下，不被归属挡在自由市场外');
} else {
  assert.ok(right.owner !== 'draft', '归属不能停留在 draft 状态');
}

// 5. 多种子真实锁档抽样：真人进池届数 > 0，池外被挡人数为 0。
let classes = 0, withReal = 0, blocked = 0;
for (let seed = 1; seed <= 24; seed++) {
  const sample = newRun({ seed: seed * 8191 });
  sample.system = 'twin-towers';
  initLeague(sample);
  seedContracts(sample);
  for (let season = 1; season < DYNASTY_MAX_SEASONS; season++) {
    sample.seasonNo = season;
    ensureDraftClasses(sample, DYNASTY_MAX_SEASONS);
    const pool = sample.draftClasses[season + 1] || [];
    classes++;
    withReal += Number(pool.some((p) => p.realRookie));
    for (const [id, r] of Object.entries(sample.league.rookieRights || {})) {
      if (r.owner === 'draft') blocked++;
      void id;
    }
    // 推进到下一季的锁档窗口（不跑完整比赛，只验锁档生成与身份去重）
    const persons = Object.values(sample.draftClasses).flat().filter((p) => p.realRookie).map(personIdOf);
    assert.equal(new Set(persons).size, persons.length, '任一时刻两届锁档身份不重复');
  }
}
assert.ok(withReal > 0, '真实锁档流程应有真人进池');
assert.equal(blocked, 0, '不应有人被归属挡在池外');
console.log(`✓ 集成：锁档注入、情报同池、旧档不改、落选可签；抽样 ${classes} 届中 ${withReal} 届有真人，池外被挡 ${blocked} 人`);
