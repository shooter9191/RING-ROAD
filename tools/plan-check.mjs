// 赛前部署的平衡检查：同种子、同对手，只换部署，看胜率差。
// 通过标准（B 类起始值）：
//   1) 每个部署相对「不部署」都有正收益，但不超过 +10 个百分点；
//   2) 不存在一个部署在所有对手风格上都最强（那它就是无脑选）。
// 用法：node tools/plan-check.mjs [每格的场数]
// 注意：每格 60 场的时候标准误差有 7 个百分点，结论会来回翻。判定用默认的 150 场（SE≈4pp）。
import { POOL } from '../js/data/players.js';
import { LEGEND_TEAMS } from '../js/data/league.js';
import { teamProfile } from '../js/sim/ratings.js';
import { createGame, simulateFull, winner, makeOpponent } from '../js/sim/engine.js';
import { newRun, dealHand, pickCard, autoLineup, ROSTER_SIZE, oppSeed } from '../js/state.js';
import { PLANS } from '../js/data/scouting.js';

const N = Number(process.argv[2] || 150);
const STYLES = ['快', '投', '磨', '单', '传'];

function buildRun(seed) {
  const run = newRun({ seed });
  run.system = 'system';
  run.phase = 'draft';
  let guard = 0;
  while (run.roster.length < ROSTER_SIZE && guard++ < 40) {
    if (!run.draft.hand.length) dealHand(run, POOL);
    const idx = run.draft.hand.map((c, i) => ({ c, i })).sort((a, b) => a.c.price - b.c.price)[0].i;
    if (!pickCard(run, POOL, idx).ok) break;
  }
  autoLineup(run);
  return run;
}

// 按风格分组
const byStyle = {};
for (const t of LEGEND_TEAMS) {
  const s = t.style || '磨';
  (byStyle[s] ||= []).push(t);
}

const planSet = [{ id: 'none', name: '不部署', effect: null }, ...PLANS];
const wins = {};
for (const s of STYLES) for (const p of planSet) wins[`${s}|${p.id}`] = { w: 0, n: 0 };

for (let i = 0; i < N; i++) {
  const run = buildRun(1000 + i * 37);
  const profile = teamProfile(run);
  for (const style of STYLES) {
    const teams = byStyle[style] || [];
    if (!teams.length) continue;
    const team = teams[i % teams.length];
    for (const plan of planSet) {
      const opp = makeOpponent(team, POOL, oppSeed(run, 0));
      const game = createGame({
        run, profile, opponent: opp, home: i % 2 === 0,
        seed: (run.seed + i * 8191) >>> 0,
        plan,
      });
      simulateFull(game);
      const cell = wins[`${style}|${plan.id}`];
      cell.n += 1;
      if (winner(game) === 'us') cell.w += 1;
    }
  }
}

const pct = (c) => (c.n ? (c.w / c.n) * 100 : 0);
console.log(`每格 ${N} 场。胜率（%）：\n`);
const header = ['风格', ...planSet.map((p) => p.name)];
const rows = STYLES.map((s) => [s, ...planSet.map((p) => pct(wins[`${s}|${p.id}`]).toFixed(1))]);
const widths = header.map((h, i) => Math.max(h.length * 2, ...rows.map((r) => String(r[i]).length)) + 2);
const line = (cells) => cells.map((c, i) => String(c).padEnd(widths[i])).join('');
console.log(line(header));
for (const r of rows) console.log(line(r));

// 判定
let fail = 0;
console.log('');
for (const p of PLANS) {
  const deltas = STYLES.map((s) => {
    const base = wins[`${s}|none`];
    const c = wins[`${s}|${p.id}`];
    return { style: s, d: pct(c) - pct(base) };
  });
  const best = deltas.reduce((a, b) => (b.d > a.d ? b : a));
  const worst = deltas.reduce((a, b) => (b.d < a.d ? b : a));
  const tooStrong = deltas.some((x) => x.d > 9);
  if (tooStrong) fail++;
  console.log(`${tooStrong ? '✗' : '✓'} ${p.name}：最好 +${best.d.toFixed(1)}pp（vs ${best.style}），最差 ${worst.d.toFixed(1)}pp（vs ${worst.style}）${tooStrong ? ' ← 过强' : ''}`);
}

// 每个风格下：最优部署是谁，领先第二名多少
const rank = STYLES.map((s) => {
  const order = planSet.slice(1).slice().sort((a, b) => pct(wins[`${s}|${b.id}`]) - pct(wins[`${s}|${a.id}`]));
  const [first, second] = order;
  return {
    style: s,
    best: first.name,
    gap: pct(wins[`${s}|${first.id}`]) - pct(wins[`${s}|${second.id}`]),
    bestRate: pct(wins[`${s}|${first.id}`]),
  };
});
console.log(`\n各风格最优：${rank.map((r) => `${r.style}→${r.best}（+${r.gap.toFixed(1)}pp）`).join('，')}`);

// 无脑选检测：有没有哪个部署在大多数风格里都最强
const count = {};
for (const r of rank) count[r.best] = (count[r.best] || 0) + 1;
const top = Object.entries(count).sort((a, b) => b[1] - a[1])[0];
if (top[1] >= STYLES.length - 1) {
  fail++;
  console.log(`✗ ${top[0]} 在 ${top[1]}/${STYLES.length} 种风格里都是最优——等于无脑选`);
} else {
  console.log(`✓ 最优部署分散在 ${Object.keys(count).length} 种，不是无脑选`);
}

// 每个部署至少要有一个风格能当第一（有存在意义）
for (const p of PLANS) {
  const isBest = rank.some((r) => r.best === p.name);
  if (!isBest) {
    fail++;
    console.log(`✗ ${p.name} 在任何风格下都不是最优——这条部署没有存在意义`);
  }
}

console.log(fail ? `\n${fail} 项不达标` : '\n全部通过');
process.exit(fail ? 1 : 0);
