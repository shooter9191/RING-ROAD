import assert from 'node:assert/strict';
import { newRun, simulateStandings } from '../js/state.js';
import { initLeague, seedContracts, runOffseason, signPlayer } from '../js/dynasty.js';
import { ALL_PLAYERS, personIdOf } from '../js/data/player-editions.js';
import { EDITION_HISTORY } from '../js/data/edition-history.js';
import { addRealRookies } from '../js/sim/real-rookie-draft.js';
import { makeRookieClass } from '../js/data/rookies.js';
import { advanceDraft } from '../js/sim/draft-assets.js';

const candidate = ALL_PLAYERS.find((p) => p.edition?.kind === 'rookie' &&
  EDITION_HISTORY[p.id]?.[3] === 20 && p.overall >= 69 && p.overall <= 77);
const id = personIdOf(candidate);
function fixture(seed = 18326) {
  const run = newRun({ seed });
  run.seasonNo = 8;
  run.system = 'twin-towers';
  initLeague(run);
  for (const p of ALL_PLAYERS) run.league.debut[p.id] = personIdOf(p) === id ? 9 : 1;
  run.season.standings = simulateStandings(run);
  seedContracts(run);
  for (const p of run.league.picks) if (p.year === 9) p.owner = 'me';
  return run;
}
const run = fixture();
const originalClass = makeRookieClass(structuredClone(run));
const off = runOffseason(run);
const real = off.rookies.find((p) => p.realRookie);
assert.ok(real, '第 9 届应有符合史实年龄的真人新秀');
assert.equal(real.id, candidate.id);
assert.equal(real.age, 20);
assert.deepEqual(real.r, candidate.r);
assert.equal(real.scout, null);
assert.equal(off.rookies.length, 40);
assert.deepEqual(Object.groupBy ? Object.groupBy(off.rookies, p => p.pos) && off.rookies.map(p=>p.pos).sort() : off.rookies.map(p=>p.pos).sort(), originalClass.map(p=>p.pos).sort());
assert.deepEqual(off.rookies.filter((p) => p.phenom || p.scout).map((p) => p.id), originalClass.filter((p) => p.phenom || p.scout).map((p) => p.id));
assert.ok(!off.fa.some((p) => personIdOf(p) === id), '真人不要在两个入口重复出现');
assert.deepEqual(runOffseason(fixture()).rookies, off.rookies);
const restored = JSON.parse(JSON.stringify(run));
assert.deepEqual(runOffseason(restored).rookies, off.rookies, '不重掷进行中的选秀');
assert.ok(signPlayer(restored, restored.offseason.rookies.find((p) => p.id === real.id), { rookie: true }).ok);
assert.equal(restored.roster[0].price, Math.round(real.salary * 0.65 * 2) / 2);
assert.equal(restored.roster[0].contract, 3);
assert.equal(restored.offseason.draft.log[0].playerId, real.id);
for (const variant of ['weekly', 'retired', 'previously-owned', 'already-active', 'on-roster', 'last-season']) {
  const r = newRun({ seed: 18326 });
  r.seasonNo = 8; r.system = 'twin-towers'; initLeague(r);
  for (const p of ALL_PLAYERS) r.league.debut[p.id] = personIdOf(p) === id ? 9 : 1;
  r.season.standings = simulateStandings(r);
  if (variant === 'weekly') r.period = { type: 'weekly' };
  if (variant === 'retired') r.retiredIds = [id];
  if (variant === 'previously-owned') r.seenIds = [id];
  if (variant === 'already-active') r.league.debut[id] = 2;
  if (variant === 'on-roster') r.roster = [{ ...candidate, r: { ...candidate.r }, price: 3, age: 24, contract: 2 }];
  if (variant === 'last-season') {
    r.seasonNo = 15;
    for (const p of ALL_PLAYERS) if (personIdOf(p) === id) r.league.debut[p.id] = 16;
  }
  seedContracts(r);
  assert.ok(!Object.values(r.draftClasses || {}).flat().some((p) => p.realRookie), variant);
}
const ai = fixture();
const aiOff = runOffseason(ai);
const aiRookie = aiOff.rookies.find((p) => p.realRookie);
// 归属以资产表为准（棋盘会同步回写），模拟全 AI 选秀要改资产归属。
for (const p of ai.league.picks) if (p.year === aiOff.draft.year) p.owner = 'cpu';
advanceDraft(ai, aiOff);
assert.ok(aiOff.draft.log.some((p) => p.playerId === aiRookie.id) || aiOff.fa.some((p) => p.id === aiRookie.id && p.undrafted));
assert.ok(!aiOff.draft.log.some((p) => p.playerId === aiRookie.id) || !aiOff.fa.some((p) => personIdOf(p) === id));

let classes = 0, withReal = 0, withYoung = 0;
const ages = {};
for (let seed = 1; seed <= 24; seed++) {
  const sample = newRun({ seed: seed * 8191 });
  initLeague(sample);
  for (let season = 1; season < 15; season++) {
    sample.seasonNo = season;
    const virtual = makeRookieClass(sample);
    const { rookies, added } = addRealRookies(sample, virtual, season + 1, 15);
    classes++;
    withReal += Number(added.length > 0);
    withYoung += Number(added.some((p) => p.age <= 21));
    assert.equal(rookies.length, 40);
    assert.ok(added.length <= 2);
    assert.ok(added.filter((p) => p.age === 22).length <= 1);
    assert.equal(new Set(rookies.map(personIdOf)).size, 40);
    for (const p of added) {
      assert.ok(p.age >= 18 && p.age <= 22);
      assert.equal(p.age, EDITION_HISTORY[p.id][3]);
      ages[p.age] = (ages[p.age] || 0) + 1;
    }
  }
}
assert.ok(withReal > classes / 8 && withReal < classes / 2, '真人偶尔出现，不必届届有');
assert.ok(withYoung > withReal * 0.6, '大部分有真人的届次应有 18–21 岁球员');
assert.ok(Object.keys(ages).length >= 4, '年龄不能集中在单一岁数');
console.log(`✓ ${classes} 届中 ${withReal} 届有真人，年龄分布：${JSON.stringify(ages)}`);

console.log('✓ 真人新秀：真实年龄、40 人与位置分布、正常顺位和合同、休赛期去重、旧档、退役及周赛隔离');
