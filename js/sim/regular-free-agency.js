import {usesOfficialMarket,availableToSign} from './official-market.js';
import {publicFreeAgents} from './ai-contract-ledger.js';
// 常规赛交易少人时，从固定的赛季补签池补齐；不用休赛期状态，也不花交易次数。
import { makeFreeAgents, makeWalkOn } from '../data/rookies.js';
import { isRankedRun, withinSigningRating } from '../data/challenges.js';
import { personIdOf } from '../data/player-editions.js';
import { ROSTER_SIZE } from '../state.js';
import { marketMul, signPlayer } from '../dynasty.js';
import { marketDiscount } from './social.js';
import { realRookieFreeAgents } from './real-rookie-draft.js';

const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];
export function regularRosterMissing(run) {
  return run?.phase === 'season' && isRankedRun(run) ? Math.max(0, ROSTER_SIZE - (run.roster?.length || 0)) : 0;
}

export function regularFreeAgents(run) {
  if (!regularRosterMissing(run)) return [];
  const official=usesOfficialMarket(run);
  const taken = new Set([
    ...(run.roster || []).map(personIdOf),
    ...(run.retiredIds || []),
    ...Object.values(official?{}:run.league?.aiRosters || {}).flat().map(personIdOf),
  ]);
  // 季中与休赛期两批人分开，老档、读档和切页面不会重抽。
  const season = run.seasonNo || 1;
  const pool = makeFreeAgents({ ...run, seed: (run.seed ^ 0x78164401) >>> 0, virtualNameMap: {} }, 6)
    .map((p, i) => ({ ...p, id: `regfa-${season}-${i}`, en: `Season ${season} Free Agent ${i + 1}` }));
  return [...(official?publicFreeAgents(run):realRookieFreeAgents(run)), ...pool.filter((p) => !run.virtualNameMap?.[p.cn])]
    .filter((p) => (!official||availableToSign(run,p))&&!taken.has(personIdOf(p)) && withinSigningRating(run, p));
}

export function regularFreeAgentPrice(run, p) {
  return Math.round(p.salary * marketMul(run) * (1 - marketDiscount(run)) * 2) / 2;
}

export function signRegularFreeAgent(run, id) {
  const p = regularFreeAgents(run).find((entry) => entry.id === id);
  if (!p) return { ok: false, msg: '球员已不在自由市场，或名单已满' };
  const res = signPlayer(run, p);
  if (res.ok && !p.realRookie) (run.virtualNameMap ||= {})[p.cn] = 1;
  return res;
}

export function signRegularWalkOn(run, pos) {
  if (!regularRosterMissing(run) || !POSITIONS.includes(pos)) return { ok: false, msg: '名单已满，或位置无效' };
  return signPlayer(run, makeWalkOn(run, pos));
}
