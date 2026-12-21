// 招牌技第三批：18 人登记齐全、单场限次、关键球限 1 次、事件带招牌名。
import assert from 'node:assert/strict';
import { SIGNATURES } from '../js/data/signatures.js';
import { POOL } from '../js/data/players.js';
import { LEGEND_TEAMS } from '../js/data/league.js';
import { teamProfile } from '../js/sim/ratings.js';
import { createGame, simulateFull, makeOpponent } from '../js/sim/engine.js';
import { autoLineup } from '../js/state.js';

const BATCH3 = {
  p002: '百分先生', p048: '大鸟垃圾话', p004: '三双引擎', p026: '博士滑翔',
  p003: 'Logo 先生', p051: '邮差挡拆', p027: '二次进攻之王', p077: '蝙蝠侠领防',
  p052: '飞猪快攻', p076: '海军上将', p130: '希腊怪兽', p053: '挡拆手术刀',
  p106: '风之子', p050: '微笑刺客', p078: '长传快攻', p057: '低位冰箱',
  p054: '大猩猩中投', p133: '小打大',
};
for (const [id, name] of Object.entries(BATCH3)) {
  assert.equal(SIGNATURES[id]?.name, name, id + ' 登记');
  assert.ok(SIGNATURES[id].key && SIGNATURES[id].line, id + ' key/解说');
  assert.ok(POOL.some((p) => p.id === id), id + ' 在球员池');
}
assert.equal(Object.keys(SIGNATURES).length, 61, '49 + 第四批 12 位传奇');
const names = Object.values(SIGNATURES).map((s) => s.name);
assert.equal(new Set(names).size, 60, '60 种招牌技（后仰绝杀两人共用）');

// 两套全第三批阵容轮换模拟：限次计数不超 2，伯德/韦斯特不超 1，事件能进转播
const lineups = [
  ['p053', 'p003', 'p048', 'p051', 'p002', 'p026', 'p004', 'p027'],
  ['p078', 'p050', 'p077', 'p052', 'p076', 'p130', 'p057', 'p054'],
  ['p133', 'p106', 'p026', 'p130', 'p027', 'p050', 'p052', 'p002'],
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
    if (pid === 'p048' || pid === 'p003') assert.ok(n <= 1, pid + ' 关键球限 1 次');
  }
  for (const e of game.highlightEvents || []) if (e.sig) seen.add(e.sig);
}
const batchSeen = Object.values(BATCH3).filter((n) => seen.has(n));
assert.ok(batchSeen.length >= 12, '第三批多数招牌技进入转播：' + batchSeen.join('、'));
console.log(`✓ 招牌技第三批：18 人登记、限次不超、转播见到 ${batchSeen.length}/18`);
