// 球员时期版本：数据分组、性格稳定、同队同人限制与市场/选秀隔离。
import assert from 'node:assert/strict';
import { POOL } from '../js/data/players.js';
import {
  ALL_PLAYERS, PERSON_EDITIONS, editionsOf, personIdOf, playerName, editionShort,
} from '../js/data/player-editions.js';
import { personalityOf } from '../js/data/personalities.js';
import { newRun, dealHand, pickCard, ROSTER_SIZE } from '../js/state.js';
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
    assert.ok(playerName(p).includes(`（${editionShort(p)}）`));
  }
}
console.log('✓ 时期版本分组、名字与性格稳定');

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
  assert.ok(p.age >= 19 && p.age <= 40);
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
assert.equal(ALL_PLAYERS.find((p) => p.id === 'p025-rookie').stats.ppg, 16.2);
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

// 选秀：同一次选秀和已选名单里不出现同一个人的两个版本。
let picks = 0;
for (const seed of [11, 22, 33, 44, 55, 66, 77, 88]) {
  const run = newRun({ seed });
  run.phase = 'draft';
  run.system = SYSTEMS[0].id;
  for (let step = 0; step < ROSTER_SIZE; step++) {
    const hand = run.draft.hand.length ? run.draft.hand : dealHand(run, ALL_PLAYERS);
    assert.ok(hand.length > 0);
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
console.log('✓ 球星来投按人去重');
console.log('时期版本检查全部通过');
