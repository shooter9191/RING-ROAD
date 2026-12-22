// 代码审查四项必须修的回归检查：休赛期本届签买卖、过期签、压哨绝杀归属。
// （季后赛逐场种子在 playoff-roster-seed-check 覆盖。）
import assert from 'node:assert/strict';
import { newRun, autoLineup, buildSchedule, simulateStandings } from '../js/state.js';
import { POOL } from '../js/data/players.js';
import { seasonTeams } from '../js/data/teams.js';
import { seedContracts, runOffseason } from '../js/dynasty.js';
import {
  syncDraftSlots, advanceDraft, recordDraftPick, userDraftSlot, userPicksLeft, isPickExpired,
} from '../js/sim/draft-assets.js';
import { ownedPicks, evaluateTrade, executeTrade, ensureLeagueRosters } from '../js/sim/trade-market.js';
import { almanacGameEntry } from '../js/sim/almanac.js';
import { gameNews } from '../js/sim/news.js';

function makeOffseason(seed = 2468) {
  const r = newRun({ seed });
  r.roster = POOL.slice(-8).map((p) => ({ ...p, price: p.salary }));
  r.phase = 'season'; r.season.idx = 10; r.season.record = { w: 10, l: 0 };
  autoLineup(r); buildSchedule(r); seedContracts(r);
  r.champion = true; r.season.standings = simulateStandings(r);
  return { r, off: runOffseason(r) };
}

console.log('休赛期卖掉本届签后不能再选');
{
  const { r, off } = makeOffseason();
  const slot = userDraftSlot(off);
  assert.equal(userPicksLeft(off), 2);
  const buyer = seasonTeams(r)[0].id;
  r.league.picks.find((p) => p.id === slot.assetId).owner = buyer; // 交易成交后的归属
  syncDraftSlots(r, off);
  assert.equal(userPicksLeft(off), 1, '卖掉的本届签不再算玩家的签');
  assert.equal(recordDraftPick(r, off.rookies[0]), false, '当前签位已易主，玩家不能选');
  advanceDraft(r, off);
  const log = off.draft.log.find((x) => x.round === slot.round && x.orig === slot.orig);
  assert.equal(log?.owner, buyer, '卖掉的签由新东家选人');
  assert.equal(userDraftSlot(off)?.round, 2, '推进到玩家剩余的次轮签');
  console.log('  ✓ 卖签后棋盘同步、AI 代选、玩家只剩次轮签');
}

console.log('休赛期买来的本届签能用');
{
  const { r, off } = makeOffseason();
  const future = off.draft.slots.slice(off.draft.next + 1).find((s) => s.owner !== 'me');
  r.league.picks.find((p) => p.id === future.assetId).owner = 'me'; // 交易成交后的归属
  syncDraftSlots(r, off);
  assert.equal(off.draft.slots.find((s) => s.assetId === future.assetId).owner, 'me');
  assert.equal(userPicksLeft(off), 3, '自有两签 + 买来的一签');
  let guard = 0;
  while (!off.draft.complete && guard++ < 6) {
    assert.ok(recordDraftPick(r, off.rookies[0]), '轮到玩家时能用签选人');
  }
  assert.equal(off.draft.picks.length, 3, '买来的签真的多选一人');
  assert.ok(!r.league.picks.some((p) => p.id === future.assetId), '买来的签选完消耗');
  console.log('  ✓ 买签后棋盘同步、本届多选一人、资产消耗');
}

console.log('跳过选秀后的过期签不能交易');
{
  const { r } = makeOffseason();
  r.seasonNo = 2; // 跳过选秀进入下一季，第 2 届签已过期
  const expired = { id: '2-R1-me', year: 2, round: 1, orig: 'me', owner: 'me' };
  assert.ok(isPickExpired(r, expired));
  assert.ok(!ownedPicks(r, 'me').some((p) => p.year <= 2), '交易桌不展示过期签');
  assert.ok(ownedPicks(r, 'me').every((p) => p.year > 2), '合法未来签不受影响');
  // 旧档里过期签还在资产表：成交校验必须拦截（双方都一样）。
  r.league.picks.push({ ...expired });
  const teamId = seasonTeams(r)[0].id;
  const target = ensureLeagueRosters(r)[teamId][0];
  const ev = evaluateTrade(r, { teamId, outIds: [], inIds: [target.id], outPickIds: [expired.id], inPickIds: [] });
  assert.equal(ev.ok, false);
  assert.ok(ev.reasons.some((x) => x.includes('过期')), `过期签被拦截：${ev.reasons.join('；')}`);
  const done = executeTrade(r, { teamId, outIds: [], inIds: [target.id], outPickIds: [expired.id], inPickIds: [] });
  assert.equal(done.done, false, '过期签不能换球员');
  // 对方持有过期签同样拦截。
  r.league.picks.push({ id: `2-R1-${teamId}`, year: 2, round: 1, orig: teamId, owner: teamId });
  const ev2 = evaluateTrade(r, { teamId, outIds: [r.roster[0].id], inIds: [], outPickIds: [], inPickIds: [`2-R1-${teamId}`] });
  assert.ok(ev2.reasons.some((x) => x.includes('过期')), 'AI 的过期签同样拦截');
  console.log('  ✓ 过期签不展示、双方成交校验拦截、未来签正常');
}

console.log('压哨绝杀头条归属实际出手人');
{
  const run = { team: { city: 'X', name: '队' }, seasonNo: 1, season: { gameLog: [] } };
  const shooter = { id: 'shooter', cn: '绝杀手' };
  const star = { id: 'star', cn: '全场最佳' };
  const game = {
    score: { us: 102, them: 100 }, quarters: [{ us: 102, them: 100 }],
    box: { star: { pts: 40, orb: 2, drb: 3, ast: 5 }, shooter: { pts: 8, orb: 0, drb: 1, ast: 0 } },
    rosters: { us: [star, shooter], them: [{ id: 'rival', cn: '对手前锋' }] },
    lastAttempt: { kind: 'make', q:4, clock: 0, side: 'us', pts: 2, by: 'shooter', score: { us: 102, them: 100 } },
  };
  const entry = almanacGameEntry(run, game, null, { won: true, oppName: '对手' });
  assert.equal(entry.buzzerBy.cn, '绝杀手', '出手人随 entry 落盘');
  assert.equal(entry.top.cn, '全场最佳');
  const lead = gameNews(run, { ...entry, home: true }).lead;
  assert.ok(lead.startsWith('绝杀手压哨绝杀'), `头条写实际出手人：${lead}`);
  assert.ok(!lead.includes('全场最佳压哨'), '不能拿全场最佳冒充绝杀者');
  // 对手压哨绝杀：写对手名字，不写我方最佳。
  const rivalGame = {
    ...game, score: { us: 100, them: 102 },
    lastAttempt: { kind: 'make', q:4, clock: 0, side: 'them', pts: 2, by: 'rival', score: { us: 100, them: 102 } },
  };
  const rivalEntry = almanacGameEntry(run, rivalGame, null, { won: false, oppName: '对手' });
  const rivalLead = gameNews(run, { ...rivalEntry, home: true }).lead;
  assert.ok(rivalLead.startsWith('对手前锋压哨绝杀'), `被绝杀写对手出手人：${rivalLead}`);
  // 旧档没记出手人：不点名绝杀。
  const legacy = { us: 102, them: 100, win: true, buzzer: true, oppName: '对手', home: true, quarters: [], top: { cn: '全场最佳', pts: 40, reb: 5, ast: 5 } };
  assert.ok(!gameNews(run, legacy).lead.includes('压哨绝杀'), '无出手人记录不编绝杀归属');
  console.log('  ✓ 绝杀/被绝杀都写实际出手人，旧档不编');
}

console.log('审查四项回归检查全部通过');
