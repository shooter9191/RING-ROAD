// 只读同一赛季、同一轮即将开打场次的上一个已结算战报。
import { PLAN_BY_ID } from '../data/scouting.js';
import { gameRecapOf } from './game-recaps.js';

export function playoffOpeningPlan(id) {
  return typeof id === 'string' && Object.hasOwn(PLAN_BY_ID, id) ? PLAN_BY_ID[id] : null;
}

const count = (n) => Number.isInteger(n) && n >= 0;
const threeLine = (attempts, makes) => count(attempts) && count(makes) && attempts >= makes
  ? `对手三分 ${attempts} 投 ${makes} 中` : '';

export function seriesMemory(run, info, opponentName) {
  const { roundIndex, gameNo, myW, oppW } = info || {};
  if (![roundIndex, gameNo, myW, oppW].every(count) || roundIndex > 2 || gameNo < 2
      || myW + oppW + 1 !== gameNo || !opponentName) return null;
  const season = run?.seasonNo || 1;
  const last = gameRecapOf(run, `s${season}-p${roundIndex + 1}-g${gameNo - 1}`);
  const series = last?.series;
  if (!last?.playoff || last.seasonNo !== season || last.oppName !== opponentName || !series
      || series.roundIndex !== roundIndex || series.gameNo !== gameNo - 1
      || series.us !== myW || series.them !== oppW || series.finished !== false) return null;

  const impact = last.planImpact;
  const plan = playoffOpeningPlan(impact?.planId);
  const rows = last.players?.them;
  let fact = '';
  if (plan?.id === 'lock-star' && impact.oppStarName && count(impact.oppStarPts)) {
    fact = `${impact.oppStarName} 得 ${impact.oppStarPts} 分`;
  } else if (['run-and-gun', 'slow-down'].includes(plan?.id) && count(last.us) && count(last.them)) {
    fact = `两队合计 ${last.us + last.them} 分`;
  } else {
    // 仅在所有球员都有字段时合计，旧档的缺失值不假装是零。
    if (Array.isArray(rows) && rows.length && rows.every((p) => p && count(p.tpa) && count(p.tpm) && p.tpa >= p.tpm)) {
      fact = threeLine(rows.reduce((n, p) => n + p.tpa, 0), rows.reduce((n, p) => n + p.tpm, 0));
    }
    if (!fact && plan?.id === 'pack-paint') fact = threeLine(impact.oppTpa, impact.oppTpm);
  }
  if (!fact && count(last.us) && count(last.them)) fact = `比分 ${last.us}–${last.them}`;
  if (!fact) return null;

  // 快进或临场都能产出同样事实。部署可能暂停时修改过，只描述终场留下的部署，不把全场数字归因给它。
  return { planId: plan?.id || null, text: plan ? `上场结束时用「${plan.name}」，${fact}。` : `上场${fact}。` };
}

// 单条本场选择；重新打开同一场仍在，赛季/轮次/对手/场次任一不同则不读取。
export function playoffPrepFor(run, info, id) {
  const plan = playoffOpeningPlan(id);
  if (!plan || !Number.isInteger(info?.gameNo) || info.gameNo < 1 || !Number.isInteger(info.roundIndex) || info.roundIndex < 0 || typeof info.oppId !== 'string') return null;
  return { season: run.seasonNo || 1, round: info.roundIndex, game: info.gameNo, opponent: info.oppId, planId: plan.id };
}

export function savedPlayoffPlan(run, info) {
  const saved = run?.playoffPrep;
  if (!saved) return null;
  const key = playoffPrepFor(run, info, saved.planId);
  return key && key.season === saved.season && key.round === saved.round && key.game === saved.game
    && key.opponent === saved.opponent ? key.planId : null;
}
