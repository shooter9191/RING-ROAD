// 同一张卡在同一季可能离队、归队多次。赛季技术统计本身是累计值，
// 因此队史只补尚未结转的差额，不因为换队或回档而重复记分。
import { pledgeDeparture } from './dynasty-pledges.js';
const FIELDS = { pts: 'teamPts', reb: 'teamReb', ast: 'teamAst' };

export function creditTeamCareer(run, p) {
  // 休赛期已经结转过整季：再裁球员、交易都不能把上一季多算一次。
  if (!run.season || run.offseason || (run.history || []).some(h => h.seasonNo === (run.seasonNo || 1))) return;
  const stats = run.stats?.players?.[p.id];
  if (!stats) return;
  const credited = run.season.teamStatsCredited ||= {};
  const previous = credited[p.id] || {};
  const next = { ...previous };
  for (const [stat, career] of Object.entries(FIELDS)) {
    const total = stats[stat] || 0;
    p[career] = (p[career] || 0) + Math.max(0, total - (previous[stat] || 0));
    next[stat] = Math.max(total, previous[stat] || 0);
  }
  credited[p.id] = next;
}

export function rememberTeamDeparture(run, p) {
  pledgeDeparture(run, p.id);
  creditTeamCareer(run, p);
  const ledger = run.teamCareerArchive ||= {};
  ledger[p.id] = {
    teamSeasons: p.teamSeasons || 0,
    teamTitles: p.teamTitles || 0,
    teamPts: p.teamPts || 0,
    teamReb: p.teamReb || 0,
    teamAst: p.teamAst || 0,
    peakOvr: Math.max(p.peakOvr || 0, p.overall || 0),
    honors: p.honors ? structuredClone(p.honors) : null,
  };
}

// 只恢复真实记下来的队史，不从旧档的空白资料推测曾经效力多少季。
// 保持预演为纯读路径，不消耗账本、不改变阵容能力、合同或年龄。
export function restoreTeamCareer(run, p) {
  const archived = run.teamCareerArchive?.[p.id];
  if (!archived) return p;
  return {
    ...p, ...archived,
    peakOvr: Math.max(p.peakOvr || 0, archived.peakOvr || 0),
    honors: archived.honors ? structuredClone(archived.honors) : undefined,
  };
}
