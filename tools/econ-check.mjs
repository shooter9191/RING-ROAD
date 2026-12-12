// 长线数值体检：20 季里工资帽余量、阵容年龄、退役节奏
// 用法：node tools/econ-check.mjs [季数]
import { POOL } from '../js/data/players.js';
import { teamProfile } from '../js/sim/ratings.js';
import { createGame, simulateFull, winner, makeOpponent } from '../js/sim/engine.js';
import {
  newRun, dealHand, pickCard, autoLineup, buildSchedule, ROSTER_SIZE, oppSeed,
  accumulateBox, accumulateTeam,
} from '../js/state.js';
import {
  seedContracts, runOffseason, resign, release, signPlayer, startNextSeason, recomputeCap,
  activePool,
} from '../js/dynasty.js';
import { findTeam } from '../js/data/teams.js';

const N = Number(process.argv[2] || 20);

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

const run = newRun({ seed: 20261212 });
run.system = 'system';
run.phase = 'draft';
draftBot(run);
seedContracts(run);

const rows = [];
for (let season = 1; season <= N; season++) {
  run.seasonNo = season;
  run.season = { games: [], idx: 0, record: { w: 0, l: 0 }, log: [] };
  buildSchedule(run);
  run.stats = { wins: 0, losses: 0, bestScore: 0, comeback: false, sweep: false, players: {}, league: {}, team: { pts: 0, opp: 0, games: 0 } };
  const prof = teamProfile(run);
  for (let gi = 0; gi < run.season.games.length; gi++) {
    const sched = run.season.games[gi];
    const team = findTeam(sched.oppId);
    const g = createGame({ run, profile: prof, opponent: makeOpponent(team, activePool(run), oppSeed(run, gi)), home: sched.home, seed: (run.seed + gi * 8191) >>> 0, fatigue: sched.b2b ? 0.12 : 0 });
    simulateFull(g);
    const won = winner(g) === 'us';
    accumulateBox(run, g.box, g.rosters, g.oppName);
    accumulateTeam(run, g.score.us, g.score.them);
    run.season.record[won ? 'w' : 'l']++;
    run.season.idx++;
  }
  run.season.seed = 1 + ((season * 3) % 8);
  run.champion = season % 5 === 0;
  run.eliminated = !run.champion;
  run.phase = 'season';

  const off = runOffseason(run);
  const capLeft = Math.round(run.cap * 10) / 10;
  const ages = run.roster.map((p) => p.age);
  const old = run.roster.filter((p) => p.age >= 33).length;
  const avgAge = (ages.reduce((a, b) => a + b, 0) / ages.length).toFixed(1);
  rows.push({ season, capLeft, baseCap: run.baseCap, avgAge, old, ovr: Math.round(teamProfile(run).overall) });

  // 机器人经营：续约、选秀、补位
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

console.log(`\n${N} 季：`);
console.log('季  帽额   剩余   均龄  33+  纸面');
for (const r of rows) {
  console.log(`${String(r.season).padStart(2)}  ${String(r.baseCap).padStart(5)}  ${String(r.capLeft).padStart(5)}  ${r.avgAge.padStart(4)}  ${String(r.old).padStart(3)}  ${String(r.ovr).padStart(3)}`);
}
const late = rows.filter((r) => r.season >= Math.ceil(N * 0.6));
const avg = (a) => (a.reduce((s, v) => s + v, 0) / a.length).toFixed(1);
console.log(`\n后期（后 40%）平均：帽额 ${avg(late.map((r) => r.baseCap))}，剩余 ${avg(late.map((r) => r.capLeft))}，均龄 ${avg(late.map((r) => Number(r.avgAge)))}，33+ 平均 ${avg(late.map((r) => r.old))} 人`);
console.log(`全程 33+ 出现季数：${rows.filter((r) => r.old > 0).length} / ${N}`);
