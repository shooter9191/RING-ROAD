import assert from 'node:assert/strict';
import {newRun,autoLineup,buildSchedule} from '../js/state.js';import {POOL} from '../js/data/players.js';import {findTeam,seasonTeams} from '../js/data/teams.js';
import {seedContracts,initLeague,recomputeCap} from '../js/dynasty.js';import {ensurePickAssets} from '../js/sim/draft-assets.js';import {quickSim} from '../js/screens/season.js';
import {enrollNewRosterSave,installRosterLedger,officialRoster,officialPayroll} from '../js/sim/ai-contract-ledger.js';import {enableOfficialCourtLab} from '../js/sim/official-court.js';
import {enableOfficialMarketLab,officialTransactions} from '../js/sim/official-market.js';import {enableOfficialTradeLab} from '../js/sim/official-trade.js';
import {ensureLeagueRosters,evaluateTrade,executeTrade,offerPlayers,tradeLineupPreview} from '../js/sim/trade-market.js';
function fresh(seed=424242){
 const r=newRun({seed});assert.ok(enrollNewRosterSave(r));r.phase='lineup';r.roster=structuredClone(POOL.slice(-8)).map(p=>({...p,price:p.salary}));initLeague(r);seedContracts(r);r.system='twin-towers';
 assert.ok(installRosterLedger(r,{boundary:'new'}).ok);assert.ok(enableOfficialMarketLab(r));assert.ok(enableOfficialCourtLab(r));assert.ok(enableOfficialTradeLab(r));
 autoLineup(r);buildSchedule(r);ensurePickAssets(r,3);r.phase='season';recomputeCap(r);
 for(let i=0;i<5;i++){const f=r.season.games[i];quickSim(r,findTeam(f.oppId),f);}return r;
}
const r=fresh(),all=seasonTeams(r);assert.deepEqual(Object.values(ensureLeagueRosters(r)).map(x=>x.length),Array(15).fill(8));assert.equal(r.league.aiRosters,undefined);
const fake=POOL[0];assert.deepEqual(offerPlayers(r,{fromId:all[0].id,getIds:[fake.id],getPlayer:fake},'get'),[]);
const assets=r.league.picks.filter(p=>p.owner==='me'&&p.year===2), paid=JSON.stringify(r);
let hit;
for(const t of all){for(const row of officialRoster(r,t.id))for(const p of r.roster){
 const proposal={teamId:t.id,outIds:[p.id],inIds:[row.cardId],outPickIds:assets.map(x=>x.id)};
 const ev=evaluateTrade(r,proposal);if(!hit&&ev.ok)hit={t,row,p,proposal,ev};
}if(hit)break;}
assert.ok(hit);assert.equal(JSON.stringify(r),paid);
const {t,row,p,proposal,ev}=hit;const old=officialPayroll(r,t.id),qagain=tradeLineupPreview(r,ev);assert.equal(JSON.stringify(r),paid);assert.ok(qagain);
const bad={...proposal,inIds:['NOT-OWNED']};assert.ok(!executeTrade(r,bad).done);assert.equal(JSON.stringify(r),paid);
const receipt=executeTrade(r,proposal);assert.ok(receipt.done,receipt.reasons);const moved=r.roster.find(x=>x.id===row.cardId);
assert.deepEqual([moved.price,moved.contract,moved.officialContract.start,moved.officialContract.end],[row.salary10/10,row.end-r.seasonNo+1,row.start,row.end]);
assert.equal(officialPayroll(r,t.id).salary10,old.salary10-row.salary10+Math.round(p.price*10));assert.equal(officialRoster(r,t.id).find(q=>q.cardId===p.id).player.injury,p.injury);
assert.ok(assets.every(x=>r.league.picks.find(y=>y.id===x.id).owner===t.id));assert.equal(r.league.aiRosters,undefined);
assert.equal(officialTransactions(r,1).filter(x=>x.kind==='trade').length,1);const after=JSON.stringify(r);assert.ok(!executeTrade(r,proposal).done);assert.equal(JSON.stringify(r),after);
console.log('✓ Real G5 bilateral transfer: both sides actual salary/years, draft assets, exact 8, detached valuation/preview, rejection zero writes, no legacy pool fallback.');
