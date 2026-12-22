// 第二批联调：同一份真实盲选存档，从签约、开赛和快进中止，一直带到已确认的休赛期换人。
import assert from 'node:assert/strict';
import { ALL_PLAYERS } from '../js/data/player-editions.js';
import { findTeam } from '../js/data/teams.js';
import { autoLineup, buildSchedule, dealHand, loadState, newRun, pickCard, saveState } from '../js/state.js';
import { initLeague, recomputeCap, runOffseason, seedContracts, signPlayer } from '../js/dynasty.js';
import { fastForwardResponsive, quickSim } from '../js/screens/season.js';
import { advanceRound, currentSeries, ensureBracket, quickPlayoffGame, settleQuickPlayoffGame, simOthers } from '../js/screens/bracket.js';
import { teamProfile } from '../js/sim/ratings.js';
import { selectGoal } from '../js/sim/season-goals.js';
import { resolveStory, seasonStory } from '../js/sim/season-stories.js';
import { activePledge, signPledge } from '../js/sim/dynasty-pledges.js';
import { signedReceipts } from '../js/sim/signing-receipts.js';
import { freeAgentResults } from '../js/ui/offseason-market.js';
import { marketFixture } from './pick-value-and-free-market-check.mjs';
const data = new Map();
globalThis.localStorage = { getItem:k=>data.get(k)??null, setItem:(k,v)=>data.set(k,String(v)), removeItem:k=>data.delete(k) };
const r = newRun({seed: 3}); r.phase='draft'; r.system='twin-towers';
dealHand(r, ALL_PLAYERS);
for (let i=0;i<8;i++) {
  const index=r.draft.hand.map((card,j)=>({card,j})).sort((a,b)=>a.card.price-b.card.price)[0].j;
  assert.ok(pickCard(r, ALL_PLAYERS, index).ok);
}
r.revealDone=true; r.phase='season'; autoLineup(r); initLeague(r); seedContracts(r); buildSchedule(r);
const receipts=structuredClone(signedReceipts(r)), pid=r.roster[0].id;
assert.equal(receipts.length,8); assert.equal(receipts[0].pid,pid);
assert.ok(signPledge(r,'founder',pid,15)); assert.ok(selectGoal(r,'attack'));
r.coreRotation={mode:'stagger',ids:r.lineup.starters.slice(0,2)};assert.ok(saveState(r));
function readStory(run) {
  const story=seasonStory(run);if(!story)return false;
  const {key,id,idx,seasonNo}=story;run.storyPending={key,id,idx,seasonNo};
  assert.ok(resolveStory(run,story,story.options[0].key));return true;
}
const turn=()=>Promise.resolve();
const first=await fastForwardResponsive(r,undefined,{yieldTurn:turn});
assert.equal(first.played,1);assert.equal(first.stop,'story');assert.equal(r.season.idx,1);
assert.ok(readStory(r));assert.ok(saveState(r));
const reference=structuredClone(r), fixture=reference.season.games[1];
const manual=quickSim(reference,findTeam(fixture.oppId),fixture);
assert.ok(manual.g.coreRotation?.solo>0);assert.equal(manual.g.coreRotation.none,0);
const abort=new AbortController();
const stopped=await fastForwardResponsive(r,undefined,{yieldTurn:turn,signal:abort.signal,progress:({played})=>{if(played===1)abort.abort();}});
assert.deepEqual([stopped.played,stopped.stop],[1,'cancelled']);
const restored=loadState();assert.equal(restored.season.idx,2);assert.equal(restored.season.games[2].result,null);
assert.deepEqual(restored.season.games[1].result,fixture.result);
assert.deepEqual(restored.stats.players,reference.stats.players);
assert.deepEqual(restored.coreRotation,r.coreRotation);assert.equal(activePledge(restored).pid,pid);
assert.deepEqual(signedReceipts(restored),receipts);
while(restored.phase==='season') {
  readStory(restored);
  const f=restored.season.games[restored.season.idx];assert.ok(quickSim(restored,findTeam(f.oppId),f).g);
}
for(let guard=0;restored.phase==='playoffs'&&guard<24;guard++) {
  ensureBracket(restored);const info=currentSeries(restored);
  if(!info){simOthers(restored);advanceRound(restored);continue;}
  const g=quickPlayoffGame(restored,findTeam(info.oppId),info,teamProfile(restored));assert.ok(settleQuickPlayoffGame(restored,g,info));
}
assert.equal(restored.phase,'result');assert.notEqual(restored.champion,true);
const off=runOffseason(restored);assert.equal(activePledge(restored).pid,pid);assert.equal(restored.roster.length,8);
// 市场只固定价格输入：七号是副位 PG，换下五百万合同时刚好够签；未提交前合同和承诺都不变。
const sample=marketFixture('fill').run;
off.fa=structuredClone(sample.offseason.fa);off.step='fill';
restored.roster.forEach((p,i)=>{p.price=sample.roster[i].price;p.contract=2;});
recomputeCap(restored);restored.roster.at(-1).price+=restored.cap-2;recomputeCap(restored);
assert.equal(restored.cap,2);
const original=structuredClone(restored);const found=freeAgentResults(restored,{position:'PG',affordable:true,cutId:pid});
assert.deepEqual(found.players.map(p=>p.id),['ops-fa-6']);assert.deepEqual(restored,original);
const chosen=found.players.find(p=>p.id==='ops-fa-6');
assert.ok(signPlayer(restored,chosen,{market:true,cutId:pid}).ok);
assert.equal(restored.roster.length,8);assert.equal(restored.cap,0);assert.equal(restored.pledges[0].status,'missed');assert.equal(restored.pledges[0].reason,'球员离队');
assert.deepEqual(signedReceipts(restored),receipts);
assert.ok(saveState(restored));assert.deepEqual(loadState().pledges,restored.pledges);
console.log('✓ 同一盲选档：八张小票 → 元老承诺、双核+快进和手动同账 → 场间停止后读档无多算 → 市场试算不毁约，确认替换才记离队，原小票仍在');
