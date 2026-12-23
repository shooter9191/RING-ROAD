import assert from 'node:assert/strict';
import {franchiseRecords} from '../js/sim/franchise-records.js';
import {collectKits,kitProgress,earnedKits} from '../js/data/kit-collection.js';
import {publicRace} from '../js/sim/franchise-race.js';
import {expandedRoundPairs,simulateLeague} from '../js/sim/league-life.js';

const migrated={seasonNo:3,seasonFormat:'unified15',seasonFormatHistory:[{fromSeason:1,format:'legacy10'},{fromSeason:3,format:'unified15'}],history:[{seasonNo:1,w:10,l:0},{seasonNo:2,w:3,l:7}]};
const row=(season,game,points)=>({id:'s'+season+'-r'+game,us:90,them:89,oppName:'对手',seasonNo:season,playoff:false,
 players:{us:[{id:'p001',name:'甲',sec:600,pts:points,reb:0,ast:0,stl:0,blk:0}]}});
const records={...migrated,gameRecaps:[row(2,10,10),row(2,11,999),row(3,11,11),row(3,15,15),row(3,16,999)]};
assert.equal(franchiseRecords(records).count,3);assert.equal(franchiseRecords(records).results[0].high,36);
assert.equal(franchiseRecords(records,false,'s2-r11'),null);assert.equal(franchiseRecords(records,false,'s3-r15').results[0].high,36);
assert.equal(kitProgress(migrated).perfect,true);
const unified={seasonNo:1,seasonFormat:'unified15',seasonFormatHistory:[{fromSeason:1,format:'unified15'}]};
assert.equal(kitProgress({...unified,season:{record:{w:10,l:0}}}).perfect,false);
assert.equal(kitProgress({...unified,season:{record:{w:15,l:0},games:Array.from({length:15},()=>({result:{win:true}}))}}).perfect,true);
assert.equal(kitProgress({...unified,history:[{seasonNo:1,w:10,l:0}]}).perfect,false);
assert.ok(earnedKits([migrated]).has('perfect'));
assert.ok(!earnedKits([{...migrated,seasonFormat:'expanded15'}]).has('perfect'));
assert.ok(!earnedKits([{...migrated,seasonFormat:'rescue15'}]).has('perfect'));
assert.equal(kitProgress({...unified,season:{record:{w:15,l:0},games:Array.from({length:15},(_,i)=>({result:{win:i<14}}))}}).perfect,false);
const clubs=Array.from({length:15},(_,i)=>({id:'t'+i,name:'队'+i}));
const strength=Object.fromEntries(clubs.map(t=>[t.id,80]));
for(const idx of [13,14])for(const wins of [0,7,idx]){
 const game=clubs.map((t,i)=>({oppId:t.id,home:i%2===0,result:i<idx?{win:i<wins}:null}));
 const run={...unified,seed:73,phase:'season',season:{idx,games:game,record:{w:wins,l:idx-wins}}};
 const {rec}=simulateLeague(clubs,strength,run.seed,idx,1,game);
 const rows=Object.entries(rec).map(([id,r])=>({...r,id,me:id==='me',name:id}));
 const before=JSON.stringify([run,rows]),race=publicRace(run,clubs,rows);
 assert.ok(race);assert.equal(JSON.stringify([run,rows]),before);
 const fixtures=Array.from({length:15-idx},(_,i)=>expandedRoundPairs(game,idx+i)).flat();
 assert.equal(race.rounds[0].roundGames.length,8);
 for(const c of race.cases){
  let best=16,worst=1,assured=0,excluded=0,tied=0,scenarios=0;
  for(let mask=0;mask<2**fixtures.length;mask++){
   const tally=Object.fromEntries(Object.entries(rec).map(([id,r])=>[id,r.w-r.l]));let mine=0;
   for(const [i,[a,b]] of fixtures.entries()){const yes=!!(mask&(1<<i));tally[yes?a:b]++;tally[yes?b:a]--;if((yes?a:b)==='me')mine++;}
   if(mine!==c.w)continue;scenarios++;let lo=1,hi=1;
   for(const t of clubs){if(tally[t.id]>tally.me)lo++;if(tally[t.id]>=tally.me)hi++;}
   best=Math.min(best,lo);worst=Math.max(worst,hi);
   if(hi<=8)assured++;else if(lo>8)excluded++;else tied++;
   if(c.hint){const occurs=!!(mask&(1<<c.hint.index))===c.hint.aWins;if(c.hint.kind==='needed'&&!occurs)assert.ok(lo>8);if(c.hint.kind==='enough'&&occurs)assert.ok(hi<=8);}
  }
  assert.deepEqual({best,worst,assured,excluded,tied,scenarios},Object.fromEntries(['best','worst','assured','excluded','tied','scenarios'].map(k=>[k,c[k]])));
 }
 const bad=structuredClone(rows);bad.find(t=>t.id==='t1').w++;bad.find(t=>t.id==='t1').l--;
 assert.equal(publicRace(run,clubs,bad),null);
}
globalThis.localStorage={getItem:()=>null,setItem:()=>{}};
assert.ok(collectKits([],[{competitionFormat:'unified15',wins:15,losses:0}]).have.has('perfect'));
assert.ok(!collectKits([],[{competitionFormat:'unified15',wins:10,losses:0}]).have.has('perfect'));
assert.ok(collectKits([],[{wins:10,losses:0}]).have.has('perfect'));
assert.ok(!collectKits([],[{wins:15,losses:0}]).have.has('perfect'));
console.log('unified records across history, full-season kit eligibility, exhaustive true 16-team paired race passed');
