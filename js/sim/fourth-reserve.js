// 赛前只为下一场标记，绝不挂在球员卡或交易资产上。缺省沿用旧档的二选一。
import { isExpandedSeason } from './season-format.js';

export const hasFourthReserve = (run, p) =>
  !isExpandedSeason(run) && !!p?.injury && !p.playHurt &&
  Array.isArray(run?.fourthReserveIds) && run.fourthReserveIds.includes(p.id);

export function setMedicalChoice(run, p, choice) {
  if (!p?.injury || !['play', 'fourth', 'rest'].includes(choice) ||
      (choice === 'fourth' && isExpandedSeason(run))) return false;
  p.playHurt = choice === 'play';
  const ids = Array.isArray(run.fourthReserveIds) ? run.fourthReserveIds.filter(id => id !== p.id) : [];
  if (choice === 'fourth') ids.push(p.id);
  if (ids.length) run.fourthReserveIds = ids;
  else delete run.fourthReserveIds;
  return true;
}

export function markFourthReserves(game, run) {
  if (!Array.isArray(run?.fourthReserveIds) || isExpandedSeason(run)) return;
  const ids = new Set(run.fourthReserveIds);
  for (const p of game.rosters.us) if (p.injured && p.resting && ids.has(p.id)) p.fourthReserve = true;
}

// 第三节打完且已停表才能布置第四节首发；最后一个第三节回合仍不能上。
export function medicalRestriction(game, p) {
  if (!p?.resting) return '';
  if (!p.fourthReserve) return '休养';
  return game.q >= 4 || (game.q === 3 && game.stage === 'break' && game.clock === 0) ? '' : '末节待命';
}

// 托管仅在两队分差不超过9分且原有体能轮换确实需要时才会考虑。手动可以派上；六犯强替仍先找健康人。
export const preserveReserve = (g, p) => p.fourthReserve && Math.abs(g.score.us - g.score.them) > 9;
