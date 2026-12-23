import assert from 'node:assert/strict';
import { POOL } from '../js/data/players.js';
import { LEGEND_TEAMS } from '../js/data/league.js';
import { teamProfile } from '../js/sim/ratings.js';
import { createGame, makeOpponent, simulate, simulateFull, nextQuarter } from '../js/sim/engine.js';
import { checkedAssistFlow,recordAssist } from '../js/sim/assist-flow.js';
import { recordGameRecap } from '../js/sim/game-recaps.js';

const roster=POOL.slice(0,8), ids=roster.map(p=>p.id);
const run={roster,system:'system',lineup:{starters:ids.slice(0,5),bench:ids.slice(5)}};
const profile=teamProfile(run), opponent=makeOpponent(LEGEND_TEAMS[0],POOL,81);
let ast=0,andOnes=0,threes=0,maxBytes=0;
for(let n=0;n<48;n++){
  const init={run,profile,opponent,seed:20261224+n*101,home:n%2===0};
  const quick=createGame(init);quick.autoManageUs=true;
  let g=structuredClone(quick);
  const counts={us:new Map(),them:new Map()};
  while(g.stage!=='final'){
    if(g.stage==='break'){g=JSON.parse(JSON.stringify(g));nextQuarter(g);}
    for(const e of simulate(g,{stopAtClutch:false,maxPossessions:1})){
      if(e.kind!=='make'||!e.passerId)continue;
      const k=JSON.stringify([e.passerId,e.by]),m=counts[e.side];
      const v=m.get(k)||[0,0];v[e.pts-2]++;m.set(k,v);ast++;threes+=Number(e.pts===3);andOnes+=Number(e.andOne);
    }
  }
  simulateFull(quick);
  assert.deepEqual(g.assistFlow,quick.assistFlow);assert.deepEqual(g.box,quick.box);
  const rec=recordGameRecap({},'game',{...g.score,win:true},g);
  assert.deepEqual(rec.assistFlow,g.assistFlow);assert.notEqual(rec.assistFlow,g.assistFlow);
  for(const side of ['us','them']){
    const pairs=rec.assistFlow[side];assert.equal(pairs.length,counts[side].size);
    for(const [f,t,a,b] of pairs) assert.deepEqual([a,b],counts[side].get(JSON.stringify([f,t])));
  }
  maxBytes=Math.max(maxBytes,Buffer.byteLength(JSON.stringify(rec.assistFlow)));
  if(!n){
    g.assistFlow.us.pop();assert.ok(!recordGameRecap({},'incomplete',{...g.score},g).assistFlow);
    delete g.assistFlow;assert.ok(!recordGameRecap({},'old',{...g.score},g).assistFlow);
  }
}
for(const seasonFormat of ['expanded15','rescue15']){
  const g=createGame({run:{...run,seasonFormat},profile,opponent,seed:121});simulateFull(g);
  assert.ok(!('assistFlow' in g));assert.ok(!('assistFlow' in recordGameRecap({},'other-format',{...g.score},g)));
}
const x={us:[],them:[]};
const people=['us','them'].map(side=>[{id:'a',name:'同名',ast:1,fgm:0,tpm:0},{id:'b',name:'同名',ast:0,fgm:1,tpm:side==='us'?1:0}]);
for (const [side,pts] of [['us',3],['them',2]]) {
  recordAssist(x,{kind:'make',side,passerId:'a',by:'b',pts,andOne:true});
  recordAssist(x,{kind:'ft',side,passerId:'a',by:'b',pts:2});
}
assert.deepEqual(checkedAssistFlow(x,{us:people[0],them:people[1]}),{us:[['a','b',0,1]],them:[['a','b',1,0]]});
assert.ok(andOnes&&threes);
console.log('48场真实命中事件流、球员AST、整场快模和节间JSON续战一致，同名/同ID双边隔离；',{ast,andOnes,threes,maxBytes});
