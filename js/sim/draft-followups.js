// 根据已经显示的公开风向、已成交交易和实际选秀结算生成后续，不读取球员隐藏数据。
import { isRankedRun } from '../data/challenges.js';
import { draftIntelWithIds } from './draft-intel.js';
import { isExpandedSeason } from './season-format.js';

export const DRAFT_FOLLOWUP_LIMIT = 24;
const RANKED_LEAGUE_TEAMS = 16;
const WATCH_LIMIT = 40; // 每届锁档池的上限。
const enabled = (run) => run && isRankedRun(run);
const own = (obj, key) => Object.hasOwn(obj || {}, key);
const generation = (run) => run.seasonNo || 1;

function contextOf(run) {
  return run.draftFollowupContext ||= { watched: {}, picks: {} };
}

/** 只有真正渲染了这一届时才调用；刷新不重复写，不把内部身份返回给风向页。 */
export function rememberDraftIntel(run, year) {
  const forecast = enabled(run) && draftIntelWithIds(run).find((row) => row.year === year);
  if (!forecast?.prospects?.length) return false;
  const already = run.draftFollowupContext?.watched?.[year] || {};
  const prospects = forecast.prospects.filter(({playerId}) => playerId && !own(already, playerId));
  const room = WATCH_LIMIT - Object.keys(already).length;
  if (!prospects.length || room < 1) return false;
  const summaries = Object.fromEntries(prospects.slice(0, room).map((p) => [p.playerId, p]));
  (contextOf(run).watched ||= {})[year] = { ...already, ...summaries };
  return true;
}

/** 只从已通过的交易传入。没记录来源的旧档只保持原样，不从当前持有人倒推。 */
export function recordDraftPickTrade(run, teamId, { inPicks = [], outPicks = [] }) {
  if (!enabled(run) || !teamId || teamId === 'me') return;
  const tradeSeason = generation(run);
  const update = (pick, direction) => {
    if (pick?.round !== 1 || !pick.id || pick.year <= tradeSeason || pick.year > tradeSeason + 2) return;
    const acquired = direction === 'acquired';
    const relevant = acquired ? pick.orig !== 'me' : pick.orig === 'me';
    let picks = run.draftFollowupContext?.picks;
    if (!relevant) {
      if (own(picks, pick.id)) delete picks[pick.id];
      return;
    }
    picks ||= (contextOf(run).picks = {});
    picks[pick.id] = {
      assetId: pick.id, year: pick.year, originalTeamId: pick.orig,
      sourceTeamId: teamId, tradeSeason, ownerId: acquired ? 'me' : teamId,
      direction,
    };
  };
  for (const pick of inPicks) update(pick, 'acquired');
  for (const pick of outPicks) update(pick, 'sent');
}

export function draftFollowups(run) {
  return Array.isArray(run?.draftFollowupReports) ? run.draftFollowupReports.slice(0, DRAFT_FOLLOWUP_LIMIT) : [];
}

function actualFirsts(draft) {
  if (Array.isArray(draft.lotteryNight?.firsts)) return draft.lotteryNight.firsts;
  return (draft.slots || []).filter((p) => p.round === 1)
    .map(({ orig, owner }, i) => ({ orig, owner, number: i + 1 }));
}

function finalOrder(a, b) {
  const typeRank = { 'pick-drafted': 0, 'prospect-drafted': 1, 'prospect-undrafted': 2, 'pick-number': 3 };
  return b.year - a.year || typeRank[a.kind] - typeRank[b.kind]
    || (a.number || 99) - (b.number || 99) || a.id.localeCompare(b.id);
}

/** 可以重复调用；只有公开揭晓或跨季跳过时才发布相应真实结算。 */
export function settleDraftFollowups(run, off = run?.offseason, { leaving = false } = {}) {
  if (!enabled(run) || !run.draftFollowupContext) return false;
  const ctx = run.draftFollowupContext;
  const draft = off?.draft;
  const reports = draftFollowups(run);
  const all = new Map(reports.map((r) => [r.id, r]));
  const add = (report) => { if (!all.has(report.id)) all.set(report.id, report); };
  const year = draft?.year;
  if (Number.isInteger(year)) {
    const watched = ctx.watched?.[year] || {};
    const actual = draft.log || [];
    const isFinal = Boolean(draft.complete || leaving);
    const lotteryOpen = draft.lotteryNight ? draft.lotteryNight.revealed >= 4 || leaving : isFinal;
    const firsts = lotteryOpen ? actualFirsts(draft) : [];
    const storyPlayers = new Set();
    for (const origin of Object.values(ctx.picks || {})) {
      if (origin.year !== year) continue;
      // 抽签号码与原属绑定。抽签时的持有人快照不能当作交易后的持有人。
      const landed = firsts.find((p) => p.orig === origin.originalTeamId);
      if (!landed || !Number.isInteger(landed.number) || landed.number < 1 || landed.number > RANKED_LEAGUE_TEAMS) continue;
      const { number } = landed;
      // 单独报道抽签落点的门槛：换来的签前九，卖掉的本队签前四。
      const top = number <= (origin.direction === 'sent' ? 4 : 9);
      const result = isFinal && actual.find((p) => p.round === 1 && p.pickNo === number
        && p.orig === landed.orig && p.owner === origin.ownerId && p.playerId && p.cn);
      if (top) add({ ...origin, lotteryOwnerId: landed.owner, id: `pick-number:${origin.assetId}`, kind: 'pick-number', round: 1, number });
      // 15 场手记追的是这枚签选了谁，而不是它有没有抽进前四。只认本队送签和 AI 实选真人的同一条凭据。
      const lateStoryPick = !top && isExpandedSeason(run) && origin.direction === 'sent' && origin.originalTeamId === 'me'
        && result?.realRookie === true && result.owner && result.owner !== 'me';
      if (result && (top || (origin.direction === 'acquired' && result.realRookie) || lateStoryPick)) {
        // 旧档可能已经写过这名关注新秀的普通去向；升级同一结算，不重复发两篇。
        const priorId = `prospect:${year}:${result.playerId}`;
        const prior = lateStoryPick && all.get(priorId);
        if (prior?.kind === 'prospect-drafted' && prior.ownerId === result.owner && prior.number === number
          && prior.round === 1 && prior.playerId === result.playerId) all.delete(priorId);
        const old = own(watched, result.playerId) ? watched[result.playerId] : null;
        add({
          ...origin, ownerId: result.owner, lotteryOwnerId: landed.owner, id: `pick-drafted:${origin.assetId}`, kind: 'pick-drafted', round: 1, number,
          playerId: result.playerId, name: result.cn,
          ...(old ? { age: old.age, position: old.position, cue: old.cue } : {}),
        });
        storyPlayers.add(result.playerId);
      }
    }
    if (isFinal && lotteryOpen) {
      for (const old of Object.values(watched)) {
        if (storyPlayers.has(old.playerId)) continue;
        const result = actual.find((p) => p.playerId === old.playerId);
        if (result?.owner && Number.isInteger(result.pickNo) && result.pickNo > 0) {
          add({
            ...old, id: `prospect:${year}:${old.playerId}`, kind: 'prospect-drafted', year,
            ownerId: result.owner, number: result.pickNo, round: result.round,
          });
        } else if (draft.complete && (off.fa || []).some((p) => p.id === old.playerId && p.undrafted)) {
          add({ ...old, id: `prospect:${year}:${old.playerId}`, kind: 'prospect-undrafted', year });
        }
      }
    }
  }
  const recent = [...all.values()].sort(finalOrder).slice(0, DRAFT_FOLLOWUP_LIMIT);
  let changed = recent.length !== reports.length || recent.some((r, i) => r !== reports[i]);
  if (changed) run.draftFollowupReports = recent;
  if (leaving) {
    const through = generation(run) + 1;
    for (const key of Object.keys(ctx.watched || {})) if (Number(key) <= through) {
      delete ctx.watched[key]; changed = true;
    }
    for (const [key, row] of Object.entries(ctx.picks || {})) if (row.year <= through) {
      delete ctx.picks[key]; changed = true;
    }
    if (!Object.keys(ctx.watched || {}).length && !Object.keys(ctx.picks || {}).length) {
      delete run.draftFollowupContext; changed = true;
    }
  }
  return changed;
}
