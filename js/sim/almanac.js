// 王朝年鉴：记录每场比分、个人表演和改变赛季的瞬间。
// 只写存档里的普通对象，老档第一次调用时自动补上，不影响结算与战力。
import { overallOf } from './ratings.js';

function ensure(run) {
  const a = run.almanac || (run.almanac = { records: {}, moments: [], streak: 0, bestStreak: 0 });
  a.records = a.records || {};
  a.moments = a.moments || [];
  ensureSeasonLog(run);
  return a;
}

export function ensureSeasonLog(run) {
  if (!run.season) return;
  if (!Array.isArray(run.season.gameLog)) run.season.gameLog = [];
}

function topPlayer(game, side, pointsOnly = false) {
  if (!game || !game.box || !game.rosters) return null;
  let best = null;
  for (const p of game.rosters[side] || []) {
    const b = game.box[p.id];
    if (!b) continue;
    const score = (b.pts || 0) + (pointsOnly ? 0 : (b.reb || b.orb + b.drb || 0) * 0.5 + (b.ast || 0) * 0.5);
    if (!best || score > best.score) best = { p, b, score };
  }
  if (!best) return null;
  const b = best.b;
  return {
    id: best.p.id, cn: best.p.cn,
    pts: b.pts || 0, reb: (b.orb || 0) + (b.drb || 0), ast: b.ast || 0,
    stl: b.stl || 0, blk: b.blk || 0,
  };
}

function tripleDouble(game) {
  if (!game || !game.box || !game.rosters) return null;
  for (const p of game.rosters.us || []) {
    const b = game.box[p.id];
    if (!b) continue;
    const reb = (b.orb || 0) + (b.drb || 0);
    if ((b.pts || 0) >= 10 && reb >= 10 && (b.ast || 0) >= 10) return { cn: p.cn, pts: b.pts, reb, ast: b.ast };
  }
  return null;
}

function biggestDeficit(quarters) {
  let diff = 0;
  let worst = 0;
  for (const q of quarters || []) {
    diff += (q.us || 0) - (q.them || 0);
    worst = Math.min(worst, diff);
  }
  return -worst;
}

/** 提取已发生的比赛事实；季后赛快模拟也可复用，不另外改年鉴。 */
export function almanacGameEntry(run, game, fixture, { won, playoff = false, oppName = '' } = {}) {
  if (!run || !game || !game.score) return null;
  const us = game.score.us;
  const them = game.score.them;
  const margin = Math.abs(us - them);
  const top = topPlayer(game, 'us');
  const td = tripleDouble(game);
  const log = Array.isArray(run.season?.gameLog) ? run.season.gameLog : [];
  const opp = oppName || fixture?.oppName || game.oppName || fixture?.oppId || '对手';
  return {
    no: log.length + 1,
    seasonNo: run.seasonNo || 1,
    playoff: !!playoff,
    home: !!fixture?.home,
    oppId: fixture?.oppId || null,
    oppName: opp,
    us, them, win: !!won, margin,
    close: margin <= 3,
    top,
    tripleDouble: td,
    buzzer: !!(game.lastAttempt && game.lastAttempt.kind === 'make' && game.lastAttempt.clock <= 3 && margin <= 3
      && (!game.lastAttempt.score || (game.lastAttempt.score.us === us && game.lastAttempt.score.them === them))),
    // 压哨出手人必须随 entry 落盘，头条不能拿全场最佳冒充绝杀者。
    buzzerBy: game.lastAttempt?.kind === 'make'
      ? (() => {
        const shooter = game.rosters?.[game.lastAttempt.side]?.find((p) => p.id === game.lastAttempt.by);
        return shooter ? { id: shooter.id, cn: shooter.cn, side: game.lastAttempt.side } : null;
      })()
      : null,
    deficit: biggestDeficit(game.quarters),
    quarters: Array.isArray(game.quarters) ? game.quarters.map((q) => ({ us: q.us, them: q.them })) : [],
  };
}

/** 记一场正式比赛。playoff=true 时只更新纪录/瞬间，不重复改常规赛战绩和日志。 */
export function recordAlmanacGame(run, game, fixture, opts = {}) {
  const entry = almanacGameEntry(run, game, fixture, opts);
  if (!entry) return;
  const a = ensure(run);
  const log = run.season?.gameLog || [];
  const { us, them, margin, top, playoff, win: won, oppName: opp, tripleDouble: td } = entry;
  // 季后赛不重复改常规赛日志，只留年鉴里的瞬间和记录
  if (!playoff) {
    log.push(entry);
    if (log.length > 80) log.shift();
  }

  const r = a.records;
  if (!r.teamHigh || us > r.teamHigh.us) {
    r.teamHigh = { us, them, opp, seasonNo: run.seasonNo || 1, win: !!won };
  }
  if (!r.biggestWin || (won && us - them > (r.biggestWin.margin || 0))) {
    if (won) r.biggestWin = { us, them, opp, margin: us - them, seasonNo: run.seasonNo || 1 };
  }
  if (!r.biggestLoss || (them - us > (r.biggestLoss.margin || 0))) {
    if (them > us) r.biggestLoss = { us, them, opp, margin: them - us, seasonNo: run.seasonNo || 1 };
  }
  const scorer = topPlayer(game, 'us', true);
  if (scorer && (!r.playerHigh || scorer.pts > r.playerHigh.pts)) {
    r.playerHigh = { cn: scorer.cn, pts: scorer.pts, reb: scorer.reb, ast: scorer.ast, opp, seasonNo: run.seasonNo || 1 };
  }
  if (won) a.streak = (a.streak || 0) > 0 ? a.streak + 1 : 1;
  else a.streak = (a.streak || 0) < 0 ? a.streak - 1 : -1;
  entry.streak = won ? a.streak : 0;
  if (a.streak > (a.bestStreak || 0)) a.bestStreak = a.streak;

  const addMoment = (kind, text) => {
    a.moments.unshift({ kind, text, seasonNo: run.seasonNo || 1, opp, us, them, win: !!won, at: Date.now() });
    if (a.moments.length > 40) a.moments.length = 40;
  };
  if (margin <= 3) addMoment(won ? 'clutch' : 'heartbreak', `${won ? '险胜' : '惜败'} ${opp} ${us}-${them}${entry.close ? '，打到最后一球' : ''}`);
  if (entry.buzzer) {
    const shot = game.lastAttempt;
    const ours = shot.side === 'us';
    const shooter = game.rosters?.[shot.side]?.find(p => p.id === shot.by);
    const decisive = ours === won && margin <= shot.pts && !shot.andOne;
    const team = ours ? '我方' : opp;
    addMoment('buzzer', `${team} · ${shooter?.cn || '球员'} 压哨命中，${decisive ? '绝杀' : '终场'} ${us}–${them}`);
  }
  if (scorer && scorer.pts >= 40) addMoment('show', `${scorer.cn} 砍下 ${scorer.pts} 分，对手是 ${opp}`);
  if (td) addMoment('triple', `${td.cn} 打出 ${td.pts} 分 ${td.reb} 篮板 ${td.ast} 助攻三双`);
  return entry;
}

/** 给年鉴页用的当前赛季和高光汇总，不依赖 UI。 */
export function almanacSummary(run) {
  const a = run.almanac || {};
  const history = run.history || [];
  const season = run.seasonNo || 1;
  const seasons = history.map((h) => ({
    seasonNo: h.seasonNo, w: h.w || 0, l: h.l || 0,
    champion: !!h.champion, result: h.result || (h.champion ? '总冠军' : h.eliminated ? '止步季后赛' : '赛季结束'),
    top: h.top || null, awards: h.awards || [], ppg: h.ppg, opp: h.opp,
  }));
  if (run.season && !seasons.some((s) => s.seasonNo === season)) {
    seasons.push({
      seasonNo: season,
      w: run.season.record?.w || 0,
      l: run.season.record?.l || 0,
      champion: false,
      result: run.phase === 'season' ? '进行中' : run.champion ? '总冠军' : run.eliminated ? '止步季后赛' : '赛季中',
      top: null,
      awards: [],
      ppg: null,
      current: true,
    });
  }
  const players = (run.roster || []).map((p) => ({
    id: p.id, cn: p.cn, pos: p.pos,
    ovr: Math.round(p.overall || overallOf(p.r)),
    personality: p.personality || null,
    honors: p.honors || null,
  }));
  return {
    seasons: seasons.sort((x, y) => y.seasonNo - x.seasonNo),
    moments: a.moments || [],
    records: a.records || {},
    streak: a.streak || 0,
    bestStreak: a.bestStreak || 0,
    players,
    career: run.career || { w: 0, l: 0, titles: 0, seasons: 0 },
    gameLog: (run.season?.gameLog || []).slice().reverse(),
    titles: run.career?.titles || 0,
    jerseys: (run.retiredJerseys || []).length,
    dynastyScore: (run.retiredJerseys || []).reduce((s, j) => s + (j.score || 0), 0),
  };
}
