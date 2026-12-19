// 赛前部署：效果可叠加/撤销、节间可切换、对手按部署做确定性应对
import { POOL } from '../js/data/players.js';
import { LEGEND_TEAMS } from '../js/data/league.js';
import { newRun, autoLineup } from '../js/state.js';
import { teamProfile } from '../js/sim/ratings.js';
import { makeOpponent, createGame, simulateFull, setGamePlan, winner } from '../js/sim/engine.js';
import { PLANS, PLAN_BY_ID, opponentTacticsFor } from '../js/data/scouting.js';

let failed = 0;
function ok(name, cond, extra = '') {
  if (cond) console.log(`  ✓ ${name}`);
  else { failed++; console.log(`  ✗ ${name} ${extra}`); }
}

ok('四个赛前部署齐全', PLANS.length === 4 && ['lock-star', 'pack-paint', 'run-and-gun', 'slow-down'].every((id) => PLAN_BY_ID[id]),
  PLANS.map((p) => p.id).join(','));
ok('放慢节奏改变节奏与攻防', PLAN_BY_ID['slow-down'].effect.pace === -5 && PLAN_BY_ID['slow-down'].effect.us.def === 2);

function makeGame(seed, plan = null) {
  const run = newRun({ seed });
  run.roster = POOL.slice(0, 8).map((p) => ({ ...p, price: p.salary }));
  autoLineup(run);
  const team = LEGEND_TEAMS[seed % LEGEND_TEAMS.length];
  const opp = makeOpponent(team, POOL, seed ^ 0x1234);
  return createGame({ run, profile: teamProfile(run), opponent: opp, home: true, seed, plan });
}

const g = makeGame(12345);
const snap = (game) => JSON.stringify({
  us: game.bonus.us, them: game.bonus.them,
  usPace: game.teamRating.us.pace, themPace: game.teamRating.them.pace,
});
const base = snap(g);
setGamePlan(g, PLAN_BY_ID['run-and-gun']);
ok('换部署后立即改加成与节奏', g.plan.id === 'run-and-gun' && g.teamRating.us.pace > JSON.parse(base).usPace);
const runGun = snap(g);
setGamePlan(g, PLAN_BY_ID['slow-down']);
ok('节间可再换部署', g.plan.id === 'slow-down' && g.bonus.us.def === JSON.parse(base).us.def + 2);
setGamePlan(g, null);
ok('取消部署恢复基线且保留对手计划', g.plan === null && snap(g) === base);
setGamePlan(g, PLAN_BY_ID['pack-paint']);
setGamePlan(g, PLAN_BY_ID['run-and-gun']);
ok('反复切换不叠加效果', g.plan.id === 'run-and-gun' && snap(g) === runGun);

ok('对手看到放投就多投三分', opponentTacticsFor('pack-paint', 0, 'pack-paint').off === 'three');
ok('对手看到慢节奏且落后就抢回合', (() => { const t = opponentTacticsFor('slow-down', -5, 'slow-down'); return t.off === 'fast' && t.def === 'press'; })());
ok('对手落后时抢三分紧逼', opponentTacticsFor('pack-paint', -8, 'run-and-gun').off === 'three');
ok('对手面对拉快领先就收节奏', opponentTacticsFor('run-and-gun', 5, 'run-and-gun').def === 'zone');

const a = makeGame(777, PLAN_BY_ID['run-and-gun']); simulateFull(a);
const b = makeGame(777, PLAN_BY_ID['run-and-gun']); setGamePlan(b, PLAN_BY_ID['slow-down']); setGamePlan(b, PLAN_BY_ID['run-and-gun']); simulateFull(b);
ok('同种子同部署结果一致', a.score.us === b.score.us && a.score.them === b.score.them && winner(a) === winner(b));
ok('比赛结果无 NaN/平局', [a, b].every((x) => Number.isFinite(x.score.us) && Number.isFinite(x.score.them) && winner(x) !== 'tie'));

if (failed) {
  console.error(`\n${failed} 项失败`);
  process.exit(1);
}
console.log('\n赛前部署检查全部通过');
