// 交易助手：按位置/能力找目标，组合双方球员与选秀签；所有方案仍交给 evaluateTrade 终审。
import { seasonTeams } from '../data/teams.js';
import { withinSigningRating } from '../data/challenges.js';
import { overallOf, positionsOf } from './ratings.js';
import { playerTradeValue, pickTradeValue, tradesLeft } from './market.js';
import { publicPickMarket } from './public-pick-market.js';
import {
  AI_MARKUP, MAX_TRADE_PICKS, MAX_TRADE_PLAYERS, effectiveIncomingSalary, ensureLeagueRosters,
  evaluateTrade, ownedPicks,
} from './trade-market.js';

export const MAX_ASSIST_OVERPAY = 1.30;
const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];
const round = (n, p = 2) => Math.round(n * 10 ** p) / 10 ** p;

function combinations(list, k, start = 0, take = [], out = []) {
  if (take.length === k) { out.push(take.slice()); return out; }
  for (let i = start; i <= list.length - (k - take.length); i++) {
    take.push(list[i]); combinations(list, k, i + 1, take, out); take.pop();
  }
  return out;
}

function playerPackages(players, fixedIds = []) {
  const fixedSet = new Set(fixedIds);
  const fixed = players.filter((p) => fixedSet.has(p.id));
  const optional = players.filter((p) => !fixedSet.has(p.id));
  const out = [];
  for (let k = 0; k <= MAX_TRADE_PLAYERS - fixed.length; k++) {
    for (const extra of combinations(optional, k)) {
      const list = [...fixed, ...extra];
      out.push({
        players: list, ids: list.map((p) => p.id), count: list.length,
        value: list.reduce((sum, p) => sum + playerTradeValue(p), 0),
      });
    }
  }
  return out;
}

function pickPackages(picks, fixedIds, market) {
  const fixedSet = new Set(fixedIds);
  const fixed = picks.filter((p) => fixedSet.has(p.id));
  const optional = picks.filter((p) => !fixedSet.has(p.id));
  const out = new Map();
  const cents = new Map(picks.map(p => [p.id, Math.round(100 * pickTradeValue(p, market))]));
  for (let n = 0; n <= MAX_TRADE_PICKS - fixed.length; n++) {
    for (const extra of combinations(optional, n)) {
      const list = [...fixed, ...extra];
      const sum = list.reduce((s, p) => s + cents.get(p.id), 0);
      const roundMask = list.reduce((mask, p) => mask | p.round, 0);
      const key = `${list.length}:${roundMask}:${sum}`;
      if (!out.has(key)) out.set(key, { ids: list.map(p => p.id), count: list.length, value: sum / 100, roundMask });
    }
  }
  return [...out.values()];
}

// 已知要送出的总价时，能换回的最大签价最接近 5% 要价。二分避免签多的球队组合平方增长。
function bestFit(sorted, ceiling) {
  let lo = 0, hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sorted[mid].value <= ceiling + 1e-9) lo = mid + 1; else hi = mid;
  }
  return sorted[lo - 1];
}

/** 返回最多 limit 个可成交方案；anchors(outIds/outPickIds) 固定在方案里，其余由搜索补足。 */
export function recommendTrades(run, options = {}) {
  if (tradesLeft(run) <= 0) return [];
  const position = POSITIONS.includes(options.position) ? options.position : '';
  const minOverall = Number(options.minOverall) || 0;
  if (!position && minOverall <= 0) return [];
  const limit = Math.max(1, Math.min(3, Number(options.limit) || 3));
  const rosters = ensureLeagueRosters(run);
  const mine = (run.roster || []).filter((p) => !p.locked);
  const myPicks = ownedPicks(run, 'me');
  const wantPlayers = new Set(options.outIds || []);
  const wantPicks = new Set(options.outPickIds || []);
  const anchorPlayers = mine.filter((p) => wantPlayers.has(p.id));
  const anchorPicks = myPicks.filter((p) => wantPicks.has(p.id));
  if (anchorPlayers.length > MAX_TRADE_PLAYERS || anchorPicks.length > MAX_TRADE_PICKS) return [];

  const outPlayers = playerPackages(mine, anchorPlayers.map((p) => p.id));
  const market = publicPickMarket(run);
  const outPicks = pickPackages(myPicks, anchorPicks.map((p) => p.id), market);
  const qualifies = (p) => (!position || positionsOf(p).includes(position))
    && (!minOverall || (p.overall ?? overallOf(p.r)) + 1e-9 >= minOverall);
  const bestByTarget = new Map();

  for (const team of seasonTeams(run)) {
    const theirRoster = (rosters[team.id] || []).filter(p => withinSigningRating(run, p));
    const theirPicks = ownedPicks(run, team.id);
    const incomingPackages = playerPackages(theirRoster).filter((pkg) => pkg.count > 0 && pkg.players.some(qualifies));
    if (!incomingPackages.length) continue;
    const incomingPicks = pickPackages(theirPicks, [], market);
    const offersByMask = [0, 1, 2, 3].map(mask => incomingPicks.filter(p => !(p.roundMask & mask))
      .sort((a, b) => a.value - b.value || b.count - a.count));
    for (const incoming of incomingPackages) {
      const targets = incoming.players.filter(qualifies).sort((a, b) =>
        playerTradeValue(b) - playerTradeValue(a) || String(a.id).localeCompare(String(b.id)));
      const target = targets[0];
      const key = `${team.id}:${target.id}`;
      const incomingRaw = effectiveIncomingSalary(run, incoming.players);
      for (const outgoing of outPlayers) {
        // 没锚定我方球员时只找升级目标，不拿自家更高能力的球星去换低一档的角色球员。
        if (!anchorPlayers.length && outgoing.players.some((p) => (p.overall ?? overallOf(p.r)) > target.overall + 1e-9)) continue;
        const newCount = (run.roster?.length || 0) - outgoing.count + incoming.count;
        if (newCount > 8 || newCount < 5) continue;
        const incomingSalary = Math.round(incomingRaw * 10) / 10;
        const outgoingSalary = Math.round(outgoing.players.reduce((sum, p) => sum + (p.price ?? p.salary ?? 0), 0) * 10) / 10;
        const delta = Math.round((incomingSalary - outgoingSalary) * 10) / 10;
        if (Math.round(((run.cap || 0) - delta) * 10) / 10 < 0) continue;
        for (const give of outPicks) {
          if (!(outgoing.count + give.count)) continue;
          const outValue = outgoing.value + give.value;
          // 助手不在报价两侧堆同轮签；玩家仍可在交易桌自行议价。
          const take = bestFit(offersByMask[give.roundMask], outValue / AI_MARKUP - incoming.value);
          if (take) {
            const inValue = incoming.value + take.value;
            const ask = inValue * AI_MARKUP;
            if (outValue + 1e-9 < ask) continue;
            if (outValue > inValue * MAX_ASSIST_OVERPAY + 1e-9) continue;
            const premium = outValue / ask - 1;
            const addedPlayers = outgoing.count - anchorPlayers.length;
            const addedPicks = give.count - anchorPicks.length;
            // 同价位优先给还有成长空间的年轻人；年龄偏好权重很小，不牺牲配平质量。
            const agePenalty = Math.max(0, Number(target.age) - 18) * 0.004;
            const score = premium + agePenalty + addedPlayers * 0.045 + addedPicks * 0.007 + Math.max(0, incoming.count - 1) * 0.003;
            if (bestByTarget.has(key) && bestByTarget.get(key).score <= score) continue;
            bestByTarget.set(key, {
              score, teamId: team.id, teamName: team.name, teamColor: team.color,
              targetId: target.id, targetName: target.cn,
              targetOvr: round(target.overall ?? overallOf(target.r), 1),
              targetAge: target.age ?? 0, targetPositions: positionsOf(target),
              outIds: outgoing.ids, inIds: incoming.ids, outPickIds: give.ids, inPickIds: take.ids,
              extraOutPlayers: addedPlayers, extraOutPicks: addedPicks, extraInPlayers: incoming.count - 1,
              extraInPicks: take.count, premiumPct: round(premium * 100, 1),
            });
          }
        }
      }
    }
  }

  const legal = [];
  for (const p of bestByTarget.values()) {
    const proposal = { teamId: p.teamId, outIds: p.outIds, inIds: p.inIds, outPickIds: p.outPickIds, inPickIds: p.inPickIds };
    const ev = evaluateTrade(run, proposal);
    if (!ev.ok || !ev.accepted || ev.outValue > ev.inValue * MAX_ASSIST_OVERPAY + 0.011) continue;
    legal.push({ ...p, outValue: ev.outValue, inValue: ev.inValue, ask: ev.ask, left: ev.left, growthYears: Math.max(0, 27 - p.targetAge) });
  }
  const byScore = (a, b) => a.score - b.score || b.targetOvr - a.targetOvr || a.teamId.localeCompare(b.teamId) || a.targetId.localeCompare(b.targetId);
  legal.sort(byScore);
  const chosen = [];
  const add = (plan, tag) => {
    if (!plan || chosen.length >= limit || chosen.some((p) => p.targetId === plan.targetId)) return;
    chosen.push({ ...plan, tag });
  };
  add(legal[0], '最省筹码');
  add(legal.slice().sort((a, b) => b.targetOvr - a.targetOvr || byScore(a, b))[0], '能力最高');
  add(legal.slice().sort((a, b) => a.targetAge - b.targetAge || b.targetOvr - a.targetOvr || byScore(a, b))[0], '最年轻');
  for (const p of legal) { if (chosen.length >= limit) break; add(p, '均衡备选'); }
  return chosen.map(({ score, ...p }) => p);
}
