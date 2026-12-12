// 校验穹顶分数：每件球衣的 score 是否等于公式，总分是否等于逐件之和。
// 用法：node tools/jersey-check.mjs [季数]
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
  seedContracts, runOffseason, resign, release, signPlayer, startNextSeason, recomputeCap,
  legacyScore, dynastyScore, jerseyParts,
} from '../js/dynasty.js';

const N = Number(process.argv[2] || 12);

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

let fails = 0;
const bad = (msg) => { fails++; console.log('  ✗ ' + msg); };
const ok = (msg) => console.log('  ✓ ' + msg);

const run = newRun({ seed: 12345 });
run.system = 'system';
run.phase = 'draft';
draftBot(run);
seedContracts(run);

for (let season = 1; season <= N; season++) {
  run.seasonNo = season;
  run.season = { games: [], idx: 0, record: { w: 0, l: 0 }, log: [] };
  buildSchedule(run);
  run.stats = { wins: 0, losses: 0, bestScore: 0, comeback: false, sweep: false, players: {}, league: {}, team: { pts: 0, opp: 0, games: 0 } };
  const prof = teamProfile(run);
  for (let gi = 0; gi < run.season.games.length; gi++) {
    const sched = run.season.games[gi];
    const team = findTeam(sched.oppId);
    const g = createGame({ run, profile: prof, opponent: makeOpponent(team, POOL, oppSeed(run, gi)), home: sched.home, seed: (run.seed + gi * 8191) >>> 0, fatigue: sched.b2b ? 0.12 : 0 });
    simulateFull(g);
    const won = winner(g) === 'us';
    accumulateBox(run, g.box, g.rosters, g.oppName);
    accumulateTeam(run, g.score.us, g.score.them);
    run.season.record[won ? 'w' : 'l']++;
    run.season.idx++;
  }
  run.season.seed = 1 + ((season * 3) % 8);
  run.champion = season % 4 === 0;
  run.eliminated = !run.champion;
  run.phase = 'season';

  // 记录每个球员在退役前的累计值，用来和球衣数据对比
  const before = new Map(run.roster.map((p) => [p.id, {
    seasons: p.teamSeasons || 0, pts: p.teamPts || 0, titles: p.teamTitles || 0, peak: p.peakOvr || 0,
  }]));

  runOffseason(run);

  // 这一夏退役的人：存下来的 breakdown 必须和显示的四项对得上
  for (const j of run.retiredJerseys || []) {
    if (j.__checked) continue;
    j.__checked = true;
    const parts = jerseyParts(j);
    const sum = parts.seasons + parts.titles + parts.points + parts.star + (parts.honors || 0);
    if (sum !== j.score) bad(`${j.cn} 分解相加 ${sum} ≠ 存的分数 ${j.score}`);
    if (parts.seasons !== j.seasons * 8) bad(`${j.cn} 季数分不对`);
    if (parts.titles !== j.titles * 55) bad(`${j.cn} 冠军分不对`);
    if (parts.points !== Math.round(j.pts / 80)) bad(`${j.cn} 得分分不对`);
    const expectStar = (j.peak >= 88 ? 8 : 0);
    if (parts.star !== expectStar) bad(`${j.cn} 门面分不对：存 ${parts.star}，巅峰 ${j.peak} 应为 ${expectStar}`);
  }
  void before;

  // 简易机器人
  const off = run.offseason;
  const exp = run.roster.filter((p) => off.expiring.includes(p.id)).sort((a, b) => b.overall - a.overall);
  for (const p of exp) {
    const price = p.resignPrice ?? Math.round(p.salary * 1.1 * 2) / 2;
    if (run.cap - price >= 3 && p.overall >= 76) resign(run, p.id);
    else release(run, p.id);
  }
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
  startNextSeason(run);
}

const jerseys = run.retiredJerseys || [];
console.log(`\n${N} 季里挂了 ${jerseys.length} 件球衣：`);
let sum = 0;
for (const j of jerseys) {
  sum += j.score;
  const p = jerseyParts(j);
  console.log(`  #${String(j.num).padStart(2)} ${j.cn}　${j.seasons} 季 ${j.titles} 冠　队史 ${j.pts} 分　巅峰 ${j.peak}　${p.seasons}+${p.titles}+${p.points}+${p.star}+${p.honors || 0} = ${j.score}`);
}
console.log(`逐件相加 = ${sum}，dynastyScore() = ${dynastyScore(run)}`);
if (sum !== dynastyScore(run)) bad('总分 ≠ 逐件之和');
else ok('总分 = 逐件之和');

// 检查有没有负分/异常大的分数
for (const j of jerseys) {
  if (!Number.isFinite(j.score) || j.score <= 0) bad(`${j.cn} 分数异常：${j.score}`);
  if (j.pts < 0 || !Number.isFinite(j.pts)) bad(`${j.cn} 队史得分异常：${j.pts}`);
}
if (jerseys.every((j) => Number.isFinite(j.score) && j.score > 0)) ok('每件分数都是正数');

console.log(fails ? `\n${fails} 项不达标` : '\n全部通过');
process.exit(fails ? 1 : 0);
