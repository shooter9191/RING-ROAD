// Cross-system regression: real games, trade ownership, season rollover, draft,
// archive/reload. Default is a small smoke; 8 15 runs a deeper same-seed check.
import assert from 'node:assert/strict';
import { ALL_PLAYERS, personIdOf } from '../js/data/player-editions.js';
import { findTeam } from '../js/data/teams.js';
import { SYSTEMS } from '../js/data/systems.js';
import { teamProfile } from '../js/sim/ratings.js';
import { winner } from '../js/sim/engine.js';
import { newRun, dealHand, pickCard, autoLineup, buildSchedule,
  reserveSaveSlot, saveState, loadState } from '../js/state.js';
import { seedContracts, runOffseason, resign, release, signPlayer,
  startNextSeason, canStartSeason, leagueStarBoard, DYNASTY_MAX_SEASONS } from '../js/dynasty.js';
import { quickSim } from '../js/screens/season.js';
import { currentSeries, quickPlayoffGame, settleQuickPlayoffGame, simOthers,
  advanceRound, applyReward } from '../js/screens/bracket.js';
import { ensureLeagueRosters, executeTrade, ownedPicks, buildOffers, evaluateTrade } from '../js/sim/trade-market.js';
import { ensurePickAssets, userDraftSlot } from '../js/sim/draft-assets.js';
import { fillRoster } from './fill-roster.mjs';
import { signRegularWalkOn } from '../js/sim/regular-free-agency.js';

const seeds = Number(process.argv[2] || 2), seasons = Number(process.argv[3] || 5);
const measure = process.argv.includes('--measure');
const failures = new Map();
const report = { seeds, seasons, regular: 0, playoffs: 0, wins: 0, titles: 0,
  publicMvpQualifiers: 0, publicMvpChecks: 0, finalsOriginalPicks: { ai: 0, me: 0 },
  reloads: 0, picksUsed: 0, trades: 0, playerTrades: 0, injuryChecks: 0 };
function check(ok, msg) {
  if (ok) return;
  failures.set(msg, (failures.get(msg) || 0) + 1);
  if (!measure) assert.ok(ok, msg);
}
globalThis.document = { querySelector: () => null };
const freshStore = () => {
  const m = new Map();
  globalThis.localStorage = { getItem: k => m.get(k) ?? null,
    setItem: (k,v) => m.set(k,v), removeItem: k => m.delete(k) };
};
function persist(run) {
  assert.ok(saveState(run), 'cannot save synthetic run');
  const reloaded = loadState();
  assert.ok(reloaded, 'cannot reload synthetic run');
  assert.equal(reloaded.seasonNo, run.seasonNo);
  assert.deepEqual(reloaded.season.record, run.season.record);
  assert.equal(reloaded.phase, run.phase);
  assert.equal(reloaded.season.idx, run.season.idx);
  assert.deepEqual(reloaded.league.picks, run.league.picks);
  report.reloads++;
  return reloaded;
}
function ownership(run) {
  const own = new Set(run.roster.map(p => p.id));
  const all = new Set(own);
  for (const roster of Object.values(ensureLeagueRosters(run))) {
    const persons = roster.map(personIdOf);
    check(new Set(persons).size === persons.length, 'AI holds multiple editions of same person');
    for (const p of roster) {
      check(!all.has(p.id), 'exact card has multiple team owners');
      all.add(p.id);
    }
  }
  assert.equal(new Set(run.roster.map(personIdOf)).size, run.roster.length);
}
function consumed(run) {
  const draft = run.offseason?.draft;
  if (!draft) return;
  ensurePickAssets(run);
  const ids = new Set(run.league.picks.map(x => x.id));
  for (const slot of draft.slots.slice(0,draft.next)) {
    check(!ids.has(slot.assetId), 'consumed pick returned after opening market');
  }
}
function injuryMinutes(run, game, resting) {
  if (resting.length && run.roster.length - resting.length >= 5) {
    for (const id of resting) {
      report.injuryChecks++;
      check(!(game.box[id]?.sec > 0), 'resting injured player logged court minutes');
    }
  }
}
for (let i = 0; i < seeds; i++) {
  freshStore();
  let run = newRun({ seed: 8191 * (i + 1) });
  run.system = SYSTEMS[i % SYSTEMS.length].id;
  while (run.roster.length < 8) {
    dealHand(run, ALL_PLAYERS);
    const pick = run.draft.hand.map((c, j) => ({...c,j})).filter(c =>
      run.cap - c.price >= (7-run.roster.length)*4).sort((a,b)=>b.price-a.price)[0];
    assert.ok(pick && pickCard(run, ALL_PLAYERS, pick.j).ok);
  }
  autoLineup(run); seedContracts(run); buildSchedule(run);
  run.phase = 'season';
  assert.ok(reserveSaveSlot(run));
  run = persist(run);
  let played = 0;
  for (let year = 1; year <= seasons; year++) {
    assert.equal(run.seasonNo, year);
    ownership(run);
    for (let k=0;k<10;k++) {
      const f=run.season.games[k];
      const resting = run.roster.filter(p=>p.injury > 0 && !p.playHurt).map(p=>p.id);
      const res=quickSim(run,findTeam(f.oppId),f);
      assert.ok(res.g, 'quick sim did not produce a game');
      injuryMinutes(run,res.g,resting);
      report.regular++; report.wins += Number(winner(res.g)==='us'); played++;
      assert.equal(run.season.idx,k+1);
      if (k===4) {
        // Real proposals, no fabricated assets or valuation override.
        const teamId = Object.keys(ensureLeagueRosters(run))[0];
        const first = ownedPicks(run,'me').find(p=>p.year===year+1 && p.round===1);
        const second = ownedPicks(run,teamId).find(p=>p.year===year+2 && p.round===2);
        if (first && second && executeTrade(run,{teamId,outPickIds:[first.id],inPickIds:[second.id]}).done) report.trades++;
        for (const offer of buildOffers(run)) {
          const p={teamId:offer.fromId,outIds:offer.giveIds,inIds:offer.getIds};
          const q=evaluateTrade(run,p);
          if (q.ok && q.accepted && executeTrade(run,p).done) {
            report.playerTrades++;
            while(run.roster.length<8) assert.ok(signRegularWalkOn(run,'C').ok);
            break;
          }
        }
        ownership(run);
        run = persist(run);
      }
    }
    // 在季后赛第一场开打前冻结公开三条件，用刚打完的真实常规赛账本作对照。
    const first = leagueStarBoard(run)[0];
    const mvp = first?.mine && run.season.seed <= 2 &&
      (run.stats.players[first.id]?.pts || 0) >= 20 * run.stats.team.games ? [first.id] : [];
    const awards = (run.season.regularAwards || []).filter(a => a.kind === 'mvp').map(a => a.pid);
    report.publicMvpChecks++;
    report.publicMvpQualifiers += mvp.length;
    check(JSON.stringify(awards) === JSON.stringify(mvp), 'MVP differs from public regular-season conditions');
    while(run.phase==='playoffs') {
      const info=currentSeries(run);
      assert.ok(info);
      const resting=run.roster.filter(p=>p.injury>0&&!p.playHurt).map(p=>p.id);
      const g=quickPlayoffGame(run,findTeam(info.oppId),info,teamProfile(run));
      injuryMinutes(run,g,resting);
      assert.ok(settleQuickPlayoffGame(run,g,info));
      report.playoffs++;played++;
      if (!run.rewardPending) continue;
      simOthers(run);
      if (advanceRound(run)) { run.champion=run.bracket.champion==='me'; run.phase='result'; break; }
      applyReward(run,'off');
    }
    report.titles += Number(!!run.champion);
    assert.equal(run.stats.team.games, run.stats.wins+run.stats.losses);
    assert.equal(run.season.record.w + run.season.record.l,10);
    run = persist(run);
    // 玩家缺席的后续轮次可能根本未模拟：仅核对该局真打完并留下胜者的总决赛。
    const final = run.bracket?.rounds?.[2]?.series?.[0];
    const champion = final?.done && [final.a, final.b].includes(final.winner) ? final.winner : null;
    const off=runOffseason(run);
    if (champion && off.draft?.slots?.length === 32) {
      report.finalsOriginalPicks[champion === 'me' ? 'me' : 'ai']++;
      for (const round of [1, 2]) check(off.draft.slots.filter(s => s.round === round).at(-1)?.orig === champion,
        'actual Finals champion original pick not last in round ' + round);
    }
    ownedPicks(run,'me');
    consumed(run);
    if (year===DYNASTY_MAX_SEASONS) {
      assert.equal(off.draft,undefined);ownership(run);assert.equal(run.career.seasons,year);break;
    }
    for (const id of off.expiring.slice()) {
      const p=run.roster.find(x=>x.id===id);
      if (p && (p.overall < 74 || !resign(run,id).ok)) release(run,id);
    }
    while(userDraftSlot(off)?.owner==='me') {
      const full=run.roster.length>=8;
      const candidates=off.rookies.slice(0,8);
      if (!candidates.some(p=>signPlayer(run,p,{rookie:true,replace:full}).ok)) break;
      report.picksUsed++;
      consumed(run);
    }
    fillRoster(run);
    ownership(run);
    check(run.savedLineups?.length === Math.min(year,3),'history failed to retain three best seasons');
    assert.ok(canStartSeason(run).ok);
    assert.equal(run.career.seasons, year);
    if(year===seasons) break;
    startNextSeason(run);
    run = persist(run);
  }
  console.log('seed',8191*(i+1),'games',played,'wins',run.career.w,'titles',run.career.titles);
}
console.log(JSON.stringify({...report,failures:Object.fromEntries(failures)}));
if(!measure) assert.equal(failures.size,0);
