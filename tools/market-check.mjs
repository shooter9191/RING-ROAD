// 2026-12 市场改版回归：CSV 数值、年轻池年龄、位置惩罚、多球员交易、选秀资产。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { POOL } from '../js/data/players.js';
import { ALL_BY_ID, ALL_PLAYERS } from '../js/data/player-editions.js';
import { newRun, buildSchedule, autoLineup, simulateStandings } from '../js/state.js';
import { seedContracts, runOffseason, signPlayer, startNextSeason } from '../js/dynasty.js';
import { makeFreeAgents, makeRookieClass } from '../js/data/rookies.js';
import { fitFactor, lineupAssessment, overallOf } from '../js/sim/ratings.js';
import {
  youngAgeOf, veteranAgeOf, marketAgeOf, entryAgeOf, repairVeteranAges, growthYears, playerTradeValue, pickTradeValue,
  ensureTrades, spendTrade, tradesLeft, tradeLimitReached, TRADE_LIMIT, repairInitialContracts,
} from '../js/sim/market.js';
import {
  ensureLeagueRosters, buildOffers, evaluateTrade, executeTrade, ownedPicks, marketPlayer, AI_MARKUP,
} from '../js/sim/trade-market.js';
import {
  ensurePickAssets, draftOrder, initDraftState, advanceDraft, userDraftSlot, userPicksLeft, recordDraftPick,
} from '../js/sim/draft-assets.js';

console.log('CSV 数值');
{
  const csv = readFileSync(new URL('../data/raw/ranking-2026-12.csv', import.meta.url), 'utf8').replace(/^\uFEFF/, '');
  const rows = csv.split(/\r?\n/).filter(Boolean).slice(1).map((line) => {
    const out = []; let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
      else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
    }
    out.push(cur); return out;
  });
  assert.equal(POOL.length, 202);
  for (const r of rows) {
    const p = POOL.find((x) => x.en.toLowerCase() === r[2].trim().toLowerCase());
    assert.ok(p, `找不到 ${r[2]}`);
    const vals = r[13].split('/').map(Number);
    assert.deepEqual(['off', 'def', 'play', 'reb', 'phys', 'clutch'].map((k) => p.r[k]), vals, `${p.cn} 六维`);
    assert.ok(Math.abs(p.overall - Number(r[7])) <= 0.06, `${p.cn} 总评`);
    assert.ok(Math.abs(overallOf(p.r) - p.overall) < 0.06, `${p.cn} 总评与六维一致`);
  }
  const rank = POOL.slice().sort((a, b) => b.overall - a.overall);
  assert.deepEqual(rank.slice(0, 5).map((p) => p.cn), ['迈克尔·乔丹', '勒布朗·詹姆斯', '卡里姆·阿卜杜尔·贾巴尔', '比尔·拉塞尔', '埃尔文·约翰逊']);
  assert.ok(rank[0].salary >= 30, '重排后顶薪跟着总评走');
  console.log('  ✓ 202 人六维、总评、身价与 CSV 一致');
}

console.log('年龄与成长');
{
  assert.ok(youngAgeOf({ overall: 96 }) <= 24);
  assert.ok(youngAgeOf({ overall: 69.5 }) < youngAgeOf({ overall: 80 }));
  assert.ok(youngAgeOf({ overall: 80 }) < youngAgeOf({ overall: 96 }));
  assert.equal(growthYears(24), 3, '24 岁入队仍有 3 个成长年');
  assert.equal(growthYears(30), 0);
  const r = newRun({ seed: 7 });
  assert.ok(makeFreeAgents(r, 20).every((p) => p.age >= 18 && p.age <= 24));
  assert.ok(makeRookieClass(r, 20).every((p) => p.age <= 22));
  const seed = newRun({ seed: 9 });
  seed.roster = structuredClone(POOL.slice(0, 8)).map((p) => ({ ...p, price: p.salary }));
  autoLineup(seed); buildSchedule(seed); seedContracts(seed);
  assert.ok(seed.roster.every((p) => p.age <= 24), '盲选得到的年轻人封顶 24 岁');
  assert.ok(seed.roster.some((p) => p.age === 24) && seed.roster.some((p) => p.age < 24), '高能力接近上限，低能力更年轻');
  const robinson = ALL_BY_ID['p076-rookie'];
  const kareem = ALL_BY_ID['p025-veteran'];
  for (const p of [robinson, kareem, ALL_BY_ID['p004-rookie']]) {
    const age = marketAgeOf(p);
    const kind = p.edition.kind;
    assert.ok(kind === 'rookie' ? age >= 18 && age <= 24 : age >= 30 && age <= 33,
      `${p.id} 的交易年龄应由时期确定，实际为 ${age}`);
    for (const overall of [74, 84.9, 85, 95]) {
      assert.equal(marketAgeOf({ ...p, overall }), age, `${p.id} 不随总评跨档跳年龄`);
    }
    const offered = marketPlayer(seed, p);
    assert.equal(offered.age, age, '实际交易名单使用相同的年龄');
    assert.equal(offered.contract, kind === 'rookie' ? 3 : 2);
  }
  const savedMarketPlayer = { ...marketPlayer(seed, robinson), age: 27 };
  const another = ALL_BY_ID['p004-rookie'];
  const savedRosterPlayer = { ...another, r: { ...another.r }, age: 28, price: 10, contract: 2 };
  const savedRun = newRun({ seed: 39 });
  savedRun.roster = [savedRosterPlayer];
  seedContracts(savedRun);
  const savedRosters = ensureLeagueRosters(savedRun);
  // 旧档年龄测试必须用独立筹码，不能人为把玩家持有的同一卡复制到 AI。
  const savedTeam = Object.keys(savedRosters).find((id) => savedRosters[id].some((p) => p.id === robinson.id));
  assert.ok(savedTeam);
  savedRosters[savedTeam] = savedRosters[savedTeam].map((p) => p.id === robinson.id ? savedMarketPlayer : p);
  assert.equal(savedRun.roster[0].age, 28, '已签入的旧档球员年龄不重算');
  assert.ok(Object.values(ensureLeagueRosters(savedRun)).flat().some((p) => p === savedMarketPlayer && p.age === 27),
    '旧档已存在的对手名单不按新规则重算年龄');
  const rosters = ensureLeagueRosters(seed);
  const listed = Object.values(rosters).flat();
  assert.ok(listed.every((p) => p.age <= 24 || (p.age >= 30 && (p.edition?.kind === 'veteran' || (p.edition?.kind !== 'rookie' && p.overall >= 85)))));
  assert.ok(listed.some((p) => p.overall >= 85 && p.age >= 30), '交易核心里有三十多岁即战力');
  assert.ok(listed.filter((p) => p.age <= 24).every((p) => marketAgeOf(p) === p.age));
  const vet = listed.find((p) => p.overall >= 85 && !p.edition?.kind);
  assert.equal(marketAgeOf(vet), veteranAgeOf(vet));
  console.log('  ✓ 盲选/新秀/自由市场 ≤24 岁；低能力更年轻；有时期标签按时期；未标记的 85+ 交易老将仍 30–33 岁');
  // 入队赋龄 entryAgeOf：暮年 30–33 不涨球、新秀 18–24、经典/手写逐人与 youngAgeOf 一致。
  for (const p of ALL_PLAYERS) {
    const age = entryAgeOf(p);
    if (p.edition?.kind === 'veteran') {
      assert.equal(age, veteranAgeOf(p), `${p.id} 暮年入队年龄`);
      assert.ok(age >= 30 && age <= 33 && growthYears(age) === 0, `${p.id} 暮年入队不涨球`);
    } else if (p.edition?.kind === 'rookie') {
      assert.ok(age >= 18 && age <= 24, `${p.id} 新秀入队年龄 ${age}`);
    } else {
      assert.equal(age, youngAgeOf(p), `${p.id} 经典/手写入队年龄与旧口径逐人一致`);
    }
  }
  // seedContracts 给无年龄的暮年/新秀/经典卡赋龄。
  const seedAge = newRun({ seed: 21 });
  seedAge.roster = [ALL_BY_ID['p025-veteran'], ALL_BY_ID['p076-rookie'], ALL_BY_ID['p099']]
    .map((p) => ({ ...p, r: { ...p.r }, price: p.salary }));
  for (const p of seedAge.roster) delete p.age;
  autoLineup(seedAge); buildSchedule(seedAge); seedContracts(seedAge);
  assert.ok(seedAge.roster[0].age >= 30 && seedAge.roster[0].age <= 33, '种子合同暮年卡老将年龄');
  assert.ok(seedAge.roster[1].age >= 18 && seedAge.roster[1].age <= 24, '种子合同新秀卡年轻年龄');
  assert.equal(seedAge.roster[2].age, youngAgeOf(ALL_BY_ID['p099']), '种子合同经典卡年龄不变');
  // 存量迁移：年轻暮年卡修正且幂等，经典/新秀/合同不动，自由市场一并修。
  const legacy = newRun({ seed: 22 });
  legacy.roster = [
    { ...ALL_BY_ID['p025-veteran'], age: 22, contract: 2, price: 20 },
    { ...ALL_BY_ID['p099'], age: 22, contract: 3, price: 25 },
    { ...ALL_BY_ID['p076-rookie'], age: 21, contract: 3, price: 10 },
    { id: 'p001-veteran', cn: '无标记旧暮年', age: 23, contract: 1, price: 5 },
  ];
  legacy.offseason = { fa: [{ ...ALL_BY_ID['p004-veteran'], age: 21 }] };
  assert.equal(repairVeteranAges(legacy), true, '年轻暮年卡被修正');
  assert.equal(legacy.roster[0].age, veteranAgeOf(ALL_BY_ID['p025-veteran']));
  assert.equal(legacy.roster[0].contract, 2, '迁移不动合同');
  assert.equal(legacy.roster[1].age, 22, '迁移不动经典卡');
  assert.equal(legacy.roster[2].age, 21, '迁移不动新秀卡');
  assert.ok(legacy.roster[3].age >= 30 && legacy.roster[3].age <= 33, '无 kind 旧档暮年卡按后缀修正');
  assert.ok(legacy.offseason.fa[0].age >= 30, '自由市场年轻暮年卡一并修正');
  assert.equal(repairVeteranAges(legacy), false, '迁移幂等，第二次不改');
  console.log('  ✓ entryAgeOf 时期赋龄、经典逐人不变、存量年轻暮年卡迁移幂等');
}

console.log('盲选合同与第二季续约');
{
  // 盲选时已经写入了年龄；seedContracts 仍必须补发 2–4 年合同，不能因为年龄已存在就跳过。
  const r = newRun({ seed: 31415 });
  r.roster = POOL.slice(-8).map((p, i) => ({ ...p, r: { ...p.r }, price: p.salary, age: youngAgeOf(p), pickRound: i + 1 }));
  autoLineup(r); buildSchedule(r); seedContracts(r);
  assert.ok(r.roster.every((p) => Number.isInteger(p.contract) && p.contract >= 2 && p.contract <= 4), '盲选八人都拿到 2–4 年合同');
  const before = r.roster.map((p) => p.contract);
  r.phase = 'season'; r.season.idx = 10; r.season.record = { w: 7, l: 3 }; r.champion = false;
  r.season.standings = simulateStandings(r);
  const off = runOffseason(r);
  assert.equal(off.expiring.length, 0, '打完第一季，没有盲选新人立刻到期');
  assert.deepEqual(r.roster.map((p) => p.contract), before.map((n) => n - 1));
  assert.ok(r.roster.every((p) => p.contract >= 1), '第二季至少还剩 1 年合同');

  // 模拟线上短暂版本留下的存档：合同 0 且有到期报价；读档时自动补回，不用重新续约。
  const saved = r.roster.slice();
  for (const p of r.roster) { p.contract = 0; p.resignPrice = 25; off.expiring.push(p.id); }
  assert.equal(repairInitialContracts(r), true);
  assert.equal(off.expiring.length, 0, '坏档里的 8 份假到期被修复');
  assert.ok(r.roster.every((p) => p.contract >= 1 && p.resignPrice == null));
  assert.deepEqual(r.roster.map((p) => p.contract), saved.map((p, i) => before[i] - 1), '按原选秀顺序恢复应有剩余年限');
  assert.equal(repairInitialContracts(r), false, '已修复的档不重复改合同');
  console.log('  ✓ 盲选 8 人都有 2–4 年合同，第一季结束不强制续约；受影响旧档自动修复');
}

console.log('位置惩罚与提示');
{
  assert.ok(fitFactor('C', 'PG') <= 0.5);
  assert.ok(fitFactor('SG', 'PG') < 1 && fitFactor('SG', 'PG') >= 0.9);
  assert.ok(fitFactor('C', 'SF') < fitFactor('C', 'PF'));
  const r = newRun({ seed: 12 });
  const centers = POOL.filter((p) => p.pos === 'C').slice(0, 5).map((p) => ({ ...p, price: p.salary, age: youngAgeOf(p) }));
  r.roster = [...centers, ...POOL.filter((p) => p.pos === 'PG').slice(0, 3).map((p) => ({ ...p, price: p.salary, age: youngAgeOf(p) }))];
  r.lineup.starters = centers.map((p) => p.id);
  r.lineup.bench = r.roster.slice(5).map((p) => p.id);
  const fit = lineupAssessment(r);
  assert.ok(['PG', 'SG', 'SF'].every((x) => fit.needs.includes(x)), '五中锋提示缺控卫/分卫/小前');
  assert.equal(fit.needs.includes('C'), false);
  assert.ok(fit.slots.find((s) => s.slot === 'PG').fit <= 0.5);
  console.log('  ✓ 五中锋提示补 PG/SG/SF，错位惩罚明显加重');
}

console.log('交易估值、多球员与次数');
{
  // 80 岁值 21 的年轻人换 30 岁的 85：不加东西不够；32 岁的老将已用年龄折价。
  const young80 = playerTradeValue({ overall: 80, age: 21 });
  const old85 = playerTradeValue({ overall: 85, age: 30 });
  assert.ok(young80 < old85 * AI_MARKUP, '80 换 30 岁 85 不能白拿');
  assert.ok(young80 + pickTradeValue({ round: 2 }) >= old85 * AI_MARKUP, '补一个次轮签能补上差价');
  assert.ok(young80 >= playerTradeValue({ overall: 85, age: 32 }) * AI_MARKUP, '32 岁即战力用年龄换现在，价值已折算');
  const pure = { ...POOL[0], overall: 85, age: 24 };
  assert.ok(playerTradeValue(pure) > playerTradeValue({ overall: 85, age: 32 }), '同能力年轻人价值更高');

  const r = newRun({ seed: 424242 });
  r.phase = 'season'; r.season.idx = 5; r.season.record = { w: 4, l: 1 }; r.cap = 140;
  const target80 = POOL.find((p) => p.overall >= 80 && p.overall < 81);
  r.roster = [target80, ...POOL.filter((p) => p.id !== target80.id).slice(0, 7)].map((p) => ({ ...p, price: p.salary }));
  autoLineup(r); buildSchedule(r); seedContracts(r);
  const rosters = ensureLeagueRosters(r);
  const offers = buildOffers(r);
  assert.ok(offers.length >= 1 && offers.length <= 3);
  for (const o of offers) {
    const ev = evaluateTrade(r, { teamId: o.fromId, outIds: o.giveIds, inIds: o.getIds, outPickIds: [], inPickIds: [] });
    assert.ok(ev.accepted, '快捷报价必须过同一套 AI 估值');
    assert.ok(ev.outValue <= ev.inValue * 1.30, '快捷报价不能明显宰玩家');
  }
  // 自建 2 换 1：两名球员 + 自己的次轮签，换对方一名球员 + 对方次轮签。
  const mySecond = ownedPicks(r, 'me').find((p) => p.round === 2);
  let proposal = null, found = null;
  outer: for (const [teamId, list] of Object.entries(rosters)) {
    const theirSecond = ownedPicks(r, teamId).find((p) => p.round === 2);
    for (let i = 0; i < r.roster.length; i++) for (let j = i + 1; j < r.roster.length; j++) {
      for (const p of list) {
        const cand = { teamId, outIds: [r.roster[i].id, r.roster[j].id], inIds: [p.id], outPickIds: [mySecond.id], inPickIds: [theirSecond.id] };
        const ev = evaluateTrade(r, cand);
        if (ev.ok && ev.accepted) { proposal = cand; found = ev; break outer; }
      }
    }
  }
  assert.ok(proposal && found, '可自建多球员+双向选秀签报价');
  assert.equal(found.outPlayers.length, 2);
  assert.equal(found.inPlayers.length, 1);
  const beforeCount = r.roster.length, beforePicks = r.league.picks.length;
  const chosen = found.inPlayers[0], gave = found.outPlayers.map((p) => p.id);
  const result = executeTrade(r, proposal);
  assert.equal(result.done, true);
  assert.equal(r.trades.count, 1);
  assert.equal(tradesLeft(r), 2);
  assert.equal(r.roster.length, beforeCount - 2 + 1);
  assert.ok(r.roster.some((p) => p.id === chosen.id));
  assert.ok(gave.every((id) => !r.roster.some((p) => p.id === id)));
  assert.ok(gave.every((id) => rosters[proposal.teamId].some((p) => p.id === id)), '送出的人去了对方名单');
  assert.equal(r.league.picks.length, beforePicks);
  assert.equal(r.league.picks.find((p) => p.id === mySecond.id).owner, proposal.teamId);
  assert.equal(r.league.picks.find((p) => p.id === proposal.inPickIds[0]).owner, 'me');
  assert.ok(r.trades.history.length === 1 && r.trades.history[0].outIds.length === 2);
  spendTrade(r, ['x']); spendTrade(r, ['y']);
  assert.equal(tradeLimitReached(r), true);
  assert.equal(tradesLeft(r), 0);
  assert.equal(ensureTrades(r).count, TRADE_LIMIT);
  // 旧档只有 done:true：折成已用 1 次，不沿用旧一口价。
  const legacy = { trades: { done: true, offers: [{ id: 'old', giveId: 'a', getPid: 'b' }], bought: ['b'] } };
  const t = ensureTrades(legacy);
  assert.equal(t.count, 1); assert.equal(t.done, false); assert.deepEqual(t.offers, []);
  console.log('  ✓ 自建 2 换 1 + 双向选秀签成交；全季 3 笔额度；旧档可迁移');
}

console.log('选秀资产与乐透');
{
  const r = newRun({ seed: 11 });
  seedContracts(r);
  ensurePickAssets(r);
  assert.equal(r.league.picks.length, 64, '16 队 × 2 轮 × 未来 2 年');
  assert.equal(r.league.picks.filter((p) => p.year === 2).length, 32);
  assert.equal(r.league.picks.filter((p) => p.year === 3).length, 32);
  assert.equal(new Set(r.league.picks.map((p) => p.id)).size, 64);
  const ids = ['me', ...Array.from({ length: 15 }, (_, i) => 't' + i)];
  const rows = ids.map((id, i) => ({ id, seed: i + 1 }));
  const fake = (seed, champion = false) => ({ seed, seasonNo: 1, champion, team: {}, season: { standings: rows } });
  const a = draftOrder(fake(31)), b = draftOrder(fake(31));
  assert.deepEqual(a, b, '同种子重进不刷签位');
  assert.equal(new Set(a).size, 16);
  assert.ok(a.slice(0, 4).every((id) => rows.find((x) => x.id === id).seed >= 9), '前四签只给非季后赛八队');
  assert.equal(draftOrder(fake(31, true)).at(-1), 'me', '冠军最后选');
  let worstTop4 = 0, bestLotteryTop4 = 0;
  for (let s = 1; s <= 600; s++) {
    const order = draftOrder(fake(s));
    if (order.slice(0, 4).includes('t14')) worstTop4++; // seed16 最差
    if (order.slice(0, 4).includes('t7')) bestLotteryTop4++; // seed9 非季后赛最好
  }
  assert.ok(worstTop4 > bestLotteryTop4 * 2, `最差队进前四 ${worstTop4} vs 乐透区最好 ${bestLotteryTop4}`);
  assert.equal(rows.length, 16);
  console.log(`  ✓ 未来两年 64 签稳定可复用；600 次模拟：最差队前四 ${worstTop4} 次，非季后赛最好 ${bestLotteryTop4} 次`);
}

console.log('完整 AI 选秀与玩家顺位');
{
  const r = newRun({ seed: 2468 });
  r.roster = POOL.slice(-8).map((p) => ({ ...p, price: p.salary }));
  r.phase = 'season'; r.season.idx = 10; r.season.record = { w: 10, l: 0 };
  autoLineup(r); buildSchedule(r); seedContracts(r);
  r.champion = true; r.season.standings = simulateStandings(r);
  const off = runOffseason(r);
  const d = off.draft;
  assert.ok(d && d.slots.length === 32);
  assert.equal(userPicksLeft(off), 2);
  assert.equal(d.log.length, 15, '冠军首轮最后选：前面 15 个 AI 签先走完');
  assert.equal(new Set(d.log.map((x) => x.playerId)).size, 15);
  assert.equal(userDraftSlot(off).assetId, '2-R1-me');
  const beforeTop = off.rookies[0];
  const firstPick = off.rookies[0];
  const res = signPlayer(r, firstPick, { rookie: true, replace: true });
  assert.ok(res.ok, res.msg);
  assert.equal(userPicksLeft(off), 1);
  assert.equal(d.picks.length, 1);
  assert.equal(d.log.length, 31, '首轮选完继续走次轮 AI 签，直到再次轮到玩家');
  assert.equal(userDraftSlot(off).round, 2);
  assert.ok(!r.league.picks.some((p) => p.assetId === d.picks[0]));
  const next = off.rookies[0];
  assert.ok(signPlayer(r, next, { rookie: true, replace: true }).ok);
  assert.equal(userPicksLeft(off), 0);
  assert.equal(d.complete, true);
  assert.equal(d.log.length, 32);
  assert.equal(new Set(d.log.map((x) => x.playerId)).size, 32);
  assert.equal(off.rookies.length, 0);
  assert.equal(off.fa.filter((p) => p.undrafted).length, 8, '落选新秀回到自由市场');
  assert.equal(r.league.picks.filter((p) => p.year === 2).length, 0, '本届 32 签全部消耗');
  assert.equal(r.league.picks.filter((p) => p.year === 3).length, 32, '未来资产保留');
  startNextSeason(r);
  assert.equal(r.league.picks.filter((p) => p.year === 4).length, 32, '下一季补上新的未来年份');
  assert.equal(r.trades.count, 0, '新赛季恢复 3 笔交易额度');
  assert.ok(beforeTop && next);
  console.log('  ✓ 冠军首轮第16签，AI 先选完 15 人再轮到玩家；两轮签位按归属消耗，下一季补新签并重置交易额度');
}

console.log('交易买来的选秀签真的能多选人');
{
  const r = newRun({ seed: 12321 });
  r.roster = POOL.slice(-8).map((p) => ({ ...p, price: p.salary }));
  r.phase = 'season'; r.season.idx = 10; r.season.record = { w: 5, l: 5 };
  autoLineup(r); buildSchedule(r); seedContracts(r);
  const imported = r.league.picks.find((p) => p.year === 2 && p.round === 1 && p.orig !== 'me');
  imported.owner = 'me';
  r.champion = false; r.season.standings = simulateStandings(r);
  const off = runOffseason(r);
  assert.equal(userPicksLeft(off), 3, '自有首轮+次轮+交易得到的一支首轮');
  assert.ok(off.draft.slots.filter((s) => s.owner === 'me').some((s) => s.orig === imported.orig));
  let guard = 0;
  while (userPicksLeft(off) > 0 && guard++ < 5) {
    r.cap = 300;
    assert.ok(signPlayer(r, off.rookies[0], { rookie: true, replace: true }).ok);
  }
  assert.equal(off.draft.picks.length, 3);
  assert.equal(off.draft.complete, true);
  assert.equal(off.draft.log.length, 32);
  assert.ok(!r.league.picks.some((p) => p.id === imported.id), '买来的签选完就消耗');
  console.log('  ✓ 多买一支签，选秀夜多选一人');
}

console.log('市场改版检查全部通过');
