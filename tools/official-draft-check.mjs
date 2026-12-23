import assert from 'node:assert/strict';
import {newRun} from '../js/state.js';
import {POOL} from '../js/data/players.js';
import {ALL_PLAYERS,personIdOf} from '../js/data/player-editions.js';
import {seasonTeams} from '../js/data/teams.js';
import {seedContracts,initLeague} from '../js/dynasty.js';
import {makeWalkOn} from '../js/data/rookies.js';
import {advanceDraft} from '../js/sim/draft-assets.js';
import {enableOfficialMarketLab,decideOfficialDraftRight,officialTransactions} from '../js/sim/official-market.js';
import {enrollNewRosterSave,installRosterLedger,officialRoster,officialPayroll,publicFreeAgents,openingRosterIssues} from '../js/sim/ai-contract-ledger.js';
const r=newRun({seed:18326});assert.ok(enrollNewRosterSave(r));r.phase='lineup';r.roster=structuredClone(POOL.slice(-8)).map(p=>({...p,price:p.salary}));
initLeague(r);seedContracts(r);assert.ok(installRosterLedger(r,{boundary:'new'}).ok);assert.ok(enableOfficialMarketLab(r));r.phase='offseason';
const teams=seasonTeams(r), owner=teams[0].id, people=new Set([...r.roster,...teams.flatMap(t=>officialRoster(r,t.id).map(q=>q.player))].map(personIdOf));
const real={...structuredClone(ALL_PLAYERS.find(p=>p.edition?.kind==='rookie'&&!people.has(personIdOf(p)))),realRookie:true,rookie:true};
const virtual={...makeWalkOn(r,'C'),id:'r2-42',cn:'虚拟新秀',rookie:true,walkOn:false,salary:5,fa:false};
for(const [no,p] of [[1,real],[2,virtual]]){
 const pick={id:'d2-'+no,owner,round:no,year:2,orig:owner};r.league.picks=[pick];
 const off=r.offseason={seasonNo:1,rookies:[p],fa:[],draft:{year:2,next:0,log:[],picks:[],slots:[{assetId:pick.id,owner,orig:owner,round:no}]}};
 const payroll=officialPayroll(r,owner);advanceDraft(r,off);assert.equal(off.draft.log[0].playerId,p.id);assert.equal(r.league.picks.length,0);assert.equal(r.league.contractLedger.pending[p.id].teamId,owner);
 assert.deepEqual(officialPayroll(r,owner),payroll);assert.ok(!publicFreeAgents(r).some(x=>x.id===p.id));
 assert.equal(officialTransactions(r,2).filter(x=>x.cardId===p.id&&x.kind==='draft').length,1);
 const replay=JSON.stringify(r);advanceDraft(r,off);assert.equal(JSON.stringify(r),replay);
}
assert.ok(openingRosterIssues(r,2).some(x=>x.code==='pending'));const d=JSON.parse(JSON.stringify(r));assert.ok(enableOfficialMarketLab(d));
const raw=JSON.stringify(d);assert.ok(!decideOfficialDraftRight(d,owner,real.id,'sign').ok);assert.equal(JSON.stringify(d),raw);
assert.ok(decideOfficialDraftRight(d,owner,real.id,'release').ok);assert.equal(d.league.rookieRights[personIdOf(real)].owner,'fa');assert.ok(publicFreeAgents(d).some(x=>x.id===real.id));
const t=d.league.contractLedger.teams[owner];t.rows=t.rows.filter(q=>q.seat!==7);t.limit10+=300;
assert.ok(decideOfficialDraftRight(d,owner,virtual.id,'sign').ok);const q=officialRoster(d,owner).find(q=>q.cardId===virtual.id);
assert.deepEqual([q.start,q.end,q.salary10],[2,4,35]);assert.deepEqual(officialTransactions(d,2).filter(e=>e.cardId===virtual.id).map(e=>e.kind),['draft','sign']);
console.log('✓ Genuine AI draft consumption: full teams reserve real and virtual rights at zero payroll; reload, release real, sign virtual at real rookie terms, immutable season receipts.');
{
 const {signPlayer,recomputeCap}=await import('../js/dynasty.js'),x=JSON.parse(JSON.stringify(r)),club=teams[1].id;assert.ok(enableOfficialMarketLab(x));recomputeCap(x);
 const my=makeWalkOn(x,'SF');Object.assign(my,{id:'draft-human',rookie:true,walkOn:false,salary:2});
 const conflict=structuredClone(x.league.contractLedger.teams[club].rows[1].player),legal={...my,id:'ai-next'};
 x.league.picks=['me',club,club].map((owner,i)=>({year:2,id:'signed-'+i,owner,orig:owner,round:i===2?2:1}));
 x.offseason={seasonNo:1,signed:[],expiring:[],fa:[],rookies:[my,legal,conflict],draft:{year:2,next:0,log:[],picks:[],complete:false,slots:x.league.picks.map(p=>({...p,assetId:p.id}))}};
 const before=JSON.stringify(x);let result;try{result=signPlayer(x,my,{rookie:true,cutId:x.roster[0].id,overCap:true});}catch{result={ok:false};}
 assert.ok(!result.ok);assert.equal(JSON.stringify(x),before);
}
