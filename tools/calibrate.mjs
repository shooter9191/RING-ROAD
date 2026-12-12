// 无头校准：批量模拟比赛，看比分分布、胜负率与体系影响。
// 用法：node tools/calibrate.mjs [场次]
import { POOL } from '../js/data/players.js';
import { LEGEND_TEAMS } from '../js/data/league.js';
import { teamProfile } from '../js/sim/ratings.js';
import { createGame, simulateFull, makeOpponent, winner } from '../js/sim/engine.js';
import { autoLineup } from '../js/state.js';
import { rng, shuffle } from '../js/ui/dom.js';

const N = Number(process.argv[2] || 400);
const r = rng(20251208);

function buildRun(seed, systemId = 'system', spent = 120) {
  const rr = rng(seed);
  const picked = shuffle(rr, POOL).slice(0, 8);
  const roster = picked.map((p) => ({ ...p, price: p.salary }));
  const run = {
    roster, lineup: { starters: [], bench: [] },
    system: systemId, training: { off: 0, def: 0, phys: 0, chem: 0 },
  };
  autoLineup(run);
  void spent;
  return run;
}

const rows = [];
let usWins = 0;
for (let i = 0; i < N; i++) {
  const run = buildRun(i * 977 + 13);
  const profile = teamProfile(run);
  const team = LEGEND_TEAMS[Math.floor(r() * LEGEND_TEAMS.length)];
  const opp = makeOpponent(team, POOL, (i * 7919) ^ 0x1234);
  const game = createGame({ run, profile, opponent: opp, home: r() < 0.5, seed: i * 31 + 7 });
  simulateFull(game);
  const w = winner(game);
  if (w === 'us') usWins++;
  rows.push({
    us: game.score.us, them: game.score.them,
    diff: game.score.us - game.score.them,
    ovr: profile.overall, oppOvr: (team.off + team.def) / 2,
    q: game.q,
  });
}

const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const pct = (a, p) => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length * p)]; };
const us = rows.map((x) => x.us);
const them = rows.map((x) => x.them);

console.log(`模拟 ${N} 场`);
console.log(`我方得分  平均 ${avg(us).toFixed(1)}  最低 ${Math.min(...us)}  最高 ${Math.max(...us)}  p10 ${pct(us, 0.1)} p90 ${pct(us, 0.9)}`);
console.log(`对手得分  平均 ${avg(them).toFixed(1)}  最低 ${Math.min(...them)}  最高 ${Math.max(...them)}  p10 ${pct(them, 0.1)} p90 ${pct(them, 0.9)}`);
console.log(`场均分差  ${avg(rows.map((x) => x.diff)).toFixed(1)}`);
console.log(`胜率      ${((usWins / N) * 100).toFixed(1)}%`);
console.log(`加时场次  ${rows.filter((x) => x.q > 4).length}`);

// 不同实力档位的胜率
const bins = {};
for (const row of rows) {
  const k = Math.round(row.ovr - row.oppOvr);
  bins[k] = bins[k] || { n: 0, w: 0 };
  bins[k].n++;
  if (row.diff > 0) bins[k].w++;
}
console.log('\n实力差(我方-对手) → 胜率');
for (const k of Object.keys(bins).map(Number).sort((a, b) => a - b)) {
  const b = bins[k];
  if (b.n < 5) continue;
  console.log(`  ${k > 0 ? '+' : ''}${k} 分  ${((b.w / b.n) * 100).toFixed(0)}%  (n=${b.n})`);
}

// 体系差异
console.log('\n体系影响（同种子对手，我方 90 场）');
for (const sys of ['system', 'run-gun', 'grit', 'pace-space', 'iso', 'motion']) {
  let w = 0, diff = 0, n = 0;
  for (let i = 0; i < 90; i++) {
    const run = buildRun(i * 977 + 13, sys);
    const profile = teamProfile(run);
    const team = LEGEND_TEAMS[i % LEGEND_TEAMS.length];
    const opp = makeOpponent(team, POOL, (i * 7919) ^ 0x1234);
    const game = createGame({ run, profile, opponent: opp, home: i % 2 === 0, seed: i * 31 + 7 });
    simulateFull(game);
    if (winner(game) === 'us') w++;
    diff += game.score.us - game.score.them;
    n++;
  }
  const gate = teamProfile(buildRun(13, sys)).gate;
  console.log(`  ${sys.padEnd(11)} 胜率 ${((w / n) * 100).toFixed(0)}%  净胜 ${(diff / n).toFixed(1)}  门槛 ${gate.ok ? '达标' : '未达'}`);
}
