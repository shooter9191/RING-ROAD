import assert from 'node:assert/strict';
import { newRun, autoLineup, buildSchedule, simulateStandings, reserveSaveSlot, saveState, loadState } from '../js/state.js';
import { POOL } from '../js/data/players.js';
import { ALL_BY_ID, personIdOf } from '../js/data/player-editions.js';
import { seasonTeams } from '../js/data/teams.js';
import { seedContracts, initLeague, runOffseason, signPlayer, startNextSeason, recomputeCap } from '../js/dynasty.js';
import { ensurePickAssets, draftOrder, userDraftSlot, advanceLotteryNight, advanceDraft } from '../js/sim/draft-assets.js';
import { ensureLeagueRosters, ownedPicks, evaluateTrade, executeTrade } from '../js/sim/trade-market.js';
import { draftFollowups, settleDraftFollowups } from '../js/sim/draft-followups.js';
import { marketStarFreeAgents } from '../js/sim/social.js';
import { removeFromTradeRosters } from '../js/sim/player-ownership.js';
import { setRookieRights } from '../js/sim/real-rookie-draft.js';

function fixture(seed = 2468, season = 1, champion = true) {
  const r = newRun({ seed });
  r.roster = POOL.slice(-8).map((p) => ({ ...p, r: { ...p.r }, price: p.salary }));
  r.seasonNo = season;
  r.phase = 'season'; r.season.idx = 10; r.season.record = { w: 10, l: 0 };
  autoLineup(r); buildSchedule(r); seedContracts(r);
  r.champion = champion; r.season.standings = simulateStandings(r);
  return r;
}

// 使用真实存档入口，存储后端独立且只存在于测试进程；绝不触碰玩家存档。
function roundtrip(run) {
  const previous = globalThis.localStorage;
  const store = new Map();
  globalThis.localStorage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  };
  try {
    assert.ok(reserveSaveSlot(run));
    assert.ok(saveState(run));
    return loadState();
  } finally {
    if (previous === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previous;
  }
}

const tests = {
  expiry() {
    // Real two-step transaction: a previously expiring card returns under a new 3-year contract.
    const r = newRun({seed:424242});
    r.system = 'twin-towers';
    r.roster = POOL.slice(0,8).map(p=>({...p,r:{...p.r},price:5,age:24,contract:1}));
    seedContracts(r);autoLineup(r);buildSchedule(r);recomputeCap(r);
    r.season.idx=10;r.season.record={w:7,l:3};r.season.seed=1;r.phase='result';r.champion=false;
    const off=runOffseason(r);
    assert.ok(off.expiring.includes('p008') && off.expiring.includes('p001'));
    const teamId='ch1985';
    const pick=ownedPicks(r,teamId).find(p=>evaluateTrade(r,{teamId,outIds:['p008'],inPickIds:[p.id]}).ok);
    assert.ok(pick);
    assert.ok(executeTrade(r,{teamId,outIds:['p008'],inPickIds:[pick.id]}).done);
    assert.ok(!off.expiring.includes('p008'),'departure removes obsolete renewal requirement');
    assert.ok(executeTrade(r,{teamId,outIds:['p005'],inIds:['p008']}).done);
    const returned=r.roster.find(p=>p.id==='p008');
    assert.equal(returned.contract,3);
    assert.ok(!off.expiring.includes(returned.id));
    assert.ok(!off.expiring.includes('p005'));
    assert.ok(off.expiring.includes('p001'),'unrelated genuine expiring contract stays pending');
    // Old saves may already hold an expired-list ID for a departed player. A new FA contract clears it.
    off.expiring.push('p005');
    const former=POOL.find(p=>p.id==='p005');
    runOffseason(r).fa.push({...former,fa:true,age:25});
    assert.ok(signPlayer(r,off.fa.find(p=>p.id==='p005'),{overCap:true}).ok);
    assert.equal(r.roster.find(p=>p.id==='p005').contract,2);
    assert.ok(!off.expiring.includes('p005'),'a new signing replaces stale expiry');
    assert.ok(off.expiring.includes('p001'));
    // A tracked real rookie from an AI team retains an actual expired contract: it still needs renewal.
    const candidate = Object.values(ALL_BY_ID).find(p=>p.edition?.kind==='rookie' && p.salary<=6 &&
      !r.roster.some(q=>personIdOf(q)===personIdOf(p)));
    assert.ok(candidate);
    setRookieRights(r,{...candidate,realRookie:true,contract:0,age:22,price:1},teamId);
    assert.ok(executeTrade(r,{teamId,outIds:['p001'],inIds:[candidate.id]}).done);
    assert.equal(r.roster.find(p=>p.id===candidate.id).contract,0);
    assert.ok(off.expiring.includes(candidate.id),'genuinely expired incoming AI contract remains pending');
    assert.ok(!off.expiring.includes('p001'));
    assert.ok(off.expiring.includes('p002'),'unrelated expiring contract stays pending');
    assert.ok(!roundtrip(r).offseason.expiring.includes('p005'),'fresh renewal state survives real save roundtrip');
  },
  spent() {
    const r = fixture();
    const off = runOffseason(r);
    const first = userDraftSlot(off).assetId;
    assert.ok(signPlayer(r, off.rookies[0], { rookie:true, replace:true, overCap:true }).ok);
    const remaining = userDraftSlot(off).assetId;
    assert.ok(!ownedPicks(r, 'me').some(p => p.id === first), 'used first-round pick never revives, even mid-draft');
    assert.ok(ownedPicks(r, 'me').some(p => p.id === remaining), 'unspent second-round pick still held');
    assert.ok(signPlayer(r, off.rookies[0], { rookie:true, replace:true, overCap:true }).ok);
    assert.ok(off.draft.complete);
    // Simulate an older save already polluted by this bug, then reopen the market.
    r.league.picks.push({ id:first, year:2, round:1, orig:'me', owner:'me' });
    const restored = roundtrip(r);
    assert.ok(!ensurePickAssets(restored).some(p=>p.year===2), 'closed draft year stays closed, including stale save');
    assert.ok(ownedPicks(restored, 'me').some(p=>p.year===3), 'later draft untouched');
    const teamId=seasonTeams(restored)[0].id;
    const future=ownedPicks(restored,teamId).find(p=>p.year===3&&p.round===2);
    assert.equal(executeTrade(restored,{teamId,outPickIds:[first],inPickIds:[future.id]}).done,false);
    // Empty pool: both user and AI slots are consumed without invented selections.
    const empty=fixture(2469);
    const emptyOff=runOffseason(empty);
    const beforeLog=emptyOff.draft.log.length;
    emptyOff.rookies=[];
    advanceDraft(empty,emptyOff);
    assert.ok(emptyOff.draft.complete);
    assert.equal(emptyOff.draft.log.length,beforeLog);
    assert.ok(!ensurePickAssets(roundtrip(empty)).some(p=>p.year===2));
    // Skip without selecting; next season cannot bring the abandoned draft back.
    const skip=fixture(2470);
    runOffseason(skip);
    startNextSeason(skip);
    assert.ok(!ensurePickAssets(skip).some(p=>p.year===2));
    assert.ok(ensurePickAssets(skip).some(p=>p.year===4));
    const extra=off.fa.find(p=>p.undrafted);
    if(extra) assert.equal(signPlayer(r,extra,{rookie:true,replace:true,overCap:true}).ok,false,'virtual player cannot be signed with non-existent draft slot');
  },
  ownership() {
    const r=fixture(2468,11);
    r.social={followers:1e7};
    initLeague(r);
    ensureLeagueRosters(r);
    const off=runOffseason(r);
    const star=off.fa.find(p=>p.marketStar&&Object.values(r.league.aiRosters).some(list=>list.some(q=>q.id===p.id)));
    assert.ok(star,'fixture contains a market star also listed in the AI market');
    assert.ok(signPlayer(r,star,{replace:true,overCap:true}).ok);
    assert.ok(r.roster.some(p=>p.id===star.id));
    assert.ok(!Object.values(r.league.aiRosters).flat().some(p=>p.id===star.id),'signing transfers the exact card away from AI');
    const restored=roundtrip(r);
    assert.ok(!Object.values(ensureLeagueRosters(restored)).flat().some(p=>p.id===star.id),'reload and reopen market must not recreate card');
    // Repair prior affected saves; prefer actual contracted player over stale AI stock.
    Object.values(restored.league.aiRosters)[0].push(star);
    assert.ok(!Object.values(ensureLeagueRosters(restored)).flat().some(p=>p.id===star.id),'repair old duplicate');
    // Buyout uses the same ownership transfer helper. Other versions on other teams remain legal.
    const ai=ensureLeagueRosters(restored);
    const [teamA,teamB]=Object.keys(ai);
    const old=ai[teamA][0];
    const count=Object.values(ai).flat().filter(p=>p.id!==old.id&&personIdOf(p)===personIdOf(old)).length;
    ai[teamB].push({...old});
    removeFromTradeRosters(restored,[old.id]);
    assert.ok(!Object.values(ai).flat().some(p=>p.id===old.id));
    assert.equal(Object.values(ai).flat().filter(p=>p.id!==old.id&&personIdOf(p)===personIdOf(old)).length,count);
  },
  editions() {
    const r=fixture(424242);
    r.roster[0]={...ALL_BY_ID.p014,age:24,price:10};
    initLeague(r);
    const roster=ensureLeagueRosters(r);
    const teamId=Object.keys(roster).find(id=>roster[id].some(p=>p.id==='p014-rookie'));
    assert.ok(teamId,'fixture team already has rookie Lenny Wilkens');
    const pick=ownedPicks(r,teamId).find(p=>p.round===2);
    const proposal={teamId,outIds:['p014'],inPickIds:[pick.id]};
    const q=evaluateTrade(r,proposal);
    assert.ok(q.accepted,'valuation accepts the proposal');
    assert.equal(q.ok,false,'opponent roster cannot end up with same person twice');
    assert.equal(executeTrade(r,proposal).done,false);
    // Trading directly for that team's different edition is legal on identity grounds.
    const swap=evaluateTrade(r,{teamId,outIds:['p014'],inIds:['p014-rookie']});
    assert.ok(!swap.reasons.some(x=>x.includes('同一个球员')),'one-for-one edition swap does not duplicate either roster');
  },
  champion() {
    const r=fixture();
    const sorted=r.season.standings.slice().sort((a,b)=>a.seed-b.seed);
    const rows=[...sorted.filter(x=>x.id==='me'),...sorted.filter(x=>x.id!=='me')].map((p,i)=>({...p,seed:i+1}));
    r.champion=false;
    const unadjusted=draftOrder(r,rows);
    r.champion=true;
    const actual=draftOrder(r,rows.map(p=>p.id==='me'?{...p,seed:4}:p.seed>=2&&p.seed<=4?{...p,seed:p.seed-1}:p));
    const before=draftOrder({...r,champion:false},rows.map(p=>p.id==='me'?{...p,seed:4}:p.seed>=2&&p.seed<=4?{...p,seed:p.seed-1}:p));
    assert.deepEqual(actual,[...before.filter(id=>id!=='me'),'me'],'champion last without swapping/interfering with remaining playoff teams');
    assert.equal(unadjusted.length,16);
  },
  followups() {
    const r=fixture(3,4,false);
    const rows=r.season.standings.slice().sort((a,b)=>a.seed-b.seed);
    // Need the player actually to have lottery #1, like the audit instance.
    r.season.standings=[...rows.filter(x=>x.id!=='me'),...rows.filter(x=>x.id==='me')].map((p,i)=>({...p,seed:i+1}));
    const off=runOffseason(r);
    const slot=userDraftSlot(off);
    const number=off.draft.lotteryNight.firsts.find(p=>p.orig==='me').number;
    assert.ok(number<=4,'fixture player wins top-four pick');
    const teamId=seasonTeams(r)[0].id;
    const pick=ownedPicks(r,teamId).find(p=>p.year===5&&p.round===2);
    assert.ok(executeTrade(r,{teamId,outPickIds:[slot.assetId],inPickIds:[pick.id]}).done);
    const result=off.draft.log.find(p=>p.round===1&&p.orig==='me');
    assert.equal(result.owner,teamId);
    assert.equal(off.draft.lotteryNight.firsts.find(p=>p.orig==='me').owner,'me','frozen lottery snapshot remains truthful');
    assert.ok(advanceLotteryNight(off,{skip:true}));
    settleDraftFollowups(r,off,{leaving:true});
    const reports=draftFollowups(r);
    assert.ok(reports.some(p=>p.kind==='pick-number'&&p.number===number));
    assert.ok(reports.some(p=>p.kind==='pick-drafted'&&p.playerId===result.playerId&&p.ownerId===teamId),'post-lottery trade report follows actual pick usage');
    assert.equal(settleDraftFollowups(r,off,{leaving:true}),false);
    // A trade that immediately finishes the draft must publish the actual pick result.
    const final=fixture(3,4,false);
    final.season.standings=structuredClone(r.season.standings);
    const other=seasonTeams(final)[0].id;
    ensurePickAssets(final).find(p=>p.id==='5-R2-me').owner=other;
    const fo=runOffseason(final);
    advanceLotteryNight(fo,{skip:true});
    const current=userDraftSlot(fo);
    const price=ownedPicks(final,other).find(p=>p.year===6&&p.round===2);
    assert.ok(executeTrade(final,{teamId:other,outPickIds:[current.assetId],inPickIds:[price.id]}).done);
    assert.ok(fo.draft.complete);
    const outcome=fo.draft.log.find(p=>p.round===1&&p.orig==='me');
    assert.ok(draftFollowups(final).some(p=>p.kind==='pick-drafted'&&p.ownerId===other&&p.playerId===outcome.playerId),'transaction must record context before automatic settlement');
  },
  stars() {
    const r=newRun({seed:1});
    r.seasonNo=5;r.social={followers:1e7};
    const offered=marketStarFreeAgents(r);
    assert.equal(offered.length,3);
    assert.equal(new Set(offered.map(personIdOf)).size,3,'three star slots must be three people');
    assert.deepEqual(marketStarFreeAgents(r).map(p=>p.id),offered.map(p=>p.id));
  },
};
for(const [key,fn] of Object.entries(tests)) {
  if(process.argv[2]&&process.argv[2]!==key)continue;
  fn();
  console.log('✓',key);
}
