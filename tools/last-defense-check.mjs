// Genuine engine possessions; start conditions are controlled, not scripted outcomes.
import assert from 'node:assert/strict';
import { POOL } from '../js/data/players.js';
import { LEGEND_TEAMS } from '../js/data/league.js';
import { teamProfile } from '../js/sim/ratings.js';
import { createGame, makeOpponent, simulate, simulateFull } from '../js/sim/engine.js';
import { setLastDefense, inPenalty, trackDefensiveFoul } from '../js/sim/last-defense.js';
import { fiveLedgerRows } from '../js/sim/five-ledger.js';

const ids=['p106','p074','p077','p062','p075','p099','p133','p118'];
const run={team:{abbr:'TST'},roster:ids.map(id=>POOL.find(p=>p.id===id)),lineup:{starters:ids.slice(0,5),bench:ids.slice(5)},system:'system'};
const profile=teamProfile(run),opponent=makeOpponent(LEGEND_TEAMS[0],POOL,81);
const game=(seed,opts={},variant=run)=>Object.assign(createGame({run:variant,profile,opponent,seed,home:true}),{
  q:4,clock:8,score:{us:103,them:100},cur:{us:3,them:0},posCount:40,possession:{us:21,them:20},clutchStarted:true,...opts
});
const step=g=>simulate(g,{maxPossessions:1,stopAtClutch:false});
const total=(g,side,k)=>g.rosters[side].reduce((n,p)=>n+g.box[p.id][k],0);
const common={side:'them',foulerId:ids[0]};
for(const q of [4,5,6]){
 const g=game(313,{q}); assert.equal(!!inPenalty(g),false);
 const quota=q===4?4:3;
 for(let i=1;i<=quota;i++){trackDefensiveFoul(g,common,121);assert.equal(!!inPenalty(g),i>=quota);}
 g.q++;assert.equal(!!inPenalty(g),false);
 trackDefensiveFoul(g,common,120);assert.ok(inPenalty(g),'第二分钟整纳入');
}
for(const format of ['expanded15','rescue15']){
 const g=game(41,{}, {...run,seasonFormat:format});assert.equal(setLastDefense(g,'foul'),false);
 step(g);assert.equal(g.lastDefenseRecap,undefined);
}
for(const opts of [{q:3},{clock:8.001},{score:{us:102,them:100}},{possession:{us:0,them:0}}]){
 const g=game(44,opts),copy=structuredClone(g);setLastDefense(g,'arc');step(g);step(copy);
 assert.equal(g.lastDefenseRecap,undefined);delete g.lastDefensePlan;assert.deepEqual(g,copy);
}
const samples=600,summary={off:{tpa:0,fgm:0},arc:{tpa:0,fgm:0},common:0,penalty:0,abort:0,oreb:0,dreb:0,madeLast:0,firstOnly:0,eject:0};
for(let i=0;i<samples;i++){
 const seed=149+i*11,q=i%2?4:5;
 for(const mode of ['off','arc','foul']){
  const g=game(seed,{q});const marker=g.q;
  const hasBonus=i%3!==0; const simulatedFouls=i%9===0?0:1;
  if(hasBonus)g.endDefenseFouls={q,all:q===4?4:3,late:simulatedFouls};
  const forceFoulOut=i%7===0;
  if(forceFoulOut)for(const id of g.onCourt.us)g.box[id].pf=5;
  assert.ok(setLastDefense(g,mode));
  const foulsBefore=total(g,'us','pf'),timeouts=structuredClone(g.timeouts),pos=g.possession.them;step(g);
  const cues=g.courtEvents;const e=cues.find(e=>e.beforeShotFoul);const first=cues[0];
  if(mode==='off'||mode==='arc'){
    summary[mode].tpa+=total(g,'them','tpa');summary[mode].fgm+=total(g,'them','fgm');
    assert.equal(!!g.lastDefenseRecap,mode==='arc');continue;
  }
  assert.equal(g.lastDefenseUsedQ,marker);assert.equal(g.lastDefenseRecap.length,1);
  assert.deepEqual(g.timeouts,timeouts);assert.equal(g.possession.them,pos+1);
  assert.equal(g.score.them-100,total(g,'them','pts'));assert.equal(g.score.us,103);
  assert.equal(total(g,'them','pts'),2*total(g,'them','fgm')+total(g,'them','tpm')+total(g,'them','ftm'));
  const teamFga=total(g,'them','fga'),points=g.score.them-100;
  const l=fiveLedgerRows(g.fiveLedger,{us:0,them:points});assert.equal(l.total.def,1);
  assert.equal(g.tacticLedger.def.man.poss,1);assert.equal(g.tacticLedger.def.man.pts,points);
  const secs=8-(g.q===marker?g.clock:0);assert.ok(secs>0);
  for(const s of ['us','them'])assert.ok(Math.abs(total(g,s,'sec')-secs*5)<1e-7,'game-time conservation');
  if(!e){summary.abort++;assert.ok(g.lastDefenseRecap[0].text.includes('收手'));continue;}
  assert.equal(e,first);assert.ok(cues.filter(x=>x.beforeShotFoul).length===1);
  assert.ok(e.onCourt.us.includes(e.foulerId));assert.ok(e.onCourt.them.includes(e.by));
  const ordinaryContacts=cues.filter(c=>!c.beforeShotFoul && c.foulerId);
  assert.equal(total(g,'us','pf')-foulsBefore,1+ordinaryContacts.length,'no duplicate foul');
  assert.ok(e.clock>0 && e.clock<8);
  if(forceFoulOut){summary.eject++;assert.equal(e.foulCount,6);assert.ok(e.foulSub);assert.ok(!g.onCourt.us.includes(e.foulerId));}
  if(!hasBonus){summary.common++;assert.equal(e.kind,'commonFoul');assert.ok(cues.length>=2 && cues.slice(1).every(x=>x.side==='them'));}
  else{
    summary.penalty++;assert.equal(e.kind,'ft');assert.equal(e.ftShots.length,2);
    assert.equal(e.pts,e.ftShots.filter(Boolean).length);
    if(e.ftShots[1]){summary.madeLast++;assert.ok(!e.rebounder && !e.offensiveBoard);assert.equal(cues.length,1);assert.equal(teamFga,0);}
    else{
      if(e.ftShots[0])summary.firstOnly++;
      if(e.offensiveBoard){summary.oreb++;assert.ok(g.box[e.offensiveBoard].orb>=1);assert.ok(cues.slice(1).every(x=>x.side==='them'));
        assert.ok(cues.length>1 || e.reboundClock===0);
      }else{summary.dreb++;assert.ok(e.shotFive.us.includes(e.rebounder));assert.equal(g.box[e.rebounder].drb,1);assert.equal(cues.length,1);assert.equal(teamFga,0);}
    }
    if(cues.length===1){assert.equal(total(g,'them','fta'),2);assert.equal(total(g,'them','ftm'),e.pts);assert.equal(total(g,'them','ast'),0);}
  }
  // Selecting the option again does not buy another foul, extra time or timeout.
  const pre=structuredClone([g.score,g.clock,g.timeouts,g.lastDefenseRecap]);setLastDefense(g,'off');setLastDefense(g,'foul');
  assert.deepEqual([g.score,g.clock,g.timeouts,g.lastDefenseRecap],pre);
  if(g.q===marker && g.clock>0){step(g);assert.equal(g.courtEvents[0].side,'us');assert.equal(g.lastDefenseRecap.length,1);}
 }
}
assert.ok(summary.arc.tpa < summary.off.tpa*.92);
for(const k of ['common','penalty','abort','oreb','dreb','madeLast','firstOnly','eject'])assert.ok(summary[k]>0,k);
for(const q of [4,5]){
 const g=game(57,{q,clock:.1});setLastDefense(g,'foul');step(g);assert.equal(g.courtEvents.filter(x=>x.beforeShotFoul).length,0);assert.ok(g.stage==='final'||g.q>q);
}
console.log(samples+'组同种子主客队最后一防，账本/比赛钟/犯规/球权守恒',summary);
if(process.env.LAST_DEFENSE_BASE){
 const {simulateFull:oldFull}=await import(process.env.LAST_DEFENSE_BASE);
 for(let i=0;i<100;i++){
  const g=createGame({run,profile,opponent,seed:733+i});const old=structuredClone(g); delete old.endDefenseFouls;
  simulateFull(g);oldFull(old); delete g.endDefenseFouls;
  assert.deepEqual(g,old,'无预案与基线整场完全一致 '+i);
 }
 console.log('100场无预案与基线逐字段一致（除新增只读团队犯规计数）');
}
