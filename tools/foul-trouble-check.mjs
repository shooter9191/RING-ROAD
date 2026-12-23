import assert from 'node:assert/strict';
import { POOL } from '../js/data/players.js';
import { LEGEND_TEAMS } from '../js/data/league.js';
import { teamProfile } from '../js/sim/ratings.js';
import { createGame, makeOpponent, simulate, nextQuarter, substitute, autoSubs } from '../js/sim/engine.js';
import { floorCoverage, shotContact, canEnterFloor, foulReplacements } from '../js/sim/foul-trouble.js';
import { setCorePlan, applyCoreWindow } from '../js/sim/core-rotation.js';
const ids = ['p106','p074','p077','p062','p075','p099','p133','p118'];
const run = {team:{abbr:'TST'},roster:ids.map(id=>POOL.find(p=>p.id===id)),lineup:{starters:ids.slice(0,5),bench:ids.slice(5)},system:'system'};
const prof = teamProfile(run),opp = makeOpponent(LEGEND_TEAMS[0],POOL,81);
const game = seed=>createGame({run,profile:prof,opponent:opp,seed,home:true});
const step = (g,options={})=>simulate(g,{maxPossessions:1,stopAtClutch:false,...options});
const team = (g,s)=>g.onCourt[s].map(id=>g.rosters[s].find(p=>p.id===id));
{
  const g=game(101),def=team(g,'us'),off=team(g,'them');
  off[0]={...off[0],pos:'SG'};off[1]={...off[1],pos:'SG'};
  def[0]={...def[0],pos:'PG'};def[1]={...def[1],pos:'PG'};
  g.matchup={oppId:off[0].id,usId:def[4].id};
  const map=floorCoverage(g,'them',off,def), act=p=>shotContact(g,'them',off,def,p,{}).id;
  assert.equal(new Set(off.map(act)).size,5,'同位置队友也一人一项任务');
  assert.equal(act(off[0]),def[4].id);
  const helper=def[2],s=off[0],partner=off[3];
  assert.deepEqual(shotContact(g,'them',off,def,s,{contestId:helper.id}),{id:helper.id,role:'协防'});
  g.tactics.us.def='switch';
  assert.deepEqual(shotContact(g,'them',off,def,partner,{pair:{handlerId:s.id,partnerId:partner.id}}),{id:def[4].id,role:'挡拆换防'});
  const trap={coreId:s.id,outletId:partner.id,primaryId:act(s),helperId:act(partner),decision:'hold',lane:'cut'};
  const held=new Set(),passed=new Set();
  for(let i=0;i<48;i++) {
    g.posCount=i;
    held.add(shotContact(g,'them',off,def,s,{trap}).id);
    passed.add(shotContact(g,'them',off,def,partner,{trap:{...trap,decision:'pass'}}).role);
  }
  assert.deepEqual(held,new Set([trap.primaryId,trap.helperId]));assert.ok(passed.has('回追')&&passed.has('弱侧补位'));
  assert.equal(map.defense.length,5);
}
// 找可重复的开场真实两罚/加罚，而非直接构造犯规事件或跳过引擎。
function sample(wantSide,customize=()=>{},opts={}) {
  for(let seed=10;seed<500;seed++){
    const g=game(seed), attack=wantSide==='us'?'them':'us';
    if(attack==='them')g.possession.us++;
    customize(g);step(g,opts);
    const ev=g.courtEvents.at(-1);if(ev?.foulerId)return {g,ev};
  }
  throw Error('未找到实际投篮犯规');
}
function setFloorFouls(g,side,n){ for(const p of team(g,side))g.box[p.id].pf=n; }
for(const side of ['us','them']){
  const {g,ev}=sample(side,g=>setFloorFouls(g,side,5));
  assert.equal(ev.foulCount,6);
  const {out, in:id} = ev.foulSub;
  assert.ok(ev.onCourt[side].includes(out)&&!ev.onCourt[side].includes(id),'原阵容结清本球权');
  assert.ok(!g.onCourt[side].includes(out)&&g.onCourt[side].includes(id));
  assert.equal(g.box[id].sec,0);assert.ok(g.box[out].sec>0);
  assert.equal(substitute(g,side,id,out),false);
  for(const pid of g.onCourt[side])g.state[pid].stamina=.46;
  for(let i=0;i<12;i++)autoSubs(g,side);
  if(side==='us'){
    setCorePlan(g,{mode:'stagger',ids:[out,g.rotationStarters.find(x=>x!==out)]});
    applyCoreWindow(g,substitute);
  }
  assert.ok(!g.onCourt[side].includes(out));
}
for(const unavailable of ['resting','six','mixed','playHurt']){
  const {g,ev}=sample('us',g=>{
    setFloorFouls(g,'us',5);
    const bench=g.rosters.us.filter(p=>!g.onCourt.us.includes(p.id));
    bench.forEach((p,i)=>{
      if(unavailable==='six' || (unavailable!=='resting' && i===0))g.box[p.id].pf=6;
      else if(unavailable==='playHurt' && i===2) {p.injured=true;p.resting=false;}
      else {p.injured=true;p.resting=true;}
    });
  });
  assert.equal(new Set(g.onCourt.us).size,5);
  if(unavailable==='playHurt'){
    assert.equal(ev.foulSub.in,ids[7]);
    assert.ok(!g.rosters.us.find(p=>p.id===ids[7]).resting);
  } else {
    assert.ok(ev.foulEmergency);assert.equal(ev.foulSub,undefined);assert.ok(g.onCourt.us.includes(ev.foulerId));
    assert.equal(foulReplacements(g,'us',g.rosters.us.find(p=>p.id===ev.foulerId)).length,0);
    assert.ok(g.rosters.us.filter(p=>!g.onCourt.us.includes(p.id)).every(p=>!canEnterFloor(g,'us',p)));
    assert.deepEqual(autoSubs(g,'us'),[]);step(g);assert.equal(g.onCourt.us.length,5);
  }
}
for(const clutch of [false,true]){
  const options={stopAtFoul:true,stopAtClutch:clutch};
  const {g,ev}=sample('us',g=>{
    setFloorFouls(g,'us',3);if(clutch){g.q=4;g.clock=165;g.score={us:80,them:80};}
  },options);
  assert.equal(ev.foulCount,4);assert.equal(g.stage,'foul');assert.equal(g.foulDecision.id,ev.foulerId);
  assert.equal(g.foulDecision.resume,clutch?'clutch':'playing');
  const snap=structuredClone([g.score,g.clock,g.possession,g.box,g.timeouts,g.onCourt]);step(g,options);
  assert.deepEqual([g.score,g.clock,g.possession,g.box,g.timeouts,g.onCourt],snap);
}
const totals={fouls:0,outs:0,helper:0};
for(let i=0;i<64;i++) {
  const g=game(612034+i*701);g.autoManageUs=true;
  const dead={us:new Set(),them:new Set()},counts={};
  while(g.stage!=='final'){
    if(g.stage==='break')nextQuarter(g);step(g);
    for(const e of g.courtEvents){
      for(const side of ['us','them']) assert.ok(e.onCourt[side].every(p=>!dead[side].has(p)),'已罚下的人不能参与以后的回合');
      if(e.foulerId){
        const side=e.side==='us'?'them':'us';assert.equal(e.foulerId,e.contact.id);
        assert.ok(e.onCourt[side].includes(e.foulerId));assert.equal(e.foulCount,counts[e.foulerId]=(counts[e.foulerId]||0)+1);
        totals.fouls++;if(e.contact.role!=='主防')totals.helper++;
        if(e.foulSub){assert.equal(e.foulCount,6);dead[side].add(e.foulerId);totals.outs++;}
      }
    }
  }
  for(const [id,b] of Object.entries(g.box))assert.equal(b.pf,counts[id]||0);
}
assert.ok(totals.fouls>0&&totals.outs>0&&totals.helper>0);
console.log('64场逐球复核、实战四犯/六犯、8人伤停与无人可换、不能用手动/自动/双核召回：',JSON.stringify(totals));
