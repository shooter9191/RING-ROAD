// 主游戏专项联测：真实的一场比赛，模拟每个球权＋来回存读节间；
// 半场两种防守仅为重复对照的测试条件，各种选择只在真实球权边界生效。
import assert from 'node:assert/strict';
import {newRun,buildSchedule,reserveSaveSlot,saveState,loadState,oppSeed} from '../js/state.js';
import {initLeague,seedContracts,activePool} from '../js/dynasty.js';
import {ALL_BY_ID} from '../js/data/player-editions.js';
import {findTeam} from '../js/data/teams.js';
import {teamProfile} from '../js/sim/ratings.js';
import {regularGameSeed} from '../js/sim/regular-game-seed.js';
import {createGame,makeOpponent,simulate,nextQuarter} from '../js/sim/engine.js';
import {resolveSideline,setPressResponse} from '../js/sim/clock-press.js';
import {queueOffball} from '../js/sim/offball-call.js';
import {configurePair} from '../js/sim/pair-play.js';
import {setGlassRole} from '../js/sim/glass-plan.js';
import {makeRegularBreak,resumeRegularBreak} from '../js/sim/regular-break.js';
import {settleGame} from '../js/sim/settle-game.js';

const clone=x=>JSON.parse(JSON.stringify(x));
const ids=['p106','p109','p128','p117','p075','p103','p047','p048'];
const castFor=g=>{const z=g.onCourt.us.filter(id=>(g.box[id]?.pf||0)<6);return z.length>=4?{targetId:z[1],passerId:z[0],screenId:z[2],secondId:z[3]}:null;};
let net=0;globalThis.fetch=async()=>{net++;throw Error('offline only');};
globalThis.document={querySelector:()=>null};globalThis.location=new URL('http://127.0.0.1/');
const result={games:0,possessions:0,saves:0,press:0,rush:0,called:0,assists:0,offballAssists:0,dead:0,counters:0,directOutlet:0};
for(let seed=6301;seed<6325;seed++) {
  const mem=new Map();globalThis.localStorage={getItem:k=>mem.get(k)??null,setItem:(k,v)=>mem.set(k,String(v)),removeItem:k=>mem.delete(k),key:i=>[...mem.keys()][i]??null,get length(){return mem.size;}};
  let run=newRun({seed});Object.assign(run,{phase:'season',system:'system',revealDone:true,roster:ids.map((id,i)=>({...clone(ALL_BY_ID[id]),price:12,slotIndex:i})),lineup:{starters:ids.slice(0,5),bench:ids.slice(5)}});
  initLeague(run);seedContracts(run);buildSchedule(run);assert.ok(reserveSaveSlot(run));assert.ok(saveState(run));
  const f=run.season.games[0],o=makeOpponent(findTeam(f.oppId),activePool(run,f.oppId),oppSeed(run,0));
  const straight=createGame({run,profile:teamProfile(run),opponent:o,home:f.home,seed:regularGameSeed(run)});
  let restored=clone(straight);
  function arrange(g,draft){
    g.tactics.them.def=g.q%2?'press':'man';
    setPressResponse(g,'normal');
    if(g.q===3)setPressResponse(g,'long');
    if(draft) {
      assert(queueOffball(g,draft));
      // 双人挡拆优先时无球不丢；特别指令优先时两者都不应被同一终结取走。
      if(g.q===2)configurePair(g,draft.passerId,draft.screenId);
    }
    setGlassRole(g,'us',g.onCourt.us.at(-1),'crash');
  }
  arrange(straight,castFor(straight));arrange(restored,castFor(restored));
  const saw={us:new Map(),them:new Map()};let guard=0;
  while(straight.stage!=='final' && guard++<700){
    assert.equal(restored.stage,straight.stage);
    if(straight.stage==='break'){
      const cast=castFor(straight);let draft=cast;
      if(straight.q<=3){
        const cp=makeRegularBreak(run,restored,{offball:cast});assert(cp);
        run.regularBreak=cp;assert.ok(saveState(run));run=loadState();
        const resume=resumeRegularBreak(run);assert(resume);restored=resume.game;draft=resume.choices.offball;
        for(const key of ['score','quarters','box','timeouts','fiveLedger','glassStats','assistFlow','pressResponse'])assert.deepEqual(clone(straight[key]??null),clone(restored[key]??null),key);
        assert.equal(run.season.idx,0);result.saves++;
      }
      nextQuarter(straight);nextQuarter(restored);arrange(straight,cast);arrange(restored,draft);continue;
    }
    if(straight.stage==='sideline'){
      const p=straight.sidelineDecision,t=clone(straight.timeouts);
      assert.deepEqual(p,restored.sidelineDecision);const choice={rush:p.two,press:p.press?'support':null};
      for(const g of [straight,restored]) { assert(resolveSideline(g,choice));assert.deepEqual(g.timeouts,t);assert(!resolveSideline(g,choice)); }
      continue;
    }
    assert.equal(straight.stage,'playing');
    const opts={maxPossessions:1,stopAtSideline:true,stopAtFoul:false,stopAtClutch:false};
    const ea=simulate(straight,opts),eb=simulate(restored,opts);
    assert.deepEqual(clone(ea),clone(eb));assert.deepEqual(straight.score,restored.score);
    if(straight.stage==='sideline') continue;
    result.possessions++;
    for(const e of ea){
      assert.ok(!(e.offball && (e.twoForOne||e.pressBreak||e.pressCounter||e.pair)),'一个终结不能冒充两套安排');
      assert.ok(!(e.pair && (e.twoForOne||e.pressBreak||e.pressCounter)),'紧逼/抢钟不能同时误记点名挡拆');
      if(e.offball)result.called++;
      if(e.pressBreak)result.press++;
      if(e.pressBreak?.mode==='long' && e.kind==='make' && e.passerId===e.pressBreak.handlerId && e.by===e.pressBreak.outletId){
        const passes=e.seq.steps.filter(x=>x.type==='pass').map(x=>[x.from,x.to]);
        assert.deepEqual(passes,[[e.passerId,e.by]],'长传直接终结不应先画额外来回倒球');result.directOutlet++;
      }
      if(e.pressCounter)result.counters++;
      if(e.twoForOne)result.rush++;
      if(e.deadBall){result.dead++;assert(!e.stealerId);}
      if(e.kind==='make'&&e.passerId){
        result.assists++;if(e.offball)result.offballAssists++;
        const k=JSON.stringify([e.passerId,e.by]),v=saw[e.side].get(k)??[0,0];v[e.pts-2]++;saw[e.side].set(k,v);
      }
    }
  }
  assert.equal(straight.stage,'final');assert.deepEqual(straight.box,restored.box);assert.deepEqual(straight.quarters,restored.quarters);
  assert.deepEqual(straight.assistFlow,restored.assistFlow);
  delete run.regularBreak;assert.ok(settleGame(run,restored,run.season.games[0]));assert(saveState(run));
  const saved=loadState();assert.equal(saved.season.idx,1);assert.equal(saved.gameRecaps.length,1);
  const rec=saved.gameRecaps[0];assert.deepEqual(rec.assistFlow,straight.assistFlow);
  for(const s of ['us','them']){
    assert.equal(rec.assistFlow[s].length,saw[s].size);
    for(const [from,to,n2,n3] of rec.assistFlow[s])assert.deepEqual([n2,n3],saw[s].get(JSON.stringify([from,to])));
    assert.equal(rec.players[s].reduce((n,p)=>n+p.pts,0),rec[s]);
  }
  result.games++;
}
for(const [k,v] of Object.entries(result))assert(v>0,k);assert.equal(net,0);console.log('主游戏临场指令、真实助攻、节间续战与一次结算同场对照：',result);
