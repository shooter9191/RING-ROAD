// 同一场标准王朝：部署破联防/最后一防，伤员只在第四节调用；真实节间保存再结算。
// 不读取未来结果；赛后从实际战报重练、查队史、看赛程。没有网络和真实玩家存档。
import assert from 'node:assert/strict';
import { newRun, buildSchedule, oppSeed, saveState, loadState, reserveSaveSlot, simulateStandings } from '../js/state.js';
import { initLeague, seedContracts, activePool } from '../js/dynasty.js';
import { ALL_BY_ID } from '../js/data/player-editions.js';
import { findTeam, seasonTeams } from '../js/data/teams.js';
import { teamProfile } from '../js/sim/ratings.js';
import { regularGameSeed } from '../js/sim/regular-game-seed.js';
import { createGame, makeOpponent, simulate, nextQuarter, substitute } from '../js/sim/engine.js';
import { configureZone } from '../js/sim/zone-read.js';
import { setLastDefense } from '../js/sim/last-defense.js';
import { setMedicalChoice, medicalRestriction } from '../js/sim/fourth-reserve.js';
import { franchiseRecords } from '../js/sim/franchise-records.js';
import { publicRace } from '../js/sim/franchise-race.js';
import { archivePractice } from '../js/sim/practice-capture.js';
import { rehearsePossession } from '../js/sim/practice-session.js';
import { makeRegularBreak, resumeRegularBreak } from '../js/sim/regular-break.js';
import { fiveLedgerRows } from '../js/sim/five-ledger.js';
import { settleGame } from '../js/sim/settle-game.js';

const ids=['p106','p109','p128','p117','p075','p103','p047','p048'];
globalThis.document={querySelector:()=>null};globalThis.location=new URL('http://localhost/');
let network=0;globalThis.fetch=async()=>{network++;throw Error('offline test');};
const mem=new Map();globalThis.localStorage={getItem:k=>mem.get(k)??null,setItem:(k,v)=>mem.set(k,String(v)),removeItem:k=>mem.delete(k),key:i=>[...mem.keys()][i]??null,get length(){return mem.size;}};
const copy=x=>JSON.parse(JSON.stringify(x));
function setup(seed){
  let run=newRun({seed});Object.assign(run,{phase:'season',system:'system',revealDone:true,roster:ids.map((id,i)=>({...copy(ALL_BY_ID[id]),price:12,slotIndex:i})),lineup:{starters:ids.slice(0,5),bench:ids.slice(5)}});
  initLeague(run);seedContracts(run);buildSchedule(run);assert(reserveSaveSlot(run));assert(saveState(run));return run;
}
function gameOf(r,f){
  const o=makeOpponent(findTeam(f.oppId),activePool(r,f.oppId),oppSeed(r,r.season.idx));
  return createGame({run:r,profile:teamProfile(r),opponent:o,home:f.home,seed:regularGameSeed(r),fatigue:f.b2b ? .12 : 0});
}
const results={games:0,periodResumes:0,possessions:0,zone:0,zoneAst:0,lateDefense:0,injuredPlayed:0,injuredRested:0,practice:0,races:0};
const aids=Object.fromEntries(ids.map(id=>[id,0]));
function setPeriodPlans(g,r,mode){
  // 固定防守是此对照的先决条件，不在游戏 UI 透露对手部署。
  g.tactics.them.def='zone';
  const hub=g.onCourt.us.find(id=>id===ids[4] && g.box[id].pf<6)||g.onCourt.us.find(id=>g.box[id].pf<6);
  assert(configureZone(g,r,hub));assert(setLastDefense(g,mode));
}
for(let seed=6301;seed<6305;seed++){
  mem.clear();let r=setup(seed);const facts=Object.fromEntries(ids.map(id=>[id,0]));
  while(r.phase==='season' && r.season.idx<10){
    const idx=r.season.idx,f=r.season.games[idx];
    const beforeRace=JSON.stringify(r);
    const race=publicRace(r,seasonTeams(r),simulateStandings(r));
    assert.equal(JSON.stringify(r),beforeRace);
    if(idx<8)assert.equal(race,null);else{
      assert.equal(race.scenarios,idx===8?16384:128);
      for(const x of race.cases)assert.equal(x.assured+x.excluded+x.tied,race.scenarios);
      results.races++;
    }
    // 受伤和对手轮转是可控的测试输入；一半场次主动在末节上人，一半真的轮休。
    for(const p of r.roster){p.injury=0;p.playHurt=false;}
    const standby=r.roster[0],id=standby.id;standby.injury=2;assert(setMedicalChoice(r,standby,'fourth'));
    let g=gameOf(r,f), control=copy(g);const mode=idx%2?'arc':'foul';
    setPeriodPlans(g,r,mode);setPeriodPlans(control,r,mode);
    let guard=0;
    while(g.stage!=='final' && guard++<720){
      if(g.stage==='break'){
        // 在 Q3 时验第三节最后一球仍无待命者，读档后才能排第四节。
        assert.equal(g.box[id].sec,0);const q=g.q;
        const cp=makeRegularBreak(r,g);assert(cp);r.regularBreak=cp;assert(saveState(r));r=loadState();
        const resumed=resumeRegularBreak(r);assert(resumed);g=resumed.game;
        assert.deepEqual(g.score,control.score);assert.deepEqual(g.lastDefensePlan,control.lastDefensePlan);
        nextQuarter(g);nextQuarter(control);
        for(const x of [g,control]){
          const p=x.rosters.us.find(p=>p.id===id);
          if(q===3){assert.equal(medicalRestriction(x,p),'');if(idx%2 && !x.onCourt.us.includes(id))assert(substitute(x,'us',x.onCourt.us[0],id));}
          setPeriodPlans(x,r,mode);
        }
        results.periodResumes++;continue;
      }
      const q=g.q,opts={stopAtClutch:false,maxPossessions:1};
      simulate(g,opts);simulate(control,opts);
      assert.deepEqual(g.score,control.score);assert.equal(g.clock,control.clock);
      if(q<4)assert.equal(g.box[id].sec,0);
      for(const e of g.courtEvents){
        if(e.zoneRead){
          assert.equal(e.side,'us');assert(!e.pair && !e.offball && !e.lastDefense);
          const z=e.zoneRead;
          for(const k of ['hubId','entryId','spacerId','cutterId'])assert(e.onCourt.us.includes(z[k]),k);
          for(const k of ['anchorId','wingId','coverId'])assert(e.onCourt.them.includes(z[k]),k);
          if(e.kind==='make' && e.passerId){assert.equal(e.passerId,e.by===z.hubId?z.entryId:z.hubId);results.zoneAst++;}
          results.zone++;
        }
        if(e.lastDefense){assert.equal(e.side,'them');assert(q>=4);results.lateDefense++;}
      }
      results.possessions++;
    }
    assert.equal(g.stage,'final');assert.deepEqual(g.quarters,control.quarters);assert.deepEqual(g.box,control.box);assert.deepEqual(g.assistFlow,control.assistFlow);
    for(const side of ['us','them']){
      const bx=Object.values(g.box).filter(b=>b.side===side);
      assert.equal(bx.reduce((n,b)=>n+b.pts,0),g.score[side]);
      assert.equal(g.quarters.reduce((n,b)=>n+b[side],0),g.score[side]);
      assert(Math.abs(bx.reduce((n,b)=>n+b.sec,0)-5*(2880+300*(g.q-4)))<.001);
    }
    assert(fiveLedgerRows(g.fiveLedger,g.score));const played=g.box[id].sec>0;
    delete r.regularBreak;assert(settleGame(r,g,r.season.games[idx]));assert(!settleGame(r,g,r.season.games[idx]));
    if(played)results.injuredPlayed++;else results.injuredRested++;
    for(const p of r.gameRecaps[0].players.us){facts[p.id]+=p.ast; aids[p.id]+=p.ast;}
    const snap=JSON.stringify(r),saved=JSON.stringify([...mem]),book=franchiseRecords(r,false,r.gameRecaps[0].id);
    assert.equal(book.count,idx+1);assert.equal(book.results.find(x=>x.field==='助攻').high,Math.max(...Object.values(facts)));
    const ticket=r.gameRecaps[0].lastPractice;
    if(ticket){
      const original=rehearsePossession(ticket);assert.deepEqual(original,ticket.actual);
      const alternative=rehearsePossession(ticket,'three',ticket.state.onCourt.us[0]);assert(alternative);
      assert.deepEqual(rehearsePossession(ticket),original);results.practice++;
    }
    assert.equal(JSON.stringify(r),snap,'重练和查队史均不得改动王朝');assert.equal(JSON.stringify([...mem]),saved);
    assert(saveState(r));r=loadState();assert.equal(r.season.idx,idx+1);results.games++;
  }
}
// 这四个固定种子从开球自然走到最后一防；没有改比分、时间或球权。
let naturalFouls=0, naturalMiss=0, afterFT=0;
for(const seed of [3254,3293,3696,3963]){
  mem.clear();const run=setup(seed),f=run.season.games[0];
  run.roster[0].injury=2;assert(setMedicalChoice(run,run.roster[0],'fourth'));
  const initial=gameOf(run,f),small={stopAtClutch:false,maxPossessions:1};
  function play(mode){
    const x=copy(initial),cues=[];let boundary;setLastDefense(x,mode);configureZone(x,run,x.onCourt.us[2]);
    while(x.stage!=='final'){
      if(x.stage==='break')nextQuarter(x);
      if(!boundary && x.q>=4 && x.clock>0 && x.clock<=8 && x.score.us-x.score.them===3 && x.possession.us>x.possession.them)boundary=copy(x);
      simulate(x,small);cues.push(...x.courtEvents.filter(e=>e.lastDefense || e.beforeShotFoul));
    }
    return {x,boundary,cues};
  }
  const arc=play('arc'),foul=play('foul');assert(arc.boundary && foul.boundary);
  assert.deepEqual(arc.x.quarters.slice(0,3),foul.x.quarters.slice(0,3));
  assert(arc.x.lastDefenseRecap.length && foul.x.lastDefenseRecap.length);
  const contact=foul.cues.some(e=>e.beforeShotFoul);
  contact?naturalFouls++:naturalMiss++;
  assert(settleGame(run,foul.x,f));const report=run.gameRecaps[0];
  assert.deepEqual(report.lastDefense,foul.x.lastDefenseRecap);assert(fiveLedgerRows(report.fiveLedger,report));
  if(report.lastPractice)assert.deepEqual(rehearsePossession(report.lastPractice),report.lastPractice.actual);
  if(!contact)continue;
  // 只把已到全队加罚作为一个额外的控制条件，从同一真实边界验证两罚结束后是谁的末攻。
  const c=foul.boundary;c.endDefenseFouls={q:c.q,all:4,late:1};simulate(c,small);
  const free=c.courtEvents.find(e=>e.beforeShotFoul && e.kind==='ft');assert(free);
  if(c.stage==='final' || free.offensiveBoard)continue;
  const clock=c.clock, score=copy(c.score);
  while(c.stage!=='final'){if(c.stage==='break')nextQuarter(c);simulate(c,small);}
  const t=archivePractice(c);
  if(t && t.state.clock===clock){
    assert.deepEqual(t.state.score,score);assert.deepEqual(rehearsePossession(t),t.actual);
    assert(t.actual.events.every(e=>e.side==='us'));afterFT++;
  }
}
assert(naturalFouls && naturalMiss && afterFT);
console.log('4 场自然产生最后一防；同一真实边界两罚后练我方进攻：',{naturalFouls,naturalMiss,afterFT});
assert.equal(network,0);
for(const key of ['games','periodResumes','possessions','zone','zoneAst','injuredPlayed','injuredRested','practice','races'])assert(results[key]>0,key);
console.log('标准王朝临场、节间存读、伤停、实录追赶与独立重练：',results,'实际技术统计助攻',Object.values(aids).reduce((a,b)=>a+b,0));
