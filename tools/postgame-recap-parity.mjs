// 对传入的两个工作树各逐场结算；只忽略年鉴瞬间的实际打点时间和新增展示数据。
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const baseline = process.argv[2];
assert.ok(baseline, '用法：node tools/postgame-recap-parity.mjs <基线工作树目录>');
async function evaluate(root) {
  const load = (name) => import(pathToFileURL(path.resolve(root, 'js', name)));
  const [{ newRun, autoLineup, buildSchedule, oppSeed }, { activePool, seedContracts, prepareGameLineup },
    { findTeam }, { SYSTEMS }, { POOL }, { teamProfile }, { createGame, makeOpponent, simulateFull, winner }, { settleGame }, { PLAN_BY_ID }] = await Promise.all([
    load('state.js'), load('dynasty.js'), load('data/teams.js'), load('data/systems.js'), load('data/players.js'), load('sim/ratings.js'),
    load('sim/engine.js'), load('sim/settle-game.js'), load('data/scouting.js'),
  ]);
  const data = [];
  for (let s = 0; s < 12; s++) {
    const run = newRun({ seed: 4101 + s * 733 });
    run.system = SYSTEMS[s % SYSTEMS.length].id;
    run.phase = 'season';
    run.seasonNo = 1 + s;
    run.roster = POOL.slice(s * 3, s * 3 + 8).map((p) => ({ ...p, r: {...p.r}, price: 10 }));
    autoLineup(run);
    seedContracts(run);
    buildSchedule(run);
    for (let i = 0; i < 10; i++) {
      const f = run.season.games[i];
      if (i % 3 === 0) f.plan = 'pack-paint';
      prepareGameLineup(run);
      const opponent = makeOpponent(findTeam(f.oppId),activePool(run, f.oppId),oppSeed(run,i));
      const g = createGame({run, profile: teamProfile(run),opponent,home:f.home, seed:(run.seed+i*31)>>>0,fatigue:f.b2b ? 0.12 : 0,plan:PLAN_BY_ID[f.plan]||null});
      simulateFull(g);
      settleGame(run,g,f);
      data.push({win:winner(g), score:g.score, quarters:g.quarters, box:g.box, events:g.events, round:run.season.idx,
        standings:run.season.standings, injuries:run.roster.map(p=>p.injury), stats:structuredClone(run.stats),
        ledger:run.lastTacticLedger, almanac:run.almanac.moments.map(({at,...m})=>m)});
    }
  }
  return data;
}

const actual = await evaluate('.');
const reference = await evaluate(baseline);
assert.equal(actual.length,120);
assert.deepEqual(actual,reference);
console.log('✓ 120 场同种子：比分、分节、全员数据、回合事件、赛程、伤病、账本与基线完全一致');
