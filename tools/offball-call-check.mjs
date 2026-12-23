import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {ALL_BY_ID,ALL_PLAYERS} from '../js/data/player-editions.js';
import {findTeam} from '../js/data/teams.js';
import {newRun} from '../js/state.js';
import * as engine from '../js/sim/engine.js';
import {teamProfile} from '../js/sim/ratings.js';
import {roles,queueOffball,takeOffball} from '../js/sim/offball-call.js';
import {configurePair} from '../js/sim/pair-play.js';
import {recordGameRecap} from '../js/sim/game-recaps.js';
import {createPlay} from '../js/ui/court-play.js';

const ids=['p106','p109','p128','p117','p075','p103','p047','p048'];
const call={targetId:ids[1],passerId:ids[0],screenId:ids[3],secondId:ids[4]};
function setup(seed=43,api=engine) {
  const run=newRun({seed});
  run.system='system';run.lineup={starters:ids.slice(0,5),bench:ids.slice(5)};
  run.roster=ids.map(id=>ALL_BY_ID[id]);
  const opponent=api.makeOpponent(findTeam('bos86'),ALL_PLAYERS.filter(p=>!ids.includes(p.id)),seed+47);
  return {run,game:api.createGame({run,profile:teamProfile(run),opponent,seed})};
}
const sim1=g=>engine.simulate(g,{maxPossessions:1,stopAtClutch:false});
const sample={};let assisted=0,resetMade=0,renewal=0;
for(const def of ['man','switch','zone','double']) {
  const counts=sample[def]={curl:0,cut:0,reset:0,broken:0};
  for(let seed=1;seed<=220;seed++) {
    const {game:g}=setup(seed);g.tactics.them.def=def;queueOffball(g,call);const snap=structuredClone(g);
    let k=0;while(g.offballCall && k++<5) sim1(g);
    const play=g.courtEvents.find(e=>e.offball);assert.ok(play);const o=play.offball;
    counts[o.route]++; assert.ok(!play.pair&&!play.trap);
    assert.deepEqual(Object.fromEntries(roles.map(k=>[k,o[k]])),call);
    assert.match(g.lastOffball.text,/双掩护|外线被封|反跑都没机会/);
    assert.equal(play.by,['reset','broken'].includes(o.route)?call.passerId:call.targetId);
    const seq=play.seq, passes=seq.steps.filter(s=>s.type==='pass'),shot=seq.steps.find(s=>s.type==='shot');
    assert.deepEqual(seq.steps.filter(s=>s.type==='screen').map(s=>[s.by,s.for]),[[call.screenId,call.targetId],[call.secondId,call.targetId]]);
    assert.equal(seq.handler,call.passerId);
    if(o.route==='broken'){assert.equal(shot,undefined);assert.equal(passes.length,0);assert.ok(g.box[call.passerId].to>snap.box[call.passerId].to);}
    else {
      assert.equal(shot.by,play.by);assert.equal(passes.at(-1).to,play.by);
      assert.equal(passes.length,o.route==='reset'?2:1);
      if(o.route==='cut')assert.equal(shot.pts,2);
      if(play.kind==='make'){
        if(o.route==='reset'){assert.equal(play.passerId,null);resetMade++;}
        else{assert.equal(play.passerId,call.passerId);assert.ok(g.box[call.passerId].ast>snap.box[call.passerId].ast);assisted++;}
      }
    }
    // 像素导演没有调换掩护人或临时传给另一个AI选中的组织者。
    const people=['us','them'].flatMap(s=>engine.onCourtOf(snap,s).map(p=>({id:p.id,side:s,p,x:400,y:180,tx:400,ty:180})));
    const art=createPlay(seq,shot,people,{x:615},1);
    assert.deepEqual(art.steps.filter(s=>s.type==='pass').map(s=>[s.from,s.to]),passes.map(s=>[s.from,s.to]));
    assert.equal(art.steps[0].by,call.screenId);assert.equal(art.steps[1].by,call.secondId);assert.ok(art.setupFrame.length===5);
    assert.ok(art.steps[1].frame.some(m=>m.r.id===call.targetId&&m.burst));
    if(play.offensiveBoard) {renewal++;assert.ok(g.lastOffball.text.includes('前场篮板')||g.lastOffball.text.includes('救'));}
    sim1(g);assert.ok(!g.courtEvents.some(e=>e.offball));
  }
}
assert.ok(sample.man.curl>sample.switch.curl && sample.switch.cut>sample.man.cut);
assert.ok(assisted && resetMade && renewal);
const {run,game:g}=setup(914);g.tactics.them.def='man';configurePair(g,call.passerId,call.screenId);
queueOffball(g,call);sim1(g);assert.ok(g.courtEvents.some(e=>e.pair));assert.ok(g.offballCall);
sim1(g);sim1(g);assert.ok(g.courtEvents.some(e=>e.offball));assert.ok(!g.offballCall);
for(const setupPriority of ['clock','glass','clutch','press','signature']){
  const {game:v}=setup();v.tactics.them.def=setupPriority==='press'?'press':'man';
  if (setupPriority==='clutch')v.clutch={};
  if (setupPriority==='signature')v.sigFast={us:{playerId:ids[0],until:3}};
  queueOffball(v,call);const got=takeOffball(v,'us',engine.onCourtOf(v,'us'),engine.onCourtOf(v,'them'),
    {clockPressPriority:setupPriority==='clock',outlet:setupPriority==='glass'?{mode:'run'}:null},null);
  assert.equal(got,null);assert.ok(v.offballCall);
}
for(const k of roles) {
  const {game:v}=setup();queueOffball(v,call);assert.ok(engine.substitute(v,'us',call[k],ids[5]));
  assert.ok(!v.offballCall);assert.equal(queueOffball(v,call),null);
}
const {game:invalid}=setup();invalid.box[call.targetId].pf=6;assert.equal(queueOffball(invalid,call),null);
const {game:exp}=setup();queueOffball(exp,call);engine.nextQuarter(exp);assert.ok(!exp.offballCall);
const {game:live}=setup(35);live.tactics.them.def='man';queueOffball(live,call);
const restored=JSON.parse(JSON.stringify(live));
engine.simulateFull(live);engine.simulateFull(restored);
assert.deepEqual(live.score,restored.score);assert.deepEqual(live.box,restored.box);
const recap=recordGameRecap(run,'q1',{...live.score,quarters:live.quarters},live);
assert.ok(JSON.stringify(recap).includes('点名无球：'));
const ref=process.env.BASELINE_ENGINE && await import(pathToFileURL(resolve(process.env.BASELINE_ENGINE)).href);
if(ref)for(let seed=3;seed<=34;seed++){
  const now=setup(seed).game,old=setup(seed,ref).game;engine.simulateFull(now);ref.simulateFull(old);
  assert.deepEqual(now,old);
}
console.log('无球一球：880个首攻，'+assisted+'次点名助攻、'+resetMade+'次重组进球不发助攻、'+renewal+'次投失前板。'+(ref?'32场未点名全游戏逐字段与基线相同。':''),sample);
