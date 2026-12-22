// 无网络、无依赖。固定种子在比赛入口对比；所有百分比为游戏对照，不是 NBA 追踪数据。
import assert from 'node:assert/strict';
import { POOL } from '../js/data/players.js';
import { LEGEND_TEAMS } from '../js/data/league.js';
import { teamProfile } from '../js/sim/ratings.js';
import { createGame, makeOpponent, simulate, simulateFull, nextQuarter, setTactic, substitute, setMatchup, onCourtOf } from '../js/sim/engine.js';
import { trapCore, readTrap } from '../js/sim/trap-read.js';
import { setCorePlan, validCorePlan, applyCoreWindow } from '../js/sim/core-rotation.js';
import { createPlay } from '../js/ui/court-play.js';

const trapTeam = ['p133','p142','p099','p101','p075','p062','p106','p118'];
const pairs = [
  {ids: ['p135','p132','p084','p101','p075','p106','p142','p118'], cores: ['p135','p132']},
  {ids: ['p127','p142','p128','p143','p112','p133','p084','p118'], cores: ['p127','p128']},
];
const percent = (n, d) => (n * 100 / d).toFixed(1) + '%';
function setup(ids, index, plan, change) {
  const seed = 870001 + index * 971;
  const run = { roster: ids.map(id => structuredClone(POOL.find(p => p.id === id))),
    lineup: { starters: ids.slice(0,5), bench: ids.slice(5) }, coreRotation: plan, system: 'system' };
  change?.(run);
  return createGame({ run, profile: teamProfile(run), opponent: makeOpponent(LEGEND_TEAMS[index % LEGEND_TEAMS.length], POOL, seed + 5), seed });
}
const sum = (game, side, key) => game.rosters[side].reduce((n,p) => n + game.box[p.id][key], 0);
function holdDefense(game, mode) {
  // 只固定对手的防守指令，不改变两边人员、能力、临场状态或其余赛前策略。
  setTactic(game, 'them', 'def', mode); game.oppPlanId = null;
}
const modeStats = {};
for (const mode of ['man','double']) {
  const stat = { team: 0, core: 0, klay: 0, passes: 0, hold: 0, bothOutcomes: new Set(), firstORB: 0, ft: 0 };
  for (let i=0; i<80; i++) {
    const g=setup(trapTeam,i); holdDefense(g,mode); simulateFull(g);
    stat.team += sum(g,'us','fga'); stat.core += g.box.p099.fga; stat.klay += g.box.p142.fga;
    for (const e of g.highlightEvents) {
      if (e.side !== 'us') continue;
      if (!e.trap) continue;
      assert.equal(mode,'double');
      const t = e.trap;
      assert.ok(e.onCourt.us.includes(t.coreId) && e.onCourt.us.includes(t.outletId) && t.coreId !== t.outletId);
      assert.ok(e.onCourt.them.includes(t.helperId) && e.onCourt.them.includes(t.primaryId) && t.helperId !== t.primaryId);
      assert.equal(e.seq.handler,t.coreId); assert.equal(e.seq.shooter,e.by);
      assert.equal(e.seq.steps.at(-1).by,e.by);
      if (t.decision === 'hold') {
        stat.hold++; assert.equal(e.by,t.coreId); assert.ok(!e.passerId); continue;
      }
      stat.passes++; stat.bothOutcomes.add(e.kind); stat.firstORB += Number(!!e.offensiveBoard); stat.ft += Number(e.kind === 'ft');
      assert.equal(e.by,t.outletId); assert.match(e.text,/分给弱侧/);
      assert.equal(e.seq.steps.filter(s=>s.type==='pass').length,1);
      assert.deepEqual(e.seq.steps[0],{type:'pass',from:t.coreId,to:e.by});
      if (e.kind==='make') assert.equal(e.passerId,t.coreId);
      else assert.ok(!e.passerId,'投失、篮板或两罚不记分球助攻');
    }
  }
  modeStats[mode]=stat;
  console.log(`80 同种子 ${mode}：勒布朗 ${stat.core}/${stat.team}（${percent(stat.core,stat.team)}），克莱 ${stat.klay}/${stat.team}（${percent(stat.klay,stat.team)}），分球 ${stat.passes}/硬打 ${stat.hold}`);
}
const man=modeStats.man, dbl=modeStats.double;
assert.ok(dbl.core/dbl.team < man.core/man.team - 0.035);
assert.ok(dbl.klay/dbl.team > man.klay/man.team + 0.015);
assert.ok(dbl.hold>100 && dbl.passes>100 && dbl.firstORB>10 && dbl.ft>0 && dbl.bothOutcomes.has('miss') && dbl.bothOutcomes.has('make'));

// 实际一球一球审计助攻变化、落地座标和转播。前板续攻不能继承上一次包夹的助攻。
const audit = setup(trapTeam,7);
holdDefense(audit,'double'); setTactic(audit,'us','def','double');
let shots = 0, frames = 0, misses = 0; const bothSides = new Set();
while (audit.stage !== 'final') {
  if (audit.stage === 'break') nextQuarter(audit);
  const before = Object.fromEntries(Object.entries(audit.box).map(([id,row])=>[id,row.ast]));
  simulate(audit,{maxPossessions:1,stopAtClutch:false});
  const events=audit.courtEvents;
  const last=events.at(-1);
  for (const e of events) {
    if (!e.trap) continue;
    bothSides.add(e.side); shots++;
    const t=e.trap;
    if (e.kind!=='make' && e===last) { assert.equal(audit.box[t.coreId].ast,before[t.coreId]); misses++; }
    if (e.kind==='make' && t.decision==='pass') assert.equal(audit.box[t.coreId].ast,before[t.coreId]+1);
    if (t.decision!=='pass') continue;
    const records = ['us','them'].flatMap(side => e.onCourt[side].map(id => {
      const p = audit.rosters[side].find(p=>p.id===id);
      return {id,side,pos:p.pos,p,x:385,y:200,tx:385,ty:200};
    }));
    const court=createPlay(e.seq,{by:e.by,pts:e.kind==='make'?e.pts:e.attempt||2},records,{x:e.side==='us'?600:40},1);
    assert.deepEqual(court.steps.filter(b=>b.type==='pass').map(x=>[x.from,x.to]),[[t.coreId,t.outletId]]);
    const by=id=>records.find(p=>p.id===id);
    court.target({type:'setup'}); assert.ok((by(t.coreId).ty-200)*(by(t.outletId).ty-200)<0,'强弱侧确实在球场两侧');
    for(const r of records){r.x=r.tx;r.y=r.ty;}
    court.defend(t.coreId); const helped=by(t.helperId).ty;
    court.defend(t.outletId); assert.ok(Math.abs(by(t.helperId).ty-helped)>10,'分球之后真正的协防人回到被他放空的接球人');
    frames++;
  }
  const gained=Object.keys(before).filter(id=>audit.box[id].ast>before[id]);
  assert.deepEqual(gained,last?.kind==='make'&&last.passerId?[last.passerId]:[],'一球只有实际命中的助攻（即便先前抢到前板）');
}
assert.ok(shots>12 && frames>4 && misses>2 && bothSides.size===2);
for (const {ids,cores} of pairs) {
  const totals={};
  for(const mode of ['normal','together','stagger']) {
    const s={total:0,none:0,both:0,each:[0,0],sec:[0,0],clock:0};
    for(let i=0;i<24;i++){
      const plan=mode==='normal'?null:{mode,ids:cores};
      const g=setup(ids,i,plan); g.autoManageUs=true;
      while(g.stage!=='final'){
        if(g.stage==='break')nextQuarter(g);
        simulate(g,{maxPossessions:1,stopAtClutch:false});
        const e=g.courtEvents.at(-1); if(e?.side!=='us') continue;
        const mask=cores.map(id=>e.onCourt.us.includes(id)); s.total++; s.both+=Number(mask.every(Boolean)); s.none+=Number(mask.every(x=>!x));
        mask.forEach((v,j)=>s.each[j]+=Number(v));
      }
      cores.forEach((id,j)=>s.sec[j]+=g.box[id].sec);
      s.clock+=sum(g,'us','sec')/5;
      if(plan) assert.equal(g.coreRotation.total,g.possession.us);
    }
    totals[mode]=s;
    console.log(`24 同种子 ${cores.join('+')} / ${mode}：无核心 ${s.none}/${s.total}（${percent(s.none,s.total)}），同场 ${percent(s.both,s.total)}，分别上场 ${s.sec.map(x=>percent(x,s.clock)).join('/')}`);
  }
  const a=totals.together,b=totals.stagger;
  assert.ok(a.none/a.total>0.12 && b.none/b.total<=0.5*a.none/a.total && b.both/b.total<a.both/a.total-0.1);
  assert.ok(b.none/b.total<=0.5*totals.normal.none/totals.normal.total);
  for(let n=0;n<2;n++) assert.ok(Math.abs(a.sec[n]/a.clock-b.sec[n]/b.clock)<0.025,'只分配同一批核心分钟，不额外加上场时间');
}

const duo=pairs[0], plan={mode:'stagger',ids:duo.cores};
// 临场逐球(不需托管)和快模，指令不变；检查比分/每项技术统计/每个场上人/时钟/具体画面。
for (let i=0;i<6;i++) for(const mode of ['stagger','together']) {
  const prefs={mode,ids:duo.cores},a=setup(duo.ids,i,prefs),b=setup(duo.ids,i,prefs);
  setTactic(a,'us','def','double');setTactic(b,'us','def','double');
  const all=[];
  while(a.stage!=='final'){
    if(a.stage==='break')nextQuarter(a);
    simulate(a,{maxPossessions:1,stopAtClutch:false});all.push(...a.courtEvents);
  }
  simulateFull(b);
  for(const key of ['box','score','quarters','lastAttempt','possession','coreRotation','state','onCourt']) assert.deepEqual(a[key],b[key],key);
  assert.deepEqual(all,b.highlightEvents);
}

// 旧档、被交易的卡、休养和主动带伤都不会被双核方案强行指定上场。
const missing=setup(duo.ids,0,{...plan,ids:['traded-away',duo.cores[1]]});
assert.equal(missing.coreRotation??null,null); assert.equal(validCorePlan({...plan,ids:['p132','p132']},missing.rosters.us),null);
for (const hurt of [false,true]) {
  const g=setup(duo.ids,2,plan,run=>{run.roster[0].injury=2;run.roster[0].playHurt=hurt});
  assert.equal(g.coreRotation??null,null);
  if(!hurt){simulateFull(g);assert.equal(g.box[duo.cores[0]].sec,0);}
}
const thin=setup(duo.ids,2,plan,run=>run.roster.slice(5).forEach(p=>{p.injury=2}));
assert.equal(thin.coreRotation??null,null);
const oneBench=run=>run.roster.slice(6).forEach(p=>{p.injury=2});
assert.equal(setup(duo.ids,3,{mode:'together',ids:duo.cores},oneBench).coreRotation??null,null);
assert.deepEqual(setup(duo.ids,3,plan,oneBench).coreRotation.plan,plan,'一名健康替补可供两人轮休，不能让两人一起下');
const ga=setup(duo.ids,3,plan);ga.clock=440;applyCoreWindow(ga,substitute);
const other=ga.rosters.us.find(p=>!ga.onCourt.us.includes(p.id)&&!duo.cores.includes(p.id));
assert.ok(substitute(ga,'us',duo.cores[0],other.id));applyCoreWindow(ga,substitute);assert.ok(!ga.onCourt.us.includes(duo.cores[0]),'手动调整不会下一球回滚');
setCorePlan(ga,null);assert.equal(ga.coreRotation,null);
const gb=setup(duo.ids,0);const off=onCourtOf(gb,'them'),def=onCourtOf(gb,'us');
setMatchup(gb,off[2].id,def[4].id);setTactic(gb,'us','def','double');
const t=readTrap(gb,'them',off,def,off[2],()=>0);assert.equal(t.primaryId,def[4].id);assert.notEqual(t.primaryId,t.helperId);
assert.equal(trapCore(gb,'them',off.filter(p=>p!==off[2])).id===off[2].id,false);
console.log('✓ 真实接球、失手不记助攻、弱侧动作、双核用时、伤停/旧档、逐球与整场对齐');
