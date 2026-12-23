// 只处理标准王朝里实际成交的夏季合同。不把联盟交易资产库当作八人轮换或工资表。
import { isExpandedSeason } from './season-format.js';
import { isRankedRun } from '../data/challenges.js';
export function summerMode(run) {
  return !!run && !isExpandedSeason(run) && isRankedRun(run);
}
export function openBidding(run) {
  const m = run?.offseason?.summerBids;
  return summerMode(run) && m?.year === run.seasonNo + 1 && (m.round === 1 || m.round === 2) ? m : null;
}
export const reservedBidMoney = run => openBidding(run)?.pending?.hold || 0;
export function summerSeats(run, teamId) {
  if (!summerMode(run) || !teamId) return [];
  return (run.league?.aiRosters?.[teamId] || []).filter(p => p.summerTeam === teamId && !p.traded
    && run.seasonNo >= p.summerStart && run.seasonNo <= p.summerEnd && p.contract > 0);
}
export function ageSummerContracts(run) {
  if (!summerMode(run)) return;
  for (const [id, list] of Object.entries(run.league?.aiRosters || {})) {
    if (!Array.isArray(list) || !list.some(p=>p.summerTeam===id && !p.traded)) continue;
    run.league.aiRosters[id] = list.filter(p => {
      if (p.summerTeam !== id || p.traded) return true; // 后续转手以新合同为准
      if (p.summerEnd <= run.seasonNo) return false;
      p.contract = p.summerEnd - run.seasonNo;
      return true;
    });
  }
}
