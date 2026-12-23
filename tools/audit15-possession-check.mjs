// 从同一对阵逐回合实算；既核球权终止原因，也核技术统计和两种进入方式。
import assert from 'node:assert/strict';
import { POOL } from '../js/data/players.js';
import { LEGEND_TEAMS } from '../js/data/league.js';
import { teamProfile } from '../js/sim/ratings.js';
import * as engine from '../js/sim/engine.js';
import { configurePair } from '../js/sim/pair-play.js';
const { createGame, makeOpponent, simulate, nextQuarter, timeout, CLUTCH_PLAY_BY_ID } = engine;
const ids = ['p106','p074','p099','p101','p075','p062','p133','p118'];
const run = {team:{abbr:'TST'},roster:ids.map(id=>POOL.find(p=>p.id===id)),lineup:{starters:ids.slice(0,5),bench:ids.slice(5)},system:'system'};
const profile=teamProfile(run), opponent=makeOpponent(LEGEND_TEAMS[0],POOL,81);
const game=seed=>createGame({run,profile,opponent,home:true,seed});
const sum=(g,key)=>Object.values(g.box).reduce((n,row)=>n+row[key],0);
const metrics={twoOrMore:0,inPlay:0,lost:0,buzzer:0,freeThrows:0,extraFga:0,andOne:0,badAndOne:0,three:0,paint:0,threeSeconds:0,paintSeconds:0,ourThree:0,ourPaint:0,OT:0,stale:0,pair:0};
const measuring=process.argv.includes('--measure');
const check=(f,m)=>{if(!measuring) assert.ok(f,m);};
for(let seed=1;seed<=72;seed++){
  const g=game(81001+seed*47);
  while(g.stage!=='final'){
    if(g.stage==='break') nextQuarter(g);
    const q=g.q, before=g.clock, poss=g.possession.us+g.possession.them;
    const orb=sum(g,'orb'),fga=sum(g,'fga'),fta=sum(g,'fta'),tos=sum(g,'to'),stl=sum(g,'stl');
    const byPlayer=Object.fromEntries(Object.entries(g.box).map(([id,b])=>[id,b.fga]));
    simulate(g,{stopAtClutch:false,maxPossessions:1});
    const terminal=g.courtEvents.at(-1);
    const boards=sum(g,'orb')-orb, shots=sum(g,'fga')-fga, ft=sum(g,'fta')-fta;
    const expired=g.clock<=0||q!==g.q;
    check(g.possession.us+g.possession.them===poss+1,'二次以上进攻不是新的球权');
    if(boards>=2){
      metrics.twoOrMore++; if(!expired) metrics.inPlay++;
      if(terminal.offensiveBoard && !expired)metrics.lost++;
      if(terminal.offensiveBoard && expired) metrics.buzzer++;
      check(!terminal.offensiveBoard||expired,'拿到前板，既没失误也没到节末却交出球');
      if(terminal.kind==='to') check(sum(g,'to')===tos+1&&sum(g,'stl')===stl+1,'续攻失误必须有真实双方记录');
      check(g.courtEvents.filter(e=>e.offensiveBoard).length===boards,'连续真实前板都能在镜头里还原');
      let time=before;
      for(const [i,e] of g.courtEvents.entries()){
        check(time>e.clock && (i===0||time-e.clock<=14.000001),'前板续攻不倒流、不停表、每次最多14秒');
        time=e.clock;
      }
    }
    if(terminal.kind==='ft'){
      metrics.freeThrows++; if(shots!==boards)metrics.extraFga++;
      if(!measuring){
        const actual=g.courtEvents.filter(e=>e.offensiveBoard).map(e=>e.by);
        if(boards===1&&!actual.length) actual.push(g.replayBoardAttempt.by); // 普通前板未进精选
        for(const [id,b] of Object.entries(g.box)) assert.equal(b.fga-byPlayer[id],actual.filter(x=>x===id).length,'只给真正投丢前一球的人记 FGA');
      }
      check(ft===2&&shots===boards,'投失被吹投篮犯规：本次只算两罚，之前正常投失仍计入');
    }else if(terminal.andOne){
      metrics.andOne++; if(shots!==boards+1||ft!==1)metrics.badAndOne++;
      check(shots===boards+1&&ft===1,'进球加罚仍计运动战出手');
    }
  }
}
function setPlay(g,id){
  if(engine.setClutchPlay) engine.setClutchPlay(g,id,g.onCourt.us[0]);
  else{g.clutch={play:id,shooterId:g.onCourt.us[0],tempo:CLUTCH_PLAY_BY_ID[id].tempo};g.tactics.us.off=id;}
}
for(let seed=1;seed<=68;seed++){
  for(const id of ['three','paint']){
    const g=game(92000+seed);Object.assign(g,{q:4,clock:180,score:{us:96,them:98}});
    setPlay(g,id);
    while(g.q===4&&g.clock>0){
      const before=g.clock;
      simulate(g,{stopAtClutch:false,maxPossessions:1});
      metrics[id]++;
      if(g.courtEvents.at(-1).side==='us'){
        metrics[id+'Seconds']+=before-(g.q===4?Math.max(0,g.clock):0);
        metrics[id==='three'?'ourThree':'ourPaint']++;
      }
    }
  }
  // 由引擎完成第四节到 OT 的转换，而不是手写 game.q=5 掩盖过期状态。
  const g=game(83000+seed);
  Object.assign(g,{q:4,clock:1,clutchStarted:true,score:{us:100,them:100}});
  g.tactics.us.off='balanced';setPlay(g,'three');
  configurePair(g,g.onCourt.us[0],g.onCourt.us[4]);
  // 固定为平局的第四节边界，避免靠赛果碰运气。
  g.clock=0;simulate(g,{stopAtClutch:false});
  assert.equal(g.q,5);metrics.OT++;
  if(g.clutch) metrics.stale++;
  check(!g.clutch&&!g.pairCall&&!g.clutchStarted&&g.tactics.us.off==='balanced','第四节关键球/组合过期，恢复之前的进攻战术');
  assert.ok(timeout(g,'us'));
  configurePair(g,g.onCourt.us[0],g.onCourt.us[4]);
  const skip=structuredClone(g);
  const events=[];while(g.q===5&&g.stage!=='final'){
    simulate(g,{stopAtClutch:false,maxPossessions:1});events.push(...g.courtEvents);
  }
  simulate(skip,{stopAtClutch:false});
  const called=events.filter(e=>e.pair);
  if(called.length)metrics.pair++;
  check(called.length>0&&called.some(e=>e.kind==='make'||e.kind==='ft'||e.kind==='miss'),'加时新布置的搭档实际执行');
  assert.deepEqual([g.score,g.box,events],[skip.score,skip.box,skip.courtEvents]);
}
if(!measuring){
  // 摩西第一次前板让他补投；随后乔丹抢到第二板，新一波被断，失误不能记给前一位篮板手。
  const reboundIds=['p106','p074','p099','p027','p136','p062','p133','p118'];
  const rosterRun={...run,roster:reboundIds.map(id=>POOL.find(p=>p.id===id)),lineup:{starters:reboundIds.slice(0,5),bench:reboundIds.slice(5)}};
  const multi=createGame({run:rosterRun,profile:teamProfile(rosterRun),opponent,home:true,seed:61});
  let switched=false;
  while(!switched&&multi.stage!=='final'){
    if(multi.stage==='break')nextQuarter(multi);
    const before=multi.box.p074.to;simulate(multi,{stopAtClutch:false,maxPossessions:1});
    const [first,next,finish]=multi.courtEvents;
    if(first?.offensiveBoard==='p027'&&next?.offensiveBoard==='p074'&&finish?.kind==='to'){
      assert.deepEqual([next.by,finish.by,multi.box.p074.to-before],['p027','p074',1]);switched=true;
    }
  }
  assert.ok(switched,'连续两个篮板换手后的补投权不会残留在摩西身上');

  const fresh=()=>Object.assign(game(12259),{q:4,clock:180,score:{us:96,them:98},possession:{us:1,them:0}});
  const three=fresh(),paint=fresh();setPlay(three,'three');setPlay(paint,'paint');
  for(const g of [three,paint]) simulate(g,{stopAtClutch:false,maxPossessions:1});
  assert.equal(three.courtEvents.at(-1).side,'them');
  assert.deepEqual([three.clock,three.score,three.box],[paint.clock,paint.score,paint.box],'对手同一攻不吃我方抢三分的节奏倍数');
  const g=game(880);Object.assign(g,{q:4,clock:0});
  g.tactics.us.off='fast';setPlay(g,'three');engine.setTactic(g,'us','off','paint');
  simulate(g,{stopAtClutch:false});
  assert.equal(g.tactics.us.off,'paint','末节随后明确改选的常规战术不倒退');
  configurePair(g,g.onCourt.us[1],g.onCourt.us[3]);g.clock=0;g.focus=g.onCourt.us[2];
  simulate(g,{stopAtClutch:false});assert.deepEqual([g.q,g.focus,g.pairCall],[6,null,null],'连续加时也分别清除本节指令');
}
console.log(JSON.stringify(metrics));
console.log('每次我方进攻秒数（三分/强攻）', (metrics.threeSeconds/metrics.ourThree).toFixed(2),(metrics.paintSeconds/metrics.ourPaint).toFixed(2));
check(metrics.inPlay>50&&metrics.freeThrows>300&&metrics.andOne>100,'不能靠停止产生这些事件通过测试');
check(metrics.three>metrics.paint && metrics.threeSeconds/metrics.ourThree<metrics.paintSeconds/metrics.ourPaint,'三分更快且得到更多剩余回合');
