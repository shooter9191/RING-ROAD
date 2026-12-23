// 新机制只在对应进攻球权里生效。动态分支用成对的相同阵容/比分/种子。
import assert from 'node:assert/strict';
import { POOL } from '../js/data/players.js';
import { LEGEND_TEAMS } from '../js/data/league.js';
import { teamProfile } from '../js/sim/ratings.js';
import { createGame, makeOpponent, simulate, nextQuarter, timeout, simulateFull } from '../js/sim/engine.js';
import { beginSideline, resolveSideline, setPressResponse, sidelineWindow } from '../js/sim/clock-press.js';
import { configurePair } from '../js/sim/pair-play.js';
import { setGlassRole } from '../js/sim/glass-plan.js';
const ids=['p106','p074','p077','p062','p075','p099','p133','p118'];
const run={team:{abbr:'TST'},roster:ids.map(id=>POOL.find(p=>p.id===id)),lineup:{starters:ids.slice(0,5),bench:ids.slice(5)},system:'system'};
const profile=teamProfile(run),opponent=makeOpponent(LEGEND_TEAMS[0],POOL,81);
const game=seed=>createGame({run,profile,opponent,seed,home:true});
const step=(g,extra={})=>simulate(g,{stopAtClutch:false,maxPossessions:1,...extra});
const key=g=>[g.clock,g.q,g.onCourt,g.score,g.cur,g.posCount,g.possession,g.box,g.timeouts,g.fiveLedger];
const total=(g,side,k)=>g.rosters[side].reduce((n,p)=>n+(g.box[p.id][k]||0),0);
const styles=['normal','support','long'];
// 不泄露隐藏计划；没有遇到全场紧逼，提前布置也不会消耗时间或随机数。
for(let i=0;i<32;i++){
  const g=game(200+i),std=structuredClone(g);g.tactics.them.def=std.tactics.them.def='man';setPressResponse(g,'long');
  assert.equal(sidelineWindow(g),null);step(g,{stopAtSideline:true});step(std);
  const {pressResponse,...rest}=g;assert.deepEqual(rest,std);
}
{
  const g=game(19);g.tactics.them.def='press';assert.equal(sidelineWindow(g),null);
  step(g,{stopAtSideline:true});step(g,{stopAtSideline:true});const before=structuredClone(key(g));
  assert.ok(beginSideline(g));assert.equal(g.sidelineDecision.press,true);assert.equal(g.sidelineDecision.two,false);
  step(g,{stopAtSideline:true});assert.deepEqual(key(g),before);assert.ok(resolveSideline(g,{press:'support'}));
  assert.equal(resolveSideline(g),false);assert.deepEqual(key(g),before);assert.equal(beginSideline(g),false);
  step(g,{stopAtSideline:true});assert.ok(g.courtEvents.some(e=>e.pressBreak?.mode==='support'));
}
for(const t of [0,29.9,40.1,100]){
  const g=game(7);g.clock=t;assert.equal(beginSideline(g),false);g.possession.us=1;g.clock=38;assert.equal(beginSideline(g),false);
}
// 四节、加时、节末前板都只吃真实钟；上一节的抢攻不能流入下一节。
const clockRows=[];
for(const rush of [false,true]){
  const o={elapsed:0,fg:0,fga:0,second:0,secondClock:0,firstBoards:0,fts:0};
  for(let i=0;i<1200;i++){
    const g=game(971+i*11),start=30+i%11,q=2+(i%4);
    Object.assign(g,{q,clock:start,posCount:30,possession:{us:15,them:15},score:{us:80,them:77}});
    const before=structuredClone(key(g));assert.ok(beginSideline(g));step(g,{stopAtSideline:true});assert.deepEqual(key(g),before);
    assert.ok(resolveSideline(g,{rush}));assert.equal(beginSideline(g),false);
    let ours=0,guard=0;const seconds=[0,0];
    while(g.q===q && g.clock>0 && guard++<12){
      const time=g.clock,poss=g.posCount;step(g);
      const ev=g.courtEvents[0],last=g.courtEvents.at(-1);assert.ok(ev);
      assert.ok(g.q>q || g.clock<time);assert.ok(g.q>q || g.posCount===poss+1);
      if(ev.side==='us'){
        ours++;
        if(ours===1){o.elapsed+=time-g.clock;o.firstBoards+=total(g,'us','orb')>0;
          if(rush){assert.ok(ev.twoForOne);assert.ok(time-ev.clock<=7.00001);}
          if(total(g,'us','fga')>0){o.fga++;o.fg+=!total(g,'us','orb') && last.kind==='make' ? 1 : 0;}
          if(last.kind==='ft'||last.andOne)o.fts++;
        } else if(ours===2){o.second++;o.secondClock+=time;assert.ok(!ev.twoForOne);}
      }
      assert.equal(total(g,'us','pts')+80,g.score.us);assert.equal(total(g,'them','pts')+77,g.score.them);
      for(const [k,side] of ['us','them'].entries()) seconds[k]=total(g,side,'sec');
    }
    assert.ok(guard<12);assert.ok(Math.abs(seconds[0]-5*start)<1e-7);assert.ok(Math.abs(seconds[1]-5*start)<1e-7);
    assert.equal(g.rushPossession,undefined);
  }
  clockRows.push(o);
}
const [ordinary,rush]=clockRows;
assert.ok(rush.second>ordinary.second);assert.ok(rush.secondClock/rush.second>ordinary.secondClock/ordinary.second+4);
assert.ok(rush.elapsed<ordinary.elapsed*.7);assert.ok(rush.fg/rush.fga<ordinary.fg/ordinary.fga-.025);
assert.ok(rush.firstBoards>30 && rush.fts>10);
console.log('1200对节末，原/抢 整个首攻平均耗时、再获进攻场数、第二攻可用秒数、第一攻首投命中率',clockRows.map(x=>[+(x.elapsed/1200).toFixed(2),x.second,+(x.secondClock/x.second).toFixed(2),+(x.fg/x.fga).toFixed(3)]));
const pressRows={};
for(const mode of styles){
  const s={secs:0,to:0,dead:0,live:0,fg:0,fga:0,counters:0};pressRows[mode]=s;
  for(let i=0;i<1200;i++){
    const g=game(5041+i*13);g.tactics.them.def='press';setPressResponse(g,mode);
    const t=g.clock;step(g);const e=g.courtEvents[0];
    s.secs+=t-g.clock;
    if(e.kind==='to' && !total(g,'us','orb')){
      s.to++;if(e.deadBall){s.dead++;assert.equal(total(g,'them','stl'),0);assert.equal(e.stealerId,undefined);assert.equal(g.pressTransition,undefined);}
      else {s.live++;assert.equal(total(g,'them','stl'),1);assert.ok(g.onCourt.them.includes(e.stealerId));}
      const probe=structuredClone(g);timeout(probe,'them');step(probe);assert.ok(!probe.courtEvents[0].pressCounter);
      step(g);const counter=g.courtEvents[0].pressCounter;if(counter){s.counters++;assert.ok(!e.deadBall);assert.equal(counter,e.stealerId);}
      assert.equal(!!counter,mode!=='normal'&&!e.deadBall, JSON.stringify({i,mode,e,next:g.courtEvents[0]}));
    } else if(['make','miss'].includes(e.kind)){
      s.fga++;s.fg+=e.kind==='make'?1:0;
      if(mode==='long'){
        assert.equal(e.by,e.pressBreak.outletId);
        if(e.kind==='make'){assert.equal(e.passerId,e.pressBreak.handlerId);assert.equal(g.box[e.passerId].ast,1);}
      }
    }
  }
}
assert.ok(pressRows.support.to<pressRows.normal.to && pressRows.long.to>pressRows.normal.to);
assert.ok(pressRows.long.dead>50 && pressRows.long.live>50 && pressRows.support.dead>0);
assert.ok(pressRows.support.secs>pressRows.normal.secs && pressRows.normal.secs>pressRows.long.secs);
assert.ok(pressRows.long.fg/pressRows.long.fga>pressRows.support.fg/pressRows.support.fga);
console.log('1200组紧逼：方案、场均首攻秒数、失误、出界、活球断球后发动转换',styles.map(m=>{let s=pressRows[m];return[m,+(s.secs/1200).toFixed(2),s.to,s.dead,s.counters];}));
{
  const g=game(4961);g.tactics.them.def='press';setPressResponse(g,'support');configurePair(g,ids[0],ids[4]);setGlassRole(g,'us',ids[3],'crash');
  step(g);let e=g.courtEvents[0];assert.equal(e.pair,undefined);assert.equal(g.pairCall.eligible,0);assert.equal(e.pressBreak.mode,'support');
  g.tactics.them.def='man';step(g);step(g);assert.equal(g.pairCall.eligible,1);assert.equal(g.courtEvents[0].pair.partnerId,ids[4]);
  const r=structuredClone(g);simulateFull(g);simulateFull(r);assert.deepEqual(key(g),key(r));
  g.stage='break';g.pressTransition={q:g.q,pos:g.posCount,side:'them',from:'x'};nextQuarter(g);assert.equal(g.pressTransition,undefined);
}

// 双组织者在场，长传是完全确定的两人配合；没摸球的人不能凭招牌技成为这球的传球人。
for(let i=0;i<150;i++) {
  const g=game(953+i*17),id='p053',base=g.rosters.us[1];
  const stock={...structuredClone(POOL.find(p=>p.id===id)),r:{...base.r,play:77},usage:1};
  g.rosters.us[1]=stock;g.onCourt.us[1]=id;g.state[id]=g.state[base.id];g.box[id]=g.box[base.id];
  g.tactics.them.def='press';setPressResponse(g,'long');step(g);
  const e=g.courtEvents[0];
  if(e.pressBreak && e.kind!=='to'){
    assert.equal(e.pressBreak.handlerId,ids[0]);assert.notEqual(e.sig,'挡拆手术刀');
    if(!total(g,'us','orb'))assert.equal(g.sigCount?.[id]||0,0);
  }
}
