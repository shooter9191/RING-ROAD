// 联盟生命周期检查：退役的人不该再出现在选秀池 / 交易市场里，
// 同时要确认打到 40 季以后，交易市场还有报价、选秀还能凑满 8 人。
// 用法：node tools/league-check.mjs [季数]
import { fillRoster } from './fill-roster.mjs';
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
  seedContracts, runOffseason, resign, release, signPlayer, startNextSeason, recomputeCap, canStartSeason,
  activePool,
} from '../js/dynasty.js';
import { buildOffers } from '../js/screens/trade.js';

const N = Number(process.argv[2] || 40);
let fails = 0;
const bad = (m) => { fails++; console.log('  ✗ ' + m); };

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

const run = newRun({ seed: 424242 });
run.system = 'system';
run.phase = 'draft';
draftBot(run);
seedContracts(run);

let offerCounts = [];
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
  runOffseason(run);

  // 报价：每季都应该有得谈
  const offers = buildOffers(run);
  offerCounts.push(offers.length);
  if (offers.length < 2) bad(`第 ${season} 季交易市场只有 ${offers.length} 份报价`);

  // 机器人经营
  const off = run.offseason;
  const exp = run.roster.filter((p) => off.expiring.includes(p.id)).sort((a, b) => b.overall - a.overall);
  for (const p of exp) {
    const price = p.resignPrice ?? Math.round(p.salary * 1.1 * 2) / 2;
    if (run.cap - price >= 3 && p.overall >= 76) resign(run, p.id);
    else release(run, p.id);
  }
  const picks = off.picksLeft || 0;
  for (let pick = 0; pick < picks; pick++) {
    const best = (off.rookies || [])[0];
    if (!best) break;
    const weakest = run.roster.slice().sort((a, b) => a.overall - b.overall)[0];
    const full = run.roster.length >= ROSTER_SIZE;
    if (full && weakest && best.overall <= weakest.overall + 1) break;
    if (run.cap - best.salary * 0.65 < 0) break;
    signPlayer(run, best, { rookie: true, replace: full });
  }
  fillRoster(run);
  recomputeCap(run);
  const gate = canStartSeason(run);
  if (!gate.ok) throw new Error(gate.msg);
  startNextSeason(run);
}

// 检查下一季的选秀池里有没有退役的人
run.draft.hand = [];
dealHand(run, POOL);
const gone = new Set(run.retiredIds || []);
const handRetired = run.draft.hand.filter((c) => gone.has(c.pid));
if (handRetired.length) bad(`选秀手上出现了 ${handRetired.length} 个已退役球员`);

const offers = buildOffers(run);
const offerRetired = offers.filter((o) => (o.getIds || [o.getPid]).some((id) => gone.has(id)));
if (offerRetired.length) bad(`交易报价里出现了 ${offerRetired.length} 个已退役球员`);

console.log(`\n${N} 季跑完：`);
console.log(`  你队里退役 ${gone.size} 人；当前联盟里有 ${activePool(run).length} 个真实球员在线`);
console.log(`  每季报价数：最少 ${Math.min(...offerCounts)}，最多 ${Math.max(...offerCounts)}，最后一季 ${offerCounts[offerCounts.length - 1]}`);
console.log(`  最后一份报价的来源：${offers.map((o) => o.fromName).join(' / ') || '无'}`);
if (!offerRetired.length) console.log('  ✓ 交易市场里没有退役球员');
if (!handRetired.length) console.log('  ✓ 选秀池里没有退役球员');
console.log(fails ? `\n${fails} 项不达标` : '\n全部通过');
process.exit(fails ? 1 : 0);
