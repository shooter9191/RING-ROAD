import assert from 'node:assert/strict';
import {newRun,autoLineup,buildSchedule} from '../js/state.js';
import {POOL} from '../js/data/players.js';
import {initLeague,seedContracts,runOffseason,recomputeCap} from '../js/dynasty.js';
import {openingRosterSnapshot,usesOfficialCourt} from '../js/sim/official-court.js';
import {usesOfficialMarket} from '../js/sim/official-market.js';
import {usesOfficialTrade} from '../js/sim/official-trade.js';
import {subsidyMode} from '../js/sim/trade-subsidy.js';
import {requestOfficialRoster,enterOfficialSeason,enterOfficialSummer,officialHealth} from '../js/sim/official-activation.js';
const clone=structuredClone;
function fresh(seed=73,enroll=true){
 const r=newRun({seed}); if(enroll)assert.equal(requestOfficialRoster(r),true);
 r.phase='lineup';r.system='twin-towers';r.roster=clone(POOL.slice(-8)).map(p=>({...p,price:p.salary}));
 autoLineup(r);initLeague(r);seedContracts(r);recomputeCap(r);return r;
}
function opening(r){const a=enterOfficialSeason(r);assert.equal(a.ok,true,a.reason);return a.run;}
function complete(r){ r.phase='result';r.season.idx=10;r.season.record={w:0,l:10};for(const g of r.season.games)g.result={us:90,them:91};
 r.season.standings=[{id:'me',seed:16},...Object.values(r.league?.contractLedger?.teams||{}).map((t,i)=>({id:t.id,seed:i+1}))];return r;}
for(const fields of [{mode:'free'},{seasonFormat:'expanded15'},{seasonFormat:'rescue15'},{challenge:{id:'custom'}},{singleSeason:true},{coachDrill:true},{scenario:{id:'midseason-rescue-v1'}}]){
 const r=Object.assign(newRun({seed:9}),fields);assert.equal(requestOfficialRoster(r),false);assert.equal(r.officialDynasty,undefined);
}
const source=fresh(),untouched=JSON.stringify(source);let r=opening(source);assert.equal(JSON.stringify(source),untouched);
r=JSON.parse(JSON.stringify(r));assert.equal(officialHealth(r),null);
for(const gate of [usesOfficialMarket,usesOfficialTrade,usesOfficialCourt,subsidyMode])assert.equal(gate(r),true);
assert.equal(openingRosterSnapshot(r).teams.length,15);assert.equal(r.season.games.length,10);
{const bad=clone(r);bad.league.contractLedger.schema=9;assert.match(officialHealth(bad),/恢复|损坏/);assert.equal(usesOfficialMarket(bad),true);}
const old=fresh(42,false);buildSchedule(old);complete(old);
const raw=JSON.stringify(old);let before=null;
assert.equal(enterOfficialSummer(old,{migrate:true,backup:()=>false}).ok,false);assert.equal(JSON.stringify(old),raw);
const migrated=enterOfficialSummer(old,{migrate:true,backup:serialized=>{before=serialized;return true;}});assert.equal(migrated.ok,true,migrated.reason);
assert.equal(before,raw);assert.equal(JSON.stringify(old),raw);assert.equal(migrated.run.phase,'offseason');
assert.equal(usesOfficialTrade(JSON.parse(JSON.stringify(migrated.run))),true);assert.equal(openingRosterSnapshot(migrated.run,1),null);
assert.equal(migrated.run.league.officialSummers[2].before,null);
{const b=clone(old);b.season.idx=9;let called=0;assert.equal(enterOfficialSummer(b,{migrate:true,backup:()=>++called}).ok,false);assert.equal(called,0);}
{const x=clone(r);x.phase='result';x.seasonNo=15;x.career={seasons:14,w:70,l:70,titles:2};x.season.record={w:4,l:6};x.season.idx=10;
 for(const g of x.season.games)g.result={us:10,them:20};
 const out=runOffseason(x);assert.ok(out);assert.equal(x.phase,'legacy');assert.equal(x.career.seasons,15);assert.equal(x.history.at(-1).seasonNo,15);
 assert.equal(x.legacy.seasons,15);assert.equal(x.league.officialTransactions?.[16],undefined);assert.equal(x.league.officialSummers?.[16],undefined);
 const stable=JSON.stringify(x);runOffseason(x);assert.equal(JSON.stringify(x),stable);}
console.log('✓ dormant legacy, 7 excluded modes, durable standard opt-in, no downgrade, detached migration/backup + no invented old opening, terminal S15 idempotent without S16');

{const d=migrated.run,p=d.roster[0];p.contract=0;d.offseason.expiring=[p.id];const old=JSON.stringify(d);
 const {renewalPlan}=await import('../js/dynasty.js');renewalPlan(d,[p.id]);assert.equal(JSON.stringify(d),old,'renewal preview emitted a real summer receipt');}

for(const damage of [r=>delete r.roster[0].price,r=>delete r.roster[0].contract,r=>r.league.rookieRights={corrupt:{owner:'not-a-team'}}]){
 const z=clone(old);damage(z);const same=JSON.stringify(z);let n=0;assert.equal(enterOfficialSummer(z,{migrate:true,backup:()=>++n}).ok,false);assert.equal(n,0);assert.equal(JSON.stringify(z),same);
}
