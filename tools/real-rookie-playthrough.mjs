// 同一脚本分别 run 在基线和试点分支；有头 UI 由另外的冒烟检查覆盖。
import assert from 'node:assert/strict';
import { EDITION_HISTORY } from '../js/data/edition-history.js';
import { ALL_PLAYERS, personIdOf } from '../js/data/player-editions.js';
import { findTeam } from '../js/data/teams.js';
import { SYSTEMS } from '../js/data/systems.js';
import { teamProfile } from '../js/sim/ratings.js';
import { createGame, simulateFull, makeOpponent, winner } from '../js/sim/engine.js';
import { settleGame } from '../js/sim/settle-game.js';
import { userDraftSlot } from '../js/sim/draft-assets.js';
import { currentSeries, recordPlayoffGame, advanceRound, applyReward } from '../js/screens/bracket.js';
import { newRun, dealHand, pickCard, autoLineup, buildSchedule, oppSeed } from '../js/state.js';
import { seedContracts, prepareGameLineup, runOffseason, activePool, resign, release, signPlayer, startNextSeason, canStartSeason } from '../js/dynasty.js';
import { rng } from '../js/ui/dom.js';
import { fillRoster } from './fill-roster.mjs';

globalThis.document = { querySelector: () => null };
const n = Number(process.argv[2] || 24);
const favorReal = process.argv.includes('--favor-real');
const report = { seeds: n, games: 0, wins: 0, titles: 0, lateStarters: 0, lateReal: 0, lateDraftedReal: 0, lateCap: 0, entrants: 0, ages: {}, picked: 0, offered: 0, classesWithReal: 0, aiSelected: 0, undrafted: 0 };
const isReal = (p) => /^p\d+$/.test(personIdOf(p));
function play(run, fixture, opponentSeed, gameSeed) {
  prepareGameLineup(run);
  const opponent = makeOpponent(findTeam(fixture.oppId), activePool(run, fixture.oppId), opponentSeed);
  const g = createGame({ run, profile: teamProfile(run), opponent, home: fixture.home, seed: gameSeed, fatigue: fixture.b2b ? 0.12 : 0 });
  simulateFull(g);
  settleGame(run, g, fixture);
  report.games++;
  return winner(g) === 'us';
}
function closeOtherSeries(run) {
  // 与对阵页 simOthers 同种子同算法；本队用真实引擎逐场打。
  const r = rng((run.seed ^ (run.bracket.round * 2654435761) ^ 0x51ed2701) >>> 0);
  const round = run.bracket.rounds[run.bracket.round];
  const strength = (id) => { const t = findTeam(id); return t ? (t.off+t.def)/2 : 80; };
  for (const s of round.series) {
    if (s.done || s.a === 'me' || s.b === 'me') continue;
    const goal = Math.ceil(round.bestOf / 2);
    const chance = 1 / (1 + Math.exp(-(strength(s.a) - strength(s.b))/4));
    while (s.w.a < goal && s.w.b < goal) s.w[r() < chance ? 'a' : 'b']++;
    s.done = true;
    s.winner = s.w.a > s.w.b ? s.a : s.b;
  }
}
for (let i=0; i<n; i++) {
  const run = newRun({seed: 8191 * (i+1)});
  run.system = SYSTEMS[i % SYSTEMS.length].id;
  while (run.roster.length < 8) {
    dealHand(run, ALL_PLAYERS);
    const pick = run.draft.hand.map((c, j) => ({...c, j}))
      .filter((c) => run.cap - c.price >= (7-run.roster.length)*4).sort((a,b)=>b.price-a.price)[0];
    assert.ok(pick && pickCard(run, ALL_PLAYERS, pick.j).ok);
  }
  autoLineup(run);
  seedContracts(run);
  buildSchedule(run);
  for (let season=1; season<=15; season++) {
    if (season >= 10) {
      for (const id of run.lineup.starters) {
        const p = run.roster.find((x) => x.id === id);
        assert.ok(p);
        report.lateStarters++;
        report.lateReal += Number(isReal(p));
        report.lateDraftedReal += Number(!!p.realRookie);
      }
      report.lateCap += run.cap;
    }
    for (let k=0; k<10; k++) {
      const f = run.season.games[k];
      report.wins += Number(play(run, f, oppSeed(run, k), (run.seed+k*31)>>>0));
    }
    while (run.phase === 'playoffs') {
      const info = currentSeries(run);
      assert.ok(info);
      const { roundIndex, gameNo, oppId, home } = info;
      const won = play(run,{oppId, home, playoff:true},(run.seed^(roundIndex*8191+gameNo*131))>>>0,(run.seed+gameNo*977)>>>0);
      const result = recordPlayoffGame(run, won);
      if (!result.ended) continue;
      if (!result.won) { run.eliminated = true; run.phase='result'; break; }
      closeOtherSeries(run);
      if (advanceRound(run)) { run.champion = run.bracket.champion === 'me'; run.phase='result'; break; }
      applyReward(run, 'off');
    }
    report.titles += Number(!!run.champion);
    if (season === 15) break;
    const off = runOffseason(run);
    for (const id of off.expiring.slice().sort((a,b)=>run.roster.find(p=>p.id===b).overall-run.roster.find(p=>p.id===a).overall)) {
      const p = run.roster.find(x=>x.id===id);
      if (p.overall < 74 || !resign(run, id).ok) release(run, id);
    }
    const entrants = [...off.rookies.filter(p=>p.realRookie), ...off.draft.log.filter(p=>p.realRookie)];
    report.classesWithReal += Number(entrants.length > 0);
    for (const p of entrants) {
      report.entrants++;
      const age = p.age || EDITION_HISTORY[p.playerId]?.[3];
      report.ages[age] = (report.ages[age]||0)+1;
    }
    report.offered += Number(off.rookies.some((p) => p.realRookie));
    while (userDraftSlot(off)?.owner === 'me') {
      const full = run.roster.length >= 8;
      const floor = full ? Math.min(...run.roster.map(p=>p.overall))+0.5 : 0;
      const candidates = off.rookies.slice(0,6);
      for(const p of off.rookies) if ((p.realRookie || p.scout) && !candidates.includes(p)) candidates.push(p);
      if (favorReal) candidates.sort((a,b) => Number(!!b.realRookie) - Number(!!a.realRookie));
      if (!candidates.some(p => {
        if (p.overall < (favorReal && p.realRookie ? floor-5 : floor) || !signPlayer(run, p, {rookie:true,replace:full}).ok) return false;
        report.picked += Number(!!p.realRookie);
        return true;
      })) break; // 不强制为新秀裁人：同界面一样直接去补位。
    }
    fillRoster(run);
    assert.ok(canStartSeason(run).ok);
    startNextSeason(run);
    for (const p of entrants) {
      const drafted = off.draft.log.find((q) => q.playerId === (p.playerId || p.id));
      report.aiSelected += Number(!!drafted && drafted.owner !== 'me');
      report.undrafted += Number(!drafted);
    }
  }
}
assert.equal(report.picked + report.aiSelected + report.undrafted, report.entrants);
report.lateCap = +(report.lateCap / (6*n)).toFixed(2);
console.log(JSON.stringify(report));
