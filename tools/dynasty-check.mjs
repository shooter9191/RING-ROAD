// 王朝长跑：验证老化曲线、退役、合同、选秀能不能撑住 N 季。
// 用法：node tools/dynasty-check.mjs [季数]
// 环境变量 TRIALS=1 时只跑一套王朝（50 季那种长跑用）。
import { POOL } from '../js/data/players.js';
import { LEGEND_TEAMS } from '../js/data/league.js';
import { findTeam } from '../js/data/teams.js';
import { teamProfile } from '../js/sim/ratings.js';
import { createGame, simulateFull, winner, makeOpponent } from '../js/sim/engine.js';
import {
  newRun, dealHand, pickCard, autoLineup, buildSchedule, ROSTER_SIZE, oppSeed,
  accumulateBox, accumulateTeam,
} from '../js/state.js';
import {
  seedContracts, runOffseason, resign, release, signPlayer, startNextSeason, canStartSeason, recomputeCap, activePool,
} from '../js/dynasty.js';

const N = Number(process.argv[2] || 15);
const TRIALS = Number(process.env.TRIALS || 3);

function draftBot(run) {
  let guard = 0;
  while (run.roster.length < ROSTER_SIZE && guard++ < 40) {
    if (!run.draft.hand.length) dealHand(run, POOL);
    const left = ROSTER_SIZE - run.roster.length;
    const ok = run.draft.hand.map((c, i) => ({ c, i })).filter(({ c }) => run.cap - c.price >= (left - 1) * 4);
    if (!ok.length) break;
    const pick = ok.sort((a, b) => b.c.price - a.c.price)[0];
    if (!pickCard(run, POOL, pick.i).ok) break;
  }
  autoLineup(run);
}

const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

for (let trial = 0; trial < TRIALS; trial++) {
  const run = newRun({ seed: 7000 + trial * 91 });
  run.system = 'system';
  run.phase = 'draft';
  draftBot(run);
  seedContracts(run);
  console.log(`\n=== 王朝 ${trial + 1}：开局 ${run.roster.length} 人，工资帽剩余 $${run.cap}M ===`);

  for (let season = 1; season <= N; season++) {
    run.seasonNo = season;
    // 真的把十场常规赛打完，这样队史得分才是真的
    run.season.games = [];
    run.season.idx = 0;
    run.season.record = { w: 0, l: 0 };
    buildSchedule(run);
    run.stats = { wins: 0, losses: 0, bestScore: 0, comeback: false, sweep: false, players: {}, league: {}, team: { pts: 0, opp: 0, games: 0 } };
    const profile0 = teamProfile(run);
    for (let gi = 0; gi < run.season.games.length; gi++) {
      const sched = run.season.games[gi];
      const team = findTeam(sched.oppId);
      const opp = makeOpponent(team, activePool(run), oppSeed(run, gi));
      const g = createGame({ run, profile: profile0, opponent: opp, home: sched.home, seed: (run.seed + gi * 8191) >>> 0, fatigue: sched.b2b ? 0.12 : 0 });
      simulateFull(g);
      const won = winner(g) === 'us';
      accumulateBox(run, g.box, g.rosters, g.oppName);
      accumulateTeam(run, g.score.us, g.score.them);
      run.season.record[won ? 'w' : 'l']++;
      run.season.idx++;
    }
    run.season.seed = 1 + ((season * 3) % 8);
    run.champion = season === 6 && trial === 0;
    run.eliminated = !run.champion;
    run.phase = 'season';

    runOffseason(run);
    const ages = run.roster.map((p) => p.age);
    const ovrs = run.roster.map((p) => p.overall);
    const profile = teamProfile(run);

    // 简易机器人：续约能留的人 → 用两个签补强 → 补到 8 人
    const off = run.offseason;
    const exp = run.roster.filter((p) => off.expiring.includes(p.id)).sort((a, b) => b.overall - a.overall);
    for (const p of exp) {
      const price = p.resignPrice ?? Math.round(p.salary * 1.1 * 2) / 2;
      if (run.cap - price >= 3 && p.overall >= 76) resign(run, p.id);
      else release(run, p.id);
    }
    // 选秀：挑最好的，名单满了就拿他挤掉最弱的（只要更强）
    for (let pick = 0; pick < (off.picksLeft || 0); pick++) {
      const best = (off.rookies || [])[0];
      if (!best) break;
      const weakest = run.roster.slice().sort((a, b) => a.overall - b.overall)[0];
      const full = run.roster.length >= ROSTER_SIZE;
      if (full && weakest && best.overall <= weakest.overall + 1) break;
      if (run.cap - best.salary * 0.65 < 0) break;
      signPlayer(run, best, { rookie: true, replace: full });
    }
    let guard = 0;
    while (run.roster.length < ROSTER_SIZE && guard++ < 10) {
      const fa = (off.fa || []).find((p) => run.cap - p.salary >= 0);
      if (!fa) break;
      signPlayer(run, fa);
    }
    recomputeCap(run);

    const gate = canStartSeason(run);
    console.log(
      `第 ${String(season).padStart(2)} 季  人数 ${run.roster.length}  ` +
      `平均年龄 ${avg(ages).toFixed(1)}  平均能力 ${avg(ovrs).toFixed(1)}  ` +
      `纸面 ${profile.overall.toFixed(1)}  ${gate.ok ? 'OK' : 'BAD ' + gate.msg}`,
    );
    if (!gate.ok) break;
    startNextSeason(run);
  }
  console.log(`生涯：${run.career.seasons} 季，${run.career.w}-${run.career.l}，${run.career.titles} 冠`);
  const jerseys = run.retiredJerseys || [];
  if (jerseys.length) {
    console.log(`穹顶 ${jerseys.length} 件：` + jerseys.map((j) => `#${j.num} ${j.cn}（${j.seasons} 季 ${j.titles} 冠 ${j.pts} 分，${j.score} 分）`).join(' · '));
  } else {
    console.log('穹顶 0 件');
  }
  const total = jerseys.reduce((s, j) => s + (j.score || 0), 0);
  console.log(`穹顶总分：${total}`);
}
