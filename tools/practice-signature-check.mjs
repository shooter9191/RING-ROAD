import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {POOL} from '../js/data/players.js';
import {editionsOf} from '../js/data/player-editions.js';
import {LEGEND_TEAMS} from '../js/data/league.js';
import {teamProfile} from '../js/sim/ratings.js';
import {createGame,simulate,simulateFull,makeOpponent,nextQuarter,CLUTCH_PLAYS,setClutchPlay} from '../js/sim/engine.js';
import {archivePractice, supportedPractice} from '../js/sim/practice-capture.js';
import {rehearsePossession} from '../js/sim/practice-session.js';
import {signatureDemo} from '../js/sim/signature-lesson.js';
import {recordGameRecap} from '../js/sim/game-recaps.js';

const roster=POOL.slice(0,8),ids=roster.map(p=>p.id);
const run={roster,system:'system',lineup:{starters:ids.slice(0,5),bench:ids.slice(5)}};
const init={run,profile:teamProfile(run),opponent:makeOpponent(LEGEND_TEAMS[0],POOL,81)};
const baseline=process.env.BASELINE_TREE ? await import(pathToFileURL(resolve(process.env.BASELINE_TREE,'js/sim/engine.js'))) : null;
let genuine=0,different=0,max=0,maxSlot=0,ot=0,original,allNine=0;
for(let seed=1;seed<=210;seed++) {
  const options={...init,seed};
  const g=simulateFull(createGame(options));
  if(baseline){
    const orig=baseline.simulateFull(baseline.createGame(options));
    for(const field of ['score','box','quarters','courtEvents','possession','tactics','onCourt','state','timeouts','assistFlow','fiveLedger','tacticLedger'])
      assert.deepEqual(g[field],orig[field],seed+' '+field);
  }
  let manual=createGame(options);manual.autoManageUs=true;
  while(manual.stage!=='final'){
    if(manual.stage==='break'){manual=JSON.parse(JSON.stringify(manual));nextQuarter(manual);}
    simulate(manual,{stopAtClutch:false,maxPossessions:1});
  }
  assert.deepEqual(manual.score,g.score);
  const t=archivePractice(g),tm=archivePractice(manual);
  assert.equal(!!t,!!tm);
  if(!t)continue;
  genuine++; if(t.state.q>4)ot++;
  assert.deepEqual(t,tm);
  const stamp=JSON.stringify(g),old=JSON.stringify(t),copy=JSON.parse(old);
  if(!original)original=copy;
  assert.ok(supportedPractice(copy));assert.deepEqual(rehearsePossession(copy),copy.actual);
  let varied=false;
  for(const p of CLUTCH_PLAYS)for(const id of t.state.onCourt.us){
    const x=rehearsePossession(copy,p.id,id);
    assert.deepEqual(x,rehearsePossession(copy,p.id,id));if(JSON.stringify(x)!==JSON.stringify(t.actual))varied=true;
  }
  different+=Number(varied);assert.equal(JSON.stringify(g),stamp);assert.equal(JSON.stringify(t),old);
  assert.ok(!rehearsePossession(t,'paint','NOT ON COURT'));
  const rec=recordGameRecap(run,'seed-'+seed,{...g.score,win:g.score.us>g.score.them,seasonNo:1},g);
  assert.deepEqual(rec.lastPractice.actual,t.actual);
  max=Math.max(max,Buffer.byteLength(old));
  const stored=run.gameRecaps.filter(r=>r.lastPractice);
  assert.ok(stored.length<=2);
  maxSlot=Math.max(maxSlot,stored.reduce((n,r)=>n+Buffer.byteLength(JSON.stringify(r.lastPractice)),0));
}
assert.ok(genuine>5 && different>1 && ot>0);
assert.ok(max<=24576 && maxSlot<=49152);
for(const format of ['expanded15','rescue15']){
  const g=createGame({...init,run:{...run,seasonFormat:format},seed:23});simulateFull(g);
  assert.equal(archivePractice(g),null);assert.ok(!recordGameRecap({seasonFormat:format},'g',g.score,g).lastPractice);
}
assert.equal(rehearsePossession(undefined),null);
const corrupt=structuredClone(original);corrupt.actual.score.us++;assert.equal(rehearsePossession(corrupt),null);
assert.equal(rehearsePossession(corrupt,'paint',corrupt.state.onCourt.us[0]),null);
const counted=structuredClone(original.state);counted.assistFlow={us:[],them:[]};
simulate(counted,{maxPossessions:1,stopAtClutch:false});counted.stage='final';counted.q=original.state.q;
assert.ok(archivePractice(counted));counted.q++;assert.equal(archivePractice(counted),null);
counted.stage='playing';counted.clock=4;counted.score.us=counted.score.them+10;counted.possession.us=counted.possession.them;
simulate(counted,{maxPossessions:1,stopAtClutch:false});counted.stage='final';assert.equal(archivePractice(counted),null);
for(const PID of ['p025','p062','p079']){
  for(const p of editionsOf(PID)){
    const before=JSON.stringify(p), d=signatureDemo(p),e=d.event;
    assert.equal(d.cardId,p.id);
    assert.deepEqual(d.five.us.find(x=>x.id===p.id).r,p.r);
    assert.equal(PID==='p025'?e.by:PID==='p062'?e.offensiveBoard:e.stealerId,p.id);
    assert.deepEqual(signatureDemo(p),d);assert.equal(JSON.stringify(p),before);
    allNine++;
  }
}
assert.equal(signatureDemo(POOL.find(p=>p.id==='p127')),null);
console.log({games:210,genuine,different,ot,maxBytes:max,maxPerSlot:maxSlot,cards:allNine,isolated:true,baseline:!!baseline});
