// 一套健康八人、48个固定种子。--report-only 也能在修复前跑出原始证据。
import assert from 'node:assert/strict';
import { POOL } from '../js/data/players.js';
import { LEGEND_TEAMS } from '../js/data/league.js';
import { PLAN_BY_ID } from '../js/data/scouting.js';
import { teamProfile } from '../js/sim/ratings.js';
import { createGame, makeOpponent, simulate, simulateFull, nextQuarter, setTactic, setGamePlan, autoSubs } from '../js/sim/engine.js';
import { gameMilestones } from '../js/sim/game-milestones.js';
import { almanacGameEntry } from '../js/sim/almanac.js';
import { gameNews } from '../js/sim/news.js';
import { playoffPrepFor, savedPlayoffPlan } from '../js/sim/series-memory.js';
const report=process.argv.includes('--report-only'),ids=['p135','p132','p084','p101','p075','p106','p142','p118'];
function race(i,def='man',plan=null){
  const seed=870001+971*i, run={roster:ids.map(id=>({...structuredClone(POOL.find(p=>p.id===id)),price:12})),lineup:{starters:ids.slice(0,5),bench:ids.slice(5)},system:'system'};
  const g=createGame({run,profile:teamProfile(run),opponent:makeOpponent(LEGEND_TEAMS[i%LEGEND_TEAMS.length],POOL,seed+5),seed,plan});
  setTactic(g,'us','def',def);g.autoManageUs=true;return g;
}
const acc={planGames:0,planTraps:0,manualTraps:0,cut3:0,rebounds:0,swapGames:0,swaps:0,inferior:0,reversed:0,poorReversed:0,exactGames:0}, cutText=[];
for(let i=0;i<48;i++){
  for(const mode of ['plan','manual','none']){
    const g=race(i,mode==='manual'?'double':'man',mode==='plan'?PLAN_BY_ID['lock-star']:null);
    simulateFull(g);
    const traps=g.highlightEvents.filter(e=>e.side==='them'&&e.trap);
    if(mode==='none'&&!report)assert.equal(traps.length,0);
    if(mode==='plan'){acc.planGames+=Number(traps.length>0);acc.planTraps+=traps.length;}
    if(mode==='manual')acc.manualTraps+=traps.length;
    for(const e of traps.filter(e=>e.trap.decision==='pass')){
      const is3=(e.kind==='make'?e.pts:e.attempt)===3;
      if(is3&&(e.trap.lane==='cut'||/弱侧空切/.test(e.text))){acc.cut3++;if(cutText.length<2)cutText.push(e.text);}
      if(!report){assert.equal(e.by,e.trap.outletId);assert.equal(e.seq.shooter,e.by);assert.equal(e.seq.def,'double');assert.ok(!is3||e.trap.lane!=='cut');}
      if(e.offensiveBoard)acc.rebounds++;
    }
  }
  const g=race(i),old={us:null,them:null};let saw=false,exact=false;
  while(g.stage!=='final'){
    if(g.stage==='break')nextQuarter(g);
    const q=g.q,n=g.posCount,prior={us:g.onCourt.us.slice(),them:g.onCourt.them.slice()};
    simulate(g,{maxPossessions:1,stopAtClutch:false});
    for(const side of ['us','them']){
      const out=prior[side].find(id=>!g.onCourt[side].includes(id)),inc=g.onCourt[side].find(id=>!prior[side].includes(id));if(!out||!inc)continue;
      const gain=g.state[inc].stamina-g.state[out].stamina;acc.swaps++;if(gain<=0)acc.inferior++;
      const prev=old[side];if(prev&&prev.out===inc&&prev.inc===out){acc.reversed++;saw=true;if(prev.q===q&&n===prev.n+18){exact=true;if(gain<.05)acc.poorReversed++;}}
      old[side]={out,inc,q,n};
    }
  }
  acc.swapGames+=Number(saw);acc.exactGames+=Number(exact);
  if(!report){const full=simulateFull(race(i));assert.deepEqual(g.score,full.score);assert.deepEqual(g.box,full.box);}
}
console.log('48种子',JSON.stringify(acc));if(cutText.length)console.log('错例',cutText);
const g=race(0),p=g.rosters.us[0],b=g.box[p.id];
Object.assign(b,{pts:4,orb:3,drb:9,ast:10,stl:10,blk:5,sec:2100});
const ms=()=>gameMilestones(g).filter(x=>x.side==='us').map(x=>x.id);
const entry=almanacGameEntry({},g,{}),td=entry.tripleDouble;
const g1=playoffPrepFor({seasonNo:1},{gameNo:1,roundIndex:0,oppId:'BOS'},'lock-star');
console.log('4分12板10助10断5帽',ms(),td,'G1可保存部署',!!g1);
if(!report){
  assert.ok(acc.planGames===48&&acc.planTraps>100&&acc.manualTraps>100&&acc.rebounds>0);
  assert.equal(acc.cut3,0);assert.equal(acc.inferior,0);assert.equal(acc.poorReversed,0);
  assert.deepEqual(ms(),['triple-double']);assert.equal(td.stl,10);assert.match(gameNews({},entry).lead,/10 抢断/);
  Object.assign(b,{pts:5,orb:1,drb:4,ast:5,stl:5,blk:5});assert.deepEqual(ms(),['five-by-five']);
  for(const k of ['pts','ast','stl','blk','drb']){b[k]--;assert.ok(!ms().includes('five-by-five'));b[k]++;}
  Object.assign(b,{pts:10,orb:3,drb:7,ast:10,stl:10,blk:10});assert.equal(ms().filter(x=>x==='triple-double').length,1);assert.equal(ms().filter(x=>x==='five-by-five').length,1);
  const run={seasonNo:1,playoffPrep:g1};assert.equal(savedPlayoffPlan(run,{roundIndex:0,gameNo:1,oppId:'BOS'}),'lock-star');assert.equal(savedPlayoffPlan(run,{roundIndex:0,gameNo:2,oppId:'BOS'}),null);
}

// 连点“自动轮换”而时钟不走：每次真实换人都提升场上体能，不能回到先前那五人。
for(const fresh of [false,true]){
 const h=race(8),start=h.onCourt.us.slice(),seen=new Set([start.slice().sort().join()]);let back=0,changes=0;
 for(const row of Object.values(h.state))row.stamina=.48;
 if(fresh)for(const p of h.rosters.us.filter(p=>!start.includes(p.id)))h.state[p.id].stamina=.93;
 for(let i=0;i<18;i++){const change=autoSubs(h,'us');if(!change.length)break;
   const key=h.onCourt.us.slice().sort().join();if(seen.has(key))back++;seen.add(key);changes++;
 }
 console.log('不走时重复自动换人，板凳'+(fresh?'新鲜':'同样疲劳')+'，换人='+changes+'、重复阵容='+back);
 if(!report){assert.equal(back,0);assert.ok(fresh?changes>0&&changes<=3:!changes);}
}
if(!report){
 // 局中更换计划：锁核心与常规防守是两个层级，撤销不会清空玩家选的防守。
 const h=race(7,'zone');
 const runQuarter=()=>{simulate(h,{stopAtClutch:false});return h.courtEvents.filter(e=>e.side==='them'&&e.trap)};
 assert.equal(runQuarter().length,0);
 nextQuarter(h);setGamePlan(h,PLAN_BY_ID['lock-star']);assert.ok(runQuarter().length>0);assert.equal(h.tactics.us.def,'zone');
 nextQuarter(h);setGamePlan(h,null);assert.equal(runQuarter().length,0);assert.equal(h.tactics.us.def,'zone');
 nextQuarter(h);setTactic(h,'us','def','double');assert.ok(runQuarter().length>0);
 const a=race(6,'double',PLAN_BY_ID['lock-star']),b=race(6,'double',PLAN_BY_ID['lock-star']);
 simulateFull(a);const filmed=[];while(b.stage!=='final'){if(b.stage==='break')nextQuarter(b);simulate(b,{maxPossessions:1,stopAtClutch:false});filmed.push(...b.courtEvents);}
 assert.deepEqual(filmed,a.highlightEvents);assert.deepEqual(b.box,a.box);
 // 正式记账一次；已结算赛程再次调用不得重写本场、旧战报或成就。
 const st=await import('../js/state.js'),{settleGame}=await import('../js/sim/settle-game.js');
 const {initLeague,seedContracts}=await import('../js/dynasty.js');const run=st.newRun({seed:70883});
 run.system='system';run.roster=ids.map(id=>structuredClone(POOL.find(p=>p.id===id)));st.autoLineup(run);initLeague(run);seedContracts(run);st.buildSchedule(run);
 const fixture=run.season.games[0],official=race(1);simulateFull(official);
 for(const p of official.rosters.us){const row=official.box[p.id];Object.assign(row,{orb:0,drb:0,ast:0,stl:0,blk:0});}
 Object.assign(official.box[official.rosters.us[0].id],{pts:5,orb:3,drb:9,ast:10,stl:10,blk:5,sec:2100});
 run.gameRecaps=[{id:'s0-r1',title:'旧档战报 · 旧统计不回判',us:108,them:99,custom:'preserve'}];const old=JSON.stringify(run.gameRecaps[0]);
 assert.ok(settleGame(run,official,fixture));assert.equal(run.stats['triple-double'],1);assert.equal(run.stats['five-by-five'],1);
 assert.ok(run.season.gameLog[0].tripleDouble.stl===10);const stored=JSON.stringify([run.stats,run.gameRecaps,run.almanac]);
 assert.equal(settleGame(run,official,fixture),null);assert.equal(JSON.stringify([run.stats,run.gameRecaps,run.almanac]),stored);assert.equal(JSON.stringify(run.gameRecaps.find(x=>x.id==='s0-r1')),old);
 console.log('✓ 部署生效/取消/叠选，实际球员和出手、48场逐球与快模，正式记账唯一及旧档保持');
}
