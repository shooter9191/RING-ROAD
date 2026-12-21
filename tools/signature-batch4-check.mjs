// 招牌技第四批：12 人登记齐全、总数 60 种、单场限次、绝杀型限 1 次、事件带招牌名。
import assert from 'node:assert/strict';
import { SIGNATURES } from '../js/data/signatures.js';
import { POOL } from '../js/data/players.js';
import { LEGEND_TEAMS } from '../js/data/league.js';
import { teamProfile } from '../js/sim/ratings.js';
import { createGame, simulateFull, makeOpponent } from '../js/sim/engine.js';
import { autoLineup } from '../js/state.js';

const BATCH4 = {
  p030: '冰人手指卷', p056: '人类电影精华', p055: '滑翔机', p108: '真理时刻',
  p134: '神龟冲锋', p112: '魔兽降临', p140: '獭兔干拔', p141: '硬汉模式',
  p184: '外星人封盖', p138: '蛇形变向', p137: '大帝背打', p136: '浓眉空接',
};
for (const [id, name] of Object.entries(BATCH4)) {
  assert.equal(SIGNATURES[id]?.name, name, id + ' 登记');
  assert.ok(SIGNATURES[id].key && SIGNATURES[id].line, id + ' key/解说');
  assert.ok(POOL.some((p) => p.id === id), id + ' 在球员池');
}
assert.equal(Object.keys(SIGNATURES).length, 61, '61 位传奇有招牌技');
assert.equal(new Set(Object.values(SIGNATURES).map((s) => s.name)).size, 60, '60 种招牌技');

const lineups = [
  ['p134', 'p138', 'p140', 'p141', 'p137', 'p136', 'p108', 'p184'],
  ['p030', 'p055', 'p056', 'p108', 'p112', 'p134', 'p140', 'p136'],
  ['p138', 'p030', 'p141', 'p184', 'p137', 'p055', 'p056', 'p112'],
];
const seen = new Set();
for (let i = 0; i < 60; i++) {
  const ids = lineups[i % lineups.length];
  const run = {
    roster: ids.map((id) => ({ ...POOL.find((p) => p.id === id) })),
    lineup: { starters: [], bench: [] }, system: ['system', 'run-gun', 'iso', 'motion'][i % 4],
    training: { off: 0, def: 0, phys: 0, chem: 0 },
  };
  autoLineup(run);
  const opp = makeOpponent(LEGEND_TEAMS[i % LEGEND_TEAMS.length], POOL, (i * 7919) ^ 0x1234);
  const game = simulateFull(createGame({ run, profile: teamProfile(run), opponent: opp, home: i % 2 === 0, seed: i * 31 + 7 }));
  for (const [pid, n] of Object.entries(game.sigCount || {})) {
    assert.ok(n <= 2, pid + ' 单场最多 2 次');
    if (pid === 'p108' || pid === 'p141') assert.ok(n <= 1, pid + ' 绝杀型限 1 次');
  }
  for (const e of game.highlightEvents || []) if (e.sig) seen.add(e.sig);
}
const batchSeen = Object.values(BATCH4).filter((n) => seen.has(n));
assert.ok(batchSeen.length >= 9, '第四批多数招牌技进入转播：' + batchSeen.join('、'));
console.log(`✓ 招牌技第四批：12 人登记、限次不超、转播见到 ${batchSeen.length}/12`);
