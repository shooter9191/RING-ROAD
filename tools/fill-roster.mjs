// 模拟休赛期的补位操作，和界面一样，最后才考虑零薪落选秀。
import assert from 'node:assert/strict';
import { ROSTER_SIZE } from '../js/state.js';
import { makeWalkOn } from '../js/data/rookies.js';
import { signPlayer } from '../js/dynasty.js';

export function fillRoster(run) {
  const positions = ['PG', 'SG', 'SF', 'PF', 'C'];
  while (run.roster.length < ROSTER_SIZE) {
    // 报价会受市场影响，以实际签约返回值为准。
    if (run.offseason.fa?.some(p => signPlayer(run, p).ok)) continue;
    const missing = positions.find(pos => !run.roster.some(p => p.pos === pos));
    const walkOn = makeWalkOn(run, missing || 'SF');
    assert.ok(signPlayer(run, walkOn).ok, '落选秀补位失败');
  }
  assert.equal(new Set(run.roster.map(p => p.id)).size, ROSTER_SIZE);
}
