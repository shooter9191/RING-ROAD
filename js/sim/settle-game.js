import {usesOfficialCourt,prepareOfficialRound,matchesOfficialGame} from './official-court.js';
import { captureMidpoint } from './season15-midpoint.js';
import { accumulateBox, accumulateTeam, finalizeRegular, simulateStandings } from '../state.js';
import { recordMatchup, rollInjury, tickInjuries, freezeRegularAwards } from '../dynasty.js';
import { winner } from './engine.js';
import { goalFeedback } from './season-goals.js';
import { almanacGameEntry, recordAlmanacGame } from './almanac.js';
import { gameRecapOf, recordGameRecap } from './game-recaps.js';
import { consumeGameBuffs } from './social.js';
import { deficitEvidence } from './score-evidence.js';
import { recoverOpponentRookies } from './real-rookie-draft.js';
import { seasonTeams } from '../data/teams.js';
import { isLongSeason } from './season-format.js';
import { settledLeagueRounds } from './league-life.js';
import { tacticLedgerOf } from './tactic-ledger.js';
import { gameMilestones } from './game-milestones.js';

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
    oppPts: game.score?.them,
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
  if (impact.planId === 'lock-star') {
    // 旧战报只有双方合计，不能据此推算对手得分。
    const team = Number.isInteger(impact.oppPts) && impact.oppPts >= 0 ? `，对手全队 ${impact.oppPts} 分` : '';
    return `对手核心 ${impact.oppStarName || '核心'} 得 ${impact.oppStarPts} 分${team}`;
  }
  if (impact.planId === 'run-and-gun') return `两队合计 ${impact.totalPts} 分`;
  if (impact.planId === 'slow-down') return `两队合计 ${impact.totalPts} 分`;
  return '';
}

function playoffRecapId(run, info) {
  if (!Number.isInteger(info?.roundIndex) || !Number.isInteger(info?.gameNo) || info.gameNo < 1) return null;
  return `s${run.seasonNo || 1}-p${info.roundIndex + 1}-g${info.gameNo}`;
}

// 两条路径都在系列赛记账前写战报；只计算该场打完的读数，不提前改胜场。
function playoffSeriesSnapshot(info, won) {
  const { roundIndex, gameNo, myW, oppW, needs } = info || {};
  if (![roundIndex, gameNo, myW, oppW, needs].every(Number.isInteger)
      || roundIndex < 0 || roundIndex > 2 || needs !== (roundIndex === 2 ? 4 : 3)
      || myW < 0 || oppW < 0 || Math.max(myW, oppW) >= needs || gameNo !== myW + oppW + 1) return null;
  const us = myW + Number(won), them = oppW + Number(!won);
  return { roundIndex, gameNo, us, them, finished: us === needs || them === needs };
}

/** 只读比赛事实的战报入口，不另外结算比赛。正式比赛统一走 settleGame。 */
export function recordPlayoffRecap(run, game, info, won) {
  const id = playoffRecapId(run, info);
  if (!id) return null;
  const entry = almanacGameEntry(run, game, info, { won, playoff: true, oppName: game.oppName });
  return recordGameRecap(run, id, entry, game, {
    planImpact: planImpactOf(game), tacticLedger: tacticLedgerOf(game), series: playoffSeriesSnapshot(info, won),
  });
}

// 临场、托管共用同一本账。季后赛的交手记录和晋级仍由对阵树处理。
export function settleGame(run, game, fixture, { playoffInfo } = {}) {
  const { season } = run;
  const playoff = !!fixture.playoff;
  if (!playoff && (fixture.result || fixture !== season.games[season.idx])) return null;
  // 同一赛季同一轮同一场已入账，不能再次消耗增益、记分或掷伤病。
  const playoffId = playoff ? playoffRecapId(run, playoffInfo) : null;
  if (playoffId && gameRecapOf(run, playoffId)) return null;
  if(playoff&&usesOfficialCourt(run)&&!matchesOfficialGame(run,game,fixture.oppId,playoffInfo))throw Error('季后赛名单与开球凭据不符');
  const frozenRound=!playoff&&usesOfficialCourt(run)?prepareOfficialRound(run,fixture,game):null;
  // 老档已打完常规赛时也先尝试补齐奖项，防止战报被后续长系列赛淘汰。
  if (playoff) freezeRegularAwards(run);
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
  for (const milestone of gameMilestones(game)) {
    if (milestone.side === 'us') stat[milestone.id] = (stat[milestone.id] || 0) + 1;
  }
  const key = won ? 'wins' : 'losses';
  stat[key] = (stat[key] || 0) + 1;
  stat.bestScore = Math.max(stat.bestScore || 0, us);
  if (won && deficitEvidence(game).deficit >= 12) stat.comeback = true;
  accumulateBox(run, game.box, game.rosters, game.oppName);
  accumulateTeam(run, us, them);
  const injuries = tickInjuries(run, game.box);
  const hurt = rollInjury(run, (game.seed ^ (us * 31 + them * 17)) >>> 0, playoff);
  const summary = { ...injuries, hurt, feedback: '', recapId: null };
  const evidence = { planImpact: run.lastPlanImpact, tacticLedger: run.lastTacticLedger };
  if (playoff) {
    recoverOpponentRookies(run, fixture.oppId);
    const entry = recordAlmanacGame(run, game, fixture, { won, playoff: true, oppName: game.oppName });
    const id = playoffRecapId(run, playoffInfo);
    if (id) summary.recapId = recordGameRecap(run, id, { ...entry, streak: run.almanac?.streak }, game, {
      ...evidence, series: playoffSeriesSnapshot(playoffInfo, won),
    })?.id || null;
    return summary;
  }

  if (hurt) fixture.injuryNote = `${hurt.cn} 伤停 ${hurt.injury} 场`;
  recordMatchup(run, fixture.oppId, fixture.oppName, won);
  fixture.result = { us, them, win: won, quarters: game.quarters };
  if (usesOfficialCourt(run) || Object.values(run.league?.rookieRights || {}).some(right => right.player?.injury > 0)) {
    const played = new Set([fixture.oppId]);
    const fixtures = isLongSeason(run) ? season.games : null;
    for (const { round, roundGames } of settledLeagueRounds(seasonTeams(run), season.idx + 1, fixtures)) {
      if (round === season.idx) for (const [a, b] of roundGames) { played.add(a); played.add(b); }
    }
    played.delete('me'); // 本队另由 tickInjuries 结算；十场制对手重复上榜同轮只恢复一次。
    for (const id of played) recoverOpponentRookies(run, id);
  }
  const entry = recordAlmanacGame(run, game, fixture, { won, oppName: fixture.oppName });
  summary.recapId = recordGameRecap(run, `s${run.seasonNo || 1}-r${season.idx + 1}`, { ...entry, streak: run.almanac?.streak }, game, evidence)?.id || null;
  season.record[won ? 'w' : 'l']++;
  if(frozenRound) run.league.officialCourtSeasons[frozenRound.season].rounds.push(frozenRound);
  season.idx++;
  captureMidpoint(run, simulateStandings);
  if (season.idx >= season.games.length) {
    finalizeRegular(run);
    if (run.phase === 'playoffs' || run.phase === 'result') freezeRegularAwards(run);
  }
  summary.feedback = goalFeedback(season);
  return summary;
}
