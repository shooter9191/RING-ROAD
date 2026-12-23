// 组合验收：从真实救火档第八场进入比赛，保留伤停与两队阵容，在冲板、换人、犯规以及三次存读之间复核同一局。
import assert from 'node:assert/strict';
import opening from '../js/data/rescue-opening.js';
import {takeOver,rescueBrief} from '../js/sim/rescue-scenario.js';
import {loadState,saveState,reserveSaveSlot,oppSeed} from '../js/state.js';
import {activePool,prepareGameLineup} from '../js/dynasty.js';
import {findTeam} from '../js/data/teams.js';
import {teamProfile} from '../js/sim/ratings.js';
import {createGame,makeOpponent,simulate,nextQuarter,substitute} from '../js/sim/engine.js';
import {setGlassRole} from '../js/sim/glass-plan.js';
import {fiveLedgerRows} from '../js/sim/five-ledger.js';
import {canEnterFloor} from '../js/sim/foul-trouble.js';
import {makeRegularBreak,resumeRegularBreak} from '../js/sim/regular-break.js';
import {regularGameSeed} from '../js/sim/regular-game-seed.js';
import {settleGame} from '../js/sim/settle-game.js';
const copy=x=>JSON.parse(JSON.stringify(x));
globalThis.document={querySelector:()=>null};globalThis.location=new URL('http://localhost/?challenge=rescue');
let net=0;globalThis.fetch=async()=>{net++;throw Error('offline test');};
const counts={games:0,checkpoints:0,realSubs:0,retiredAcrossBreak:0,maxBytes:0};
for(const boundary of [false,true]){
 const m=new Map();globalThis.localStorage={getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),key:i=>[...m.keys()][i]??null,get length(){return m.size;}};
 let r=takeOver(opening);const {guard}=rescueBrief(r),firstSeven=copy(r.season.games.slice(0,7));assert.equal(r.season.idx,7);
 assert.ok(reserveSaveSlot(r));assert.ok(saveState(r));
 const f=r.season.games[r.season.idx],t=findTeam(f.oppId);prepareGameLineup(r);
 const a=createGame({run:r,profile:teamProfile(r),opponent:makeOpponent(t,activePool(r,t.id),oppSeed(r,7)),home:f.home,seed:regularGameSeed(r),fatigue:f.b2b ? 0.12 : 0});
 assert(!a.onCourt.us.includes(guard.id),'实际受伤的首发控卫不得占场上名额');
 // 第二条是明确的临界测试：双方在场十人预置五犯，随后每一次判罚及替换仍走真实引擎。
 if(boundary)for(const side of ['us','them'])for(const id of a.onCourt[side])a.box[id].pf=5;
 const laws=new Set();let b=copy(a);
 for(const g of [a,b]){assert(setGlassRole(g,'us',g.onCourt.us[2],'back'));assert(setGlassRole(g,'us',g.onCourt.us[3],'crash'));}
 while(a.stage!=='final'){
   assert.equal(b.stage,a.stage);
   if(a.stage==='break'){
     if(a.q<=3){
       r.regularBreak=makeRegularBreak(r,b,{focus:b.onCourt.us[1]});assert(r.regularBreak);counts.checkpoints++;
       counts.maxBytes=Math.max(counts.maxBytes,Buffer.byteLength(JSON.stringify(r.regularBreak)));
       assert(saveState(r,{activate:false}));r=loadState();b=resumeRegularBreak(r).game;
       assert.deepEqual(b.glassRoles,a.glassRoles);assert.deepEqual(b.fiveLedger,a.fiveLedger);assert.deepEqual(b.box,a.box);
       for(const packed of laws){const [side,id]=JSON.parse(packed),p=b.rosters[side].find(x=>x.id===id);assert(!b.onCourt[side].includes(id));assert(!canEnterFloor(b,side,p));assert(!substitute(b,side,b.onCourt[side][0],id));counts.retiredAcrossBreak++;}
     }
     for(const g of [a,b]) nextQuarter(g);
     continue;
   }
   const present=Object.fromEntries(['us','them'].map(s=>[s,[...a.onCourt[s]]]));
   for(const g of [a,b])simulate(g,{stopAtClutch:false,stopAtFoul:false,maxPossessions:1});
   assert.deepEqual(a.score,b.score);assert.deepEqual(a.box,b.box);assert.deepEqual(a.glassStats,b.glassStats);assert.deepEqual(a.fiveLedger,b.fiveLedger);
   const ledger=fiveLedgerRows(a.fiveLedger,a.score);assert(ledger);assert.equal(ledger.total.off+ledger.total.def,a.possession.us+a.possession.them);
   for(const ev of a.courtEvents||[])if(ev.foulSub){const {side,out}=ev.foulSub;assert(present[side].includes(out));assert(ev.onCourt[side].includes(out));assert(!a.onCourt[side].includes(out));if(side==='us')assert(ledger.units[ledger.stints.at(-1).unit].ids.includes(out));laws.add(JSON.stringify([side,out]));counts.realSubs++;}
 }
 assert.deepEqual(a.quarters,b.quarters);assert.deepEqual(a.onCourt,b.onCourt);assert.equal(r.season.idx,7);assert.deepEqual(r.season.games.slice(0,7),firstSeven);
 delete r.regularBreak;const final=settleGame(r,b,r.season.games[7]);assert.ok(final);assert(saveState(r));const saved=loadState();assert.equal(saved.season.idx,8);assert.equal(saved.stats.team.games,8);assert.equal(saved.regularBreak,undefined);assert.equal(saved.gameRecaps.filter(x=>x.id==='s2-r8').length,1);assert.equal(settleGame(r,b,r.season.games[7]),null);assert.deepEqual(saved.season.games.slice(0,7),firstSeven);assert.equal(b.box[guard.id]?.sec||0,0);counts.games++;
}
assert(counts.realSubs>0);assert(counts.retiredAcrossBreak>0);assert.equal(net,0);console.log('救火原档与五犯临界对照：伤控卫不回场、球权计原五人、前板/六犯/节间档不丢、仅结算一次。',counts);
