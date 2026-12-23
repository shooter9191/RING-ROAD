import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {newRun} from '../js/state.js';
import {ALL_BY_ID,ALL_PLAYERS} from '../js/data/player-editions.js';
import {findTeam} from '../js/data/teams.js';
import {teamProfile} from '../js/sim/ratings.js';
import * as engine from '../js/sim/engine.js';
import {configureZone,takeZone} from '../js/sim/zone-read.js';
import {configurePair} from '../js/sim/pair-play.js';
import {queueOffball} from '../js/sim/offball-call.js';
import {recordGameRecap} from '../js/sim/game-recaps.js';
import {createPlay} from '../js/ui/court-play.js';

const ids=['p106','p109','p128','p117','p129','p103','p047','p048'], hub=ids[4];
function setup(seed=43, api=engine, format) {
  const run=newRun({seed}); if(format)run.seasonFormat=format;
  run.system='system';run.lineup={starters:ids.slice(0,5),bench:ids.slice(5)};
  run.roster=ids.map(id=>ALL_BY_ID[id]);
  const opp=api.makeOpponent(findTeam('bos86'),ALL_PLAYERS.filter(p=>!ids.includes(p.id)),seed+47);
  return {run,g:api.createGame({run,profile:teamProfile(run),opponent:opp,seed})};
}
const sim1=g=>engine.simulate(g,{maxPossessions:1,stopAtClutch:false});
const counts={'big-up':0,'wing-in':0,stay:0,'no-entry':0};
const loss={entry:0,outlet:0,gather:0};
let assists=0,weak3=0,renew=0,ft=0,weakPlayerLoss=0,strongPlayerLoss=0,baseline=0;
for(let seed=1;seed<=600;seed++) {
  const {run,g}=setup(seed);
  g.tactics.them.def='zone';
  configureZone(g,run,hub);
  const snap=structuredClone(g);
  // 同一个策应人、对手、随机种子的两份快照，只改他在该场的组织能力。
  const weak=structuredClone(g), strong=structuredClone(g);
  weak.rosters.us.find(p=>p.id===hub).r.play=58;
  strong.rosters.us.find(p=>p.id===hub).r.play=98;
  sim1(weak);sim1(strong);
  weakPlayerLoss+=+weak.courtEvents.some(e=>e.zoneRead?.loss);
  strongPlayerLoss+=+strong.courtEvents.some(e=>e.zoneRead?.loss);
  sim1(g);
  const ev=g.courtEvents.find(e=>e.zoneRead); assert.ok(ev);
  const z=ev.zoneRead;counts[z.read]++;
  assert.ok(!ev.offball && !ev.trap && !ev.pair && !ev.pressBreak && !ev.runout);
  assert.equal(new Set([z.entryId,z.cutterId,z.spacerId,z.hubId]).size,4);
  assert.deepEqual(new Set([z.anchorId,z.wingId,z.topId,z.lowId,z.cornerId]),new Set(snap.onCourt.them));
  assert.ok(!z.helperId || z.helperId !== z.coverId);
  assert.equal(z.hubId,hub);
  const seq=ev.seq;
  const trace=seq.steps.filter(s=>s.type==='pass').map(s=>[s.from,s.to]);
  const fin=z.read==='big-up'?z.cutterId:z.read==='wing-in'?z.spacerId:z.hubId;
  if (z.loss) {
    loss[z.loss]++;
    assert.equal(ev.kind,'to'); assert.equal(ev.by,z.loss==='entry'?z.entryId:z.hubId);
    assert.equal(ev.stealerId,z.loss==='entry'?z.topId:z.coverId);
    assert.equal(g.box[ev.by].to,1);assert.equal(g.box[ev.stealerId].stl,1);
    assert.ok(!seq.steps.some(s=>s.type==='shot'));assert.equal(trace.length,z.loss==='entry'?0:1);
    if(z.loss==='entry') {assert.equal(z.read,'no-entry');assert.equal(z.helperId,null);assert.ok(!ev.text.includes('从篮下上提'));}
    assert.equal(z.three,false);
  } else {
    assert.equal(ev.by,fin); assert.equal(seq.shooter,fin);
    assert.deepEqual(trace,[[z.entryId,hub],...(z.read==='stay'?[]:[[hub,fin]])]);
    if(z.three){assert.equal(z.read,'wing-in');weak3++;}
    if(ev.kind==='make'){
      assert.equal(ev.pts,z.three?3:2);
      assert.equal(ev.passerId,z.read==='stay'?z.entryId:hub);assert.equal(g.box[ev.passerId].ast,1);
      assert.ok(g.assistFlow.us.some(([p,s])=>p===ev.passerId && s===fin));assists++;
    } else assert.ok(!ev.passerId);
    if(ev.foulerId) assert.equal(ev.foulerId,z.coverId);
    if(ev.sigDefender)assert.equal(ev.sigDefender,z.coverId);
    if(ev.blocker)assert.equal(ev.blocker,z.coverId);
    if(ev.kind==='ft'){ft++;assert.equal(g.box[fin].fga,0);}
  }
  if(ev.offensiveBoard){renew++;assert.ok(g.lastZoneRead.text.includes('前场篮板') || g.lastZoneRead.text.includes('捞了回来'));}
  assert.equal(g.lastZoneRead.q,1);
  const ps=['us','them'].flatMap(s=>engine.onCourtOf(snap,s).map(p=>({id:p.id,pos:p.pos,side:s,p,x:400,y:180,tx:400,ty:180})));
  const shot=seq.steps.find(s=>s.type==='shot');
  const art=createPlay(seq,shot,ps,{x:615},1);
  assert.equal(art.label,'破联防 · 高位策应');assert.equal(art.setupFrame.length,5);
  assert.deepEqual(art.steps.filter(s=>s.type==='pass').map(s=>[s.from,s.to]),trace);
  art.target({type:'setup'});art.defend(z.entryId);
  if(!z.loss){
    const phase=art.steps.find(s=>s.zonePhase==='read');
    assert.ok(phase);
    const helper=ps.find(p=>p.id===z.helperId), prior=helper && [helper.tx,helper.ty];
    art.target(phase);art.defend(hub);
    if(helper)assert.ok(Math.hypot(helper.tx-prior[0],helper.ty-prior[1])>30);
    assert.equal(Math.round(Math.abs(art.finish[0]-615)),z.read==='big-up'?36:z.read==='stay'?96:z.three?137:99);
  }
}
assert.ok(['big-up','wing-in','stay'].every(k=>counts[k]>50));assert.equal(counts['no-entry'],loss.entry);assert.ok(Object.values(loss).every(n=>n>0));
assert.ok(assists && weak3 && renew && ft);assert.ok(weakPlayerLoss>strongPlayerLoss);

const {g,run}=setup(26);g.tactics.them.def='zone';configureZone(g,run,hub);
configurePair(g,ids[0],ids[3]);
queueOffball(g,{targetId:ids[1],passerId:ids[0],screenId:ids[3],secondId:ids[4]});
sim1(g);assert.ok(g.courtEvents.some(e=>e.pair));sim1(g);sim1(g);assert.ok(g.courtEvents.some(e=>e.offball));
sim1(g);sim1(g);assert.ok(g.courtEvents.some(e=>e.zoneRead));
const window=g.zoneCall.eligible;configureZone(g,run,hub);assert.equal(g.zoneCall.eligible,window);
for(const kind of ['not zone','press','opp','late','clutch','special','fast','rush','offball']) {
  const {g,run}=setup();g.tactics.them.def=kind==='not zone'?'man':kind==='press'?'press':'zone';
  configureZone(g,run,hub);
  if(kind==='late')g.clock=7;
  if(kind==='clutch')g.clutch={};
  if(kind==='special')g.sigFast={us:{playerId:ids[0],until:4}};
  const replay={outlet:kind==='fast'?{mode:'run'}:null,clockPressPriority:kind==='rush'};
  assert.equal(takeZone(g,kind==='opp'?'them':'us',engine.onCourtOf(g,'us'),engine.onCourtOf(g,'them'),replay,
    kind==='offball',()=>assert.fail('不合条件不能取用随机数')),null);
  assert.equal(g.zoneCall.eligible,0);
}
for(const mode of ['expanded15','rescue15']){
  const {g,run}=setup(5,engine,mode);assert.equal(configureZone(g,run,hub),null);assert.ok(!g.zoneCall);
}
const restored=structuredClone(g);engine.simulateFull(g);engine.simulateFull(restored);
assert.deepEqual(g,restored);assert.ok(!g.zoneCall);
assert.ok(recordGameRecap(run,'fixture',{...g.score,quarters:g.quarters},g).moments.some(m=>m.text.includes('高位破联防：')));
const {g:sub,run:r}=setup();
configureZone(sub,r,hub);assert.ok(engine.substitute(sub,'us',hub,ids[5]));assert.ok(!sub.zoneCall);
sub.box[ids[1]].pf=6;assert.equal(configureZone(sub,r,ids[1]),null);

const ref=process.env.BASELINE_ENGINE && await import(pathToFileURL(resolve(process.env.BASELINE_ENGINE)).href);
if(ref)for(let seed=20;seed<52;seed++)for(const format of [null,'expanded15','rescue15']){
  const now=setup(seed,engine,format).g,old=setup(seed,ref,format).g;engine.simulateFull(now);ref.simulateFull(old);
  assert.deepEqual(now,old);baseline++;
}
console.log('破联防首攻600：',counts,'出球/持球失误',loss,'助攻',assists,'弱侧三分',weak3,'首次出手后前板',renew,'罚球',ft,
  '组织58/98相同对阵失误',weakPlayerLoss,strongPlayerLoss,baseline?'默认比赛新旧引擎整场全字段相同：'+baseline:'');
