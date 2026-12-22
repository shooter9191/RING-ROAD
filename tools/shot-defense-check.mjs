// 从真实比赛入口验出手个性与多人防守。运行：node tools/shot-defense-check.mjs
import assert from 'node:assert/strict';
import { POOL } from '../js/data/players.js';
import { ALL_BY_ID, ALL_PLAYERS } from '../js/data/player-editions.js';
import { EDITION_THREE_SHARE } from '../js/data/shot-mix-editions.js';
import { LEGEND_TEAMS } from '../js/data/league.js';
import { signatureOf } from '../js/data/signatures.js';
import { teamProfile } from '../js/sim/ratings.js';
import { baseThreeTendency, roleThreeTendency, tacticalThreeTendency } from '../js/sim/shot-tendency.js';
import { pickShotContest, pressureBonus } from '../js/sim/defensive-signatures.js';
import { configurePair } from '../js/sim/pair-play.js';
import { createGame, makeOpponent, simulate, simulateFull, nextQuarter, setTactic } from '../js/sim/engine.js';

const player = id => ALL_BY_ID[id];
const warriors = LEGEND_TEAMS.find(t => t.five.includes('Stephen Curry') && t.five.includes('Kevin Durant'));
assert.ok(warriors);
function gameFor(ids, i, opp = LEGEND_TEAMS[i % LEGEND_TEAMS.length]) {
  const seed = 870001 + i * 971;
  // 不让比较四张分卫卡时的自动摆位改变其他队友/位置。
  const run = { roster: ids.map(id => POOL.find(p => p.id === id)),
    lineup: { starters: ids.slice(0, 5), bench: ids.slice(5) }, system: 'system' };
  return createGame({ run, profile: teamProfile(run), opponent: makeOpponent(opp, POOL, seed + 5), home: false, seed });
}
const around = sg => ['p106', sg, 'p099', 'p101', 'p075', 'p062', 'p133', 'p118'];
const guards = ['p074', 'p104', 'p109', 'p142']; // 89 乔丹、韦德、雷·阿伦、克莱
const positions = ['PG', 'SG', 'SF', 'PF', 'C'];

// 只读本时期的量，不读命中数或生涯名气；对手席位、虚拟/缺失、明确记录为零分开处理。
assert.deepEqual(guards.map(id => EDITION_THREE_SHARE[id]), [5, 16, 36, 47]);
assert.equal(EDITION_THREE_SHARE['p074-bulls96'], 14);
assert.ok(baseThreeTendency(player('p074-bulls96')) > baseThreeTendency(player('p074')));
const unknown = { id: 'o0', personId: 'p142', pos: 'SG', traits: ['突破尖刀'] };
assert.equal(baseThreeTendency(unknown), 0.18);
assert.equal(baseThreeTendency({ ...unknown, sourceId: 'p142', traits: player('p142').traits }), baseThreeTendency(player('p142')));
assert.equal(baseThreeTendency({ ...unknown, id: 'p055-rookie' }), 0.10 * 0.18);
assert.equal(baseThreeTendency({ ...unknown, traits: ['无球跑动'] }), 0.32);
const counts = Object.fromEntries(positions.map(pos => [pos, 0]));
for (const p of ALL_PLAYERS) {
  const hist = EDITION_THREE_SHARE[p.id];
  const base = baseThreeTendency(p);
  const neutral = tacticalThreeTendency(base, 0);
  assert.ok(neutral >= 0 && neutral <= 1);
  if (hist === undefined) assert.equal(base, roleThreeTendency(p), p.id + ' 无样本不借别人的数据');
  else {
    assert.ok(Number.isInteger(hist) && hist >= 0 && hist <= 100);
    assert.ok(Math.abs(neutral - hist / 100) <= 0.0200001, p.id + ' 相对本季取整后的占比最多微调 2 个百分点');
    counts[p.pos]++;
  }
}
assert.ok(positions.every(pos => counts[pos] > 0));
assert.equal(Object.keys(EDITION_THREE_SHARE).length, Object.values(counts).reduce((a, b) => a + b, 0));
assert.equal(EDITION_THREE_SHARE.p003, undefined, '三分线前不记成投篮 0%');
assert.equal(EDITION_THREE_SHARE.p075, 0, '有记录的零出手保留');
assert.ok(tacticalThreeTendency(baseThreeTendency(player('p075')), 0.32) < 0.05, '三分战术也不会让传统中锋乱扔');
console.log('每个位置采用真实时期样本的卡数：', counts);

function shots(id, tactic) {
  let threes = 0, fga = 0;
  for (let i = 0; i < 60; i++) {
    const ids = around('p074');
    ids[positions.indexOf(player(id).pos)] = id;
    const g = gameFor(ids, i);
    setTactic(g, 'us', 'off', tactic);
    simulateFull(g);
    threes += g.box[id].tpa; fga += g.box[id].fga;
  }
  assert.ok(fga > 300, '不拿个位数出手估分布');
  console.log(`  ${player(id).cn} / ${tactic}: ${threes}/${fga} = ${(100 * threes / fga).toFixed(1)}%`);
  return threes / fga;
}
console.log('60 个固定种子 × 同一组队友和对手（统计三分出手 / 全部出手，不是命中率）：');
const rates = guards.map(id => shots(id, 'balanced'));
assert.ok(Math.min(...rates.slice(2)) - Math.max(...rates.slice(0, 2)) >= 0.10);
for (const [low, high] of [['p047','p127'], ['p084','p144'], ['p101','p193'], ['p075','p129']]) {
  const lo = shots(low, 'balanced'), hi = shots(high, 'balanced');
  assert.ok(hi > lo + 0.12, player(low).pos + ' 两套真实出手画像分得开');
}
assert.ok(shots('p104', 'three') >= rates[1] + 0.10);
assert.ok(shots('p109', 'paint') < rates[2] - 0.10);

// 把三分/两分用真实挡拆指令固定后，仅改变分卫出手偏好，结果不能变：没有多抽签或准度加成。
for (const pop of [false, true]) for (let i = 0; i < 8; i++) {
  const first = sourceId => {
    const g = gameFor(around('p074'), i);
    const p = g.rosters.us.find(p => p.id === 'p074');
    p.sourceId = sourceId;
    p.traits = pop ? ['三分射手'] : [];
    configurePair(g, 'p106', 'p074');
    simulate(g, { maxPossessions: 1, stopAtClutch: false });
    return { score: g.score, box: g.box, court: g.courtEvents };
  };
  assert.deepEqual(first('p104'), first('p142'));
}

const kawhi = player('p131'), russell = player('p001'), shaq = player('p075'), jordan = player('p074');
function pick(def, q, shooter, three, inside, counts = {}, matchup = null, side = 'them') {
  return pickShotContest({ q, sigCount: counts, matchup, possession: { us: 2, them: 2 } },
    side, def, shooter, three, inside)?.player.id;
}
for (const both of [[kawhi, russell], [russell, kawhi]]) {
  assert.equal(pick(both, 1, jordan, false, false), kawhi.id, '拉塞尔第四节门槛不能挡住队友');
  assert.equal(pick(both, 4, jordan, true, false), kawhi.id);
  assert.equal(pick(both, 4, shaq, false, true), russell.id, '内线强攻到护筐人');
  assert.equal(pick(both, 4, shaq, false, true, { p001: 2 }), kawhi.id, '次数用尽让给队友');
  assert.equal(pick(both, 4, shaq, false, true, {}, { oppId: shaq.id, usId: kawhi.id }), kawhi.id);
  assert.equal(pick(both, 4, shaq, false, true, { p001: 2, p131: 2 }), undefined);
}
for (const def of [['p141','p112','p184'], ['p184','p112','p141']].map(ids => ids.map(player))) {
  assert.equal(pick(def, 1, jordan, true, false), 'p184');
  assert.equal(pick(def, 1, shaq, false, true, {}, null, 'us'), 'p112', '双方的低频招牌都能触发');
  assert.equal(pick(def, 4, jordan, false, false, { p141: 1, p184: 2 }), undefined);
}
for (const def of [['p079','p077','p143'], ['p143','p077','p079']].map(ids => ids.map(player))) {
  assert.equal(pressureBonus(def, false), 0.025);
  assert.equal(pressureBonus(def, true), 0.025, '两个抢断手也不叠加被动');
}

const duo = ['p106', 'p142', 'p131', 'p101', 'p001', 'p109', 'p099', 'p075'];
function walk(g, audit = false) {
  while (g.stage !== 'final') {
    if (g.stage === 'break') nextQuarter(g);
    const defending = g.possession.us <= g.possession.them ? 'them' : 'us';
    const before = { ...g.sigCount };
    const q = g.q;
    simulate(g, { maxPossessions: 1, stopAtClutch: false });
    if (!audit) continue;
    const spent = g.rosters[defending].reduce((n, p) => n + (g.sigCount?.[p.id] || 0) - (before[p.id] || 0), 0);
    assert.ok(spent <= 1 && spent >= 0, '抢断、干扰、盖帽或补篮续攻合计只用一次防守招牌');
    if (q < 4) assert.equal(g.sigCount?.p001 || 0, 0);
    for (const e of g.courtEvents) if (e.sigDefender || (e.kind === 'to' && e.sig)) {
      const id = e.sigDefender || e.stealerId;
      const ds = e.side === 'us' ? 'them' : 'us';
      assert.ok(e.onCourt[ds].includes(id));
      assert.equal(e.sig, signatureOf(g.rosters[ds].find(p => p.id === id)).name, '转播不能张冠李戴');
    }
  }
  return g;
}
for (const reverse of [false, true]) {
  let locks = 0, walls = 0, bothFired = 0;
  for (let i = 0; i < 16; i++) {
    const g = gameFor(duo, i, warriors);
    const order = g.onCourt.us;
    if (reverse) [order[2], order[4]] = [order[4], order[2]];
    // 两人同场测试：手动不换人，不靠把排前的人换下来才让另一个有机会。
    walk(g, true);
    const a = g.sigCount?.p131 || 0, b = g.sigCount?.p001 || 0;
    assert.ok(a <= 2 && b <= 2);
    locks += a; walls += b;
    if (a && b) bothFired++;
  }
  console.log(`  对 17 勇士 16 场 / ${reverse ? '拉塞尔排前' : '伦纳德排前'}：死亡缠绕 ${locks} 次、指环王 ${walls} 次；两人均触发 ${bothFired}/16`);
  assert.equal(bothFired, 16);
}
const stacked = ['p079', 'p141', 'p077', 'p184', 'p112', 'p143', 'p076', 'p114'];
for (let i = 0; i < 8; i++) {
  const a = gameFor(stacked, i), b = gameFor(stacked, i);
  a.autoManageUs = true;
  walk(a, true);
  simulateFull(b);
  assert.deepEqual([a.score, a.box, a.sigCount], [b.score, b.box, b.sigCount], '同种子逐球和快模一致');
  assert.ok(Object.values(a.sigCount || {}).every(n => n <= 2));
  assert.ok((a.sigCount?.p141 || 0) <= 1);
}
console.log('✓ 五位置时期/回退、两分/三分固定后无额外加成、真实战术响应、多人招牌互补和限次均通过');
