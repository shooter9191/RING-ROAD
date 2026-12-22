// Fixed-clock geometry and bitmap identity tests, independent of a device's GPU speed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPixelCourt } from '../js/ui/court-pixel.js';
import { spreadTargets, separatePlayers } from '../js/ui/court-play.js';
import { POOL } from '../js/data/players.js';
import { ALL_BY_ID } from '../js/data/player-editions.js';
import { matchUniforms } from '../js/data/uniforms.js';
const noop=()=>{}; let now=100,frame, tiles=0;
function element(){
  const n={width:0,height:0,isConnected:true,style:{},dataset:{},append:noop,remove:noop,setAttribute(k,v){this[k]=Number(v)||v},classList:{toggle:noop},querySelector:element};
  const ctx=new Proxy({canvas:n,globalAlpha:1,createLinearGradient:()=>({addColorStop:noop})},{get:(o,k)=>o[k]??noop});
  n.getContext=()=>ctx;return n;
}
globalThis.document={createElement:element};
globalThis.OffscreenCanvas=class {constructor(){tiles++;const n=element();n.transferToImageBitmap=()=>({close:noop});return n;}};
globalThis.requestAnimationFrame=f=>(frame=f,1); globalThis.cancelAnimationFrame=noop;
Object.defineProperty(globalThis,'performance',{value:{now:()=>now}});
const tick=()=>frame(now+=1000/60);
const team={abbr:'RIV',name:'对手',color:'#356dab',color2:'#a6373c'},run={team:{id:'lake',abbr:'LAK',city:'洛城',name:'主队'}},palette={primary:'#f3b73f',secondary:'#452b67',accent:'#452b67'};
test('synthetic 60 Hz: stationary feet do not slide sideways when depth silhouettes overlap',()=>{
  for(const tall of [false,true]){
    const c=createPixelCourt(element(),{tall});
    c.update({us:[POOL[0]],them:[POOL[1]]});
    const [a,b]=[...c.state.players.values()];
    for(const [i,r] of [a,b].entries()) Object.assign(r,{x:420,tx:420,y:175+36*i,ty:175+36*i,vx:0,vy:0});
    for(let i=0;i<61;i++) tick();
    assert.equal(b.feetSet,true);assert.deepEqual([b.x,b.y,b.drawDx],[420,211,0]); c.dispose();
  }
});
test('repeated target projections neither walk a tactical anchor nor invent an unreachable court point',()=>{
  const a={id:'a',side:'us',tx:466,ty:236},b={id:'b',side:'them',tx:465,ty:236};
  for(let n=0;n<90;n++){b.tx=465;b.ty=236;spreadTargets([a,b]);}
  assert.deepEqual([a.tx,a.ty],[466,236]);
  const p=[a,b].map((r,i)=>({...r,tx:605-i,ty:296}));
  spreadTargets(p,null,28,{minX:326,maxX:606});
  assert.ok(p.every(r=>r.walkX>=326&&r.walkX<=606&&r.walkY>=96&&r.walkY<=296));
  assert.ok(Math.hypot(p[0].walkX-p[1].walkX,(p[0].walkY-p[1].walkY)*.8)>27);
  Object.assign(p[0],{tx:605,ty:296});Object.assign(p[1],{tx:606,ty:296});
  spreadTargets(p,p[0],28,{minX:326,maxX:606});
  assert.ok(Math.hypot(p[0].walkX-p[1].walkX,(p[0].walkY-p[1].walkY)*.8)>27,'free player can slide along an edge instead of pushing into the corner');
});
test('tight on-ball coverage and set screens keep a real footprint but not an extra generic buffer',()=>{
  for(const screen of [false,true]){
    const a={id:'a',side:'us',screening:screen,tx:401,ty:190,x:401,y:190}, b={id:'b',side:'them',onBall:true,tx:424,ty:190,x:417,y:190};
    spreadTargets([a,b],screen?null:a,28,{press:true});
    assert.deepEqual([a.walkX,b.walkX],[401,424]);
    separatePlayers([a,b],{holder:screen?null:a}); assert.equal(b.x-a.x,23);
  }
});
test('same lineup reuses all 30 warm parts; cosmetic changes invalidate, rating changes still take effect',()=>{
  const c=createPixelCourt(element(),{tall:true}),u=matchUniforms(run,palette,team,true);
  const colors=()=>c.setColors('#f3b73f','#356dab',null,null,u);colors();
  const squad={us:POOL.slice(0,5).map((p,i)=>({...p,num:i+10})),them:POOL.slice(5,10).map((p,i)=>({...p,num:i+20}))};
  c.update(squad);tick();tick();const rec=[...c.state.players.values()][0];
  const parts=()=>[...c.state.players.values()].map(r=>r.pieceSet?.tiles.shoe?.image);
  const warm=parts(),set=rec.pieceSet;assert.ok(warm.every(Boolean));
  const warmCount=tiles;c.update({...squad,stamina:{[rec.id]:80}});tick();
  assert.ok(parts().every((tile,i)=>tile===warm[i]),'unchanged players must retain their shoe tiles');
  assert.equal(rec.pieceSet,set);assert.ok(tiles-warmCount<10);
  const action=rec.action;squad.us[0]={...squad.us[0],r:{...squad.us[0].r,phys:55}};
  c.update(squad);tick(); assert.notEqual(rec.action.jumpK,action.jumpK);assert.equal(rec.pieceSet,set);
  squad.us[0]={...squad.us[0],num:98};c.update(squad);tick();assert.notEqual(rec.pieceSet,set);
  const numbered=rec.pieceSet;
  u.us={...u.us,shoe:'#33aaee'};colors();tick();assert.notEqual(rec.pieceSet,numbered);
  const switched=rec.pieceSet;squad.us[0]={...squad.us[0],sourceId:Object.keys(ALL_BY_ID).find(k=>k.startsWith(squad.us[0].id+'-rookie'))};c.update(squad);tick();
  assert.notEqual(rec.pieceSet,switched);c.dispose();
});

import { newRun, buildSchedule, oppSeed } from '../js/state.js';
import { initLeague, recomputeCap, prepareGameLineup, activePool } from '../js/dynasty.js';
import { selectGoal } from '../js/sim/season-goals.js';
import { findTeam } from '../js/data/teams.js';
import { teamProfile } from '../js/sim/ratings.js';
import { createGame, makeOpponent, simulateFull } from '../js/sim/engine.js';

test('seed 871943: first six real Q1 possessions, including Luka high-low, in both viewports',()=>{
  const seed=871943,ids=['p135','p132','p084','p101','p075','p106','p142','p118'],r=newRun({seed});
  Object.assign(r,{phase:'season',system:'system',revealDone:true,roster:ids.map(id=>({...structuredClone(POOL.find(p=>p.id===id)),price:12})),lineup:{starters:ids.slice(0,5),bench:ids.slice(5)},coreRotation:{mode:'stagger',ids:ids.slice(0,2)}});
  initLeague(r);buildSchedule(r);recomputeCap(r);selectGoal(r,'attack');prepareGameLineup(r);
  const f=r.season.games[0],opp=findTeam(f.oppId),g=createGame({run:r,profile:teamProfile(r),opponent:makeOpponent(opp,activePool(r,opp.id),oppSeed(r,0)),home:f.home,seed,fatigue:f.b2b?.12:0});
  g.autoManageUs=true;simulateFull(g);
  const before=JSON.stringify([g.score,g.box,g.highlightEvents]);
  const cues=g.highlightEvents.filter(e=>e.seq).slice(0,6),stats=[];
  assert.deepEqual(cues.map(e=>e.seq.play),['trap_outlet','zoom','trap_outlet','weave','highlow','iso']);
  assert.equal(cues[4].clock.toFixed(1),'648.5');
  for(const tall of [false,true]){
    const seq=[],summary=[];
    for(const e of cues){
      const c=createPixelCourt(element(),{tall}),s=c.state;
      const five=side=>e.onCourt[side].map(id=>g.rosters[side].find(p=>p.id===id));
      c.update({us:five('us'),them:five('them')}); tick();
      const shot={side:e.side,by:e.by,pts:e.pts,made:e.kind==='make',sig:e.sig,passerId:e.passerId,endPeriod:true};
      assert.ok(c.directSeq({...e.seq,endPeriod:true},shot));
      let seen=null,savedBeat=null,anchored=0,drift=0;const passes=[];
      for(let i=0;i<1500;i++){
        tick();
        if(s.director){
          const d=s.director;
          for(const a of s.players.values()){
            assert.ok(a.walkX>= (e.side==='us'?326:34) && a.walkX<=(e.side==='us'?606:314) && a.walkY>=96&&a.walkY<=296,'temporary half-court movement targets stay reachable');
          }
          if(e.seq.play==='highlow'){
            const a=s.players.get('us:p135'),beat=d.i+':'+(d.curBeat?.type||'setup');
            if(savedBeat===null&&Math.hypot(a.tx-466,a.ty-236)<.01)savedBeat=beat;
            if(savedBeat!==null && beat===savedBeat){anchored++;drift=Math.max(drift,Math.hypot(a.tx-466,a.ty-236));}
          }
        }
        if(s.pass && s.pass!==passes.at(-1)) passes.push(s.pass);
        if(s.shot) seen={by:s.shot.by,made:s.shot.made};
        if(![s.director,s.shot,s.pass,s.transition,s.loose,s.queue.length].some(Boolean))break;
      }
      assert.deepEqual(seen,{by:e.by,made:e.kind==='make'});
      assert.ok(!s.director && !s.shot && !s.loose && !s.queue.length);
      if(e.seq.play==='highlow'){assert.ok(anchored>10,'the high-low anchor must actually occur');assert.ok(drift<.01);summary.push({anchored,drift});}
      seq.push([seen,passes.map(p=>p.from.id+'>'+p.to.id)]);c.dispose();
    }
    stats.push(seq);console.log(tall?'portrait':'desktop','highlow',summary);
  }
  assert.deepEqual(stats[0],stats[1]);assert.equal(JSON.stringify([g.score,g.box,g.highlightEvents]),before);
});
