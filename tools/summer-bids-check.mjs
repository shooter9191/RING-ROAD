import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {wishlistFixture} from './draft-wishlist-check.mjs';
import {runOffseason,activePool,release,recomputeCap,canStartSeason,startNextSeason,signPlayer,signingPrice} from '../js/dynasty.js';
import {finishDraftOnDeparture} from '../js/sim/draft-assets.js';
import {canJoinBids,startBids,bidQuote,placeBid,settleBids,bidInterest} from '../js/sim/summer-bids.js';
import {summerSeats,ageSummerContracts} from '../js/sim/summer-contracts.js';
import {makeOpponent,createGame,simulateFull} from '../js/sim/engine.js';
import {seasonTeams} from '../js/data/teams.js';
import {teamProfile} from '../js/sim/ratings.js';
import {makeWalkOn} from '../js/data/rookies.js';
import {evaluateTrade,executeTrade} from '../js/sim/trade-market.js';
import {buyoutCandidates} from '../js/screens/trade.js';
export function summerFixture(seed=10,short=false) {
  const r=wishlistFixture(seed); finishDraftOnDeparture(r);r.offseason.step='fill';
  if(short) release(r,r.roster.find(p=>!p.locked).id);
  return r;
}
function ensureNext(r) {
  for (const p of [...r.roster]) if(r.offseason.expiring.includes(p.id)) release(r,p.id);
  while (r.roster.length<8) assert.ok(signPlayer(r,makeWalkOn(r,'SF')).ok);
  assert.ok(canStartSeason(r).ok);startNextSeason(r);
}
function play(r,teamId,id) {
  const t=seasonTeams(r).find(x=>x.id===teamId);
  const opp=makeOpponent(t,activePool(r,t.id),702);
  const player=opp.players.find(x=>x.sourceId===id); assert.ok(player,'AI换人必须实际可见');
  const game=createGame({run:r,profile:teamProfile(r),opponent:opp,seed:988,home:true});
  simulateFull(game); return game.box[player.id].sec;
}
function checks(){
  const z=summerFixture(), control=JSON.stringify(z);assert.ok(canJoinBids(z));assert.equal(JSON.stringify(z),control);
  for (const patch of [{mode:'free'},{seasonFormat:'expanded15'},{seasonFormat:'rescue15'},
    {period:{type:'daily'}},{challenge:{id:'chain-cap'}},{singleSeason:true},{seasonNo:15}]) {
    const r={...structuredClone(z),...patch},before=JSON.stringify(r);
    assert.ok(!startBids(r).ok);assert.equal(JSON.stringify(r),before);
  }
  let competing=0, recorded=0;
  for(let seed=1;seed<=36;seed++){
    const r=summerFixture(seed,true), team=structuredClone(r.roster);assert.ok(startBids(r).ok);
    const cap=r.cap,p=r.offseason.fa.find(x=>bidInterest(r,x.id).some(o=>o.price>signingPrice(r,x)));
    if(!p)continue;
    competing++;
    let q=bidQuote(r,p.id), m=r.offseason.summerBids;
    assert.ok(q.ok);assert.ok(placeBid(r,p.id).ok);assert.equal(r.cap,cap-q.price);
    assert.equal(recomputeCap(r),cap-q.price);assert.deepEqual(r.roster,team);
    assert.ok(!placeBid(r,p.id).ok);assert.ok(!signPlayer(r,p,{market:true}).ok);assert.ok(!canStartSeason(r).ok);
    const twin=JSON.parse(JSON.stringify(r)); assert.ok(settleBids(twin,1).ok);
    const res=settleBids(r,1);assert.ok(res.ok);assert.equal(res.log.outcome,'outbid');
    assert.equal(r.cap,cap);assert.deepEqual(r.roster,team);assert.deepEqual(JSON.parse(JSON.stringify(r)),JSON.parse(JSON.stringify(twin)));
    assert.ok(!settleBids(r,1).ok);
    for(const w of res.log.winners){
      const c=r.league.aiRosters[w.teamId].find(x=>x.id===w.pid);
      assert.ok(c && w.price===c.price && c.salary===w.price && c.contract===2);
      assert.equal(Object.values(r.league.aiRosters).flat().filter(x=>x.id===w.pid).length,1);
      assert.ok(!r.offseason.fa.some(x=>x.id===w.pid));assert.ok(!buyoutCandidates(r).some(x=>x.id===w.pid));
    }
    assert.ok(settleBids(r,2).ok);assert.ok(!settleBids(r,2).ok);
    ensureNext(r);const w=res.log.winners.find(x=>x.pid===p.id);
    const own=r.league.aiRosters[w.teamId].find(x=>x.id===p.id);
    assert.ok(summerSeats(r,w.teamId).some(x=>x.id===p.id));recorded+=play(r,w.teamId,p.id);
    const xfer=structuredClone(r);xfer.league.aiRosters[w.teamId]=xfer.league.aiRosters[w.teamId].filter(x=>x.id!==p.id);
    xfer.roster.push({...own,traded:true});assert.ok(!activePool(xfer,w.teamId).some(x=>x.id===p.id));
    ageSummerContracts(r);assert.equal(own.contract,1);ageSummerContracts(r);assert.equal(own.contract,1);
    r.seasonNo++;ageSummerContracts(r);assert.ok(!r.league.aiRosters[w.teamId].some(x=>x.id===p.id));
  }
  // 确定例：同一开局争头号射手/先拿保底，均走真实报价结算而非改球队名单。
  assert.ok(recorded>0,'轮换不能只是名单展示');
  const a=summerFixture(),b=structuredClone(a);[a,b].forEach(startBids);
  const shooter='fa1-6',safe='fa1-0',cut=a.roster[0].id;
  assert.ok(bidInterest(a,shooter).length && bidInterest(a,safe).length);
  assert.ok(placeBid(a,shooter,0,cut).ok);assert.ok(placeBid(b,safe,3,cut).ok);
  assert.ok(a.roster.some(p=>p.id===cut) && b.roster.some(p=>p.id===cut));
  const ra=settleBids(a,1).log,rb=settleBids(b,1).log;
  assert.equal(ra.outcome,'outbid');assert.ok(ra.winners.some(p=>p.pid===safe && p.teamId!=='me'));
  assert.ok(a.roster.some(p=>p.id===cut));assert.equal(rb.outcome,'signed');
  assert.ok(b.roster.some(x=>x.id===safe));assert.ok(!b.roster.some(x=>x.id===cut));assert.equal(b.roster.length,8);
  assert.ok(!b.offseason.fa.some(x=>x.id===safe));const entry=b.roster.find(x=>x.id===safe);
  assert.equal(entry.price,signingPrice(b,entry)+3);assert.equal(entry.contract,2);
  const bought=summerFixture();startBids(bought);const first=settleBids(bought,1).log.winners.find(w=>w.pid===safe);
  const tx=bought.roster.map(p=>({teamId:first.teamId,outIds:[p.id],inIds:[safe]})).find(x=>{const q=evaluateTrade(bought,x);return q.ok&&q.accepted;});
  assert.ok(tx && executeTrade(bought,tx).done);settleBids(bought,2);ensureNext(bought);
  assert.ok(bought.roster.some(p=>p.id===safe) && !activePool(bought,first.teamId).some(p=>p.id===safe));
  assert.ok(!Object.values(bought.league.aiRosters).flat().some(p=>p.id===safe));
  console.log('✓ 36组同种子，'+competing+'组竞价失败后不扣薪不裁人；读档结果逐字段相同；AI买入者共实际出场'+Math.round(recorded/60)+'分钟。种子10：争洛伦佐·布鲁克斯错失韦斯利·卡特/先报卡特则成功。');
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)checks();
