// Generate two genuine, approved bilateral trades from the same complete S1 result. No contract or cap edits.
import {readFileSync,writeFileSync} from 'node:fs';import assert from 'node:assert/strict';
import {enterOfficialSummer} from '../js/sim/official-activation.js';
import {finishDraftOnDeparture} from '../js/sim/draft-assets.js';import {release,signPlayer} from '../js/dynasty.js';
import {makeWalkOn} from '../js/data/rookies.js';import {evaluateTrade,executeTrade} from '../js/sim/trade-market.js';
import {openingRosterIssues} from '../js/sim/ai-contract-ledger.js';import {playOfficialMarketRound} from '../js/sim/official-market.js';
const root=process.env.FIXTURE_DIR;assert.ok(root);
const r=enterOfficialSummer(JSON.parse(readFileSync(root+'/result1.json'))).run;finishDraftOnDeparture(r);
for(const p of [...r.roster])if(r.offseason.expiring.includes(p.id))release(r,p.id);
while(r.roster.length<8)assert.ok(signPlayer(r,makeWalkOn(r,'PG')).ok);
for(let round=1;openingRosterIssues(r,2).length&&round<16;round++)assert.ok(playOfficialMarketRound(r,{round,pass:true}).ok);
for(const dir of [1,-1]){
 const x=structuredClone(r),picks=x.league.picks.filter(q=>q.year===3&&q.owner==='me').map(q=>q.id);let hit;
 seek:for(const t of Object.values(x.league.contractLedger.teams)) for(const a of x.roster)for(const u of t.rows)for(const v of dir===1?t.rows.filter(z=>z!==u):x.roster.filter(z=>z!==a)){
  const z={teamId:t.id,outIds:dir===1?[a.id]:[a.id,v.id],inIds:dir===1?[u.cardId,v.cardId]:[u.cardId],outPickIds:picks};
  const q=evaluateTrade(x,z);if(q.ok&&q.accepted){hit=z;break seek;}
 }
 assert.ok(hit,'no legal offer '+dir);assert.ok(executeTrade(x,hit).done);x.offseason.step='fill';
 assert.equal(x.roster.length,8+dir);assert.equal(x.league.contractLedger.teams[hit.teamId].rows.length,8-dir);
 writeFileSync(root+'/summer'+dir+'.json',JSON.stringify(x));console.log('summer',dir,hit);
}
