// 选秀资产：每队持有未来两届的首轮、次轮签；签位可随交易换东家，选秀夜按归属消耗。
import { rng } from '../ui/dom.js';
import { seasonTeams, findTeam } from '../data/teams.js';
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

/** 确保每队持有截至 throughSeason 的未来两届选秀签；已有的签（含已交易的归属）不动。 */
export function ensurePickAssets(run, throughSeason = null) {
  const league = run.league || (run.league = {});
  if (!Array.isArray(league.picks)) league.picks = [];
  const season = run.seasonNo || 1;
  const through = throughSeason ?? season + DRAFT_YEARS_AHEAD;
  for (let year = season + 1; year <= through; year++) {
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
  return picks.filter((p) => p.owner === owner && (year == null || p.year === year))
    .sort((a, b) => a.year - b.year || a.round - b.round || String(a.orig).localeCompare(String(b.orig)));
}

export function pickLabel(run, pick) {
  const via = pick.orig === pick.owner ? '' : ` · 原属${teamNameOf(run, pick.orig)}`;
  return `第 ${pick.year} 季选秀 · ${pick.round === 1 ? '首轮' : '次轮'}签${via}`;
}

/** 乐透：非季后赛 8 队按战绩越差权重越高，抽前 4；其余按倒序，冠军最后。 */
export function draftOrder(run, standings = null) {
  const rows = (standings || run.season?.standings || []).slice().sort((a, b) => a.seed - b.seed);
  if (rows.length !== 16) return rows.map((r) => r.id);
  const lottery = rows.slice(8).sort((a, b) => b.seed - a.seed);
  const odds = [14, 14, 14, 12.5, 10.5, 8, 6.5, 4];
  const r = rng((run.seed ^ 0x51f15e5 ^ ((run.seasonNo || 1) * 2654435761)) >>> 0);
  const pool = lottery.map((row, i) => ({ row, weight: odds[i] }));
  const top = [];
  while (top.length < 4 && pool.length) {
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
  // 冠军无论常规赛第几，都拿最后一签。
  const meAt = order.indexOf('me');
  if (run.champion && meAt >= 0 && meAt !== order.length - 1) {
    order[meAt] = order[order.length - 1];
    order[order.length - 1] = 'me';
  }
  return order;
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
export function initDraftState(run, off) {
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
  advanceDraft(run, off);
  return off.draft;
}

/** 推进 AI 的签，直到轮到玩家或本届选秀结束。 */
export function advanceDraft(run, off = run.offseason) {
  const d = off?.draft;
  if (!d || d.complete) return d;
  while (d.next < d.slots.length) {
    const slot = d.slots[d.next];
    if (slot.owner === 'me') break;
    const pool = off.rookies || [];
    if (!pool.length) { d.next++; continue; }
    const best = pickDraftCandidate(slot, pool, d.log, findTeam(slot.owner));
    if (best.realRookie) {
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
  return d;
}

/** 球队可以放弃未用签；AI 仍完成选秀，真人不会永远锁在上一届。 */
export function finishDraftWithRealRookies(run) {
  const off = run.offseason;
  const d = off?.draft;
  if (!d || d.complete || !off.rookies?.some((p) => p.realRookie)) return;
  while (!d.complete) {
    const slot = userDraftSlot(off);
    if (slot?.owner === 'me') {
      run.league.picks = run.league.picks.filter((p) => p.id !== slot.assetId);
      d.next++;
    }
    advanceDraft(run, off);
  }
}

/** 玩家用当前签选下一名新秀：扣资产、记录、立刻推进到下一次轮到自己。 */
export function recordDraftPick(run, player) {
  const off = run.offseason;
  const d = off?.draft;
  const slot = userDraftSlot(off);
  if (!slot || slot.owner !== 'me') return false;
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
