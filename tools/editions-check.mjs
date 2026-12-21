// 球员时期版本：数据分组、性格稳定、同队同人限制与市场/选秀隔离。
import assert from 'node:assert/strict';
import { POOL } from '../js/data/players.js';
import {
  ALL_PLAYERS, PERSON_EDITIONS, editionsOf, personIdOf, playerName, editionShort,
} from '../js/data/player-editions.js';
import { personalityOf } from '../js/data/personalities.js';
import { newRun, dealHand, pickCard, ROSTER_SIZE, BANDS, DRAFT_SLOTS, posMatches } from '../js/state.js';
import { draftBudget } from '../js/sim/draft-budget.js';
import { SYSTEMS } from '../js/data/systems.js';
import { signPlayer } from '../js/dynasty.js';
import { ensureLeagueRosters, marketPlayer, evaluateTrade } from '../js/sim/trade-market.js';
import { marketStarFreeAgents } from '../js/sim/social.js';

const base = ALL_PLAYERS.filter((p) => !p.personId || p.personId === p.id);
const alts = ALL_PLAYERS.filter((p) => p.personId && p.personId !== p.id);
assert.equal(POOL.length, 202);
assert.equal(base.length, 202);
assert.equal(alts.length, 404);
assert.equal(ALL_PLAYERS.length, 606);
assert.equal(new Set(ALL_PLAYERS.map((p) => p.id)).size, ALL_PLAYERS.length);

const multi = Object.values(PERSON_EDITIONS).filter((g) => g.length > 1);
assert.equal(multi.length, 202);
for (const group of Object.values(PERSON_EDITIONS)) {
  assert.equal(group.length, 3, '每个球员恰好三张时期卡');
  assert.equal(personIdOf(group[0]), group[0].id);
  const basePersona = personalityOf(group[0]).id;
  for (const p of group) {
    assert.equal(personIdOf(p), group[0].id);
    assert.equal(personalityOf(p).id, basePersona, `${p.id} 性格应与本人一致`);
  }
  for (const p of group.slice(1)) {
    assert.ok(editionShort(p));
    assert.ok(playerName(p).startsWith(`${p.cn}（`), `${p.id} 名字带时期`);
    assert.ok(!playerName(p).includes('（（') && !playerName(p).includes('））'), `${p.id} 名字无双层括号：${playerName(p)}`);
  }
}
console.log('✓ 时期版本分组、名字与性格稳定');
// 双层括号：推演卡内层改「·」，手写 short 与标签 chip 不变。
{
  const vet = ALL_PLAYERS.find((p) => p.edition?.kind === 'veteran');
  const rook = ALL_PLAYERS.find((p) => p.edition?.kind === 'rookie');
  assert.ok(playerName(vet).endsWith('（暮年·推演）'), playerName(vet));
  assert.ok(playerName(rook).endsWith('（新秀·推演）'), playerName(rook));
  assert.equal(editionShort(vet), '暮年（推演）', '标签 chip 显示不变');
  const hand = ALL_PLAYERS.find((p) => p.id === 'p099');
  assert.equal(playerName(hand), `${hand.cn}（骑士 09）`, '手写时期名不变');
  assert.ok(ALL_PLAYERS.every((p) => !playerName(p).includes('（（') && !playerName(p).includes('））')), '全池名字无双层括号');
  console.log('✓ playerName 无双层括号，手写时期名与标签不变');
}
// 盲选池：只出巅峰期与新秀期，暮年推演卡不进池；各签位档位不空。
{
  const blindPool = ALL_PLAYERS.filter((p) => p.edition?.kind !== 'veteran');
  assert.equal(blindPool.length, 407, '盲选池 407 张');
  assert.equal(blindPool.filter((p) => p.edition?.kind === 'rookie').length, 198, '新秀推演卡保留可抽');
  for (const slot of DRAFT_SLOTS) {
    const avail = blindPool.filter((p) => posMatches(p, slot.pos));
    for (const [role, [lo, hi]] of Object.entries(BANDS)) {
      assert.ok(avail.filter((p) => p.salary >= lo && p.salary < hi).length >= 6,
        `${slot.label} ${role} 档过滤后仍有足够卡`);
    }
  }
  console.log('✓ 盲选池无暮年卡（407 张），各签位三档均不空');
}

// 全部球员补齐新秀/暮年推演卡：数值低于本人基础卡，卡面明确标注推演，不伪造赛季。
const generated = ALL_PLAYERS.filter((p) => p.edition?.estimated);
const baseById = Object.fromEntries(base.map((p) => [p.id, p]));
assert.equal(generated.length, 397);
for (const p of generated) {
  const b = baseById[p.personId];
  assert.ok(b, `${p.id} 必须能找回本人基础卡`);
  assert.ok(p.overall < b.overall, `${p.id} 推演卡总评应低于基础卡`);
  assert.equal(p.peak, '');
  assert.equal(p.edition.season, '');
  assert.ok(p.edition.short.includes('推演'));
  assert.ok(p.age >= 18 && p.age <= 45, `${p.id} 年龄应在真实新秀/末季范围内`);
  for (const key of ['ppg', 'rpg', 'apg', 'spg', 'bpg']) {
    assert.ok((p.stats?.[key] || 0) <= (b.stats?.[key] || 0), `${p.id} ${key} 不应高于基础卡`);
  }
}
console.log(`✓ 全部球员时期卡：202 人 × 3 张，含 ${generated.length} 张推演卡`);

// 图鉴史实只来自按赛季查得的历史记录，不覆盖模拟数据。
const { editionStatLine } = await import('../js/data/player-editions.js');
const line = (id) => editionStatLine(ALL_PLAYERS.find((p) => p.id === id));
const records = ALL_PLAYERS.map(editionStatLine);
assert.equal(records.filter((v) => v.source).length, 532);
for (const [id, editions] of Object.entries(PERSON_EDITIONS)) {
  assert.ok(editionStatLine(editions[0]).source, id + ' 经典卡缺代表赛季来源');
}
assert.deepEqual(line('p025-rookie').stats, { ppg: 28.8, rpg: 14.5, apg: 4.1, spg: null, bpg: null });
assert.equal(line('p025-rookie').season, '1969-70');
assert.deepEqual(line('p025-rookie').teams, ['MIL']);
assert.equal(ALL_PLAYERS.find((p) => p.id === 'p025-rookie').stats.ppg, 22.5, '模拟场均与真实新秀季取中点');
assert.equal(line('p026').league, 'ABA');
assert.equal(line('p026').season, '1975-76');
assert.equal(line('p191').label, '赛季场均（合计）');
assert.deepEqual(new Set(line('p191').teams), new Set(['SAC', 'SAS']));
assert.equal(line('p128-veteran').label, '模拟场均');
assert.equal(line('p128-veteran').source, undefined);
assert.equal(line('p133-veteran').season, '2025-26');
assert.deepEqual(line('p133-veteran').teams, ['LAC']);
assert.equal(line('p200').stats.ppg, 21);
assert.equal(line('p100-lakers09').stats.bpg, 0.5);
assert.equal(line('p075-magic95').stats.spg, 0.9);
assert.equal(line('p128-warriors17').stats.spg, 1.1);
assert.ok(!editionsOf('p074')[0].edition.highlights.some((s) => s.includes('最佳防守球员')));
console.log('✓ 全员赛季史实覆盖、ABA、转队合计、未记录项与模拟值边界');

// 五张真人卡校准比赛六维；盲选身价名气溢价封顶公式价 +4M。
const { overallOf } = await import('../js/sim/ratings.js');
for (const [id, attack, defense, rebound, overall, salary] of [
  ['p025-rookie', 94, 91, 96, 90.2, 31],
  ['p101-rookie', 90, 95, 96, 90, 28],
  ['p076-rookie', 89, 92, 95, 86.6, 22.5],
  ['p047-rookie', 89, 79, 82, 87.1, 28.5],
  ['p025-veteran', 87, 87, 86, 84.7, 25.5],
]) {
  const p = ALL_PLAYERS.find((card) => card.id === id);
  assert.deepEqual([p.r.off, p.r.def, p.r.reb], [attack, defense, rebound], id);
  assert.equal(p.overall, overall);
  assert.equal(Math.round(overallOf(p.r) * 10) / 10, overall);
  assert.equal(p.salary, salary);
}
assert.equal(ALL_PLAYERS.find((p) => p.id === 'p100-rookie').overall, 85.3);
console.log('✓ 五张真人时期卡的总评与盲选身价边界');

// 核对新增调校的六维、实际角色和盲选价格。
const { attackRoleOf } = await import('../js/sim/roles.js');
for (const [id, ratings, overall, salary, role] of [
  ['p096-rookie', [67, 64, 90, 61, 79, 69], 70.1, 5.5, 'creator'],
  ['p081-rookie', [79, 91, 57, 90, 83, 71], 79.7, 15, 'big'],
  ['p184-rookie', [75, 89, 62, 87, 84, 66], 77.8, 12, 'stretch'],
  ['p004-rookie', [88, 79, 95, 78, 92, 85], 85.7, 22.5, 'creator'],
  ['p002-rookie', [92, 88, 73, 97, 96, 79], 88, 28.5, 'star'],
  ['p004-veteran', [89, 80, 96, 76, 82, 95], 86.3, 22.5, 'creator'],
  ['p012-rookie', [69, 83, 72, 98, 90, 76], 78.9, 15.5, 'big'],
  ['p023-veteran', [82, 65, 66, 68, 71, 79], 72.8, 10, 'second'],
  ['p028-rookie', [77, 88, 77, 94, 67, 75], 80.3, 16, 'big'],
  ['p040-rookie', [84, 54, 66, 54, 72, 72], 68.5, 7, 'second'],
  ['p047-veteran', [89, 85, 99, 83, 88, 99], 89.8, 28.5, 'creator'],
  ['p049-rookie', [83, 92, 70, 94, 90, 78], 84.8, 22.5, 'big'],
  ['p054-rookie', [81, 87, 63, 89, 88, 73], 80.7, 15, 'big'],
  ['p082-rookie', [70, 97, 60, 95, 90, 65], 79.3, 14.5, 'big'],
  ['p083-rookie', [76, 79, 77, 83, 81, 63], 76.6, 12, 'big'],
  ['p088-rookie', [83, 69, 69, 56, 83, 77], 74.1, 10, 'second'],
  ['p101-veteran', [84, 94, 78, 92, 80, 89], 86.7, 24, 'big'],
  ['p133-rookie', [85, 80, 97, 62, 84, 85], 82.7, 18, 'creator'],
  ['p137-rookie', [82, 90, 65, 88, 74, 69], 80, 15.5, 'big'],
  ['p156-rookie', [83, 56, 63, 76, 87, 62], 71, 8.5, 'big'],
  ['p180-rookie', [82, 61, 66, 62, 79, 63], 70.1, 7, 'second'],
  ['p188-rookie', [71, 87, 58, 81, 75, 64], 73.8, 10, 'stretch'],
  ['p194-rookie', [82, 56, 61, 52, 89, 64], 68.3, 5.5, 'second'],
]) {
  const p = ALL_PLAYERS.find((card) => card.id === id);
  assert.deepEqual(['off', 'def', 'play', 'reb', 'phys', 'clutch'].map((key) => p.r[key]), ratings, id);
  assert.equal(p.overall, overall, id);
  assert.equal(Math.round(overallOf(p.r) * 10) / 10, overall, id);
  assert.equal(p.salary, salary, id);
  assert.equal(attackRoleOf(p).key, role, id);
}
console.log('✓ 新增时期卡调校的角色与盲选身价');

// 选秀：同一次选秀和已选名单里不出现同一个人的两个版本。
let picks = 0;
for (const seed of [11, 22, 33, 44, 55, 66, 77, 88]) {
  const run = newRun({ seed });
  run.phase = 'draft';
  run.system = SYSTEMS[0].id;
  for (let step = 0; step < ROSTER_SIZE; step++) {
    const hand = run.draft.hand.length ? run.draft.hand : dealHand(run, ALL_PLAYERS);
    assert.ok(hand.length > 0);
    assert.ok(hand.every((card) => ALL_PLAYERS.find((x) => x.id === card.pid)?.edition?.kind !== 'veteran'),
      '盲选手牌抽不到暮年卡');
    const persons = hand.map((card) => personIdOf(ALL_PLAYERS.find((x) => x.id === card.pid)));
    assert.equal(new Set(persons).size, persons.length, '手牌里不能有同人两版');
    let pick = -1;
    for (const [i, { price }] of hand.entries()) {
      if (draftBudget(run, price).shortfall === 0) { pick = i; break; }
    }
    assert.ok(pick >= 0, '手牌必须至少有一张买得起');
    assert.ok(pickCard(run, ALL_PLAYERS, pick).ok);
    picks++;
  }
  assert.equal(new Set(run.roster.map(personIdOf)).size, run.roster.length);
  assert.ok(run.roster.every((p) => p.edition?.kind !== 'veteran'), '盲选入队无暮年卡');
  assert.ok(run.roster.every((p) => p.age >= 18 && p.age <= 24), '盲选入队年龄 18–24');
}
console.log(`✓ 选秀同人限制（${picks} 次选人）`);

// 签约/交易：同队只留一个人，换走旧版本后可以换入新版本。
const lbj = ALL_PLAYERS.find((p) => p.id === 'p099');
const heat = ALL_PLAYERS.find((p) => p.id === 'p099-heat13');
const makeRosterRun = (seed = 909) => {
  const run = newRun({ seed });
  run.roster = [];
  run.lineup = { starters: [], bench: [] };
  run.system = SYSTEMS[0].id;
  return run;
};
const run = makeRosterRun();
assert.ok(signPlayer(run, lbj).ok);
const dupSign = signPlayer(run, heat);
assert.equal(dupSign.ok, false);
assert.match(dupSign.msg, /时期版本/);
const runAlt = makeRosterRun(910);
assert.ok(signPlayer(runAlt, heat).ok);

const leagueRun = {
  seed: 515, seasonNo: 1, roster: [{ ...lbj, price: 30, salary: 30, age: 26 }],
  retiredIds: [], cap: 200, baseCap: 200, lineup: { starters: [], bench: [] },
};
for (let i = 0; i < 5; i++) leagueRun.roster.push({ ...ALL_PLAYERS.find((p) => p.id === 'p001'), id: `filler-${i}`, cn: `填充 ${i}`, price: 1, salary: 1 });
const rosters = ensureLeagueRosters(leagueRun);
for (const list of Object.values(rosters)) {
  const persons = list.map(personIdOf);
  assert.equal(new Set(persons).size, persons.length, '同一支对手不能有同人两版');
}
const teamId = Object.keys(rosters).find((id) => rosters[id].length >= 2);
rosters[teamId].push(marketPlayer(leagueRun, heat));
const out = leagueRun.roster.find((p) => p.id?.startsWith('filler-'));
const check = evaluateTrade(leagueRun, { teamId, outIds: [out.id], inIds: [heat.id] });
assert.ok(check.reasons.some((x) => x.includes('同一个球员只能保留一个时期版本')));
console.log('✓ 同队一人一版（签约、交易、联盟名单）');

// 球星来投不推荐队内已有版本的同一个人。
const socialRun = newRun({ seed: 4242 });
socialRun.phase = 'season';
socialRun.roster = [{ ...lbj, price: 30, salary: 30 }];
socialRun.social = { followers: 10000000, feed: [], rumorReplies: {} };
const stars = marketStarFreeAgents(socialRun, []);
assert.ok(stars.every((p) => personIdOf(p) !== 'p099'), '球市不能出现队内同人版本');
assert.ok(stars.every((p) => p.edition?.kind !== 'veteran' || (p.age >= 30 && p.age <= 33)),
  '大球市暮年球星按老将年龄入市');
console.log('✓ 球星来投按人去重');
// 三处生成公式（v0.29.4）：身价溢价封顶、模拟场均取中点、卡面年龄用真实年龄。
{
  const { salaryOf } = await import('../js/sim/ratings.js');
  const { EDITION_HISTORY } = await import('../js/data/edition-history.js');
  for (const p of generated) {
    assert.ok(p.salary - salaryOf(p) <= 4.01, `${p.id} 名气溢价不应超过公式价 +4M`);
    const h = EDITION_HISTORY[p.id];
    if (h) assert.equal(p.age, h[3], `${p.id} 卡面年龄应为真实该季年龄`);
    const b = baseById[p.personId];
    for (const key of Object.keys(p.r)) {
      assert.ok(p.r[key] <= b.r[key], `${p.id} ${key} 不应高于本人巅峰`);
    }
  }
  assert.equal(ALL_PLAYERS.find((p) => p.id === 'p002-veteran').stats.ppg, 26.8, '张伯伦暮年模拟场均取中点');
  assert.equal(ALL_PLAYERS.find((p) => p.id === 'p094-rookie').age, 31, '萨博尼斯新秀卡真实年龄 31 岁');
  assert.equal(ALL_PLAYERS.find((p) => p.id === 'p048-rookie').salary, 20.5, '伯德新秀身价封顶公式价 +4M');
}
console.log('✓ 推演卡身价封顶、模拟场均中点与真实年龄');
console.log('时期版本检查全部通过');
