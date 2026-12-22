// 固定游戏输入；不使用真实账号、联网成绩或浏览器存档。
import assert from 'node:assert/strict';
import { ALL_PLAYERS, playerName } from '../js/data/player-editions.js';
import { POOL } from '../js/data/players.js';
import { findTeam } from '../js/data/teams.js';
import { newRun, autoLineup, buildSchedule, simulateStandings, dealHand, pickCard, saveState, loadState, exportSaveData, parseSaveExport, importSaveData } from '../js/state.js';
import { initLeague, seedContracts, release, signPlayer, runOffseason, startNextSeason, endDynasty, dynastyScore, DYNASTY_MAX_SEASONS, freezeRegularAwards } from '../js/dynasty.js';
import { quickSim } from '../js/screens/season.js';
import { evaluateTrade, executeTrade, tradeLineupPreview, ensureLeagueRosters } from '../js/sim/trade-market.js';
import { signedReceipts } from '../js/sim/signing-receipts.js';
import { pledgeCandidates, signPledge, activePledge, livePledgeStanding, freezePledgeRegular, settlePledgeSeason } from '../js/sim/dynasty-pledges.js';

const memory = new Map();
globalThis.localStorage = { getItem: k => memory.get(k) ?? null, setItem: (k,v) => memory.set(k, String(v)), removeItem: k => memory.delete(k) };
const sign = (run, type = 'founder', p = run.roster[0]) => signPledge(run, type, p.id, DYNASTY_MAX_SEASONS);

function team(year = 1) {
  const r = newRun({ seed: 424242 }); r.phase = 'season'; r.system = 'twin-towers'; r.seasonNo = year;
  r.roster = POOL.slice(0, 8).map((p, i) => ({ ...structuredClone(p), slotIndex: i, pickRound: i + 1, age: 22,
    contract: 3, price: i ? 5 : 25, overall: i ? 80 : 98 }));
  r.draft.used = r.roster.map(p => ({ pid: p.id })); r.revealDone = true;
  autoLineup(r); initLeague(r); buildSchedule(r); return r;
}

function finishRegular(r, pts) {
  const n = r.season.games.length, sum = pts.reduce((s, p) => s + p, 0);
  r.season.games.forEach((g,i) => { const us = Math.floor(sum/n) + Number(i < sum%n); g.result = { us, them: us+1, win: false }; });
  r.season.idx = n; r.season.record = { w: 0, l: n };
  r.stats.team = { games: n, pts: sum, opp: sum+n };
  r.stats.players = Object.fromEntries(pts.map((pts, i) => [r.roster[i]?.id || 'traded-out', { pts, gp: n }]));
}

const draft = newRun({ seed: 3 }); draft.phase = 'draft'; draft.system = 'twin-towers'; dealHand(draft, ALL_PLAYERS);
const alternatives = new Set(draft.draft.hand.map(c => c.pid));
const captures = [];
for (let i = 0; i < 8; i++) {
  const index = i ? 0 : 3, card = structuredClone(draft.draft.hand[index]);
  // 第一手 4 号经纪人消息「60 年代」；不花换牌也不能在小票声称已证伪。
  if (!i) { assert.equal(card.clueFake, true); alternatives.delete(card.pid); }
  const after = draft.cap - card.price;
  captures.push({ card, after });
  assert.deepEqual(signedReceipts(draft), []);
  assert.ok(pickCard(draft, ALL_PLAYERS, index).ok);
}
const receipts = signedReceipts(draft);
assert.equal(receipts.length, 8);
for (const [i, ticket] of receipts.entries()) {
  const { card, after } = captures[i];
  assert.deepEqual(ticket.scout, { dim: card.scout.dim, lo: card.scout.lo, hi: card.scout.hi });
  assert.equal(ticket.price, card.price); assert.equal(ticket.capAfter, after); assert.equal(ticket.verified, false);
  assert.equal(ticket.name, playerName(draft.roster[i])); assert.equal(ticket.result, null); assert.equal(ticket.original, card.clue);
  assert.equal('clueTruth' in ticket || 'clueFake' in ticket, false);
}
const signed = new Set(draft.draft.used.map(c => c.pid));
for (const id of alternatives) if (!signed.has(id)) assert.ok(!receipts.some(t => t.pid === id));
const legacyDraft = structuredClone(draft);
const old = legacyDraft.draft.used[0]; delete old.receipt; delete old.scout;
Object.assign(old, { clueVerified: true, clueResult: 'fake', clue: old.clueTruth });
const oldTicket = signedReceipts(legacyDraft)[0];
assert.equal(oldTicket.original, null); assert.equal(oldTicket.capAfter, null); assert.equal(oldTicket.scout, null);
assert.equal(oldTicket.atSigning, old.clueTruth); assert.equal(oldTicket.result, 'fake');
legacyDraft.draft.used.splice(0); assert.deepEqual(signedReceipts(legacyDraft), []);
assert.deepEqual(signedReceipts({ ...draft, mode: 'free' }), []);
assert.ok(saveState(draft)); assert.deepEqual(signedReceipts(loadState()), receipts);

const r = team(), original = r.roster[0], initialSkills = JSON.stringify(r.roster.map(p => p.r));
const a = sign(r);
assert.deepEqual([a.name, a.start, a.due, a.status], [playerName(original), 1, 3, 'active']);
assert.equal(sign(r, 'founder', r.roster[1]), null);
assert.equal(dynastyScore(r), 0); assert.equal(JSON.stringify(r.roster.map(p => p.r)), initialSkills);
assert.ok(saveState(r));
const exported = JSON.stringify(exportSaveData()); memory.clear();
const parsed = parseSaveExport(exported); assert.ok(parsed.ok);
assert.ok(importSaveData(parsed.payload).ok);
const resumed = loadState(); assert.deepEqual(resumed.pledges, r.pledges); assert.equal(sign(resumed), null);
for (let year = 1; year <= 3; year++) {
  assert.equal(resumed.seasonNo, year);
  resumed.champion = year === 3; runOffseason(resumed); if (year < 3) startNextSeason(resumed);
}
assert.equal(resumed.pledges.length, 1); assert.deepEqual([resumed.pledges[0].status, resumed.pledges[0].end], ['kept',3]);
endDynasty(resumed); assert.equal(resumed.pledges[0].status, 'kept');

const retired = team(); sign(retired); retired.roster[0].age=37; runOffseason(retired);
assert.equal(retired.pledges[0].reason, '球员退役');
const early = team(); sign(early); runOffseason(early); const beforeScore=dyScoreAndRatings(early); endDynasty(early);
assert.match(early.pledges[0].reason, /王朝收官/); assert.deepEqual(dyScoreAndRatings(early), beforeScore);
function dyScoreAndRatings(run) { return [dynastyScore(run), run.roster.map(p => p.r), run.achievements, run.career]; }
const expired=team(15); const last=sign(expired); assert.equal(last.due,15); runOffseason(expired); assert.equal(last.reason,'截止季仍未夺冠');
const cuts=team(); sign(cuts); const cut=cuts.roster[0]; release(cuts,cut.id); assert.equal(cuts.pledges[0].reason, '球员离队');
assert.ok(signPlayer(cuts,cut,{overCap:true}).ok); assert.equal(sign(cuts,'founder',cut), null); assert.equal(cuts.pledges[0].status,'missed');

for (const opts of [{mode:'free'}, {period:{type:'daily'}}, {period:{type:'weekly'}}, {challenge:{id:'chain-cap'}}, {singleSeason:true}]) {
  const bad=Object.assign(team(),opts); assert.equal(sign(bad), null);
}
const mid=team(); mid.season.idx=1; assert.equal(sign(mid),null);
const trade=team(); sign(trade); const star=trade.roster[0]; trade.season.idx=5; seedContracts(trade);
const market=ensureLeagueRosters(trade), tid=Object.keys(market)[0];
market[tid]=POOL.slice(45,50).map(p=>({...structuredClone(p),age:25,overall:70,salary:5}));
const offer={teamId:tid,outIds:[star.id],inIds:[market[tid][0].id]};
const evaluated=evaluateTrade(trade,offer); assert.ok(evaluated.ok && evaluated.accepted);
assert.ok(tradeLineupPreview(trade,evaluated)); assert.equal(activePledge(trade).status,'active');
assert.ok(executeTrade(trade,offer).done); assert.equal(trade.pledges[0].reason,'球员离队');

// 自由市场/他队来的年轻球员不算本队选秀。实际本队签约与选秀日志恢复，都以确切 ID 为凭。
const rookieTeam=team();
rookieTeam.season.standings=simulateStandings(rookieTeam);
for(const asset of rookieTeam.league.picks) if(asset.year===2) asset.owner='me';
const off=runOffseason(rookieTeam);
const drafted=off.rookies[0]; const rosterCut=rookieTeam.roster.at(-1).id;
assert.ok(signPlayer(rookieTeam,drafted,{rookie:true,cutId:rosterCut,overCap:true}).ok);
assert.equal(rookieTeam.roster.find(p=>p.id===drafted.id).ownDraftSeason,2);
delete rookieTeam.roster.find(p=>p.id===drafted.id).ownDraftSeason; // 模拟本版前已完成本队选秀的档
startNextSeason(rookieTeam);
const rc=pledgeCandidates(rookieTeam,'rookie'); assert.deepEqual(rc.map(p=>p.id),[drafted.id]);
const rookie=sign(rookieTeam,'rookie',rc[0]); assert.equal(rookie.start,2); assert.equal(rookie.due,3);
const qual=structuredClone(rookieTeam);
const rookId=drafted.id, i=rookieTeam.roster.findIndex(p=>p.id===rookId);
assert.equal(i,7);
finishRegular(rookieTeam,[100,90,80,1,2,3,4,79,88]); // 已交易队友 88 分也在队内榜；新秀排第五。
freezeRegularAwards(rookieTeam); assert.deepEqual(rookie.regular,[{year:2,pts:79,rank:5}]);
rookieTeam.stats.team.games+=1; rookieTeam.stats.players[rookId].pts+=300;
assert.equal(freezePledgeRegular(rookieTeam),false); assert.equal(rookie.status,'active');
runOffseason(rookieTeam); startNextSeason(rookieTeam);
finishRegular(rookieTeam,[100,90,80,1,2,3,4,80]);
freezeRegularAwards(rookieTeam); assert.equal(rookie.status,'kept'); assert.deepEqual(rookie.regular[1],{year:3,pts:80,rank:3});
assert.equal(freezePledgeRegular(rookieTeam),false); assert.equal(rookie.regular.length,2);
const incomplete=structuredClone(qual); incomplete.seasonNo=3; finishRegular(incomplete,[100,90,80,70,1,2,3,0]);
incomplete.stats.team.games++; incomplete.stats.players[rookId].pts=999;
assert.equal(freezePledgeRegular(incomplete),false); settlePledgeSeason(incomplete);
assert.match(incomplete.pledges[0].reason,/没有完整/); assert.equal(incomplete.pledges[0].regular,undefined);
const real=qual; // 十场用真实引擎记账，检查技术统计确实等于记分牌。
for(const f of real.season.games) {
  assert.ok(quickSim(real,findTeam(f.oppId),f).g);
  if(real.phase==='season') {
    assert.equal(livePledgeStanding(real).pts,real.stats.players[rookId]?.pts || 0);
    assert.equal(real.pledges[0].status,'active','赛季中只展示实时名次不提前兑现');
  }
}
const stats=real.stats.players[rookId]?.pts || 0;
assert.equal(real.pledges[0].regular[0].pts,stats);
const recovered=structuredClone(real); delete recovered.pledges[0].regular;
Object.assign(recovered.pledges[0],{status:'active'}); recovered.stats.team.games++; recovered.stats.players[rookId].pts+=999;
assert.ok(freezePledgeRegular(recovered)); assert.deepEqual(recovered.pledges[0].regular,real.pledges[0].regular);
assert.equal(pledgeCandidates({...team(), roster:[{id:'fake',rookie:true,age:19}]},'rookie').length,0);
console.log('✓ 建队承诺：模式门槛、真实选秀、跨季/导出恢复、成交/裁员/退役/收官、十场实战、并列与已离队队友、季后赛与缺失拒算');
console.log('✓ 签约小票：种子 3 逐签、入账预算、未核实不泄真伪、无未签球员、旧档缺项不编造');
