import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {newRun,autoLineup,buildSchedule} from '../js/state.js';
import {POOL} from '../js/data/players.js';
import * as D from '../js/dynasty.js';
import {ensureLeagueRosters,evaluateTrade,executeTrade} from '../js/sim/trade-market.js';
import {makeWalkOn} from '../js/data/rookies.js';

// Actual offseason state; seed the eight existing contracts and old debt, not the forecast or the gate.
export function summer(year=14) {
  const r=newRun({seed:8191});r.seasonNo=year;r.system='twin-towers';
  r.roster=structuredClone(POOL.slice(-8)).map(p=>({...p,price:16,age:24,contract:3}));
  autoLineup(r);D.seedContracts(r);buildSchedule(r);r.phase='result';D.runOffseason(r);
  r.roster.forEach((p,i)=>{p.price=i===0?16.1:16;p.contract=2;});r.baseCap=140;r.taxOwed=28;
  r.offseason.expiring=[];r.offseason.step='ready';r.season.storyCapBonus=4;
  r.social.followers=0;D.recomputeCap(r);return r;
}

if (import.meta.url===pathToFileURL(process.argv[1]).href) {
  const r=summer(),snap=JSON.stringify(r);
  assert.ok(r.cap>0);assert.equal(D.canStartSeason(r).ok,false,'S14 has room today, but payroll 128.1 > tax-adjusted S15 limit 128');
  assert.equal(JSON.stringify(r),snap);D.startNextSeason(r);assert.equal(JSON.stringify(r),snap,'direct call must preserve draft assets and all state');
  assert.deepEqual(D.finalSeasonBudget(r),{limit:128,payroll:128.1,left:-0.1});
  r.cap=999;D.startNextSeason(r);assert.equal(r.seasonNo,14,'stale current space is not authoritative');
  D.recomputeCap(r);const p=r.roster[0],wid=makeWalkOn(r,'PG');
  D.release(r,p.id);assert.equal(D.canStartSeason(r).ok,false,'seven cannot start');
  assert.ok(D.signPlayer(r,wid).ok);assert.ok(D.canStartSeason(r).ok);
  const plan=D.finalSeasonBudget(r);D.startNextSeason(r);assert.equal(r.seasonNo,15);
  assert.equal(r.cap,plan.left);assert.equal(r.lastTax,28);assert.equal(r.taxOwed,0);
  const edge=summer();edge.roster[0].price=16;D.recomputeCap(edge);assert.equal(D.finalSeasonBudget(edge).left,0);
  assert.ok(D.canStartSeason(edge).ok);D.startNextSeason(edge);assert.equal(edge.cap,0);
  const prev=summer(13);assert.ok(D.canStartSeason(prev).ok);D.startNextSeason(prev);assert.equal(prev.seasonNo,14);assert.ok(prev.cap<0);
  const crowded=summer();crowded.roster.push({...makeWalkOn(crowded,'SF'),price:0});assert.equal(D.canStartSeason(crowded).ok,false);
  const exp=summer();exp.roster[0].contract=0;exp.roster[0].price=0;D.recomputeCap(exp);assert.equal(D.canStartSeason(exp).ok,false);
  const heavy=summer();heavy.roster.forEach(p=>p.price=30);D.recomputeCap(heavy);
  const orig=heavy.cap,oldTax=heavy.taxOwed;
  // Real signed free agent. A strictly cheaper replacement is a repair, not a brand-new overdraft.
  const fa=heavy.offseason.fa.find(p=>D.signingPrice(heavy,p)>0&&D.signingPrice(heavy,p)<30);
  const options={market:true,cutId:heavy.roster[0].id};const q=D.signingQuote(heavy,fa,options);
  assert.ok(q.ok && q.left<0&&q.left>orig,'cheaper intermediate replacement must be available');
  assert.ok(D.signPlayer(heavy,fa,options).ok);assert.equal(heavy.taxOwed,oldTax);assert.equal(heavy.cap,q.left);
  assert.equal(D.canStartSeason(heavy).ok,false);
  const rosters=ensureLeagueRosters(heavy);let deal;
  search:for(const [teamId,opp] of Object.entries(rosters))for(const take of opp)for(const give of heavy.roster) {
    const z={teamId,outIds:[give.id],inIds:[take.id],outPickIds:(heavy.league.picks||[]).filter(p=>p.owner==='me'&&p.year===15).slice(0,3).map(p=>p.id)};
    const quote=evaluateTrade(heavy,z);
    if(quote.accepted&&quote.left<0&&quote.left>heavy.cap&&!quote.reasons.some(r=>r!=='换完后会超过工资帽')) {deal=z;break search;}
  }
  assert.ok(deal);const prior=heavy.cap;assert.ok(executeTrade(heavy,deal).done);assert.ok(heavy.cap>prior&&heavy.cap<0);assert.equal(heavy.taxOwed,oldTax);
  const finished=summer(15);const pre=JSON.stringify(finished);
  assert.deepEqual(finished.offseason.rookies,[]);assert.deepEqual(finished.offseason.fa,[]);assert.equal(finished.offseason.draft,undefined);
  assert.ok(!D.signPlayer(finished,fa,{overCap:true}).ok);assert.ok(!D.resign(finished,finished.roster[0].id,3,{overCap:true}).ok);
  assert.ok(!executeTrade(finished,deal).done);D.startNextSeason(finished);assert.equal(JSON.stringify(finished),pre);
  const score=D.dynastyScore(finished);assert.equal(D.endDynasty(finished).score,score);assert.equal(finished.seasonNo,15);
  console.log('✓ Final-season real tax forecast, last tenth, direct refusal without writes, manual repair, prior years & existing finale.');
}
