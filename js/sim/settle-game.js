import { accumulateBox, accumulateTeam, finalizeRegular } from '../state.js';
import { recordMatchup, rollInjury, tickInjuries } from '../dynasty.js';
import { winner } from './engine.js';
import { goalFeedback } from './season-goals.js';
import { recordAlmanacGame } from './almanac.js';
import { consumeGameBuffs } from './social.js';

// 临场、托管共用同一本账。季后赛的交手记录和晋级仍由对阵树处理。
export function settleGame(run, game, fixture) {
  const { season } = run;
  const playoff = !!fixture.playoff;
  if (!playoff && (fixture.result || fixture !== season.games[season.idx])) return null;
  // 打完一场：消耗掉「下一场」类社媒效果（赛前喊话的进攻加成、力挺/批评的手感）
  consumeGameBuffs(run);
  // 赛后揭晓对手本场计划（教练组解读是否看对，在结算页给答案）
  run.lastOppPlan = game.oppPlanId || null;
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
