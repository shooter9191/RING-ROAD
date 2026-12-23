import assert from 'node:assert/strict';
import {findTeam} from '../js/data/teams.js';
import {quickSim} from '../js/screens/season.js';
import * as B from '../js/screens/bracket.js';
import {teamProfile} from '../js/sim/ratings.js';
globalThis.document??={querySelector:()=>null};
import {newRun,autoLineup} from '../js/state.js';
import {POOL} from '../js/data/players.js';
import {initLeague,seedContracts,canStartSeason,startNextSeason,release,signPlayer} from '../js/dynasty.js';
import {makeWalkOn} from '../js/data/rookies.js';
import {finishDraftOnDeparture} from '../js/sim/draft-assets.js';
import {requestOfficialRoster,enterOfficialSeason,enterOfficialSummer,officialHealth} from '../js/sim/official-activation.js';
import {openingRosterIssues} from '../js/sim/ai-contract-ledger.js';
import {playOfficialMarketRound} from '../js/sim/official-market.js';
import {settlePeerTrades} from '../js/sim/official-peer-trade.js';
const json=x=>JSON.stringify(x);
function ready(seed){
 let r=newRun({seed});assert.ok(requestOfficialRoster(r));r.phase='lineup';r.system='twin-towers';
 r.roster=structuredClone(POOL.slice(-8)).map(p=>({...p,price:p.salary}));autoLineup(r);initLeague(r);seedContracts(r);r=enterOfficialSeason(r).run;
 while(r.phase==='season'){const f=r.season.games[r.season.idx];assert.ok(quickSim(r,findTeam(f.oppId),f).g);}
 while(r.phase==='playoffs'){const i=B.currentSeries(r),g=B.quickPlayoffGame(r,findTeam(i.oppId),i,teamProfile(r));assert.ok(B.settleQuickPlayoffGame(r,g,i));if(r.rewardPending){B.simOthers(r);if(B.advanceRound(r)){r.champion=r.bracket.champion==='me';r.phase='result';break;}B.applyReward(r,'off');}}
 const s=enterOfficialSummer(r);assert.ok(s.ok,s.reason);r=s.run;
 finishDraftOnDeparture(r);for(const p of [...r.roster])if(r.offseason.expiring.includes(p.id))release(r,p.id);
 while(r.roster.length<8)assert.ok(signPlayer(r,makeWalkOn(r,['PG','SG','SF','PF','C'][r.roster.length%5])).ok);
 for(let i=1;i<=20&&openingRosterIssues(r,2).length;i++)assert.ok(playOfficialMarketRound(r,{round:i,pass:true}).ok);
 assert.ok(canStartSeason(r).ok);return r;
}
const r=ready(73), old=structuredClone(r),fixture=structuredClone(r);
const frozen=x=>json([x.roster,x.league.officialCourtSeasons[1],x.social,x.trades,x.league.picks,x.offseason?.draft,x.seed,x.stats,x.career]);
const rows=x=>Object.values(x.league.contractLedger.teams).flatMap(t=>t.rows);
const safe=frozen(r);assert.ok(settlePeerTrades(r));const es=r.league.officialTransactions[2].filter(e=>e.kind==='ai-trade');
assert.ok(es.length>0&&es.length<=2,'S2 seed 73 must have at least one legitimate actual swap');
assert.equal(frozen(r),safe);assert.deepEqual(openingRosterIssues(r,2),[]);
const seen=new Set(),identities=new Set();for(const e of es){
 assert.ok(!seen.has(e.from)&&!seen.has(e.to)&&e.from!==e.to);seen.add(e.from);seen.add(e.to);
 assert.equal(e.source,'ai-offseason');assert.equal(e.phase,'offseason');assert.ok(e.gains10.every(n=>n>=15));
 for(const a of [...e.out,...e.in]){
  assert.ok(!identities.has(a.personId));identities.add(a.personId);
  const b=rows(old).find(q=>q.cardId===a.id),c=rows(r).find(q=>q.cardId===a.id);
  assert.deepEqual({...c,teamId:b.teamId,seat:b.seat},b);assert.equal(a.from,b.teamId);assert.equal(a.to,c.teamId);assert.equal(a.salary10,b.salary10);
  assert.equal(a.term,b.term);assert.equal(a.start,b.start);assert.equal(a.end,b.end);assert.ok(!('subsidy10' in a));
 }
}
const once=json(r);assert.ok(settlePeerTrades(r));assert.equal(json(r),once);
const reloaded=JSON.parse(once);assert.ok(settlePeerTrades(reloaded));assert.equal(json(reloaded),once);
startNextSeason(r);startNextSeason(old);assert.deepEqual(old,r);assert.equal(officialHealth(r),null);
for(const damage of [e=>e.in[0].salary10++,e=>e.from='me',e=>e.out[0].to=e.out[0].from]){
 const b=structuredClone(r);damage(b.league.officialTransactions[2].find(e=>e.kind==='ai-trade'));assert.ok(officialHealth(b));
}
const no=structuredClone(fixture);for(const q of rows(no))q.player.locked=true;
assert.ok(settlePeerTrades(no));assert.equal(no.league.officialTransactions[2].filter(e=>e.kind==='ai-trade').length,0);
const bad=structuredClone(fixture);Object.values(bad.league.contractLedger.teams)[0].rows.pop();const pre=json(bad);
assert.equal(settlePeerTrades(bad),false);assert.equal(json(bad),pre);
console.log('peer trades: real preseason swaps, exact contracts, deterministic reload, immutable previous court, zero valid deals, blocked atomic and damaged facts checks passed');

const only=(a,b)=>{const d=structuredClone(fixture);for(const q of rows(d))if(q.cardId!==a&&q.cardId!==b)q.player.locked=true;return d;};
const [ex,ey]=[es[0].out[0],es[0].in[0]];
// Same team only pays their own price; even a single tenth over vetoes the whole 1:1.
const priced=es.find(e=>e.in[0].salary10!==e.out[0].salary10);assert.ok(priced);
const a=priced.out[0],b=priced.in[0],tight=only(a.id,b.id);
const buyer=tight.league.contractLedger.teams[a.salary10>b.salary10?a.to:b.to];
buyer.limit10=buyer.rows.reduce((n,q)=>n+q.salary10,0)+Math.abs(a.salary10-b.salary10)-1;
const beforePay=json(tight.league.contractLedger);assert.ok(settlePeerTrades(tight));
assert.equal(tight.league.officialSummers[2].peerTrades.count,0);assert.equal(json(tight.league.contractLedger),beforePay);
// Controlled previously signed real rookie: rights follow the existing signed card, draft facts/age never change.
const rr=only(ex.id,ey.id),q=rows(rr).find(c=>c.cardId===ex.id),oldAge=q.player.age;
q.player.personId=q.personId='test-prior-drafted-person';q.player.realRookie=true;
rr.league.officialSummers[2].before.find(t=>t.id===ex.from).players.find(p=>p.cardId===ex.id).personId=q.personId;
rr.league.rookieRights[q.personId]={owner:ex.from,player:structuredClone(q.player)};
const draft=json([rr.league.picks,rr.offseason.draft]);assert.deepEqual(openingRosterIssues(rr,2),[]);
assert.ok(settlePeerTrades(rr));assert.equal(rr.league.rookieRights[q.personId].owner,ex.to);
assert.deepEqual(openingRosterIssues(rr,2),[]);assert.equal(rr.league.rookieRights[q.personId].player.age,oldAge);
assert.equal(json([rr.league.picks,rr.offseason.draft]),draft);
const played=structuredClone(r);let encountered=0;
while(played.phase==='season'){
 const idx=played.season.idx,fx=played.season.games[idx],g=quickSim(played,findTeam(fx.oppId),fx).g;assert.ok(g);
 const ids=played.league.officialCourtSeasons[2].fixtures['r'+idx].identities;
 for(const e of es)for(const a of [...e.out,...e.in]){
  if(a.to===fx.oppId){assert.ok(ids.some(p=>p.cardId===a.id&&p.teamId===a.to));encountered++;}
  if(a.from===fx.oppId)assert.ok(!ids.some(p=>p.cardId===a.id));
 }
}
assert.ok(encountered>0);console.log({encountered,seed:73,actualFirstSummer:es.map(e=>[e.from,e.out[0].cn,e.to,e.in[0].cn,e.gains10])});
// Missing entries cannot be laundered by renumbering the summer marker and shrinking the journal.
const silent=structuredClone(fixture);
for(const [from,to,out,inc] of [[ex.from,ey.from,ex.id,ey.id],[ey.from,ex.from,ey.id,ex.id]]){
 const owner=silent.league.contractLedger.teams[from],other=fixture.league.contractLedger.teams[to].rows.find(q=>q.cardId===inc);
 owner.rows=owner.rows.map(q=>q.cardId===out?{...structuredClone(other),teamId:from,seat:q.seat}:q);
}
assert.deepEqual(openingRosterIssues(silent,2),[],'valid counts, seats, payroll and identities prove this is a missing-receipt case');
const silence=json(silent);assert.ok(officialHealth(silent),'before + receipts must account for current contracts');assert.equal(canStartSeason(silent).ok,false);
assert.equal(settlePeerTrades(silent),false);startNextSeason(silent);assert.equal(json(silent),silence);
const missing=structuredClone(r),m=missing.league.officialSummers[2],l=missing.league.officialTransactions[2];l.splice(m.peerTrades.firstSequence-1,m.peerTrades.count);
m.peerTrades.count=0;m.endSequence=l.length;assert.ok(officialHealth(missing),'erasing the two deals cannot explain actual opening ownership');
delete m.peerTrades;assert.ok(officialHealth(missing),'omitting the new marker cannot impersonate an older save');
// An old unknown start date is not a license to invent the original duration.
// Seed a prior signed contract with a known original term (2) but genuinely unknown start.
function unknown(knowsOriginal){
 const z=only(ex.id,ey.id),row=z.league.contractLedger.teams[ex.from].rows.find(p=>p.cardId===ex.id);row.start=null;
 const f=z.league.officialSummers[2].before.find(t=>t.id===ex.from).players.find(p=>p.cardId===ex.id);
 const o=z.league.officialCourtSeasons[1].opening.teams.find(t=>t.id===ex.from).players.find(p=>p.cardId===ex.id);
 for(const p of [f,o]){p.start=null;if(!knowsOriginal)delete p.term;}
 return z;
}
const dated=unknown(true);startNextSeason(dated);assert.equal(dated.seasonNo,2);assert.equal(officialHealth(dated),null);
const evt=dated.league.officialTransactions[2].find(e=>e.kind==='ai-trade');assert.ok(evt);
assert.equal(evt.out[0].id,ex.id);assert.equal(evt.out[0].start,null);assert.equal(evt.out[0].term,2);
evt.out[0].term=82;assert.ok(officialHealth(dated));
const noProof=unknown(false);startNextSeason(noProof);assert.equal(noProof.seasonNo,2);assert.equal(officialHealth(noProof),null);
assert.equal(noProof.league.officialTransactions[2].filter(e=>e.kind==='ai-trade').length,0,'original start and term both unknown in old snapshot: no peer trade');
