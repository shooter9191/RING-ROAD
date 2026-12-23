// node tools/audit15-draft-check.mjs; optionally AUDIT_OLD=/path/to/old-checkout for a literal same-input comparison.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import * as state from '../js/state.js';
import { ALL_PLAYERS as players } from '../js/data/player-editions.js';
import { POOL } from '../js/data/players.js';
import { rng } from '../js/ui/dom.js';
import { teamProfile } from '../js/sim/ratings.js';
import { findTeam } from '../js/data/teams.js';
import { draftOrder, advanceLotteryNight, continueLotteryNight } from '../js/sim/draft-assets.js';
import { draftIntel } from '../js/sim/draft-intel.js';
import { initLeague, seedContracts, runOffseason } from '../js/dynasty.js';
import { currentSeries, quickPlayoffGame, settlePlayoffFinal } from '../js/screens/bracket.js';
const old = process.env.AUDIT_OLD ? await import(pathToFileURL(resolve(process.env.AUDIT_OLD, 'js/state.js'))) : null;
const byId = new Map(players.map(p => [p.id,p]));
function actual(p,s) {
  if (s.startsWith('#')) return s === '#' + p.num;
  if (s.includes('夺冠')) return s === (p.rings ? p.rings+' 次夺冠':'从未夺冠');
  if (/^[A-Z]/.test(s)) {
    const norm=x=>({PHX:'PHO',BRK:'BKN',CHO:'CHA'}[x]||x);
    return s.split(' / ').every(team=>p.teams.some(t=>norm(t)===norm(team)));
  }
  return s === (p.era_cn || p.era?.slice(2,4)+' 年代') || (s === '—' && !p.teams.length);
}
let genuineFakes=0, wrongOld=0;const r=rng(932002),ro=rng(932002);
for(let n=0;n<40000;n++){
  const item=state.makeCard({},players,r), p=byId.get(item.pid);
  assert.equal(item.clueFake,!actual(p,item.clue),p.id+' '+item.clue);assert.ok(actual(p,item.clueTruth));genuineFakes+=+item.clueFake;
  if(old){
    const before=old.makeCard({},players,ro); const {clueFake:a,clueTruth:b,...visible}=before;
    const {clueFake:c,clueTruth:d,...now}=item;
    assert.deepEqual(visible,now,'visible card, prices and RNG stream must remain stable');
    wrongOld+=Number(a===true && actual(p,before.clue));
  }
}
assert.ok(genuineFakes>500);
function hand32(s) {const r=s.newRun({seed:32});r.system='twin-towers';s.dealHand(r,players);return r.draft.hand[2];}
const curry=hand32(state);assert.deepEqual([curry.pid,curry.clue,curry.clueFake],['p127-warriors22','GSW',false]);
if(old){const prev=hand32(old);assert.deepEqual([prev.clue,prev.clueTruth,prev.clueFake],['GSW','#30',true]);assert.ok(wrongOld>0);}
console.log('40,000 cards, correct current flags; genuine decoys:',genuineFakes,'same-sequence pre-fix false accusations:',old?wrongOld:'not measured');

function fixture(seed,format) {
  const run=state.newRun({seed,...(format?{seasonFormat:format}:{})});run.phase='season';run.system='twin-towers';initLeague(run);seedContracts(run);
  if(format) {
    // Completed fixture for the experimental format's eligibility guard, not a claim about season simulations.
    state.buildSchedule(run);run.season.games.forEach(g=>g.result={us:101,them:95,win:true});run.season.idx=15;run.season.record={w:15,l:0};state.finalizeRegular(run);
  } else run.season.standings=state.simulateStandings(run);
  return run;
}
const beforeNames = view => view[0]?.prospects.map(x=>x.name);
for(const fmt of [null,'expanded15']){
  const run=fixture(25,fmt), publicView=draftIntel(run), saved=structuredClone(run);
  const off=runOffseason(run);
  assert.ok(off.draft.log.length && off.draft.lotteryNight.revealed===0);
  assert.ok(beforeNames(publicView).includes('安东尼·爱德华兹'));
  assert.ok(off.draft.log.some(p=>p.cn==='安东尼·爱德华兹'));
  for(let k=0;k<=4;k++) {
    assert.deepEqual(draftIntel(run),publicView);
    assert.deepEqual(draftIntel(JSON.parse(JSON.stringify(run))),publicView);
    if(k<4)assert.ok(advanceLotteryNight(off));
  }
  const alternate=structuredClone(saved);
  for(const pick of alternate.league.picks.filter(p=>p.year===2))pick.owner='me';
  const alt=runOffseason(alternate);assert.equal(alt.draft.log.length,0);assert.deepEqual(draftIntel(alternate),publicView);
  const noPicks=structuredClone(saved),ai=noPicks.season.standings.find(t=>t.id!=='me').id;
  for(const pick of noPicks.league.picks.filter(p=>p.year===2&&p.owner==='me'))pick.owner=ai;
  const done=runOffseason(noPicks);assert.ok(done.draft.complete);assert.deepEqual(draftIntel(noPicks),publicView);
  advanceLotteryNight(done,{skip:true});assert.deepEqual(draftIntel(noPicks),publicView);assert.ok(continueLotteryNight(done));assert.ok(!draftIntel(noPicks).some(y=>y.year===2));
  assert.ok(continueLotteryNight(off));const during=draftIntel(run);assert.equal(during[0].status,'drafting');
  assert.ok(!beforeNames(during).includes('安东尼·爱德华兹'));assert.deepEqual(during[1],publicView[1]);
  assert.deepEqual(draftIntel(JSON.parse(JSON.stringify(run))),during);
  delete off.draft.lotteryNight;assert.deepEqual(draftIntel(run),during);delete run.draftClasses[2];assert.ok(!draftIntel(run).some(y=>y.year===2));
}

let losses=0,wins=0,oldWrong=0;
const oldOrder=old ? (await import(pathToFileURL(resolve(process.env.AUDIT_OLD, 'js/sim/draft-assets.js')))).draftOrder : null;
globalThis.document ||= {querySelector:()=>null};
for(const fmt of [null,'expanded15']){
  const counts=[0,0];
  for(let seed=240;seed<288;seed++){
    const run=fixture(seed,fmt);run.phase='playoffs';run.roster=structuredClone(POOL.slice(0,8));state.autoLineup(run);
    const rows=run.season.standings,opponent=rows.slice(1,8).find(t=>t.id!=='me');
    // Construct only the tied final series. Play the deciding match via actual fast simulation; never set the score/winner.
    run.bracket={round:2,champion:null,rounds:[{series:[]},{series:[]},{name:'总决赛',bestOf:7,series:[
      {a:'me',b:opponent.id,seedA:1,seedB:opponent.seed,w:{a:3,b:3},done:false,winner:null}]}]};
    const initial=draftOrder({...run,bracket:null});const info=currentSeries(run);
    const g=quickPlayoffGame(run,findTeam(info.oppId),info,teamProfile(run));assert.ok(settlePlayoffFinal(run,g,info));
    const champ=info.series.winner;assert.equal(run.phase,'result');assert.ok(champ==='me'||champ===opponent.id);
    counts[+(champ==='me')]++;if(champ==='me')wins++;else{losses++;assert.equal(run.bracket.champion,null);}
    if(oldOrder && oldOrder(run).at(-1)!==champ)oldWrong++;
    const high=initial.find(id=>id!==champ), before=run.league.picks.filter(p=>p.year===2 && p.round===1);
    before.find(p=>p.orig===high).owner=champ;before.find(p=>p.orig===champ).owner=high;
    const origOrder=draftOrder(run);assert.equal(origOrder.at(-1),champ);assert.deepEqual(origOrder.slice(0,-1),initial.filter(x=>x!==champ));
    const off=runOffseason(run);const slots=off.draft.slots;
    assert.deepEqual(slots.filter(x=>x.orig===champ).map(x=>[x.round,x.owner,slots.indexOf(x)+1]),[[1,high,16],[2,champ,32]]);
    assert.equal(slots[0].owner,champ);assert.equal(slots[0].orig,high);assert.deepEqual(off.draft.order,origOrder);
    const oldSave=structuredClone(run);delete oldSave.bracket;delete oldSave.champion;
    assert.deepEqual(draftOrder(oldSave),initial,'no final outcome -> do not invent a champion');
  }
  assert.ok(counts.every(x=>x>0));
}
if(oldOrder)assert.ok(oldWrong>0);
console.log('Two formats, 96 actual deciding matches from tied Finals fixtures:',wins,'user champions,',losses,'AI champions;',oldOrder?oldWrong:'not measured','old non-last original picks. Trade owners preserved.');
console.log('Seed 25: unrevealed, partly revealed, fully revealed pre-entry, post-entry, reload, no local picks, alternative hidden selections and legacy no-ceremony paths verified.');
