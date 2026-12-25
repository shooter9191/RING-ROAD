import assert from 'node:assert/strict';
import { newRun, simulateStandings } from '../js/state.js';
import { initLeague, seedContracts, release, signPlayer, startNextSeason, canStartSeason } from '../js/dynasty.js';
import { POOL } from '../js/data/players.js';
import { ALL_PLAYERS, personIdOf } from '../js/data/player-editions.js';
import { seasonTeams } from '../js/data/teams.js';
import { positionsOf } from '../js/sim/ratings.js';
import { wishlistFixture } from './draft-wishlist-check.mjs';
import { evaluateTrade, executeTrade, ownedPicks } from '../js/sim/trade-market.js';
import { summerFixture } from './summer-bids-check.mjs';
import { startBids, settleBids } from '../js/sim/summer-bids.js';
import { advanceDraft, advanceLotteryNight, continueLotteryNight } from '../js/sim/draft-assets.js';
import { runOffseason } from '../js/dynasty.js';
import { makeWalkOn } from '../js/data/rookies.js';
import { enrollNewRosterSave, installRosterLedger, officialRoster, officialPayroll, publicHistoricalMarket, reserveUnsignedRookie } from '../js/sim/ai-contract-ledger.js';

const fresh = seed => {
  const r = newRun({seed}); assert.ok(enrollNewRosterSave(r)); r.phase='lineup';
  r.roster=structuredClone(POOL.slice(-8)).map(p=>({...p,price:p.salary}));
  initLeague(r); seedContracts(r); return r;
};
const backup=()=>true, install=r=>installRosterLedger(r,{boundary:'new'});
for(const seed of [1,7,10,42,76,153,2026,18326,424242]){
  const r=fresh(seed),original=JSON.stringify(r),twin=JSON.parse(original);
  const outcome=install(r); assert.equal(outcome.ok,true,JSON.stringify(outcome));
  const ledger=r.league.contractLedger;
  assert.equal(install(twin).ok,true);assert.deepEqual(JSON.parse(JSON.stringify(twin.league.contractLedger)),JSON.parse(JSON.stringify(ledger)));
  const claimed=new Set(r.roster.map(p=>p.id));
  for(const t of seasonTeams(r)){
    const rows=officialRoster(r,t.id);
    assert.equal(rows.length,8);assert.equal(new Set(rows.map(x=>x.personId)).size,8);
    assert.equal(officialPayroll(r,t.id).limit10,1400);
    assert.ok(officialPayroll(r,t.id).room10>=0);
    for(const [i,pos] of ['PG','SG','SF','PF','C'].entries())assert.ok(positionsOf(rows.find(x=>x.seat===i).player).includes(pos));
    for(const row of rows){assert.ok(!claimed.has(row.cardId));claimed.add(row.cardId);assert.equal(row.salary10,row.player.price*10);assert.equal(row.term,2);}
  }
  for(const p of publicHistoricalMarket(r)){assert.ok(!claimed.has(p.id));assert.ok((r.league.debut[p.id]??1)<=1);}
  const after=JSON.stringify(r);assert.equal(install(r).status,'existing');assert.equal(JSON.stringify(r),after);
  const own=officialRoster(r,seasonTeams(r)[0].id)[0];own.player.r.off=-30;assert.equal(JSON.stringify(r),after);
}
const locked=fresh(10);
for(const patch of [{seasonFormat:'expanded15'},{seasonFormat:'rescue15'},{phase:'season'},{phase:'offseason',offseason:{}},{mode:'free'},{singleSeason:true}]){
  const r=Object.assign(structuredClone(locked),patch),prev=JSON.stringify(r);
  assert.ok(!install(r).ok);assert.equal(JSON.stringify(r),prev);
}
const r=summerFixture(10,true); assert.ok(startBids(r).ok);
assert.ok(settleBids(r,1).ok);assert.ok(settleBids(r,2).ok);
const won=r.offseason.summerBids.log[0].winners.find(w=>w.teamId!=='me');assert.ok(won);
const prev=JSON.stringify(r);assert.ok(!installRosterLedger(r,{boundary:'offseason',backup}).ok);assert.equal(JSON.stringify(r),prev);
for(const p of [...r.roster])if(r.offseason.expiring.includes(p.id))release(r,p.id);
while(r.roster.length<8)assert.ok(signPlayer(r,makeWalkOn(r,'SF')).ok);
assert.ok(canStartSeason(r).ok);startNextSeason(r);
const actual=r.league.aiRosters[won.teamId].find(p=>p.id===won.pid);
r.phase='result'; const before=JSON.stringify(r);
assert.ok(!installRosterLedger(r,{boundary:'offseason',backup:()=>false}).ok);assert.equal(JSON.stringify(r),before);
let backupText;const mig=installRosterLedger(r,{boundary:'offseason',backup:raw=>(backupText=raw,true)});assert.ok(mig.ok,JSON.stringify(mig));assert.equal(backupText,before);
const keep=officialRoster(r,won.teamId).find(q=>q.cardId===won.pid);
assert.equal(keep.salary10,won.price*10);assert.equal(keep.start,actual.summerStart);assert.equal(keep.end,actual.summerEnd);assert.equal(keep.term,actual.contract);assert.equal(keep.player.summerSeat,actual.summerSeat);
assert.ok(!publicHistoricalMarket(r).some(p=>p.id===won.pid));
assert.equal(installRosterLedger(r,{boundary:'offseason',backup:()=>{throw Error('second backup')}}).status,'existing');
const t=seasonTeams(r)[0].id, pending={...makeWalkOn(r,'PG'),id:'test-drafted',cn:'待签新秀',rookie:true};
const beforePayroll=officialPayroll(r,t); r.phase='offseason';r.offseason={seasonNo:r.seasonNo};
assert.ok(reserveUnsignedRookie(r,t,pending,r.seasonNo+1).ok);assert.deepEqual(officialPayroll(r,t),beforePayroll);
assert.equal(r.league.contractLedger.pending[pending.id].expiresBeforeSeason,r.seasonNo+1);
assert.ok(!reserveUnsignedRookie(r,t,pending,r.seasonNo+1).ok);
console.log('✓ 9 fixed seeds, 135 AI teams: 8 each, PG–C, unique ownership and cap. Real summer bid→next season→protected migration→reload; mode/phase guards and unpaid rookie rights.');

// 真实 AI 选走真人：沿用选中时的实例及实际新秀价，不能拿原卡薪资或另一个时期顶替。
const rook=fresh(18326), candidate=ALL_PLAYERS.find(p=>p.edition?.kind==='rookie'&&p.overall>=69&&p.overall<=77);
rook.seasonNo=8;rook.phase='season';rook.system='twin-towers';rook.season.standings=simulateStandings(rook);
const off=runOffseason(rook),owner=seasonTeams(rook)[0].id;
for(const pk of rook.league.picks)if(pk.year===9)pk.owner=owner;
off.rookies=[{...structuredClone(candidate),realRookie:true,rookie:true}];advanceDraft(rook,off);
assert.ok(off.draft.log.some(e=>e.owner===owner&&e.playerId===candidate.id));
const right=rook.league.rookieRights[personIdOf(candidate)];
assert.equal(right.owner,owner);assert.equal(right.player.contract,3);
rook.offseason=null;rook.phase='result';rook.seasonNo=9;
assert.ok(installRosterLedger(rook,{boundary:'offseason',backup}).ok);
const contracted=officialRoster(rook,owner).find(q=>q.cardId===candidate.id);
assert.equal(contracted.term,3);assert.equal(contracted.salary10,right.player.price*10);assert.notEqual(contracted.salary10,candidate.salary*10);
const everybody=Object.values(rook.league.contractLedger.teams).flatMap(t=>t.rows);
assert.equal(everybody.filter(p=>p.personId===personIdOf(candidate)).length,1);
assert.ok(!publicHistoricalMarket(rook).some(p=>personIdOf(p)===personIdOf(candidate)));
// 存档中有来源冲突、合同无法还原、没有合法解，都不能产生半份账。
const broken=fresh(7), clubs=seasonTeams(broken), sample=structuredClone(broken.roster[0]);
broken.league.aiRosters={[clubs[0].id]:[{...sample,summerTeam:clubs[0].id,summerStart:1,summerEnd:2}]};
let raw=JSON.stringify(broken);assert.ok(!install(broken).ok);assert.equal(JSON.stringify(broken),raw);
const empty=fresh(7);for(const p of ALL_PLAYERS)empty.league.debut[p.id]=12;
raw=JSON.stringify(empty);assert.ok(!install(empty).ok);assert.equal(JSON.stringify(empty),raw);
const ordinary=fresh(7),stock=structuredClone(ALL_PLAYERS[30]);ordinary.retiredIds=[stock.id];
ordinary.league.aiRosters={[clubs[0].id]:[{...stock,price:30,contract:2,market:true}]};
assert.ok(install(ordinary).ok);assert.ok(!officialRoster(ordinary,clubs[0].id).some(q=>q.cardId===stock.id));
console.log('✓ Actual AI draft-right price and term; one person all league; contradictory proofs or impossible roster do not mutate save.');
// 权利只有当期休赛期有效；检查本身不自动裁人/吞掉候选。拒绝一次无空间的签约必须零改动。
const {openingRosterIssues,decideUnsignedRookie,publicFreeAgents}=await import('../js/sim/ai-contract-ledger.js');
const frozen=JSON.stringify(r);assert.ok(openingRosterIssues(r,r.seasonNo+1).some(e=>e.code==='pending'&&e.cardId===pending.id));
assert.ok(!decideUnsignedRookie(r,t,pending.id,'sign').ok);assert.equal(JSON.stringify(r),frozen);
assert.ok(decideUnsignedRookie(r,t,pending.id,'release').ok);
assert.ok(publicFreeAgents(r).some(p=>p.id===pending.id));
assert.ok(!openingRosterIssues(r,r.seasonNo+1).some(e=>e.cardId===pending.id));
assert.ok(!decideUnsignedRookie(r,t,pending.id,'release').ok);
console.log('✓ Unsigned rights block season opening until explicitly processed; failed signing has no side effects; release returns exactly once to shared market.');

// 没有“创建时”标记的旧档就算停在首季出征，也不能被当作新档接管。
const legacyLineup=fresh(8);delete legacyLineup.rosterLedgerEnrollment;
raw=JSON.stringify(legacyLineup);assert.equal(enrollNewRosterSave(legacyLineup),false);
assert.ok(!install(legacyLineup).ok);assert.equal(JSON.stringify(legacyLineup),raw);
const damaged=fresh(8);damaged.league.contractLedger={schema:1};
raw=JSON.stringify(damaged);assert.ok(!install(damaged).ok);assert.equal(JSON.stringify(damaged),raw);
const overflow=fresh(8),club=seasonTeams(overflow)[0].id;
overflow.league.aiRosters={[club]:Array.from({length:9},(_,i)=>({
  ...structuredClone(ALL_PLAYERS[i]),id:'generated-'+i,personId:'generated-'+i,price:20,salary:20,contract:2,
  summerTeam:club,summerStart:1,summerEnd:2
}))};
const x=install(overflow);assert.ok(x.ok);assert.ok(x.needsResolution.includes(club));assert.equal(officialRoster(overflow,club).length,9);
assert.equal(officialPayroll(overflow,club).room10,-400);
const migratedCopy=JSON.parse(JSON.stringify(r));assert.deepEqual(officialRoster(migratedCopy,t),JSON.parse(JSON.stringify(officialRoster(r,t))));
console.log('✓ Creation enrollment prevents legacy-lineup takeover; partial schema refused; nine actual contracts and over-cap balance preserved.');
// 读取、签约或释放遇到损坏账本都原地拒绝，不能让页面崩溃，也不把缺账当成可开赛。
for(const damage of [l=>({schema:1}),l=>({...l,ending:[null]}),l=>({...l,pending:{bad:{cardId:'bad'}}}),l=>({...l,released:{bad:null}}),l=>({...l,teams:{...l.teams,[t]:null}})]){
  const bad=JSON.parse(JSON.stringify(r));bad.league.contractLedger=damage(bad.league.contractLedger);
  const frozen=JSON.stringify(bad);
  assert.deepEqual(officialRoster(bad,t),[]);assert.equal(officialPayroll(bad,t),null);
  assert.deepEqual(publicHistoricalMarket(bad),[]);assert.deepEqual(publicFreeAgents(bad),[]);
  assert.deepEqual(openingRosterIssues(bad,bad.seasonNo+1),[{code:'invalid-ledger'}]);
  assert.ok(!reserveUnsignedRookie(bad,t,pending,bad.seasonNo+1).ok);assert.ok(!decideUnsignedRookie(bad,t,pending.id,'release').ok);
  assert.ok(!installRosterLedger(bad,{boundary:'offseason',backup}).ok);assert.equal(JSON.stringify(bad),frozen);
}

// 真实旧制：签约/选秀→换走→换季清本季交易记录→迁移。工资与合同不得消失或重签。
for(const kind of ['fa','rookie']){
  const g=kind==='fa'?summerFixture(10,true):wishlistFixture(10);
  if(kind==='rookie'){advanceLotteryNight(g.offseason,{skip:true});continueLotteryNight(g.offseason);}
  const card=kind==='fa'?g.offseason.fa.find(p=>p.id==='fa1-0'):g.offseason.rookies.find(p=>!p.realRookie);
  const s=signPlayer(g,card,kind==='fa'?{market:true}:{rookie:true,cutId:g.roster.find(p=>!p.locked).id,overCap:true});assert.ok(s.ok,JSON.stringify(s));
  const signed=g.roster.find(p=>p.id===card.id),salary10=signed.price*10,term=signed.contract;
  let executed=null;
  for(const club of seasonTeams(g)){
    const pick=ownedPicks(g,club.id).find(p=>p.year===3&&p.round===2);if(!pick)continue;
    const tx={teamId:club.id,outIds:[card.id],inPickIds:[pick.id]};
    if(evaluateTrade(g,tx).ok){assert.ok(executeTrade(g,tx).done);executed=club.id;break;}
  }
  assert.ok(executed);
  for(const p of [...g.roster])if(g.offseason.expiring.includes(p.id))release(g,p.id);
  while(g.roster.length<8)assert.ok(signPlayer(g,makeWalkOn(g,'SF')).ok);
  startNextSeason(g);assert.equal(g.seasonNo,2);assert.deepEqual(g.trades.history,[]);
  assert.ok(g.league.aiRosters[executed].some(p=>p.id===card.id));
  g.phase='result';
  const proven=structuredClone(g);proven.seasonNo=7;
  assert.ok(proven.tradeJournal?.some(tx=>tx.out?.some(a=>a.id===card.id)),kind+' real durable receipt missing');
  const withReceipt=installRosterLedger(proven,{boundary:'offseason',backup});
  assert.ok(withReceipt.ok,JSON.stringify(withReceipt));const ending=proven.league.contractLedger.ending.find(q=>q.cardId===card.id);
  assert.ok(ending,kind+' proven expired contract must not enter active eight');
  assert.equal(ending.end,2+term-1);assert.equal(ending.salary10,salary10);
  const ambiguous=structuredClone(g);ambiguous.seasonNo=7;
  // Legacy saves before durable transaction receipts cannot infer missing dates.
  delete ambiguous.tradeJournal;
  let text=JSON.stringify(ambiguous),denied=installRosterLedger(ambiguous,{boundary:'offseason',backup});
  assert.ok(!denied.ok);assert.equal(denied.cardId,card.id);assert.equal(JSON.stringify(ambiguous),text);
  const beforeReceipts=structuredClone(g);delete beforeReceipts.tradeJournal;
  const oldMigrated=installRosterLedger(beforeReceipts,{boundary:'offseason',backup});assert.ok(oldMigrated.ok,JSON.stringify(oldMigrated));
  const oldKept=officialRoster(beforeReceipts,executed).find(q=>q.cardId===card.id);
  assert.ok(oldKept,kind+' old signed instance lost');assert.equal(oldKept.salary10,salary10);assert.equal(oldKept.term,term);
  assert.equal(oldKept.start,2);assert.equal(oldKept.end,2+term-1);
  const migrated=installRosterLedger(g,{boundary:'offseason',backup});assert.ok(migrated.ok,JSON.stringify(migrated));
  const kept=officialRoster(g,executed).find(q=>q.cardId===card.id);
  assert.ok(kept,kind+' signed instance lost');assert.equal(kept.salary10,salary10);assert.equal(kept.term,term);
  // A trade receipt proves the remaining term/date, not that the signing began on the transfer date.
  assert.equal(kept.start,null);assert.equal(kept.end,2+term-1);
  assert.ok(!publicFreeAgents(g).some(p=>p.id===card.id));
}
const repeated=fresh(42);assert.ok(install(repeated).ok);
const groups=new Map();
for(const team of Object.values(repeated.league.contractLedger.teams))for(const row of team.rows){const list=groups.get(row.personId)||[];list.push(row);groups.set(row.personId,list);}
const pair=[...groups.values()].find(a=>a.length>1);assert.ok(pair);assert.equal(install(repeated).status,'existing');
pair[0].player.realRookie=true;
(repeated.league.rookieRights||={})[pair[0].personId]={owner:pair[0].teamId,player:structuredClone(pair[0].player)};
const snap=JSON.stringify(repeated);assert.ok(!install(repeated).ok);assert.equal(JSON.stringify(repeated),snap);
console.log('✓ Generated FA + player-drafted virtual rookie survive actual traded cross-season loss of tx log; durable receipt proves expiry (including stale expired contract), unknown dates without proof fail atomically; drafted person never coexists with historical edition.');
