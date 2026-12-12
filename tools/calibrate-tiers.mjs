// 校验「阵容更好 → 赢更多」这条因果链是否成立。
// 分别用池子里最强的 8 人、中位 8 人、最弱的 8 人，对阵同一批传奇队。
import { POOL } from '../js/data/players.js';
import { LEGEND_TEAMS } from '../js/data/league.js';
import { teamProfile, overallOf } from '../js/sim/ratings.js';
import { createGame, simulateFull, makeOpponent, winner } from '../js/sim/engine.js';
import { autoLineup } from '../js/state.js';

const N = Number(process.argv[2] || 15);

function rosterOf(players) {
  const run = { roster: players.map((p) => ({ ...p, price: p.salary })), lineup: { starters: [], bench: [] }, system: 'system', training: { off: 0, def: 0, phys: 0, chem: 0 } };
  autoLineup(run);
  return run;
}

const sorted = POOL.slice().sort((a, b) => overallOf(b.r) - overallOf(a.r));
const mid = Math.floor(sorted.length / 2);

// 工资帽内能组出的最强 8 人：每个位置先挑一个买得起的，再补三个最好的
function capRoster(cap = 120) {
  let left = cap;
  const taken = new Set();
  const out = [];
  for (const pos of ['PG', 'SG', 'SF', 'PF', 'C']) {
    const cand = sorted.filter((p) => p.pos === pos && !taken.has(p.id) && p.salary <= left - 0);
    if (!cand.length) continue;
    // 选能力最高、且留足后面四个位置最低价的那个
    for (const p of cand) {
      const rest = 8 - out.length - 1;
      if (p.salary <= left - rest * 4) { out.push(p); taken.add(p.id); left -= p.salary; break; }
    }
  }
  for (const p of sorted) {
    if (out.length >= 8) break;
    if (taken.has(p.id)) continue;
    if (p.salary <= left - Math.max(0, 7 - out.length) * 4) { out.push(p); taken.add(p.id); left -= p.salary; }
  }
  return { players: out, left };
}
const capBest = capRoster();

const tiers = {
  '最强 8 人': sorted.slice(0, 8),
  '工资帽最优': capBest.players,
  '中位 8 人': sorted.slice(mid - 4, mid + 4),
  '最弱 8 人': sorted.slice(-8),
};
console.log(`工资帽最优余 ${capBest.left.toFixed(1)}M:`, capBest.players.map((p) => `${p.cn}(${p.salary})`).join(' '));

for (const [label, players] of Object.entries(tiers)) {
  const run = rosterOf(players);
  const profile = teamProfile(run);
  let w = 0, diff = 0, n = 0;
  const detail = [];
  for (const team of LEGEND_TEAMS) {
    for (let k = 0; k < Math.max(1, Math.round(N / LEGEND_TEAMS.length)); k++) {
      const opp = makeOpponent(team, POOL, (k * 7919) ^ 0x51ab);
      const game = createGame({ run, profile, opponent: opp, home: k % 2 === 0, seed: k * 131 + 17 });
      simulateFull(game);
      if (winner(game) === 'us') w++;
      diff += game.score.us - game.score.them;
      n++;
    }
  }
  detail.push(`${w}/${n}`);
  console.log(`${label.padEnd(8)} 纸面 ${profile.overall.toFixed(1)}  胜率 ${((w / n) * 100).toFixed(0)}%  净胜 ${(diff / n).toFixed(1)}  ${detail[0]}`);
}

// 单点手感波动：同一支队打同一个对手 40 次
const run = rosterOf(sorted.slice(0, 8));
const profile = teamProfile(run);
const scores = [];
for (let i = 0; i < 40; i++) {
  const opp = makeOpponent(LEGEND_TEAMS[0], POOL, 99);
  const game = createGame({ run, profile, opponent: opp, home: true, seed: i * 77 + 3 });
  simulateFull(game);
  scores.push(game.score.us - game.score.them);
}
scores.sort((a, b) => a - b);
console.log('\n同一支队对 96 公牛打 40 场，分差分布：', scores.filter((_, i) => i % 5 === 0).join(' '));
console.log('胜负', scores.filter((s) => s > 0).length, '/ 40');
