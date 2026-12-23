import {usesOfficialMarket,isOfficialDraftable,recordOfficialAIPick} from './official-market.js';
// 选秀资产：每队持有未来两届的首轮、次轮签；签位可随交易换东家，选秀夜按归属消耗。
import { rng } from '../ui/dom.js';
import { seasonTeams, findTeam } from '../data/teams.js';
import { lastPlayableSeason, isRankedRun } from '../data/challenges.js';
import { settleDraftFollowups } from './draft-followups.js';
import { pickDraftCandidate, setRookieRights } from './real-rookie-draft.js';

export const DRAFT_YEARS_AHEAD = 2;
export const PICK_ROUNDS = [1, 2];

export function leagueTeamIds(run) {
  return ['me', ...seasonTeams(run).map((t) => t.id)];
}

export function teamNameOf(run, id) {
  if (id === 'me') return `${run.team?.city || ''}${run.team?.name || '我的球队'}`;
  return findTeam(id)?.name || id;
}

/** 已过期或已消耗（旧档可能还留着重复资产）的签，不得再交易或使用。 */
export function isPickExpired(run, pick) {
  if (!pick) return false;
  if (pick.year <= (run.seasonNo || 1) || pick.year > lastPlayableSeason(run)) return true;
  const draft = run.offseason?.draft;
  if (draft?.year !== pick.year || !Array.isArray(draft.slots)) return false;
  if (draft.complete) return true;
  return !draft.slots.slice(draft.next || 0).some((s) => s.assetId === pick.id);
}

/** 确保每队持有截至 throughSeason 的未来两届选秀签；已有的签（含已交易的归属）不动，过期签清掉。 */
export function ensurePickAssets(run, throughSeason = null) {
  const league = run.league || (run.league = {});
  if (!Array.isArray(league.picks)) league.picks = [];
  league.picks = league.picks.filter((p) => !isPickExpired(run, p));
  const season = run.seasonNo || 1;
  const through = Math.min(throughSeason ?? season + DRAFT_YEARS_AHEAD, lastPlayableSeason(run));
  for (let year = season + 1; year <= through; year++) {
    // 本届棋盘建好后，资产只会消耗或转手，不能再按原归属补发。
    if (run.offseason?.draft?.year === year && Array.isArray(run.offseason.draft.slots)) continue;
    for (const round of PICK_ROUNDS) {
      for (const team of leagueTeamIds(run)) {
        const id = `${year}-R${round}-${team}`;
        if (!league.picks.some((p) => p.id === id)) {
          league.picks.push({ id, year, round, orig: team, owner: team });
        }
      }
    }
  }
  return league.picks;
}

export function picksOwnedBy(run, owner, year = null) {
  const picks = run.league?.picks || [];
  return picks.filter((p) => p.owner === owner && !isPickExpired(run, p) && (year == null || p.year === year))
    .sort((a, b) => a.year - b.year || a.round - b.round || String(a.orig).localeCompare(String(b.orig)));
}

export function pickLabel(run, pick) {
  const via = pick.orig === pick.owner ? '' : ` · 原属${teamNameOf(run, pick.orig)}`;
  return `第 ${pick.year} 季选秀 · ${pick.round === 1 ? '首轮' : '次轮'}签${via}`;
}

const LOTTERY_WEIGHTS = [14, 14, 14, 12.5, 10.5, 8, 6.5, 4];
const LOTTERY_REVEALS = 4;
const lotteryRows = (rows) => rows.slice(8).sort((a, b) => b.seed - a.seed);

/** 乐透：非季后赛 8 队按战绩越差权重越高，抽前 4；其余按倒序，冠军最后。 */
export function draftOrder(run, standings = null) {
  const rows = (standings || run.season?.standings || []).slice().sort((a, b) => a.seed - b.seed);
  if (rows.length !== 16) return rows.map((r) => r.id);
  const lottery = lotteryRows(rows);
  const r = rng((run.seed ^ 0x51f15e5 ^ ((run.seasonNo || 1) * 2654435761)) >>> 0);
  const pool = lottery.map((row, i) => ({ row, weight: LOTTERY_WEIGHTS[i] }));
  const top = [];
  while (top.length < LOTTERY_REVEALS && pool.length) {
    const total = pool.reduce((s, x) => s + x.weight, 0);
    let x = r() * total;
    let idx = pool.length - 1;
    for (let i = 0; i < pool.length; i++) {
      x -= pool[i].weight;
      if (x <= 0) { idx = i; break; }
    }
    top.push(pool.splice(idx, 1)[0].row);
  }
  const rest = lottery.filter((row) => !top.includes(row));
  const playoffs = rows.slice(0, 8).reverse();
  const order = [...top, ...rest, ...playoffs].map((row) => row.id);
  // 玩家总决赛落败时直接进结算，旧档也可能只留决赛胜者，未填 bracket.champion。
  // 没打出决赛的赛季不猜冠军；调整原属签序，不挪动已交易的所有权。
  const final = run.bracket?.rounds?.[2]?.series?.[0];
  const finalWinner = final?.done && [final.a, final.b].includes(final.winner) ? final.winner : null;
  const champion = run.champion ? 'me' : run.bracket?.champion || finalWinner;
  const at = order.indexOf(champion);
  if (at >= 0 && at !== order.length - 1) {
    order.splice(at, 1);
    order.push(champion);
  }
  return order;
}

/** 抽签顺位已经生成；这份小快照只控制展示，绝不重新抽签或扣签。 */
export function lotteryNightOf(off) {
  const night = off?.draft?.lotteryNight;
  if (!night) return null;
  const complete = night.revealed === LOTTERY_REVEALS;
  return {
    odds: night.odds,
    top: night.firsts.slice(0, LOTTERY_REVEALS).reverse().slice(0, night.revealed),
    rest: complete ? night.firsts.slice(LOTTERY_REVEALS) : [],
    owned: complete ? night.firsts.filter((p) => p.owner === 'me') : [],
    next: complete ? null : LOTTERY_REVEALS - night.revealed,
    skipped: night.skipped,
    viewed: night.viewed,
  };
}

export function advanceLotteryNight(off, { skip = false } = {}) {
  const night = off?.draft?.lotteryNight;
  if (!night || night.revealed >= LOTTERY_REVEALS) return false;
  night.revealed = skip ? LOTTERY_REVEALS : night.revealed + 1;
  if (skip) night.skipped = true;
  return true;
}

export function continueLotteryNight(off) {
  const night = off?.draft?.lotteryNight;
  if (!night || night.revealed < LOTTERY_REVEALS || night.viewed) return false;
  night.viewed = true;
  return true;
}

export function userDraftSlot(off) {
  const d = off?.draft;
  if (!d || d.next >= d.slots.length) return null;
  return d.slots[d.next];
}

export function userPicksLeft(off) {
  const d = off?.draft;
  if (!d) return off?.picksLeft || 0;
  return d.slots.slice(d.next).filter((s) => s.owner === 'me').length;
}

/** 建好本屆选秀棋盘；轮到玩家之前的 AI 签先按当下能力选走。 */
export function initDraftState(run, off, { showLottery = true } = {}) {
  const year = (run.seasonNo || 1) + 1;
  ensurePickAssets(run, year);
  const order = draftOrder(run);
  const assets = run.league.picks.filter((p) => p.year === year);
  const slots = [];
  for (const round of PICK_ROUNDS) {
    for (const orig of order) {
      const pick = assets.find((p) => p.round === round && p.orig === orig);
      if (pick) slots.push({ assetId: pick.id, round, orig, owner: pick.owner });
    }
  }
  off.draft = { year, order, slots, next: 0, picks: [], log: [], complete: false };
  const rows = (run.season?.standings || []).slice().sort((a, b) => a.seed - b.seed);
  const firsts = slots.filter((s) => s.round === 1).map(({ orig, owner }, i) => ({ orig, owner, number: i + 1 }));
  if (showLottery && isRankedRun(run) && rows.length === 16 && firsts.length === 16) {
    const total = LOTTERY_WEIGHTS.reduce((sum, weight) => sum + weight, 0);
    const odds = lotteryRows(rows).map((row, i) => ({
      orig: row.id, owner: firsts.find((p) => p.orig === row.id).owner, chance: 100 * LOTTERY_WEIGHTS[i] / total,
    }));
    off.draft.lotteryNight = { firsts, odds, revealed: 0, skipped: false, viewed: false };
  }
  advanceDraft(run, off);
  return off.draft;
}

/**
 * 把本届选秀棋盘的剩余签位归属与资产表同步。
 * 棋盘是休赛期开始时建的快照；休赛期中途交易本届签后，卖掉的签不能再由
 * 玩家选、买来的签必须能选，靠这里回写。
 */
export function syncDraftSlots(run, off = run?.offseason) {
  const d = off?.draft;
  if (!d || d.complete) return d;
  const assets = new Map((run.league?.picks || []).map((p) => [p.id, p]));
  for (let i = d.next; i < d.slots.length; i++) {
    const asset = assets.get(d.slots[i].assetId);
    if (asset) d.slots[i].owner = asset.owner;
  }
  // 乐透夜快照记的是抽签时归属，不随之后的交易改写。
  off.picksLeft = userPicksLeft(off);
  return d;
}

/** 推进 AI 的签，直到轮到玩家或本届选秀结束。 */
export function advanceDraft(run, off = run.offseason) {
  const d = off?.draft;
  if (!d || d.complete) return d;
  syncDraftSlots(run, off);
  while (d.next < d.slots.length) {
    const slot = d.slots[d.next];
    // 已消耗/移除的签位和空池一律跳过，不留下能在市场中重新出现的签。
    if (!(run.league?.picks || []).some((p) => p.id === slot.assetId)) { d.next++; continue; }
    const pool = off.rookies || [];
    if (!pool.length) {
      run.league.picks = run.league.picks.filter((p) => p.id !== slot.assetId);
      d.next++;
      continue;
    }
    if (slot.owner === 'me') break;
    const official=usesOfficialMarket(run);
    const candidates=official?pool.filter(p=>isOfficialDraftable(run,p)):pool;
    if(!candidates.length)throw Error('选秀名单出现归属冲突，本签未消耗');
    const best = pickDraftCandidate(slot, candidates, d.log, findTeam(slot.owner));
    if(official){
      const assigned=recordOfficialAIPick(run,slot,best,d.year);
      if(!assigned.ok)throw Error('选秀未能确认归属：'+assigned.reason);
    }else if (best.realRookie) {
      const price = Math.round(best.salary * 0.65 * 2) / 2;
      setRookieRights(run, { ...best, price, contract: 3, market: true }, slot.owner);
    }
    d.log.push({
      pickNo: d.next + 1, pickInRound: (d.next % 16) + 1, round: slot.round,
      orig: slot.orig, owner: slot.owner, playerId: best.id, cn: best.cn, pos: best.pos, overall: best.overall,
      ...(best.realRookie ? { realRookie: true } : {}),
    });
    off.rookies = pool.filter((p) => p.id !== best.id);
    run.league.picks = (run.league.picks || []).filter((p) => p.id !== slot.assetId);
    d.next++;
  }
  d.complete = d.next >= d.slots.length;
  if (d.complete && !d.releasedUndrafted) {
    d.releasedUndrafted = true;
    // 落选新秀进入自由市场，后段球队和缺人的队仍有捡漏机会。
    off.fa = [...(off.rookies || []).map((p) => ({ ...p, r: { ...p.r }, fa: true, undrafted: true, era_cn: '落选新秀' })), ...(off.fa || [])];
    for (const p of off.fa) if (p.realRookie && p.undrafted) setRookieRights(run, p, 'fa');
    off.rookies = [];
  }
  off.picksLeft = userPicksLeft({ draft: d });
  if (d.complete) settleDraftFollowups(run, off);
  return d;
}

/** 玩家可以放弃未用签；无论池里还有没有真人，AI 总按同一张棋盘选完并结算跟进。 */
export function finishDraftOnDeparture(run) {
  const off = run.offseason;
  const d = off?.draft;
  if (!Array.isArray(d?.slots) || !Array.isArray(d.log) || !Number.isInteger(d.next) || d.next < 0 || d.complete) return;
  syncDraftSlots(run, off);
  while (!d.complete) {
    const slot = userDraftSlot(off);
    if (slot?.owner === 'me') {
      run.league.picks = run.league.picks.filter((p) => p.id !== slot.assetId);
      d.next++;
    }
    advanceDraft(run, off);
  }
}

export { finishDraftOnDeparture as finishDraftWithRealRookies }; // 旧调用兼容

/** 玩家用当前签选下一名新秀：扣资产、记录、立刻推进到下一次轮到自己。 */
export function recordDraftPick(run, player) {
  const off = run.offseason;
  const d = off?.draft;
  syncDraftSlots(run, off);
  const slot = userDraftSlot(off);
  if (!slot || slot.owner !== 'me') return false;
  if (!(run.league?.picks || []).some((p) => p.id === slot.assetId && p.owner === 'me')) return false;
  if (!(off.rookies || []).some((p) => p.id === player.id)) return false;
  d.picks.push(player.id);
  d.log.push({
    pickNo: d.next + 1, pickInRound: (d.next % 16) + 1, round: slot.round,
    orig: slot.orig, owner: 'me', playerId: player.id, cn: player.cn, pos: player.pos, overall: player.overall,
    ...(player.realRookie ? { realRookie: true } : {}),
  });
  off.rookies = off.rookies.filter((p) => p.id !== player.id);
  run.league.picks = (run.league.picks || []).filter((p) => p.id !== slot.assetId);
  d.next++;
  advanceDraft(run, off);
  return true;
}

/** 给页面用的轮次文本。 */
export function draftPickText(off) {
  const d = off?.draft;
  if (!d) return '';
  if (d.complete) return '本届选秀已结束';
  const slot = userDraftSlot(off);
  if (!slot) return '剩余签位自动完成中';
  return `第 ${slot.round} 轮 · 第 ${(d.next % 16) + 1} 顺位`;
}
