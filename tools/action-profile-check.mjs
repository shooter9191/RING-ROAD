import assert from 'node:assert/strict';
import { POOL } from '../js/data/players.js';
import { actionProfile } from '../js/ui/action-profile.js';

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
