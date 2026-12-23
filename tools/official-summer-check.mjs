import assert from 'node:assert/strict';
import {newRun} from '../js/state.js';import {initLeague,seedContracts,signingQuote,recomputeCap} from '../js/dynasty.js';
import {POOL} from '../js/data/players.js';import {seasonTeams} from '../js/data/teams.js';
import {enrollNewRosterSave,installRosterLedger,publicFreeAgents,officialRoster,officialPayroll} from '../js/sim/ai-contract-ledger.js';
import {enableOfficialMarketLab,officialTransactions,beginOfficialMarketYear,refreshOfficialFreeAgency} from '../js/sim/official-market.js';
import {startBids,settleBids,bidInterest} from '../js/sim/summer-bids.js';
import {makeFreeAgents} from '../js/data/rookies.js';
const r=newRun({seed:10});assert.ok(enrollNewRosterSave(r));r.phase='lineup';r.roster=structuredClone(POOL.slice(-8)).map(p=>({...p,price:p.salary}));
initLeague(r);seedContracts(r);assert.ok(installRosterLedger(r,{boundary:'new'}).ok);assert.ok(enableOfficialMarketLab(r));
r.phase='offseason';r.offseason={seasonNo:1,rookies:[],fa:makeFreeAgents(r,10),signed:[],draft:{complete:true,slots:[],next:0}};
const teams=seasonTeams(r),t=teams[0],rows=r.league.contractLedger.teams[t.id].rows,expiring=rows.find(x=>x.seat===7);
expiring.end=1;expiring.start=1;expiring.term=1;const paid=officialPayroll(r,t.id).salary10;
assert.ok(beginOfficialMarketYear(r).ok);assert.equal(officialPayroll(r,t.id).salary10,paid-expiring.salary10);
assert.ok(officialTransactions(r,2).some(e=>e.kind==='expire'&&e.cardId===expiring.cardId));
const already=JSON.stringify(r);assert.ok(beginOfficialMarketYear(r).ok);assert.equal(JSON.stringify(r),already);
refreshOfficialFreeAgency(r);recomputeCap(r);
assert.ok(r.offseason.fa.every(p=>Number.isFinite(p.age)&&Number.isFinite(p.salary)));
const publicCard=r.offseason.fa.find(p=>p.salary>0&&p.id!==expiring.cardId&&!r.roster.some(q=>(q.personId||q.id)===(p.personId||p.id))),q1=signingQuote(r,publicCard,{market:true,replace:true,overCap:true});
const stale={...publicCard,salary:publicCard.salary+2};const q2=signingQuote(r,stale,{market:true,replace:true,overCap:true});assert.ok(q1.ok&&q2.ok);assert.equal(q1.price,q2.price);
assert.ok(!r.offseason.fa.some(p=>p.id===rows[0].cardId));assert.ok(!signingQuote(r,rows[0].player,{market:true}).ok);
const count=officialRoster(r,t.id).length;assert.ok(startBids(r).ok);assert.equal(count,7);const offers=r.offseason.summerBids.offers;
assert.ok(offers.length);const own=offers.find(o=>o.teamId===t.id);assert.ok(own);assert.equal(officialRoster(r,t.id).length,7);
const state=JSON.stringify(r);assert.equal(bidInterest(r,own.pid).length,1);assert.equal(JSON.stringify(r),state);
const d=JSON.parse(state);assert.ok(enableOfficialMarketLab(d));
const win=settleBids(d,1);assert.ok(win.ok);const q=officialRoster(d,t.id).find(x=>x.cardId===own.pid);
assert.ok(q);assert.deepEqual([q.salary10,q.start,q.end,q.term],[own.price*10,2,3,2]);assert.ok(!publicFreeAgents(d).some(p=>p.id===own.pid));
assert.ok(!d.league.aiRosters?.[t.id]?.some(x=>x.id===q.cardId));const once=JSON.stringify(d);assert.ok(!settleBids(d,1).ok);assert.equal(JSON.stringify(d),once);
assert.ok(settleBids(d,2).ok);assert.ok(officialTransactions(d,2).some(e=>e.kind==='summer-sign'&&e.cardId===q.cardId&&e.salary10===q.salary10));
console.log('✓ One real expiring bench contract actually vacates payroll; shared public FA, two frozen bid rounds, exact winning price/years/seat in official roster, no duplicate legacy signing.');
// Real input: neither the player's fan discount nor directly clicking an old market button controls AI or public turn order.
{
 const {signPlayer,release,resign,renewalPlan}=await import('../js/dynasty.js'),low=structuredClone(r),high=structuredClone(r);
 for(const [x,n] of [[low,0],[high,3000000]]){assert.ok(enableOfficialMarketLab(x));x.social={...(x.social||{}),followers:n};delete x.offseason.summerBids;assert.ok(startBids(x).ok);}
 assert.deepEqual(low.offseason.summerBids.offers,high.offseason.summerBids.offers);
 const x=structuredClone(r);assert.ok(enableOfficialMarketLab(x));delete x.offseason.summerBids;release(x,x.roster[0].id);release(x,x.roster[0].id);
 const pool=x.offseason.fa.filter(p=>!p.walkOn&&p.salary<=x.cap);const before=JSON.stringify(x);
 for(const p of pool.slice(0,2))assert.ok(!signPlayer(x,p,{market:true}).ok);
 assert.equal(JSON.stringify(x),before);
 const my=x.roster[0];x.offseason.expiring=[my.id];my.contract=0;my.resignPrice=11.5;
 const now=JSON.stringify(x);renewalPlan(x,[my.id]);assert.equal(JSON.stringify(x),now);
 assert.ok(resign(x,my.id,3,{overCap:true}).ok);assert.ok(!resign(x,my.id,3,{overCap:true}).ok);
 const events=officialTransactions(x,2).filter(e=>e.kind==='renew'&&e.cardId===my.id);assert.equal(events.length,1);
 assert.deepEqual([events[0].from,events[0].to,events[0].start,events[0].end,events[0].term,events[0].salary10],['me','me',2,4,3,115]);
}
