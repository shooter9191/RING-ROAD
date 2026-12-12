// 无头通关测试：把一整季跑完，看流程有没有断层、结果分布是否合理。
// 用法：node tools/playthrough.mjs [局数]
import { POOL } from '../js/data/players.js';
import { LEGEND_TEAMS } from '../js/data/league.js';
import { findTeam } from '../js/data/teams.js';
import { teamProfile } from '../js/sim/ratings.js';
import { createGame, simulateFull, winner, makeOpponent } from '../js/sim/engine.js';
import {
  newRun, dealHand, pickCard, autoLineup, buildSchedule, simulateStandings,
  ROSTER_SIZE, CAP,
} from '../js/state.js';
import {
  ensureBracket, currentSeries, recordPlayoffGame, advanceRound, applyReward, simOthers,
} from '../js/screens/bracket.js';
import { seedContracts, activePool } from '../js/dynasty.js';

const N = Number(process.argv[2] || 120);

function draft(run) {
  run.system = run.system || 'system';
  run.phase = 'draft';
  let guard = 0;
  while (run.roster.length < ROSTER_SIZE && guard++ < 40) {
    if (!run.draft.hand.length) dealHand(run, POOL);
    const left = ROSTER_SIZE - run.roster.length;
    const ok = run.draft.hand
      .map((c, i) => ({ c, i }))
      .filter(({ c }) => run.cap - c.price >= (left - 1) * 4)
      .sort((a, b) => b.c.price - a.c.price);
    if (!ok.length) { console.log('  卡死：没有买得起的牌'); break; }
    pickCard(run, POOL, ok[0].i);
  }
  autoLineup(run);
  seedContracts(run);
}

const systems = ['system', 'run-gun', 'grit', 'pace-space', 'iso', 'motion', 'twin-towers'];
const results = { champ: 0, playoff: 0, out: 0, records: [], seedSum: 0, rounds: [], ovr: [], core: [] };

for (let i = 0; i < N; i++) {
  const run = newRun({ seed: 1000 + i * 37 });
  run.system = systems[i % systems.length];
  draft(run);
  if (run.roster.length < ROSTER_SIZE) { results.out++; continue; }
  {
    const prof = teamProfile(run);
    results.ovr.push(prof.overall);
    results.core.push(run.roster.filter((p) => p.role === 'core').length);
  }
  buildSchedule(run);

  // 10 场常规赛
  for (let g = 0; g < run.season.games.length; g++) {
    const sched = run.season.games[g];
    const team = findTeam(sched.oppId);
    const profile = teamProfile(run);
    const opp = makeOpponent(team, activePool(run), (run.seed ^ (g * 2654435761)) >>> 0);
    const game = createGame({ run, profile, opponent: opp, home: sched.home, seed: (run.seed + g * 8191) >>> 0, fatigue: sched.b2b ? 0.12 : 0 });
    simulateFull(game);
    const won = winner(game) === 'us';
    run.season.games[g].result = { us: game.score.us, them: game.score.them, win: won };
    run.season.record[won ? 'w' : 'l']++;
    run.season.idx++;
  }

  const rows = simulateStandings(run);
  run.season.standings = rows;
  const me = rows.find((r) => r.me);
  run.season.seed = me.seed;
  results.records.push([run.season.record.w, run.season.record.l]);
  results.seedSum += me.seed;

  if (me.seed > 8) { results.out++; continue; }
  results.playoff++;

  run.phase = 'playoffs';
  ensureBracket(run);
  let roundsWon = 0;
  let guard = 0;
  while (guard++ < 40) {
    const info = currentSeries(run);
    if (!info) { advanceRound(run); if (run.bracket.champion) break; continue; }
    const profile = teamProfile(run);
    const team = findTeam(info.oppId);
    const opp = makeOpponent(team, POOL, (run.seed ^ (guard * 104729)) >>> 0);
    const game = createGame({
      run, profile, opponent: opp, home: info.home,
      seed: (run.seed + guard * 977) >>> 0,
    });
    simulateFull(game);
    const won = winner(game) === 'us';
    const r = recordPlayoffGame(run, won);
    if (run.rewardPending) applyReward(run, ['off', 'def', 'chem'][guard % 3]);
    if (r.ended) {
      if (r.won) roundsWon++;
      if (!r.won) break;
      simOthers(run);
      const champ = advanceRound(run);
      if (champ) { run.bracket.champion = 'me'; break; }
    }
  }
  results.rounds.push(roundsWon);
  if (run.bracket.champion === 'me') results.champ++;
}

const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const pct = (x) => ((x / N) * 100).toFixed(1);
console.log(`跑了 ${N} 季（工资帽 $${CAP}M，8 人）`);
console.log(`常规赛平均 ${avg(results.records.map((r) => r[0])).toFixed(1)} 胜 ${avg(results.records.map((r) => r[1])).toFixed(1)} 负`);
console.log(`平均排名 ${(results.seedSum / Math.max(1, results.records.length)).toFixed(1)}`);
console.log(`进季后赛 ${results.playoff} 季 (${pct(results.playoff)}%)`);
console.log(`夺冠 ${results.champ} 季 (${pct(results.champ)}%)`);
if (results.rounds.length) console.log(`季后赛场均通过 ${avg(results.rounds).toFixed(2)} / 3 轮`);
if (results.ovr.length) {
  console.log(`签完的纸面实力 平均 ${avg(results.ovr).toFixed(1)}  最低 ${Math.min(...results.ovr).toFixed(1)}  最高 ${Math.max(...results.ovr).toFixed(1)}`);
  console.log(`核心签 平均 ${avg(results.core).toFixed(1)} 个`);
}
