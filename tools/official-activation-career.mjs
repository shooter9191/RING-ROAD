import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {newRun,autoLineup} from '../js/state.js';
import {POOL} from '../js/data/players.js';
import {initLeague,seedContracts,runOffseason,recomputeCap,canStartSeason,startNextSeason,release,signPlayer} from '../js/dynasty.js';
import {quickSim} from '../js/screens/season.js';import * as B from '../js/screens/bracket.js';
import {teamProfile} from '../js/sim/ratings.js';import {findTeam} from '../js/data/teams.js';
import {freeAgentResults} from '../js/ui/offseason-market.js';
import {signingPrice,signingQuote} from '../js/dynasty.js';
import {positionsOf} from '../js/sim/ratings.js';
import {makeWalkOn} from '../js/data/rookies.js';import {finishDraftOnDeparture} from '../js/sim/draft-assets.js';
import {playOfficialMarketRound,officialTransactions} from '../js/sim/official-market.js';
import {openingRosterIssues} from '../js/sim/ai-contract-ledger.js';
import {requestOfficialRoster,enterOfficialSeason,enterOfficialSummer,officialHealth} from '../js/sim/official-activation.js';
import {allowsOnlineForFormat} from '../js/sim/season-format.js';import {uploadRow,reupload} from '../js/ui/recover.js';
globalThis.document??={querySelector:()=>null}; // Headless test only: no injury-healed toast host.
const seed=Number(process.env.CAREER_SEED||73),distribution=[],wins=[],hashes=[];const long=process.env.UNIFIED15==='1';let r=newRun({seed,...(long&&{seasonFormat:'unified15'})});assert.ok(requestOfficialRoster(r));r.phase='lineup';r.system='twin-towers';
r.roster=structuredClone(POOL.slice(-8)).map(p=>({...p,price:p.salary}));initLeague(r);seedContracts(r);autoLineup(r);r=enterOfficialSeason(r).run;
let regular=0,playoff=0,round=0,maxChars=0,finalPlayoff=0;const contend=process.argv.includes('--contender');
for(let y=1;y<=15;y++){
 r=JSON.parse(JSON.stringify(r));assert.equal(officialHealth(r),null);assert.equal(allowsOnlineForFormat(r),long);
 while(r.phase==='season'){const f=r.season.games[r.season.idx];assert.ok(quickSim(r,findTeam(f.oppId),f).g);regular++;}
 while(r.phase==='playoffs'){const i=B.currentSeries(r),g=B.quickPlayoffGame(r,findTeam(i.oppId),i,teamProfile(r));assert.ok(B.settleQuickPlayoffGame(r,g,i));playoff++;if(y===15)finalPlayoff++;if(r.rewardPending){B.simOthers(r);if(B.advanceRound(r)){r.champion=r.bracket.champion==='me';r.phase='result';break;}B.applyReward(r,'off');}}
 wins.push(r.season.record.w);hashes.push(createHash('sha256').update(JSON.stringify(r.season.games.map(g=>g.result))).digest('hex').slice(0,12));
 const rounds=JSON.stringify(r.league.officialCourtSeasons[y].rounds),stats=JSON.stringify(r.stats);
 if(process.env.FIXTURE_DIR&&[1,15].includes(y))writeFileSync(process.env.FIXTURE_DIR+'/result'+y+'.json',JSON.stringify(r));
 const result=enterOfficialSummer(r);assert.ok(result.ok,'S'+y+' '+result.reason);r=result.run;
 assert.equal(JSON.stringify(r.league.officialCourtSeasons[y].rounds),rounds);assert.equal(JSON.stringify(r.stats),stats);
 assert.equal(r.career.seasons,y);assert.equal(r.history.at(-1).seasonNo,y);
 if(y===15)break;
 const record=r.league.officialSummers[y+1];assert.equal(record.before.length,15);assert.equal(record.endSequence,null);assert.equal(record.after,null);
 finishDraftOnDeparture(r);for(const p of [...r.roster])if(r.offseason.expiring.includes(p.id))release(r,p.id);
 while(r.roster.length<8)assert.ok(signPlayer(r,makeWalkOn(r,['PG','SG','SF','PF','C'][r.roster.length%5])).ok);
 if(contend&&y===14){
   // Real user actions, not an edited fixture: use the actual public market to build an affordable S15 contender.
   for(const pos of ['PG','SG','SF','PF','C','PG','SF','C']){
     const cut=r.roster.filter(x=>!x.locked).sort((a,b)=>a.overall-b.overall)[0];if(!cut)break;
     const available=freeAgentResults(r,{all:true}).players.filter(p=>positionsOf(p).includes(pos)&&p.overall>cut.overall+1&&signingPrice(r,p)<=Math.max(12,r.cap/Math.max(1,r.roster.filter(q=>q.overall<75).length))+cut.price)
       .sort((a,b)=>b.overall-a.overall||a.id.localeCompare(b.id));
     const p=available.find(p=>signingQuote(r,p,{market:true,cutId:cut.id}).ok);if(!p)continue;
     const q=playOfficialMarketRound(r,{round:(r.offseason.publicRound||0)+1,playerId:p.id,cutId:cut.id});assert.ok(q.ok,q.reason);round++;
   }
   autoLineup(r);console.log('S15 signings',r.roster.map(p=>[p.cn,p.overall,p.price]));
 }
 for(let n=(r.offseason.publicRound||0)+1;openingRosterIssues(r,y+1).length&&n<=20;n++){const q=playOfficialMarketRound(r,{round:n,pass:true});assert.ok(q.ok,'S'+y+' R'+n+' '+q.reason);round++;}
 assert.ok(canStartSeason(r).ok,canStartSeason(r).msg);startNextSeason(r);assert.equal(r.seasonNo,y+1);
 const finished=r.league.officialSummers[y+1];assert.equal(finished.endSequence,officialTransactions(r,y+1).length);assert.equal(finished.after.length,15);maxChars=Math.max(maxChars,JSON.stringify(r).length);
 const swaps=officialTransactions(r,y+1).filter(e=>e.kind==='ai-trade');
 distribution.push(swaps.length);
 assert.ok(swaps.length<=2);assert.deepEqual(openingRosterIssues(r,y+1),[]);
 for(const e of swaps)for(const a of [...e.out,...e.in]){
  const pre=record.before.find(t=>t.id===a.from).players.find(p=>p.cardId===a.id);
  const post=finished.after.find(t=>t.id===a.to).players.find(p=>p.cardId===a.id);
  for(const k of ['personId','salary10','start','end'])assert.equal(pre[k],post[k]);
  const q=r.league.contractLedger.teams[a.to].rows.find(row=>row.cardId===a.id);
  assert.equal(a.term,q.term);if(q.player.realRookie)assert.equal(r.league.rookieRights[q.personId].owner,a.to);
 }

}
assert.equal(r.phase,'legacy');assert.equal(r.legacy.seasons,15);assert.equal(r.history.length,15);
assert.equal(Object.keys(r.league.officialSummers).length,14);assert.equal(r.league.officialTransactions[16],undefined);
if(contend)assert.ok(finalPlayoff>0,'actual contender must qualify for S15 playoffs');
assert.equal(regular,long?225:150);assert.equal(allowsOnlineForFormat(uploadRow(r)),long);if(!long)assert.equal((await reupload(uploadRow(r))).ok,false);
const repeat=JSON.stringify(r);runOffseason(r);assert.equal(JSON.stringify(r),repeat);
console.log(JSON.stringify({seed,distribution,wins,hashes,seasons:15,regular,playoff,publicRounds:round,offseasons:14,maxChars,finalPlayoff,rankingWrites:0}));
