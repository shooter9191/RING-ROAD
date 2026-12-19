import { accumulateBox, accumulateTeam, finalizeRegular } from '../state.js';
import { recordMatchup, rollInjury, tickInjuries } from '../dynasty.js';
import { winner } from './engine.js';
import { goalFeedback } from './season-goals.js';
import { recordAlmanacGame } from './almanac.js';
import { consumeGameBuffs } from './social.js';
import { tacticLedgerOf } from './tactic-ledger.js';

/** 赛后把本场部署的实际结果记下来，给结算页看：不看模型预测，看场上真发生了什么 */
export function planImpactOf(game) {
  const planId = game?.plan?.id || null;
  if (!planId || !game.box || !game.rosters) return null;
  const sum = (side, key) => (game.rosters[side] || []).reduce((s, p) => s + (game.box[p.id]?.[key] || 0), 0);
  const opp = (game.rosters.them || []).slice().sort((a, b) => (b.r?.off || 0) - (a.r?.off || 0));
  const star = opp[0] || null;
  return {
    planId,
    oppTpa: sum('them', 'tpa'),
    oppTpm: sum('them', 'tpm'),
    totalPts: (game.score?.us || 0) + (game.score?.them || 0),
    oppStarName: star?.cn || '',
    oppStarPts: star ? (game.box[star.id]?.pts || 0) : 0,
    oppStarId: star?.id || null,
    matchup: game.matchup || null,
  };
}

export function planImpactText(impact) {
  if (!impact) return '';
  if (impact.planId === 'pack-paint') return `对手三分 ${impact.oppTpa} 投 ${impact.oppTpm} 中`;
  if (impact.planId === 'lock-star') return `对手核心 ${impact.oppStarName || '核心'} 得 ${impact.oppStarPts} 分，全队 ${impact.totalPts} 分`;
  if (impact.planId === 'run-and-gun') return `两队合计 ${impact.totalPts} 分`;
  if (impact.planId === 'slow-down') return `两队合计 ${impact.totalPts} 分`;
  return '';
}

// 临场、托管共用同一本账。季后赛的交手记录和晋级仍由对阵树处理。
export function settleGame(run, game, fixture) {
  const { season } = run;
  const playoff = !!fixture.playoff;
  if (!playoff && (fixture.result || fixture !== season.games[season.idx])) return null;
  // 打完一场：消耗掉「下一场」类社媒效果（赛前喊话的进攻加成、力挺/批评的手感）
  consumeGameBuffs(run);
  // 赛后揭晓对手本场计划（教练组解读是否看对，在结算页给答案）
  run.lastOppPlan = game.oppPlanId || null;
  run.lastOurPlan = game.plan?.id || null;
  run.lastPlanImpact = planImpactOf(game);
  run.lastTacticLedger = tacticLedgerOf(game);
  const won = winner(game) === 'us';
  const { us, them } = game.score;
  const stat = run.stats ||= {};
  const key = won ? 'wins' : 'losses';
  stat[key] = (stat[key] || 0) + 1;
  stat.bestScore = Math.max(stat.bestScore || 0, us);
  if (won) {
    let margin = 0;
    for (const q of game.quarters) {
      margin += q.us - q.them;
      if (margin <= -12) stat.comeback = true;
    }
  }
  accumulateBox(run, game.box, game.rosters, game.oppName);
  accumulateTeam(run, us, them);
  const injuries = tickInjuries(run);
  const hurt = rollInjury(run, (game.seed ^ (us * 31 + them * 17)) >>> 0, playoff);
  const summary = { ...injuries, hurt, feedback: '' };
  if (playoff) {
    recordAlmanacGame(run, game, fixture, { won, playoff: true, oppName: game.oppName });
    return summary;
  }

  if (hurt) fixture.injuryNote = `${hurt.cn} 伤停 ${hurt.injury} 场`;
  recordMatchup(run, fixture.oppId, fixture.oppName, won);
  fixture.result = { us, them, win: won, quarters: game.quarters };
  recordAlmanacGame(run, game, fixture, { won, oppName: fixture.oppName });
  season.record[won ? 'w' : 'l']++;
  season.idx++;
  if (season.idx >= season.games.length) finalizeRegular(run);
  summary.feedback = goalFeedback(season);
  return summary;
}
