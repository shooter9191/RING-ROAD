import assert from 'node:assert/strict';
import { newRun, buildSchedule, oppSeed } from '../js/state.js';
import { initLeague, seedContracts, activePool, prepareGameLineup, tickInjuries } from '../js/dynasty.js';
import { POOL } from '../js/data/players.js';
import { findTeam } from '../js/data/teams.js';
import { teamProfile } from '../js/sim/ratings.js';
import { createGame, makeOpponent, autoSubs, substitute, simulate, simulateFull, nextQuarter } from '../js/sim/engine.js';
import { makeRegularBreak, resumeRegularBreak } from '../js/sim/regular-break.js';
import { medicalRestriction, setMedicalChoice } from '../js/sim/fourth-reserve.js';
import { canEnterFloor, foulReplacements } from '../js/sim/foul-trouble.js';
import { quickSim } from '../js/screens/season.js';
import { playoffOpponent, playoffGameSeed, quickPlayoffGame, currentSeries } from '../js/screens/bracket.js';
const ids=['p106','p074','p099','p101','p075','p062','p133','p118'];
const team=run=>findTeam(run.season.games[0].oppId);
function fixture(seed) {
  const r=newRun({seed});
  Object.assign(r,{phase:'season',seasonNo:2,system:'twin-towers',roster:ids.map((id,i)=>({...structuredClone(POOL.find(p=>p.id===id)),slotIndex:i,price:12})),
    lineup:{starters:ids.slice(0,5),bench:ids.slice(5)}});
  initLeague(r);seedContracts(r);buildSchedule(r);r.season.goal={id:'wins'};r.roster[0].injury=2;
  return r;
}
function game(r) {
  const t=team(r),f=r.season.games[0];prepareGameLineup(r);
  return createGame({run:r,seed:r.seed,opponent:makeOpponent(t,activePool(r,t.id),oppSeed(r,0)),profile:teamProfile(r),home:f.home});
}
const res=(g,id)=>g.rosters.us.find(p=>p.id===id);
const clone=v=>structuredClone(v);
let dnp=0,played=0,sec=0;
for(let seed=1;seed<=48;seed++){
  const r=fixture(seed),p=r.roster[0],id=p.id,line=clone(r.lineup);
  setMedicalChoice(r,p,'fourth');
  const g=game(r);assert.deepEqual(r.lineup,line);assert(!g.onCourt.us.includes(id));
  const pl=res(g,id);
  assert.equal(pl.r.off,Math.round(p.r.off*.82*10)/10);
  assert.equal(medicalRestriction(g,pl),'末节待命');
  assert(!substitute(g,'us',g.onCourt.us[0],id));
  g.autoManageUs=true;
  for(let q=1;q<=3;q++){
    simulate(g,{stopAtClutch:false});
    assert.equal(g.stage,'break');assert.equal(g.q,q);assert.equal(g.clock,0);
    assert.equal(g.box[id].sec,0);assert(!g.onCourt.us.includes(id));
    if(q===2){
      r.regularBreak=makeRegularBreak(r,g);assert.ok(r.regularBreak);
      const re=resumeRegularBreak(JSON.parse(JSON.stringify(r)));delete r.regularBreak;
      assert(!canEnterFloor(re.game,'us',res(re.game,id)));const fresh=clone(g);
      simulateFull(re.game);simulateFull(fresh);assert.deepEqual(re.game.box,fresh.box);assert.deepEqual(re.game.score,fresh.score);
    }
    if(q===3) assert(canEnterFloor(g,'us',pl),'可于三节打完时布置第四节轮换');
    nextQuarter(g);
  }
  const q4=clone(g);
  simulateFull(g);
  const run2=clone(r),quick=quickSim(run2,team(run2),run2.season.games[0]).g;
  assert.deepEqual(quick.score,g.score);assert.deepEqual(quick.box,g.box);assert.deepEqual(run2.lineup,line);
  assert(!run2.fourthReserveIds);
  const actual=g.box[id].sec;actual?played++:dnp++;sec+=actual;
  assert.equal(run2.roster[0].injury, actual ? 3 : 1);
  const change=q4.onCourt.us[0];
  assert(substitute(q4,'us',change,id));const reserveSec=q4.box[id].sec;
  simulate(q4,{stopAtClutch:false,maxPossessions:1});assert(q4.box[id].sec>reserveSec);
  // 六犯不得重返，加时仍可用；大分差保护只作用于托管，不替玩家做死决定。
  for(const q of [4,5]){
    const h=clone(q4);h.q=q;assert(substitute(h,'us',id,change));assert(canEnterFloor(h,'us',res(h,id)));
    for(const other of h.rosters.us) if(!h.onCourt.us.includes(other.id)&&other.id!==id) h.box[other.id].pf=6;
    h.state[change].stamina=.30;h.score={us:100,them:80};
    assert.deepEqual(autoSubs(h,'us'),[]);assert.equal(foulReplacements(h,'us',res(h,change))[0].id,id);
    h.score.them=99;assert.equal(autoSubs(h,'us').length,1);assert(h.onCourt.us.includes(id));
    assert(substitute(h,'us',id,change));h.box[id].pf=6;assert(!canEnterFloor(h,'us',res(h,id)));
  }
}
assert(played>0&&dnp>0);
for(const fmt of ['expanded15','rescue15']){
  const r=fixture(411);r.seasonFormat=fmt;const p=r.roster[0];
  assert(!setMedicalChoice(r,p,'fourth'));const control=game(r);
  r.fourthReserveIds=[p.id];const g=game(r);simulateFull(g);simulateFull(control);
  assert(!res(g,p.id).fourthReserve);assert.equal(g.box[p.id].sec,0);assert.deepEqual(g.box,control.box);assert.deepEqual(g.score,control.score);
}
for(let seed=1;seed<=16;seed++){
  const r=fixture(seed);r.phase='playoffs';r.season.idx=10;r.bracket={round:0,rounds:[{bestOf:5,name:'首轮',series:[{a:'me',b:'ch2017',w:{a:1,b:1},done:false}]}]};
  const p=r.roster[0],i=currentSeries(r),t=findTeam(i.oppId);setMedicalChoice(r,p,'fourth');
  const manual=createGame({run:r,profile:teamProfile(r),opponent:playoffOpponent(r,t),seed:playoffGameSeed(r,i),home:i.home});
  manual.autoManageUs=true;
  for(let q=1;q<=3;q++){simulate(manual,{stopAtClutch:false});assert.equal(manual.box[p.id].sec,0);nextQuarter(manual);}
  simulateFull(manual);const quick=quickPlayoffGame(r,t,i,teamProfile(r));assert.deepEqual(quick.box,manual.box);assert.deepEqual(quick.score,manual.score);
}
{
  const r=fixture(209);
  for(let i=0;i<4;i++){r.roster[i].injury=2;setMedicalChoice(r,r.roster[i],'fourth');}
  const g=game(r);assert.equal(g.onCourt.us.length,5);assert.equal(g.onCourt.us.filter(id=>res(g,id).injured).length,1);
  simulate(g,{stopAtClutch:false});assert.equal(r.roster.filter(p=>p.injury&&g.box[p.id].sec>0).length,1);
  tickInjuries(r,g.box);assert(!r.fourthReserveIds);assert.equal(r.roster.filter(p=>p.injury===3).length,1);
}
console.log('48 场常规赛 + 16 场季后赛：前三节非应急伤员 0 秒；48 次真实节间存档后续局面/名单/全员统计一致。');
console.log('常规赛第四节/加时：实际轮换 '+played+' 场、未派 '+dnp+' 场、共 '+sec+' 秒；按真实出场分别伤停+1/-1。两种独立赛制、六犯和五人应急均验证。');
