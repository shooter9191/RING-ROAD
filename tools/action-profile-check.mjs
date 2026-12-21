import assert from 'node:assert/strict';
import { POOL } from '../js/data/players.js';
import { actionProfile } from '../js/ui/action-profile.js';
import { ftRateOf } from '../js/data/ft-rates.js';
import { LEGEND_TEAMS } from '../js/data/league.js';
import { newRun, autoLineup } from '../js/state.js';
import { teamProfile } from '../js/sim/ratings.js';
import { createGame, makeOpponent, simulateFull } from '../js/sim/engine.js';

const ranges = {
  releaseSpeed: [0.8, 1.32], releaseHeight: [0.86, 1.22], arc: [0.8, 1.23],
  jumpK: [0.65, 1.38], landSquat: [2, 14], firstStep: [0.8, 1.25],
  passLead: [0, 1], blockReach: [0.8, 1.3], rebSecondJump: [0, 1],
};
const profiles = {};
for (const p of [...POOL, { id: 'fallback', pos: 'SF' }]) {
  const a = actionProfile(p);
  assert.deepEqual(a, actionProfile(p));
  for (const [name, [lo, hi]] of Object.entries(ranges)) {
    assert.ok(a[name] >= lo && a[name] <= hi, p.id + ' ' + name);
  }
  profiles[p.id] = a;
}
const { p127: curry, p075: shaq, p184: wemby, p062: rodman, p129: jokic } = profiles;
assert.ok(curry.releaseSpeed > shaq.releaseSpeed && curry.landSquat < shaq.landSquat);
assert.ok(wemby.blockReach > curry.blockReach);
assert.ok(rodman.rebSecondJump > jokic.rebSecondJump);
assert.ok(profiles.p103.releaseHeight > profiles.p105.releaseHeight);
assert.ok(profiles.p130.jumpK > jokic.jumpK && profiles.p134.jumpK > jokic.jumpK);
assert.equal(jokic.style, 'normal', '人工 normal 也要保留');
assert.equal(profiles.p138.style, 'quick');
assert.equal(profiles.p137.style, 'highRelease');
assert.equal(new Set(Object.values(profiles).map(a => a.style)).size, 6);
console.log('✓ 动作参数可复现、范围和方向正确，人工投篮风格优先');

assert.equal(ftRateOf({ id: 'p075' }), 0.527);
assert.equal(ftRateOf({ id: 'o2', personId: 'p127' }), 0.908);
assert.equal(ftRateOf({ id: 'p114' }), 0.414, '覆盖表不受公式下限影响');
assert.equal(ftRateOf({ pos: 'C', r: { off: -200, clutch: 0 } }), 0.45);
assert.equal(ftRateOf({ pos: 'PG', r: { off: 200, clutch: 100 } }), 0.92);
assert.ok(Math.abs(ftRateOf({ pos: 'SF', r: { off: 90, clutch: 75 } }) - 0.775) < 1e-9);

// 15 支历史队轮流对阵。轮换样本按位置遍历基础池，另用固定八人作同种子对照。
const pools = ['PG', 'SG', 'SF', 'PF', 'C'].map(pos => POOL.filter(p => p.pos === pos));
const fixed = ['p127','p074','p099','p103','p075','p106','p062','p118'].map(id => POOL.find(p => p.id === id));
function sample(count, rotate) {
  let ftm = 0, fta = 0, points = 0, wins = 0, us = 0, them = 0, ownFT = 0;
  for (let i = 0; i < count; i++) {
    const seed = 7001 + i;
    const run = newRun({ seed });
    run.system = 'system';
    const team = rotate ? [0,1,2,3,4,0,2,4].map((slot, j) => {
      const pool = pools[slot];
      return pool[(i + (j >= 5 ? 7 : 0)) % pool.length];
    }) : fixed;
    run.roster = team.map((p, slotIndex) => ({ ...p, slotIndex }));
    autoLineup(run);
    const opponent = makeOpponent(LEGEND_TEAMS[i % LEGEND_TEAMS.length], POOL, seed * 19);
    const g = simulateFull(createGame({ run, profile: teamProfile(run), opponent, home: i % 2 === 0, seed }));
    const fouls = g.highlightEvents.filter(e => e.kind === 'ft' || e.andOne);
    const counts = new Map();
    for (const e of fouls) {
      const defense = e.side === 'us' ? 'them' : 'us';
      assert.ok(e.onCourt[defense].includes(e.foulerId), '犯规人必须在本回合防守阵容里');
      counts.set(e.foulerId, (counts.get(e.foulerId) || 0) + 1);
    }
    for (const [id, b] of Object.entries(g.box)) assert.equal(b.pf, counts.get(id) || 0);
    assert.equal(fouls.reduce((n, e) => n + (e.andOne ? 1 : 2), 0),
      Object.values(g.box).reduce((n, b) => n + b.fta, 0), '两罚只记一次犯规');
    us += g.score.us;
    them += g.score.them;
    wins += Number(g.score.us > g.score.them);
    points += g.score.us + g.score.them;
    for (const p of g.rosters.us) ownFT += g.box[p.id].ftm;
    for (const b of Object.values(g.box)) { ftm += b.ftm; fta += b.fta; }
  }
  return { count, ftm, fta, rate: ftm / fta, ppg: points / (2 * count), wins, us, them, ownFT };
}
const league = sample(450, true);
const series = sample(120, false);
console.log({ league, series });
assert.ok(league.rate >= 0.74 && league.rate <= 0.78, '按两队罚球出手加权的联盟命中率');
