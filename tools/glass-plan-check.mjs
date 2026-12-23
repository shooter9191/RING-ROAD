import assert from 'node:assert/strict';
import { POOL } from '../js/data/players.js';
import { LEGEND_TEAMS } from '../js/data/league.js';
import { teamProfile } from '../js/sim/ratings.js';
import { createGame, makeOpponent, simulate, nextQuarter, timeout, substitute } from '../js/sim/engine.js';
import { glassPlan, setGlassRole, takeGlassOutlet, glassSummary } from '../js/sim/glass-plan.js';
import { recordGameRecap } from '../js/sim/game-recaps.js';

const ids = ['p106','p074','p077','p062','p075','p099','p133','p118'];
const run = {team:{abbr:'TST'},roster:ids.map(id=>POOL.find(p=>p.id===id)),lineup:{starters:ids.slice(0,5),bench:ids.slice(5)},system:'system'};
const profile = teamProfile(run), opponent = makeOpponent(LEGEND_TEAMS[0], POOL, 81);
const game = seed => createGame({run,profile,opponent,seed});
const one = g => simulate(g,{maxPossessions:1,stopAtClutch:false});
const pf = 'p062', sf = 'p077';

const totals = {};
for (const mode of ['mixed','crash','back']) {
  const t = totals[mode] = {boards:0,rodman:0,pippen:0,second:0,breaks:0,points:0,seconds:0};
  for (let i=0;i<48;i++) {
    const g = game(877811+i*71);
    setGlassRole(g,'us',pf,mode==='back'?'back':'crash');
    setGlassRole(g,'us',sf,mode==='crash'?'crash':'back');
    const s = structuredClone(g);
    const quarter = {};
    while (g.stage!=='final') {
      if (g.stage==='break') nextQuarter(g);
      const q=g.q, clock=g.clock, before={...g.score}, n=g.possession.us+g.possession.them;
      const prevBoards=Object.fromEntries(Object.entries(g.box).map(([id,b])=>[id,b.orb]));
      const pending = g.glassOutlet;
      one(g);
      const cue=g.courtEvents.at(-1), side=cue.side;
      const e1 = g.courtEvents.find(e=>e.runout);
      for(const e of g.courtEvents.filter(e=>e.setDefense))assert.equal(e.seq.off,'balanced','退防落位后的阵地不再演成快攻');
      const dealt = !g.glassOutlet || g.glassOutlet!==pending;
      if(pending) assert.ok(dealt);
      assert.equal(g.possession.us+g.possession.them,n+1,'前板和反击都不生成额外球权');
      const boards=Object.entries(g.box).reduce((sum,[id,b])=>sum+b.orb-prevBoards[id],0);
      for (const id of ids.filter(id=>g.glassRoles?.us?.[id]==='back')) assert.equal(g.box[id].orb,prevBoards[id],'已退防的人不能同时抢前板');
      const qr = quarter[side] ||= {boards:0,second:0,breaks:0,breakPoints:0};
      qr.boards+=boards;if(boards)qr.second+=g.score[side]-before[side];
      if(e1) {
        assert.equal(pending?.side,side);assert.equal(pending?.q,q);
        assert.equal(e1.seq.off,'fast');
        qr.breaks++;if(!boards)qr.breakPoints+=g.score[side]-before[side];
        if(side==='them') t.seconds+=clock-(q===g.q?g.clock:0);
      }
      assert.deepEqual(g.glassStats[side],qr);
    }
    // 相同选择真跑整节，不能因回调分片、存盘 JSON 往返而改变赛果。
    if(i<4){let k=s;while(k.stage!=='final'){
      if(k.stage==='break'){k=JSON.parse(JSON.stringify(k));nextQuarter(k);}
      simulate(k,{stopAtClutch:false});
    }assert.deepEqual([k.score,k.box,k.glassStats],[g.score,g.box,g.glassStats]);}
    t.boards+=g.glassStats.us.boards;t.second+=g.glassStats.us.second;t.breaks+=g.glassStats.them.breaks;t.points+=g.glassStats.them.breakPoints;
    t.rodman+=g.box[pf].orb;t.pippen+=g.box[sf].orb;
    if(i===0){
      const save={...run,gameRecaps:[]};
      const entry={...g.score,quarters:g.quarters,oppId:LEGEND_TEAMS[0].id,win:g.score.us>g.score.them};
      const recap=recordGameRecap(save,'glass',entry,g);
      assert.deepEqual(recap.glass,glassSummary(g));
      assert.deepEqual(JSON.parse(JSON.stringify(save.gameRecaps))[0].glass,recap.glass);
      delete g.glassRoles;assert.deepEqual(glassSummary(g),recap.glass,'中途恢复正常落位不抹去已发生的事实');
      delete g.glassUsed;assert.equal(recordGameRecap(save,'without',entry,g).glass,undefined);
    }
  }
}
assert.ok(totals.crash.boards>totals.mixed.boards && totals.mixed.boards>totals.back.boards);
assert.ok(totals.crash.second>totals.mixed.second && totals.mixed.second>totals.back.second);
assert.ok(totals.crash.breaks>totals.mixed.breaks && totals.mixed.breaks>totals.back.breaks);
assert.ok(totals.crash.points>totals.mixed.points && totals.mixed.points>=totals.back.points);
assert.ok(totals.crash.pippen>0 && totals.mixed.pippen===0 && totals.mixed.rodman>0);
{
  const g=game(133);
  setGlassRole(g,'us',pf,'crash');setGlassRole(g,'us',pf,'auto');one(g);one(g);
  assert.equal(glassSummary(g),null,'空选后取消，没打过就不能说用过');
  setGlassRole(g,'us',pf,'crash');substitute(g,'us',pf,ids[5]);
  assert.equal(glassPlan(g,'us',g.rosters.us.filter(p=>g.onCourt.us.includes(p.id))),null);
  assert.equal(setGlassRole(g,'us',pf,'back'),false);
  substitute(g,'us',ids[5],pf);assert.equal(g.glassRoles.us[pf],'crash');
  g.glassOutlet={side:'us',q:g.q,pos:g.posCount,mode:'run',from:'o1'};
  timeout(g,'them');assert.equal(takeGlassOutlet(g,'us'),null);
  g.glassOutlet={side:'us',q:g.q,pos:g.posCount,mode:'run',from:'o1'};substitute(g,'us',ids[1],ids[6]);assert.equal(takeGlassOutlet(g,'us'),null);
  g.glassOutlet={side:'us',q:g.q,pos:g.posCount,mode:'run',from:'o1'};nextQuarter(g);assert.equal(takeGlassOutlet(g,'us'),null);
  for(const id of g.onCourt.us)setGlassRole(g,'us',id,'back');
  while(g.stage==='playing')one(g);
  assert.equal(g.glassStats.us.boards,0,'全员退防不能出前板或平行救球');
}
console.log('48组同种子对照（每组3场），球权/二次得分/转换与球员箱分独立回算：',JSON.stringify(totals));
