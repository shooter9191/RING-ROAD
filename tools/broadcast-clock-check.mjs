// 真实引擎与像素导演：固定同一阵容/种子，帧率只改变画面采样，不改变谁传、谁投、何时计分。
import assert from 'node:assert/strict';
import { createReplayClock } from '../js/ui/replay-clock.js';
import { simulateBroadcastSegment } from '../js/sim/broadcast-segment.js';
import { createPixelCourt } from '../js/ui/court-pixel.js';
import { Sfx } from '../js/ui/audio.js';
import { newRun, buildSchedule, oppSeed } from '../js/state.js';
import { initLeague, recomputeCap, prepareGameLineup, activePool } from '../js/dynasty.js';
import { selectGoal } from '../js/sim/season-goals.js';
import { POOL } from '../js/data/players.js';
import { findTeam } from '../js/data/teams.js';
import { teamProfile } from '../js/sim/ratings.js';
import { createGame, makeOpponent, simulate, simulateFull, nextQuarter } from '../js/sim/engine.js';
const ids=['p135','p132','p084','p101','p075','p106','p142','p118'];
export function actualGame(seed=871943) {
  const run=newRun({seed});Object.assign(run,{phase:'season',system:'system',revealDone:true,roster:ids.map(id=>({...structuredClone(POOL.find(p=>p.id===id)),price:12})),lineup:{starters:ids.slice(0,5),bench:ids.slice(5)},coreRotation:{mode:'stagger',ids:ids.slice(0,2)}});
  initLeague(run);buildSchedule(run);recomputeCap(run);selectGoal(run,'attack');prepareGameLineup(run);
  const f=run.season.games[0],team=findTeam(f.oppId);
  const game=createGame({run,profile:teamProfile(run),opponent:makeOpponent(team,activePool(run,team.id),oppSeed(run,0)),home:f.home,seed,fatigue:f.b2b?0.12:0});
  game.autoManageUs=true;return game;
}
const view=g=>[g.score,g.box,g.coreRotation,g.state,g.quarters,g.onCourt,g.possession,g.tacticLedger,g.quarterTacticLedger,g.sigCount,g.lastAttempt,g.stage,g.q,g.clock];
for(let i=0;i<20;i++){
  const a=actualGame(871943+193*i),b=actualGame(871943+193*i);const all=[];
  while(a.stage!=='final'){
    if(a.stage==='break'){nextQuarter(a);nextQuarter(b);}
    // 真实三段自动快进+跳节，包括可能的延长赛。每一段的文字裁剪和全部转播事件都须完全相同。
    for(const target of [540,360,180,null]){
      if(a.stage!=='playing'||(target!=null&&a.clock<=target))continue;
      const expected=simulate(a,{untilClock:target,stopAtClutch:false});
      const actual=await simulateBroadcastSegment(b,{untilClock:target,stopAtClutch:false,advance:o=>simulate(b,o),yieldTask:async()=>{},maxPerSlice:[1,2,4,7][i%4]});
      assert.deepEqual(actual.events,expected,'直播文字相同');assert.deepEqual(actual.court,a.courtEvents,'招牌、包夹、前板续攻、十人和时钟均相同');assert.deepEqual(view(a),view(b));all.push(...actual.court);
    }
  }
  const quick=simulateFull(actualGame(871943+193*i));
  assert.deepEqual(view(b),view(quick));assert.deepEqual(all,quick.highlightEvents);
}
{
  const g=actualGame();g.q=4;g.clock=1;g.score={us:98,them:96};
  g.clutchStarted=false;const exact=structuredClone(g);
  const a=simulate(exact,{stopAtClutch:true});
  const b=await simulateBroadcastSegment(g,{advance:o=>simulate(g,o)});
  assert.deepEqual(view(g),view(exact));assert.deepEqual(b.events,a);
}
{
  const g=actualGame();const reference=actualGame();let cancelled=false,yields=0,ran=0,paused=false,wakes=0,measurements=[];
  const first=await simulateBroadcastSegment(g,{advance:o=>{ran++;return simulate(g,o)},paused:()=>paused,interrupted:()=>cancelled,
    now:()=>ran,budgetMs:2.5,onSlice:(d,n)=>measurements.push(n),yieldTask:async()=>{yields++;if(yields===1)paused=true;else cancelled=true;},
    waitForResume:async()=>{const at=JSON.stringify(view(g));await Promise.resolve();assert.equal(JSON.stringify(view(g)),at);paused=false;wakes++;}});
  assert.deepEqual(measurements,[3,3]);assert.equal(wakes,1);assert.equal(ran,6);
  simulate(reference,{maxPossessions:6});assert.deepEqual(view(g),view(reference));
  const rest=await simulateBroadcastSegment(g,{advance:o=>simulate(g,o),yieldTask:async()=>{},stopAtClutch:false});
  const whole=actualGame();simulate(whole,{stopAtClutch:false});
  assert.deepEqual([...first.court,...rest.court],whole.courtEvents,'部分取消/续播不能丢、重播球权');assert.deepEqual(view(g),view(whole));
}
const noop=()=>{}, ink=new Proxy({createLinearGradient:()=>({addColorStop:noop})},{get:(o,k)=>o[k]??noop});
function element(){return {append:noop,remove:noop,setAttribute:noop,getContext:()=>ink,isConnected:true,style:{},dataset:{},querySelector:element,classList:{toggle:noop}}}
const doc=new EventTarget();doc.createElement=element;doc.hidden=false;globalThis.document=doc;
let time,frame,handle;globalThis.requestAnimationFrame=cb=>{frame=cb;return ++handle};
globalThis.cancelAnimationFrame=noop;Object.defineProperty(globalThis,'performance',{value:{now:()=>time}});
const clock=createReplayClock(doc);assert.equal(clock(0,50,2.5),125);assert.equal(clock(0,1300,2.5),0);
doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'));assert.equal(clock(40,70,2.5),null);
doc.hidden=false;doc.dispatchEvent(new Event('visibilitychange'));assert.equal(clock(70,140,2.5),0,'短暂后台也不补演');assert.equal(clock(140,180,2.5),100);
const g=simulateFull(actualGame());
assert.deepEqual(g.score,g.quarters.reduce((s,q)=>({us:s.us+q.us,them:s.them+q.them}),{us:0,them:0}),'实际对手随王朝阵容变化，终场必须等于所有节次的真实累计');
const examples=[
  g.highlightEvents.find(e=>e.kind==='make'&&!e.sig&&e.trap?.decision==='pass'),
  g.highlightEvents.find(e=>e.kind==='make'&&e.sig==='后撤步'),
  g.highlightEvents.find(e=>e.kind==='make'&&e.seq?.play==='short_roll'),
  g.highlightEvents.find(e=>e.kind==='make'&&e.sig==='风之子'),
];
function play(e,hz,interrupt=false) {
  let sounds=[];for(const k of ['swish','dunk','clank','backboard']) Sfx[k]=()=>sounds.push(k);
  time=100;const c=createPixelCourt(element());const players=side=>e.onCourt[side].map(id=>g.rosters[side].find(p=>p.id===id));c.update({us:players('us'),them:players('them')});frame(time);c.setPlaybackRate(2.5);
  const shot={side:e.side,by:e.by,pts:e.pts,made:true,sig:e.sig,passerId:e.passerId,endPeriod:true};
  assert.ok(c.directSeq({...e.seq,endPeriod:true},shot,{quick:!!e.sig}));
  const pass=new Set(),shots=new Set();let releases=0;let activeMs=0,done=false,paused=false,hidden=false;
  for(let i=0;i<hz*20;i++){
    time+=1000/hz;activeMs+=1000/hz;frame(time);const s=c.state;
    if(s.pass)pass.add(s.pass);
    if(s.shot&&!shots.has(s.shot)){
      shots.add(s.shot);let from=s.shot.from;
      if(from)releases++;
      // 短扣篮可在同一呈现帧出手并落筐；监测真实出手赋值，而非猜测必须看到中间帧。
      Object.defineProperty(s.shot,'from',{get:()=>from,set:v=>{from=v;releases++},configurable:true});
    }
    if(interrupt&&s.shot&&!s.shot.from&&!paused){
      const last=s.lastFrame,stale=frame;
      c.setPaused(true);time+=1600;stale(time);assert.equal(s.lastFrame,last);assert.equal(sounds.length,0);
      c.setPaused(false);frame(time);assert.equal(s.lastFrame,last);paused=true;
    }
    if(interrupt&&s.shot?.from&&!hidden){
      const last=s.lastFrame;doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'));time+=3000;frame(time);
      assert.equal(s.lastFrame,last);assert.equal(sounds.length,0);doc.hidden=false;doc.dispatchEvent(new Event('visibilitychange'));frame(time);assert.equal(s.lastFrame,last);hidden=true;
    }
    if(!s.shot&&!s.director&&!s.queue.length&&!s.pass&&!s.transition&&!s.loose){done=true;break;}
  }
  c.setPaused(true);assert.ok(done);assert.equal(shots.size,1);assert.equal(releases,1);assert.deepEqual(sounds,[[...shots][0].kind==='dunk'?'dunk':'swish']);
  if(e.trap?.decision==='pass')assert.equal(pass.size,1);if(interrupt)assert.ok(paused&&hidden);
  return Math.round(activeMs);
}
for(const e of examples){assert.ok(e);const values=[60,30,24,20,15].map(hz=>play(e,hz,hz===24&&examples.indexOf(e)<2));
  assert.ok(values.slice(1,4).every(t=>Math.abs(t/values[0]-1)<=0.10),JSON.stringify(values));
  console.log(`${e.sig||(e.trap?.decision==='pass'?'包夹后弱侧出手':e.seq.play)} 2.5× 60/30/24/20/15fps (ms): ${values.join(' / ')}`);
}
console.log('✓ 20固定种子逐项/逐事件一致，限时让出、取消续播、暂停/后台不补播、传球出手和落筐声各一次');
