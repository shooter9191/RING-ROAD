// 独立从球员实际增加的比赛秒数还原每一回合的我方五人；不读取引擎给账本的名单来构建期望值。
import assert from 'node:assert/strict';
import { POOL } from '../js/data/players.js';
import { LEGEND_TEAMS } from '../js/data/league.js';
import { teamProfile } from '../js/sim/ratings.js';
import { createGame, makeOpponent, nextQuarter, simulate, simulateFull, substitute } from '../js/sim/engine.js';
import { setCorePlan } from '../js/sim/core-rotation.js';
import { fiveLedgerRows } from '../js/sim/five-ledger.js';
import { recordGameRecap } from '../js/sim/game-recaps.js';

const ids = ['p106','p074','p099','p101','p075','p062','p133','p118'];
const run = {team:{abbr:'TST'},roster:ids.map(id=>POOL.find(p=>p.id===id)),lineup:{starters:ids.slice(0,5),bench:ids.slice(5)},system:'system'};
const profile=teamProfile(run), opponent=makeOpponent(LEGEND_TEAMS[0],POOL,81);
const complete=(g)=>fiveLedgerRows(g.fiveLedger,g.score);
let poss=0, ft=0, orb=0, overtime=0, changedAfter=0, switched=0, maxBytes=0;
for(let n=1;n<=60;n++) {
  const g=createGame({run,profile,opponent,home:true,seed:81001+n*47});
  g.autoManageUs=true;
  if(n%2)setCorePlan(g,{mode:'stagger',ids:ids.slice(0,2)});
  const quick=structuredClone(g), expected=[];
  while(g.stage!=='final'){
    if(g.stage==='break')nextQuarter(g);
    const q=g.q, pre={...g.score}, oldSec=Object.fromEntries(ids.map(id=>[id,g.box[id].sec]));
    const oldFt=Object.values(g.box).reduce((a,p)=>a+p.fta,0);
    const oldOrb=Object.values(g.box).reduce((a,p)=>a+p.orb,0);
    const offBefore=g.possession.us;
    simulate(g,{stopAtClutch:false,maxPossessions:1});
    const actual=ids.filter(id=>g.box[id].sec-oldSec[id]>1e-8).sort();assert.equal(actual.length,5);
    const key=JSON.stringify(actual);
    let row=expected.at(-1); if(!row||row.key!==key||row.q!==q){row={q,key,off:0,def:0,us:0,them:0};expected.push(row);}
    row[g.possession.us!==offBefore?'off':'def']++;
    row.us+=g.score.us-pre.us;row.them+=g.score.them-pre.them;
    if(JSON.stringify([...g.onCourt.us].sort())!==key)changedAfter++;
    ft+=Number(Object.values(g.box).reduce((a,p)=>a+p.fta,0)>oldFt);
    orb+=Number(Object.values(g.box).reduce((a,p)=>a+p.orb,0)>oldOrb);
    poss++;
    // 从真实节间状态 JSON 往返，随后分段与全场均应保持不变。
    if(g.q===2&&g.stage==='break'&&n===1){
      const restored=JSON.parse(JSON.stringify(g)), direct=structuredClone(g);
      simulateFull(restored);simulateFull(direct);
      assert.deepEqual(restored.fiveLedger,direct.fiveLedger);assert.deepEqual(restored.box,direct.box);
    }
  }
  simulateFull(quick);assert.deepEqual(quick.score,g.score);assert.deepEqual(quick.box,g.box);assert.deepEqual(quick.fiveLedger,g.fiveLedger);
  const ledger=complete(g);assert.ok(ledger);
  assert.deepEqual(ledger.stints.map(({unit,...s})=>({...s,key:JSON.stringify([...ledger.units[unit].ids].sort())})),expected);
  assert.deepEqual([ledger.total.off,ledger.total.def],[g.possession.us,g.possession.them]);
  for(const [i,quarter] of g.quarters.entries()){
    const ss=ledger.stints.filter(s=>s.q===i+1);assert.deepEqual([ss.reduce((a,s)=>a+s.us,0),ss.reduce((a,s)=>a+s.them,0)],[quarter.us,quarter.them]);
  }
  overtime+=Number(g.q>4);switched+=Number(ledger.units.length>1);
  maxBytes=Math.max(maxBytes,Buffer.byteLength(JSON.stringify(g.fiveLedger),'utf8'));
  if(n===1) {
    const target=structuredClone(run),e={...g.score,win:g.score.us>g.score.them,quarters:g.quarters};
    const recap=recordGameRecap(target,'s1-g1',e,g);assert.deepEqual(recap.fiveLedger,g.fiveLedger);
    g.fiveLedger.stints[0].us++;assert.notEqual(recap.fiveLedger.stints[0].us,g.fiveLedger.stints[0].us);
    assert.equal(complete(g),null);
    const partial=recordGameRecap(target,'s1-g2',e,g);assert.ok(!('fiveLedger' in partial));
    delete g.fiveLedger;const old=recordGameRecap(target,'s1-g3',e,g);assert.ok(!('fiveLedger' in old));
  }
}
const manual=createGame({run,profile,opponent,seed:94});
const step=()=>simulate(manual,{stopAtClutch:false,maxPossessions:1});
step();const a=manual.onCourt.us[0],b=manual.rosters.us.find(p=>!manual.onCourt.us.includes(p.id)).id;
assert.ok(substitute(manual,'us',a,b));step();assert.ok(substitute(manual,'us',b,a));step();
assert.equal(complete(manual).units.length,2);assert.deepEqual(manual.fiveLedger.stints.map(s=>s.unit),[0,1,0]);
assert.ok(overtime&&changedAfter&&switched&&ft&&orb);
console.log('五人组账本：60场逐回合 vs 整场；五人由球员出场秒数独立还原。', {poss,ft,orb,overtime,changedAfter,switched,maxBytes});
