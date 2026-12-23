// 离线验收：用真实盲选、十场常规赛和逐轮季后赛结算取一份挑战冠军档，不手填冠军。
import { ALL_PLAYERS } from '../js/data/player-editions.js';
import { findTeam } from '../js/data/teams.js';
import { teamProfile } from '../js/sim/ratings.js';
import { applyChallenge, CHALLENGE_BY_ID } from '../js/data/challenges.js';
import { newRun, dealHand, pickCard, autoLineup, buildSchedule } from '../js/state.js';
import { seedContracts } from '../js/dynasty.js';
import { quickSim } from '../js/screens/season.js';
import { currentSeries, quickPlayoffGame, settlePlayoffFinal, applyReward } from '../js/screens/bracket.js';

export function playChallenge(seed) {
  const run = newRun({ seed });
  applyChallenge(run, CHALLENGE_BY_ID['chain-cap']);
  run.system = 'system';
  while (run.roster.length < 8) {
    dealHand(run, ALL_PLAYERS);
    const card = run.draft.hand.map((x,i) => ({...x, i})).filter(c =>
      run.cap-c.price >= (7-run.roster.length)*4).sort((a,b)=>b.price-a.price)[0];
    if (!card || !pickCard(run, ALL_PLAYERS, card.i).ok) return null;
  }
  autoLineup(run); seedContracts(run); buildSchedule(run);
  run.phase = 'season';
  for (const f of run.season.games) if (!quickSim(run,findTeam(f.oppId),f).g) throw Error('incomplete fixture');
  for (let n=0; run.phase==='playoffs' && n<22; n++) {
    const info = currentSeries(run);
    const g = quickPlayoffGame(run,findTeam(info.oppId),info,teamProfile(run));
    if (!settlePlayoffFinal(run,g,info)) throw Error('invalid playoff game');
    if (run.rewardPending) applyReward(run,'off');
  }
  return run;
}
