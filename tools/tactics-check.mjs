// 赛前部署：效果可叠加/撤销、节间可切换、对手按部署做确定性应对
import { POOL } from '../js/data/players.js';
import { LEGEND_TEAMS } from '../js/data/league.js';
import { newRun, autoLineup } from '../js/state.js';
import { teamProfile } from '../js/sim/ratings.js';
import { makeOpponent, createGame, simulateFull, setGamePlan, setMatchup, winner, MATRIX, OFF_TACTICS, DEF_TACTICS, nextQuarter } from '../js/sim/engine.js';
import { PLANS, PLAN_BY_ID, opponentTacticsFor, scoutReport, counterPlanFor, coachRead, tacticEdge } from '../js/data/scouting.js';
import { planImpactOf, planImpactText } from '../js/sim/settle-game.js';
import { tacticLedgerOf, tacticLedgerLines } from '../js/sim/tactic-ledger.js';

let failed = 0;
function ok(name, cond, extra = '') {
  if (cond) console.log(`  ✓ ${name}`);
  else { failed++; console.log(`  ✗ ${name} ${extra}`); }
}

ok('四个赛前部署齐全', PLANS.length === 4 && ['lock-star', 'pack-paint', 'run-and-gun', 'slow-down'].every((id) => PLAN_BY_ID[id]),
  PLANS.map((p) => p.id).join(','));
ok('放慢节奏改变节奏与攻防', PLAN_BY_ID['slow-down'].effect.pace === -5 && PLAN_BY_ID['slow-down'].effect.us.def === 2);
ok('四套部署都有固定的克制与代价说明', PLANS.every((p) => p.desc && p.hint && p.cost));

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

// 球探证据与教练组解读
const evRun = newRun({ seed: 222 });
evRun.roster = POOL.slice(0, 8).map((p) => ({ ...p, price: p.salary }));
autoLineup(evRun);
const evTeam = LEGEND_TEAMS[2];
const evOpp = makeOpponent(evTeam, POOL, 333);
const report = scoutReport(evTeam, evOpp.players, teamProfile(evRun));
ok('球探报告给出三分占比、节奏、单打和核心依赖证据',
  report.evidence && report.evidence.text.includes('三分出手') && report.evidence.text.includes('节奏')
  && Number.isFinite(report.evidence.threePct) && Number.isFinite(report.evidence.isoPct) && Number.isFinite(report.evidence.starGap));
ok('每套对手计划都有对应的针对部署', PLANS.every((p) => counterPlanFor(p.id) && PLAN_BY_ID[counterPlanFor(p.id).id]));
ok('教练组解读能稳定重放', JSON.stringify(coachRead('pack-paint', 123, 1)) === JSON.stringify(coachRead('pack-paint', 123, 1)));

// 核心对位：状态可设置/取消，且指定主防人确实会改变比赛结果（不总是，但至少某些种子会）
const mm = makeGame(12345, PLAN_BY_ID['pack-paint']);
const oppCore = mm.rosters.them.slice().sort((x, y) => y.r.off - x.r.off)[0];
const ourBest = mm.rosters.us.slice().sort((x, y) => y.r.def - x.r.def)[0];
const ourWorst = mm.rosters.us.slice().sort((x, y) => x.r.def - y.r.def)[0];
setMatchup(mm, oppCore.id, ourBest.id);
ok('可以指定核心对位并取消', mm.matchup?.oppId === oppCore.id && mm.matchup?.usId === ourBest.id
  && (setMatchup(mm, null, null), mm.matchup === null));
let changed = 0;
for (let s = 0; s < 18; s++) {
  const g1 = makeGame(9000 + s, PLAN_BY_ID['pack-paint']);
  const g2 = makeGame(9000 + s, PLAN_BY_ID['pack-paint']);
  const core = g1.rosters.them.slice().sort((x, y) => y.r.off - x.r.off)[0];
  const best = g1.rosters.us.slice().sort((x, y) => y.r.def - x.r.def)[0];
  const worst = g1.rosters.us.slice().sort((x, y) => x.r.def - y.r.def)[0];
  setMatchup(g1, core.id, best.id);
  setMatchup(g2, core.id, worst.id);
  simulateFull(g1); simulateFull(g2);
  if (g1.score.us !== g2.score.us || g1.score.them !== g2.score.them) changed++;
}
ok('指定最强/最弱防守人会对结果产生影响', changed > 0, `changed=${changed}`);
const impactGame = makeGame(4242, PLAN_BY_ID['pack-paint']);
setMatchup(impactGame, impactGame.rosters.them[0].id, impactGame.rosters.us[0].id);
simulateFull(impactGame);
const impact = planImpactOf(impactGame);
ok('赛后部署影响统计可读', impact && impact.planId === 'pack-paint' && impact.oppTpa >= 0
  && planImpactText(impact).includes('对手三分') && planImpactText(impact).includes('投'));
const noPlan = makeGame(4242);
simulateFull(noPlan);
ok('没有部署时不伪造赛后影响', planImpactOf(noPlan) === null);

// 攻防选择标签：进攻看自己命中倍率，防守看对手命中倍率（越低越好）
ok('战术克制标签方向正确', tacticEdge('off', 'three', 'zone', MATRIX).verdict === 'good'
  && tacticEdge('off', 'iso', 'double', MATRIX).verdict === 'bad'
  && tacticEdge('off', 'balanced', 'man', MATRIX).verdict === 'flat'
  && tacticEdge('def', 'zone', 'paint', MATRIX).verdict === 'good'
  && tacticEdge('def', 'double', 'paint', MATRIX).verdict === 'bad');

// 攻防账：每个球权按当时我方战术记账，不抽随机数，总数与 box 对得上
const ledgerGame = makeGame(555, PLAN_BY_ID['run-and-gun']);
simulateFull(ledgerGame);
const ledger = tacticLedgerOf(ledgerGame);
const offRows = Object.values(ledger.off || {});
const defRows = Object.values(ledger.def || {});
const sum = (rows, key) => rows.reduce((s, r) => s + (r[key] || 0), 0);
ok('攻防账同时记录进攻与防守战术', offRows.length > 0 && defRows.length > 0
  && sum(offRows, 'poss') > 0 && sum(defRows, 'poss') > 0);
ok('攻防账与球权结果一致', sum(offRows, 'pts') === ledgerGame.score.us
  && sum(defRows, 'pts') === ledgerGame.score.them
  && sum(offRows, 'fga') === ledgerGame.rosters.us.reduce((s, p) => s + (ledgerGame.box[p.id]?.fga || 0), 0));
ok('攻防账可读且没有空战术名', (() => {
  const lines = tacticLedgerLines(ledger, { off: OFF_TACTICS, def: DEF_TACTICS }, { limit: 5 });
  return lines.length > 0
    && lines.every((l) => l.includes('回合') && (l.includes('得') || l.includes('丢')) && !l.includes('undefined'));
})(), JSON.stringify(tacticLedgerLines(ledger, { off: OFF_TACTICS, def: DEF_TACTICS }, { limit: 2 })));

// 同种子同部署：攻防账内容完全一致（记账不消耗随机数）
const ledgerGame2 = makeGame(555, PLAN_BY_ID['run-and-gun']);
simulateFull(ledgerGame2);
ok('记账不改变比赛结果也不引入随机', JSON.stringify(ledger) === JSON.stringify(tacticLedgerOf(ledgerGame2))
  && ledgerGame.score.us === ledgerGame2.score.us && ledgerGame.score.them === ledgerGame2.score.them);

// 对手变阵：nextQuarter 需要记录变化；先跑一节，再看下一节的确定性调整
const changeGame = makeGame(999);
changeGame.score.us = 40; changeGame.score.them = 55;
nextQuarter(changeGame);
const expectedChange = opponentTacticsFor(changeGame.oppPlanId, -15, null);
ok('节间对手变阵会留下可播报的变化', changeGame.oppTacticChange?.changed === true
  && changeGame.tactics.them.off === expectedChange.off && changeGame.tactics.them.def === expectedChange.def);

if (failed) {
  console.error(`\n${failed} 项失败`);
  process.exit(1);
}
console.log('\n赛前部署检查全部通过');
