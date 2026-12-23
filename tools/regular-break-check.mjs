// 固定种子：前板、犯规、五人组等临场持久状态必须穿过 JSON 边界而非重新建局。
import assert from 'node:assert/strict';
import { newRun, autoLineup, buildSchedule, oppSeed } from '../js/state.js';
import { POOL } from '../js/data/players.js';
import { activePool, initLeague, seedContracts, prepareGameLineup } from '../js/dynasty.js';
import { teamProfile } from '../js/sim/ratings.js';
import { findTeam } from '../js/data/teams.js';
import { regularGameSeed } from '../js/sim/regular-game-seed.js';
import { createGame, makeOpponent, simulate, nextQuarter, setTactic, substitute, setClutchPlay } from '../js/sim/engine.js';
import { makeRegularBreak, resumeRegularBreak, regularBreakOf } from '../js/sim/regular-break.js';
import { settleGame } from '../js/sim/settle-game.js';

const C=x=>JSON.parse(JSON.stringify(x)), json=x=>JSON.stringify(x);
const ids=['p106','p074','p099','p101','p075','p062','p133','p118'];
let checkpoints=0,maxSize=0;
for (const seasonFormat of [undefined,'expanded15']) for(let seed=1;seed<=8;seed++){
  const r=newRun({seed,seasonFormat}); Object.assign(r,{revealDone:true,phase:'season',system:'twin-towers',
    roster:ids.map((id,i)=>({...C(POOL.find(p=>p.id===id)),price:10,slotIndex:i}))});
  autoLineup(r);initLeague(r);seedContracts(r);buildSchedule(r);prepareGameLineup(r);
  const fixture=r.season.games[r.season.idx], team=findTeam(fixture.oppId);
  let a=createGame({run:r,profile:teamProfile(r),opponent:makeOpponent(team,activePool(r,team.id),oppSeed(r,0)),
    home:fixture.home,seed:regularGameSeed(r,0)}), b=C(a);
  assert.equal(makeRegularBreak(r,a),null);
  while(a.stage!=='final'){
    if(a.stage==='break'){
      const focus=a.onCourt.us[1],choices={focus,pair:{handlerId:a.onCourt.us[1],partnerId:a.onCourt.us[4]}};
      r.regularBreak=makeRegularBreak(r,b,choices);assert.ok(r.regularBreak);
      maxSize=Math.max(maxSize,Buffer.byteLength(json(r.regularBreak)));checkpoints++;
      const bad=C(r);bad.regularBreak.game.quarters[0].us++;assert.equal(regularBreakOf(bad),null);
      const wrong=C(r);wrong.season.idx++;assert.equal(regularBreakOf(wrong),null);
      const restored=resumeRegularBreak(C(r));assert.deepEqual(restored.choices,choices);
      b=restored.game;
      for(const g of [a,b]){ nextQuarter(g); g.focus=focus;setTactic(g,'us','off','three');
        if(g.q===3) substitute(g,'us',g.onCourt.us[0],g.rosters.us.find(p=>!g.onCourt.us.includes(p.id)).id); }
      assert.equal(r.regularBreak.game.stage,'break');assert.equal(r.season.idx,0);
    } else if(a.stage==='clutch'){for(const g of [a,b]){setClutchPlay(g,'paint',g.onCourt.us[0]);g.stage='playing';}}
    else for(const g of [a,b])simulate(g);
    assert.deepEqual(C(a.box),C(b.box));assert.deepEqual(C(a.score),C(b.score));assert.deepEqual(a.quarters,b.quarters);
  }
  assert.equal(Object.keys(a.box).length,16);const ra=C(r),rb=C(r);delete ra.regularBreak;delete rb.regularBreak;
  assert.ok(settleGame(ra,a,ra.season.games[0]));assert.ok(settleGame(rb,b,rb.season.games[0]));
  assert.deepEqual(ra.season.record,rb.season.record);assert.deepEqual(C(ra.gameRecaps),C(rb.gameRecaps));
  assert.equal(settleGame(rb,b,rb.season.games[0]),null);assert.equal(rb.season.idx,1);
}
console.log({checkpoints,maxBytes:maxSize,formats:2,pairs:16,individualBoxLines:256});
